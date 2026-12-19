import { Worker } from "node:worker_threads"
import { createRequire } from "node:module"
import { dirname, join, isAbsolute } from "node:path"
import { NATIVE_MAX_INPUT_BYTES, NativeRenderPool, type NativeRenderResult } from "./nativeRenderPool"
import { BoundedRenderError, type BoundedRenderErrorCode } from "./boundedRenderError"
export { BoundedRenderError, type BoundedRenderErrorCode } from "./boundedRenderError"
import type { RenderEvidence } from "./renderEvidence"

export interface BoundedRenderOptions {
  /** Absolute path to the trusted semiotic4-static, semiotic4-scatter or semiotic4-network executable for native(sourceJson). */
  nativeBinary?: string
  /** Milliseconds a native engine waits for its next request before it is closed. Default 30,000. */
  nativeIdleMs?: number
  /** Per renderer instance. Requests above capacity reject immediately. Default 2. */
  maxConcurrent?: number
  /** UTF-8 bytes in the JSON request. Default 1 MiB. native() also refuses a source over the engine's 4 MiB. */
  maxInputBytes?: number
  /** Elapsed milliseconds including worker startup. Default 5,000. */
  timeoutMs?: number
  /** Worker V8 old-generation heap ceiling in MiB. Default 128. */
  maxHeapMb?: number
  /** Matrix cell/row visits plus diagonal histogram buckets, checked before layout. Default 100,000. */
  maxMatrixWork?: number
  /** Maximum number of rendered data marks in the scene evidence. Default 20,000. */
  maxMarks?: number
  /** UTF-8 bytes of the JSON-encoded SVG and evidence together. Default 2 MiB. A native reply never exceeds the engine's 16 MiB. */
  maxOutputBytes?: number
}

export type BoundedRenderResult = { svg: string; evidence: RenderEvidence }
type Reply =
  { result: BoundedRenderResult } | { code: BoundedRenderErrorCode; message: string }

/**
 * Create a Node request-handler renderer. Pass a JSON string containing
 * { component, props, options? } and optionally a request AbortSignal.
 * Each accepted call owns one worker until termination, including on errors.
 */
