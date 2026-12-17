import { Worker } from "node:worker_threads"
import { createRequire } from "node:module"
import { dirname, join } from "node:path"
import type { RenderEvidence } from "./renderEvidence"

export interface BoundedRenderOptions {
  /** Per renderer instance. Requests above capacity reject immediately. Default 2. */
  maxConcurrent?: number
  /** UTF-8 bytes in the JSON request. Default 1 MiB. */
  maxInputBytes?: number
  /** Elapsed milliseconds including worker startup. Default 5,000. */
  timeoutMs?: number
  /** Worker V8 old-generation heap ceiling in MiB. Default 128. */
  maxHeapMb?: number
  /** Matrix cell/row visits plus diagonal histogram buckets, checked before layout. Default 100,000. */
  maxMatrixWork?: number
  /** Preflight budget for force iterations, chord matrices and binned charts. Default 1,000,000. */
  maxLayoutWork?: number
  /** Maximum number of rendered data marks in the scene evidence. Default 20,000. */
  maxMarks?: number
  /** UTF-8 bytes of the JSON-encoded SVG and evidence together. Default 2 MiB. */
  maxOutputBytes?: number
}

export type BoundedRenderErrorCode =
  | "INVALID_REQUEST"
  | "INPUT_LIMIT"
  | "BUSY"
  | "DEADLINE"
  | "CANCELLED"
  | "WORK_LIMIT"
  | "MARK_LIMIT"
  | "OUTPUT_LIMIT"
  | "RENDER_FAILED"

export class BoundedRenderError extends Error {
  constructor(
    public readonly code: BoundedRenderErrorCode,
    message: string
  ) {
    super(message)
    this.name = "BoundedRenderError"
  }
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
    maxLayoutWork: options.maxLayoutWork ?? 1_000_000,
    maxMarks: options.maxMarks ?? 20_000,
    maxOutputBytes: options.maxOutputBytes ?? 2 * 1024 * 1024
  }
  for (const [key, value] of Object.entries(limits)) {
    if (!Number.isSafeInteger(value) || value <= 0)
      throw new RangeError(`${key} must be a positive safe integer`)
  }
  if (limits.timeoutMs > 2 ** 31 - 1)
    throw new RangeError("timeoutMs exceeds the Node timer range")

  const resolve = createRequire(
    typeof __filename === "string" ? __filename : import.meta.url
  ).resolve
  const workerFile = join(
    dirname(resolve("semiotic/package.json")),
    "server",
    "bounded-render-worker.cjs"
  )
  let active = 0

  return async function render(
    requestJson: string,
    signal?: AbortSignal
  ): Promise<BoundedRenderResult> {
    const deadline = performance.now() + limits.timeoutMs
    const cancelled = () =>
      new BoundedRenderError("CANCELLED", "Render cancelled")
    const timedOut = () =>
      new BoundedRenderError("DEADLINE", "Render deadline exceeded")
    if (signal?.aborted) throw cancelled()
    if (active >= limits.maxConcurrent)
      throw new BoundedRenderError("BUSY", "Render capacity is full")
    if (typeof requestJson !== "string")
      throw new BoundedRenderError("INVALID_REQUEST", "Expected a JSON string")
    if (
      requestJson.length > limits.maxInputBytes ||
      Buffer.byteLength(requestJson) > limits.maxInputBytes
    )
      throw new BoundedRenderError(
        "INPUT_LIMIT",
        "Request exceeds maxInputBytes"
      )

    active++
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
      if (error instanceof BoundedRenderError) throw error
      throw new BoundedRenderError("RENDER_FAILED", "Render worker failed")
    } finally {
      clearTimeout(timer)
      if (abort) signal?.removeEventListener("abort", abort)
      try {
        await worker?.terminate()
      } finally {
        active--
      }
    }
  }
}
