import { spawn, type ChildProcessByStdio } from "node:child_process"
import type { Readable, Writable } from "node:stream"
import { BoundedRenderError } from "./boundedRenderError"
import type { BoundedRenderResult } from "./boundedRender"

export interface NativeRenderResult extends BoundedRenderResult {
  evidence: BoundedRenderResult["evidence"] & {
    /** Available on native line and connected scatterplot images with direction enabled. */
    direction?:
      | { status: "no-step" }
      | { status: "withheld"; from: string; to: string; reason: "hidden-stroke" | "thick-stroke" | "clearance" }
      | { status: "shown"; from: string; to: string; x: number; y: number }
  }
  semanticScene: Record<string, unknown>
}

/** The engine's own wire caps. A larger configured limit cannot raise them:
 * the service loop refuses a longer request and never writes a longer reply. */
export const NATIVE_MAX_INPUT_BYTES = 4 * 1024 * 1024
export const NATIVE_MAX_OUTPUT_BYTES = 16 * 1024 * 1024
/** How much of an engine's stderr is kept to explain an exit. */
const STDERR_TAIL_BYTES = 4096
/** How long an idle engine has to leave after its input closes. */
const RETIRE_GRACE_MS = 250

type Process = ChildProcessByStdio<Writable, Readable, Readable>
type Session = {
  child: Process
  closed: Promise<void>
  /** The last bytes the engine wrote to stderr, or why it could not start. */
  explanation: () => string | undefined
  idleTimer?: ReturnType<typeof setTimeout>
  receive?: (chunk: Buffer) => void
  abort?: () => void
}
type Handle = { ref?(): void; unref?(): void }

/** An idle engine must not keep a finished script alive. Its handles are
 * released while it waits and taken back when a request owns it. */
function hold(session: Session, active: boolean) {
  const { child } = session
  for (const handle of [child, child.stdin, child.stdout, child.stderr] as Handle[]) {
    if (active) handle.ref?.()
    else handle.unref?.()
  }
}

/** Exclusive request ownership permits reuse after successful replies. A cancelled
 * or damaged channel is killed and reaped before its capacity slot is released. */
export class NativeRenderPool {
  private readonly sessions = new Set<Session>()
  private readonly idle = new Set<Session>()

  /** An engine with no request for `idleMs` is closed. Default 30,000. */
  constructor(private readonly binary: string, private readonly idleMs = 30_000) {}

  private start(): Session {
    const child = spawn(this.binary, ["serve"], { stdio: ["pipe", "pipe", "pipe"], windowsHide: true })
    let tail = Buffer.alloc(0)
    let startFailure: string | undefined
    const session: Session = {
      child,
      closed: new Promise<void>((resolve) => child.once("close", () => resolve())),
      explanation: () => startFailure ?? (tail.toString("utf8").trim() || undefined)
    }
    this.sessions.add(session)
    const stop = () => this.retire(session)
    child.on("error", (error: NodeJS.ErrnoException) => {
      // The path stays out of the explanation: it is server configuration.
      startFailure ??= "The native renderer could not start" + (error.code ? " (" + error.code + ")" : "")
      stop()
    })
    child.stdin.on("error", stop)
    child.stdout.on("error", stop)
    child.stderr.on("error", () => {})
    // An engine writes to stderr only as it dies: a panic or a broken frame.
    child.stderr.on("data", (chunk: Buffer) => {
      const joined = Buffer.concat([tail, chunk])
      tail = joined.length > STDERR_TAIL_BYTES ? joined.subarray(joined.length - STDERR_TAIL_BYTES) : joined
    })
    child.stdout.on("data", (chunk: Buffer) => {
      if (session.receive) session.receive(chunk)
      else stop()
    })
    child.once("close", () => {
      clearTimeout(session.idleTimer)
      this.sessions.delete(session)
      this.idle.delete(session)
    })
    return session
  }

  /** `graceful` closes the engine's input, which ends its service loop, and
   * kills it only if it has not left within the grace period. */
  private retire(session: Session, graceful = false) {
    this.idle.delete(session)
    clearTimeout(session.idleTimer)
    const { child } = session
    if (!graceful || child.killed || child.exitCode !== null) {
      child.kill("SIGKILL")
      return
    }
    child.stdin.end()
    const force = setTimeout(() => child.kill("SIGKILL"), RETIRE_GRACE_MS)
    force.unref()
    void session.closed.then(() => clearTimeout(force))
  }

  /** Cancel every request and resolve once every engine has been reaped. */
  close(): Promise<void> {
    const reaped = Array.from(this.sessions, (session) => {
      // An explicit close must keep Node alive until even idle children exit.
      hold(session, true)
      session.abort?.()
      this.retire(session)
      return session.closed
    })
    return Promise.all(reaped).then(() => undefined)
  }