export function createBoundedRenderer(options: BoundedRenderOptions = {}) {
  const limits = {
    maxConcurrent: options.maxConcurrent ?? 2,
    maxInputBytes: options.maxInputBytes ?? 1024 * 1024,
    timeoutMs: options.timeoutMs ?? 5000,
    maxHeapMb: options.maxHeapMb ?? 128,
    maxMatrixWork: options.maxMatrixWork ?? 100_000,
    maxMarks: options.maxMarks ?? 20_000,
    maxOutputBytes: options.maxOutputBytes ?? 2 * 1024 * 1024
  }
  for (const [key, value] of Object.entries(limits)) {
    if (!Number.isSafeInteger(value) || value <= 0)
      throw new RangeError(`${key} must be a positive safe integer`)
  }
  if (limits.timeoutMs > 2 ** 31 - 1)
    throw new RangeError("timeoutMs exceeds the Node timer range")
  const nativeIdleMs = options.nativeIdleMs ?? 30_000
  if (!Number.isSafeInteger(nativeIdleMs) || nativeIdleMs <= 0 || nativeIdleMs > 2 ** 31 - 1)
    throw new RangeError("nativeIdleMs must be a positive integer within the Node timer range")

  const resolve = createRequire(
    typeof __filename === "string" ? __filename : import.meta.url
  ).resolve
  const workerFile = join(
    dirname(resolve("semiotic/package.json")),
    "server",
    "bounded-render-worker.cjs"
  )
  if (options.nativeBinary !== undefined && !isAbsolute(options.nativeBinary))
    throw new RangeError("nativeBinary must be an absolute path")
  const pool = options.nativeBinary ? new NativeRenderPool(options.nativeBinary, nativeIdleMs) : undefined
  const workers = new Set<Worker>()
  let active = 0
  let closed = false

  /** Admit one request and take a capacity slot. `encode` returns the UTF-8
   * bytes that were measured, so a native request is scanned once. */
  function reserve(requestJson: string, signal?: AbortSignal, encode = false): { deadline: number; body: Buffer | undefined } {
    const deadline = performance.now() + limits.timeoutMs
    if (closed || signal?.aborted) throw new BoundedRenderError("CANCELLED", "Render cancelled")
    if (active >= limits.maxConcurrent)
      throw new BoundedRenderError("BUSY", "Render capacity is full")
    if (typeof requestJson !== "string")
      throw new BoundedRenderError("INVALID_REQUEST", "Expected a JSON string")
    // UTF-8 is never shorter than UTF-16, so an over-long string needs no scan.
    const tooLong = () => new BoundedRenderError("INPUT_LIMIT", "Request exceeds maxInputBytes")
    const maxBytes = encode ? Math.min(limits.maxInputBytes, NATIVE_MAX_INPUT_BYTES) : limits.maxInputBytes
    if (requestJson.length > maxBytes) throw tooLong()
    const body = encode ? Buffer.from(requestJson, "utf8") : undefined
    if ((body ? body.length : Buffer.byteLength(requestJson)) > maxBytes) throw tooLong()

    active++
    return { deadline, body }
  }

  async function render(requestJson: string, signal?: AbortSignal): Promise<BoundedRenderResult> {
    const { deadline } = reserve(requestJson, signal)
    const cancelled = () => new BoundedRenderError("CANCELLED", "Render cancelled")
    const timedOut = () => new BoundedRenderError("DEADLINE", "Render deadline exceeded")
    let worker: Worker | undefined
    let timer: ReturnType<typeof setTimeout> | undefined
    let abort: (() => void) | undefined
    try {
      worker = new Worker(workerFile, {
        workerData: { requestJson, limits },
        execArgv: [],
        resourceLimits: { maxOldGenerationSizeMb: limits.maxHeapMb }
      })
      const running = worker
      workers.add(running)
      return await new Promise<BoundedRenderResult>((resolveScene, reject) => {
        abort = () => reject(cancelled())
        signal?.addEventListener("abort", abort, { once: true })
        timer = setTimeout(
          () => reject(timedOut()),
          Math.max(0, deadline - performance.now())
        )
        running.once("message", (reply: Reply) => {
          if (performance.now() >= deadline) reject(timedOut())
          else if ("result" in reply) resolveScene(reply.result)
          else reject(new BoundedRenderError(reply.code, reply.message))
        })
        running.once("error", reject)
        running.once("exit", () =>
          reject(new Error("Worker exited before returning a scene"))
        )
      })
    } catch (error) {
      if (closed) throw cancelled()
      if (error instanceof BoundedRenderError) throw error
      throw new BoundedRenderError("RENDER_FAILED", "Render worker failed")
    } finally {
      clearTimeout(timer)
      if (abort) signal?.removeEventListener("abort", abort)
      try {
        await worker?.terminate()
      } finally {
        if (worker) workers.delete(worker)
        active--
      }
    }
  }

  async function native(sourceJson: string, signal?: AbortSignal): Promise<NativeRenderResult> {
    if (!pool) throw new BoundedRenderError("INVALID_REQUEST", "Set nativeBinary to use the native renderer")
    const { deadline, body } = reserve(sourceJson, signal, true)
    try {
      return await pool.render(body ?? sourceJson, signal, deadline, limits.maxOutputBytes, limits.maxMarks)
    } finally {
      active--
    }
  }

  /** Refuse later requests, cancel those in flight, and resolve once every
   * worker and native engine has stopped. */
  function close(): Promise<void> {
    closed = true
    const stopping: Promise<unknown>[] = Array.from(workers, (worker) => worker.terminate())
    if (pool) stopping.push(pool.close())
    return Promise.all(stopping).then(() => undefined)
  }

  return Object.assign(render, { native, close })
}
