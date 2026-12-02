import { selectAnimation, type AnimationController, type AnimationSource, type AnimationSpec } from "./animation.js"
import { initialRequest, type ScatterInput } from "./input.js"
import { ScatterError, scatterProjector } from "./runtime.js"
import type { InputRow, ScatterCommand, ScatterReceipt, ScatterProject, ScatterScene } from "./types.js"
import { createScatterView } from "./view.js"
import type { ScatterMountOptions } from "./view.js"
import type { Failure, WorkerInput, WorkerOutput } from "./worker-protocol.js"

export interface WorkerScatterOptions extends ScatterMountOptions {
  source?: URL | string | WebAssembly.Module
}

export interface WorkerScatter {
  readonly animation?: AnimationController
  setAnimation(spec?: AnimationSpec, source?: AnimationSource): void
  readonly ready: Promise<void>
  readonly committedRevision: number
  readonly presentedRevision: number
  readonly presentationError: unknown
  readonly skippedPresentations: number
  dispatch(command: ScatterCommand): Promise<ScatterReceipt>
  setData(rows: InputRow[]): Promise<ScatterReceipt>
  push(rows: InputRow | InputRow[]): Promise<ScatterReceipt>
  presented(revision: number): Promise<{ revision: number }>
  snapshot(): ScatterScene
  dispose(): void
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}

function workerError(detail: Failure) {
  return detail.diagnostic ? new ScatterError(detail.diagnostic) : new Error(detail.message)
}

const maxPending = 64