  /** `source` is the request's UTF-8 JSON. `maxOutput` and `maxMarks` are
   * checked on the reply: the length before its payload is allocated, the mark
   * count once it is parsed. */
  async render(source: string | Buffer, signal: AbortSignal | undefined, deadline: number,
    maxOutput: number, maxMarks: number): Promise<NativeRenderResult> {
    // A request that is already over leaves no engine behind.
    if (signal?.aborted) throw new BoundedRenderError("CANCELLED", "Native render cancelled")
    if (performance.now() >= deadline) throw new BoundedRenderError("DEADLINE", "Native render deadline exceeded")
    const body = typeof source === "string" ? Buffer.from(source, "utf8") : source
    if (body.length > NATIVE_MAX_INPUT_BYTES) throw new BoundedRenderError("INPUT_LIMIT", "Native source exceeds 4 MiB")
    const outputLimit = Math.min(maxOutput, NATIVE_MAX_OUTPUT_BYTES)
    const length = Buffer.allocUnsafe(4)
    length.writeUInt32LE(body.length)
    const session = this.idle.values().next().value ?? this.start()
    this.idle.delete(session)
    clearTimeout(session.idleTimer)
    hold(session, true)
    let timer: ReturnType<typeof setTimeout> | undefined
    let abort: (() => void) | undefined
    let onClose: (() => void) | undefined
    let complete = false
    try {
      return await new Promise<NativeRenderResult>((resolve, reject) => {
        // One outcome. The channel stops listening in the same turn, so a
        // later chunk of a refused reply cannot reach this request again.
        let settled = false
        const fail = (error: BoundedRenderError) => {
          if (settled) return
          settled = true
          session.receive = undefined
          reject(error)
        }
        abort = () => fail(new BoundedRenderError("CANCELLED", "Native render cancelled"))
        session.abort = abort
        signal?.addEventListener("abort", abort, { once: true })
        const timeout = () => fail(new BoundedRenderError("DEADLINE", "Native render deadline exceeded"))
        timer = setTimeout(timeout, Math.max(0, deadline - performance.now()))
        onClose = () => {
          const error = new BoundedRenderError("RENDER_FAILED", "Native renderer exited before returning a frame")
          const diagnostic = session.explanation()
          // Keep stderr out of JSON responses and object spreads.
          if (diagnostic) Object.defineProperty(error, "diagnostic", { value: diagnostic })
          fail(error)
        }
        session.child.once("close", onClose)
        const header = Buffer.alloc(4)
        let payload: Buffer | undefined
        let offset = 0
        session.receive = (chunk) => {
          if (performance.now() >= deadline) return timeout()
          if (!payload) {
            const copied = chunk.copy(header, offset, 0, 4 - offset)
            offset += copied
            if (offset < 4) return
            const bytes = header.readUInt32LE()
            if (bytes > outputLimit)
              return fail(new BoundedRenderError("OUTPUT_LIMIT", "Native scene exceeds output limit"))
            payload = Buffer.allocUnsafe(bytes)
            chunk = chunk.subarray(copied)
            offset = 0
          }
          if (chunk.length > payload.length - offset)
            return fail(new BoundedRenderError("RENDER_FAILED", "Unexpected native response length"))
          offset += chunk.copy(payload, offset)
          if (offset < payload.length) return
          try {
            const value = JSON.parse(payload.toString("utf8"))
            if (typeof value?.error === "string") {
              const code = value.error === "outputTooLarge" ? "OUTPUT_LIMIT" : "INVALID_REQUEST"
              throw new BoundedRenderError(code, "Native renderer: " + value.error)
            }
            if (typeof value?.svg !== "string" || typeof value?.semanticScene !== "object" ||
                !value.semanticScene || !Number.isSafeInteger(value.evidence?.markCount) ||
                value.evidence.markCount < 0)
              throw new BoundedRenderError("RENDER_FAILED", "Invalid native evidence frame")
            if (value.evidence.markCount > maxMarks)
              throw new BoundedRenderError("MARK_LIMIT", "Native scene exceeds maxMarks")
            if (performance.now() >= deadline) return timeout()
            if (settled) return
            settled = true
            session.receive = undefined
            // The whole reply was read, so the channel is clean for the next request.
            complete = true
            resolve(value as NativeRenderResult)
          } catch (error) {
            fail(error instanceof BoundedRenderError ? error :
              new BoundedRenderError("RENDER_FAILED", "Invalid native response JSON"))
          }
        }
        // One request per engine, at most 4 MiB: Node holds what the pipe has
        // not taken, and the deadline ends an engine that never reads it.
        session.child.stdin.cork()
        session.child.stdin.write(length)
        session.child.stdin.write(body)
        session.child.stdin.uncork()
      })
    } finally {
      clearTimeout(timer)
      if (abort) signal?.removeEventListener("abort", abort)
      if (onClose) session.child.removeListener("close", onClose)
      session.receive = undefined
      session.abort = undefined
      if (complete && !session.child.killed && session.child.exitCode === null) {
        this.idle.add(session)
        hold(session, false)
        session.idleTimer = setTimeout(() => this.retire(session, true), this.idleMs)
        session.idleTimer.unref()
      } else {
        this.retire(session)
        await session.closed
      }
    }
  }
}
