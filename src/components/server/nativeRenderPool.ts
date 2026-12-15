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

type Process = ChildProcessByStdio<Writable, Readable, null>
type Session = {
  child: Process
  closed: Promise<void>
  idleTimer?: ReturnType<typeof setTimeout>
  receive?: (chunk: Buffer) => void
  abort?: () => void
}

/** Exclusive request ownership permits reuse after successful replies. A cancelled
 * or damaged channel is killed and reaped before its capacity slot is released. */
export class NativeRenderPool {
  private readonly sessions = new Set<Session>()
  private readonly idle = new Set<Session>()

  constructor(private readonly binary: string) {}

  private start(): Session {
    const child = spawn(this.binary, ["serve"], { stdio: ["pipe", "pipe", "ignore"], windowsHide: true })
    const session: Session = {
      child,
      closed: new Promise<void>((resolve) => child.once("close", () => resolve()))
    }
    this.sessions.add(session)
    const stop = () => this.retire(session)
    child.on("error", stop)
    child.stdin.on("error", stop)
    child.stdout.on("error", stop)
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

  private retire(session: Session) {
    this.idle.delete(session)
    clearTimeout(session.idleTimer)
    session.child.kill("SIGKILL")
  }

  close() {
    for (const session of this.sessions) {
      session.abort?.()
      this.retire(session)
    }
  }

  async render(source: string, signal: AbortSignal | undefined, deadline: number,
    maxOutput: number, maxMarks: number): Promise<NativeRenderResult> {
    const size = Buffer.byteLength(source)
    if (size > 4 * 1024 * 1024) throw new BoundedRenderError("INPUT_LIMIT", "Native source exceeds 4 MiB")
    const frame = Buffer.allocUnsafe(4 + size)
    frame.writeUInt32LE(size)
    frame.write(source, 4, size, "utf8")
    const session = this.idle.values().next().value ?? this.start()
    this.idle.delete(session)
    clearTimeout(session.idleTimer)
    let timer: ReturnType<typeof setTimeout> | undefined
    let abort: (() => void) | undefined
    let onClose: (() => void) | undefined
    let complete = false
    try {
      return await new Promise<NativeRenderResult>((resolve, reject) => {
        abort = () => reject(new BoundedRenderError("CANCELLED", "Native render cancelled"))
        session.abort = abort
        signal?.addEventListener("abort", abort, { once: true })
        if (signal?.aborted) return abort()
        const timeout = () => reject(new BoundedRenderError("DEADLINE", "Native render deadline exceeded"))
        if (performance.now() >= deadline) return timeout()
        timer = setTimeout(timeout, deadline - performance.now())
        onClose = () => reject(new BoundedRenderError("RENDER_FAILED", "Native renderer exited before returning a frame"))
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
            if (bytes > maxOutput || bytes > 16 * 1024 * 1024)
              return reject(new BoundedRenderError("OUTPUT_LIMIT", "Native scene exceeds output limit"))
            payload = Buffer.allocUnsafe(bytes)
            chunk = chunk.subarray(copied)
            offset = 0
          }
          if (chunk.length > payload.length - offset)
            return reject(new BoundedRenderError("RENDER_FAILED", "Unexpected native response length"))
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
            complete = true
            resolve(value as NativeRenderResult)
          } catch (error) {
            reject(error instanceof BoundedRenderError ? error :
              new BoundedRenderError("RENDER_FAILED", "Invalid native response JSON"))
          }
        }
        session.child.stdin.write(frame)
      })
    } finally {
      clearTimeout(timer)
      if (abort) signal?.removeEventListener("abort", abort)
      if (onClose) session.child.removeListener("close", onClose)
      session.receive = undefined
      session.abort = undefined
      if (complete && !session.child.killed && session.child.exitCode === null) {
        this.idle.add(session)
        session.idleTimer = setTimeout(() => this.retire(session), 1_000)
        session.idleTimer.unref()
      } else {
        this.retire(session)
        await session.closed
      }
    }
  }
}