/** Start loading a dedicated worker. Its controller can be disposed immediately. */
export function mountWorkerScatter(container: HTMLElement, request: ScatterInput,
  options: WorkerScatterOptions = {}): WorkerScatter {
  if (typeof Worker !== "function") throw new ScatterError({ error: "workerUnavailable" })
  let retryMeasurement = false
  const view: ReturnType<typeof createScatterView> = createScatterView(container, { ...options, animation: selectAnimation(options.animation, request.animation) }, async command => {
    if (command.op === "resizeViewport" && commands.size >= maxPending) {
      // A later receipt frees a slot. Recompute the latest observed size then.
      retryMeasurement = true
      return
    }
    const receipt = await dispatch(command)
    if ("revision" in receipt) await presented(receipt.revision)
  }, () => { if (initialized && !stopped) requestFrame() })
  let worker: Worker
  try {
    worker = new Worker(new URL("./worker-entry.js", import.meta.url), { type: "module" })
  } catch (error) {
    view.dispose()
    throw error
  }
  const ready = deferred<void>()
  // A framework may dispose an unobserved mount before its module has loaded.
  void ready.promise.catch(() => {})
  const commands = new Map<number, ReturnType<typeof deferred<ScatterReceipt>> & { sourceChanged: boolean }>()
  const beforeReady: WorkerOutput[] = []
  const waiters = new Set<{ revision: number, done: ReturnType<typeof deferred<{ revision: number }>> }>()
  let nextId = 0
  let frameRequest: { id: number, minimum: number } | undefined
  let failure: { revision: number, cause: unknown } | undefined
  let projectionModule: WebAssembly.Module | undefined
  let project: ScatterProject | undefined
  let stopped: Error | undefined
  let initialized = false
  let skipped = 0

  function post(message: WorkerInput) {
    worker.postMessage(message)
  }

  function stop(error: Error, disposing = false) {
    if (stopped) return
    stopped = error
    projectionModule = undefined
    project = undefined
    if (!disposing) failure = { revision: view.committedRevision, cause: error }
    worker.onmessage = worker.onerror = worker.onmessageerror = null
    worker.terminate()
    view.dispose()
    ready.reject(error)
    for (const request of commands.values()) request.reject(error)
    commands.clear()
    retryMeasurement = false
    beforeReady.length = 0
    for (const waiter of waiters) waiter.done.reject(error)
    waiters.clear()
  }

  function dispatch(command: ScatterCommand) {
    return send({ type: "command", command })
  }

  function send(input: { type: "command", command: ScatterCommand } | { type: "push", rows: InputRow | InputRow[] } | { type: "setData", rows: InputRow[] }): Promise<ScatterReceipt> {
    if (stopped) return Promise.reject(stopped)
    if (commands.size >= maxPending) return Promise.resolve({ error: "queueFull" })
    const id = ++nextId
    const receipt = deferred<ScatterReceipt>()
    const sourceChanged = input.type !== "command" || !["select", "resizeViewport", "setCapacity"].includes(input.command.op)
    commands.set(id, { ...receipt, sourceChanged })
    try {
      post({ ...input, id })
    } catch (error) {
      commands.delete(id)
      if (error instanceof DOMException && error.name === "DataCloneError") receipt.resolve({ error: "invalidInput" })
      else receipt.reject(error)
    }
    return receipt.promise
  }

  function presented(revision: number): Promise<{ revision: number }> {
    if (stopped) return Promise.reject(stopped)
    if (!Number.isInteger(revision) || revision < 0 || revision > 0xffffffff) {
      return Promise.reject(new RangeError("Expected an unsigned 32-bit revision"))
    }
    if (initialized && revision <= view.presentedRevision) return Promise.resolve({ revision: view.presentedRevision })
    if (failure && revision <= failure.revision) return Promise.reject(failure.cause)
    if (waiters.size >= maxPending) return Promise.reject(new ScatterError({ error: "queueFull" }))
    const done = deferred<{ revision: number }>()
    waiters.add({ revision, done })
    return done.promise
  }

  function requestFrame() {
    if (frameRequest || view.animation?.paused) return
    frameRequest = { id: ++nextId, minimum: view.committedRevision }
    post({ type: "frame", id: frameRequest.id, baseRevision: view.presentedRevision })
  }

  function updateWaiters() {
    for (const waiter of waiters) {
      if (waiter.revision <= view.presentedRevision) waiter.done.resolve({ revision: view.presentedRevision })
      else if (failure && waiter.revision <= failure.revision) waiter.done.reject(failure.cause)
      else continue
      waiters.delete(waiter)
    }
  }

  function receive(message: WorkerOutput) {
    if (stopped) return
    if (message.type === "fatal") {
      stop(workerError(message.error))
      return
    }
    if (!initialized && message.type !== "ready") {
      beforeReady.push(message)
      return
    }
    if (message.type === "ready") {
      if (initialized) return
      view.commit(message.frame.scene.sourceRevision)
      view.present(message.frame)
      projectionModule = message.projectionModule
      initialized = true
      ready.resolve()
      updateWaiters()
      for (const reply of beforeReady.splice(0)) receive(reply)
      return
    }
    if (message.type === "receipt") {
      const pending = commands.get(message.id)
      if (!pending) return
      commands.delete(message.id)
      const receipt = message.receipt
      pending.resolve(receipt)
      if ("revision" in receipt && receipt.revision > view.committedRevision) {
        view.commit(receipt.revision, pending.sourceChanged)
        requestFrame()
      }
      if (retryMeasurement) {
        retryMeasurement = false
        view.retryResize()
      }
      return
    }
    if (frameRequest?.id !== message.id) return
    const { minimum } = frameRequest
    frameRequest = undefined
    const revision = message.type === "frameError" ? message.revision
      : "delta" in message ? message.delta.revision : message.frame.scene.sourceRevision
    if (revision < minimum) throw new Error("Worker returned a frame older than the requested commit")
    if (revision < view.committedRevision) {
      requestFrame()
      return
    }
    // The worker may have committed additional commands before preparing this frame.
    if (revision > view.committedRevision) view.commit(revision)
    if (view.animation?.paused) return
    try {
      if (message.type === "frameError") throw workerError(message.error)
      const previous = view.presentedRevision
      if ("delta" in message) {
        if (message.delta.geometry && !project && projectionModule) {
          project = scatterProjector(projectionModule)
          projectionModule = undefined
        }
        view.presentDelta(message.delta, project, message.chrome)
      } else view.present(message.frame)
      skipped += Math.max(0, revision - previous - 1)
      failure = undefined
    } catch (cause) {
      failure = { revision, cause }
      view.fail(cause)
    }
    updateWaiters()
  }

  worker.onmessage = (event: MessageEvent<WorkerOutput>) => {
    try { receive(event.data) } catch (error) { stop(error instanceof Error ? error : new Error(String(error))) }
  }
  worker.onerror = event => {
    event.preventDefault()
    stop(new Error(event.message || "Scatterplot worker failed"))
  }
  worker.onmessageerror = () => stop(new Error("Could not deserialize the scatterplot worker message"))
  try {
    let source = options.source
    if (typeof source === "string" || source instanceof URL) source = new URL(source, container.ownerDocument.baseURI).href
    post({ type: "open", request: initialRequest(request), source, canvas: options.renderer === "canvas" })
  } catch (error) {
    stop(error instanceof DOMException && error.name === "DataCloneError"
      ? new ScatterError({ error: "invalidInput" }) : error instanceof Error ? error : new Error(String(error)))
  }

  return {
    ready: ready.promise,
    get animation() { return view.animation },
    setAnimation(spec, source) { view.setAnimation(selectAnimation(spec, request.animation), source) },
    get committedRevision() { return view.committedRevision },
    get presentedRevision() { return view.presentedRevision },
    get presentationError() { return failure?.cause ?? view.presentationError },
    get skippedPresentations() { return skipped },
    setData: rows => send({ type: "setData", rows }),
    push: rows => send({ type: "push", rows }),
    dispatch, presented,
    snapshot() {
      if (stopped) throw stopped
      if (!initialized) throw new DOMException("The scatterplot is still initializing", "InvalidStateError")
      return view.snapshot()
    },
    dispose() { stop(new DOMException("The scatterplot was disposed", "InvalidStateError"), true) }
  }
}
