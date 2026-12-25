import { selectAnimation, type AnimationController, type AnimationSource, type AnimationSpec } from "@semiotic-experiment/host-core/animation.js"
import { initialRequest, scatterSetting, type ScatterInput } from "./input.js"
import { ScatterError, scatterProjector } from "./runtime.js"
import type { InputRow, ScatterCommand, ScatterFit, ScatterReceipt, ScatterProject, ScatterScene } from "./types.js"
import { createScatterView } from "./view.js"
import type { ScatterMountOptions } from "./view.js"
import type { Failure, WorkerInput, WorkerOutput } from "./worker-protocol.js"
import { admission, consume, presentation, presentationProgress } from "./worker-policy.js"
import { postCommand } from "./worker-post.js"
import { canRequestFrame, confirmsRevision, decideFrame, matchesFrame, nextFrameRequest, validRevision } from "./frame-policy.js"

import { checkPage, type SemanticScene } from "@semiotic-experiment/host-core/core/semantic.js"

export interface WorkerScatterOptions extends ScatterMountOptions {
  source?: URL | string | WebAssembly.Module
}

export interface WorkerScatter {
  /** What the reader is doing: the hovered, focused and selected points. The record is frozen. */
  state: ReturnType<typeof createScatterView>["state"]
  /** Hear every later change of `state()`. Returns the function that stops it. */
  subscribe: ReturnType<typeof createScatterView>["subscribe"]
  /** Select the point with this source ID, or clear the selection with null. Returns whether the request was sent. */
  select: ReturnType<typeof createScatterView>["select"]
  highlightSurface: ReturnType<typeof createScatterView>["highlightSurface"]
  /** Set what is brushed, or clear the brush with null. `state().brushed` reports it. Throws until the chart is ready. */
  brush: ReturnType<typeof createScatterView>["brush"]
  readonly animation?: AnimationController
  setAnimation(spec?: AnimationSpec, source?: AnimationSource): void
  setAnswerAnnotations: ReturnType<typeof createScatterView>["setAnswerAnnotations"]
  annotationScene: ReturnType<typeof createScatterView>["annotationScene"]
  readonly ready: Promise<void>
  readonly committedRevision: number
  readonly presentedRevision: number
  readonly presentationError: unknown
  readonly skippedPresentations: number
  dispatch(command: ScatterCommand): Promise<ScatterReceipt>
  setData(rows: InputRow[]): Promise<ScatterReceipt>
  push(rows: InputRow | InputRow[]): Promise<ScatterReceipt>
  presented(revision: number): Promise<{ revision: number }>
  semanticScene(offset?: number, limit?: number): Promise<SemanticScene>
  snapshot(): ScatterScene
  /** The sizes the points are drawn at in the plot shown, and what the request or its mode left out. Empty until a frame is shown. */
  readonly sizes: ScatterFit
  dispose(): void
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}

function workerError(detail: Failure) {
  // A refusal keeps the sentence the worker wrote, such as the status of a failed download.
  return detail.diagnostic ? new ScatterError(detail.diagnostic, detail.message) : new Error(detail.message)
}

/** Start loading a dedicated worker. Its controller can be disposed immediately. */
export function mountWorkerScatter(container: HTMLElement, request: ScatterInput,
  options: WorkerScatterOptions = {}): WorkerScatter {
  if (typeof Worker !== "function") throw new ScatterError({ error: "workerUnavailable" })
  let retryMeasurement = false
  const { inline, reading, leftOut, brushes, labels } = scatterSetting(request, options.tooltip)
  const view: ReturnType<typeof createScatterView> = createScatterView(container, { ...options, inline, reading, leftOut, brushes, labels,
    animation: selectAnimation(options.animation, request.animation) }, async command => {
    if (command.op === "resizeViewport" && admission(!!stopped, commands.size) === "full") {
      // A later receipt frees a slot. Recompute the latest observed size then.
      retryMeasurement = true
      return
    }
    const receipt = await dispatch(command)
    if ("revision" in receipt) await presented(receipt.revision)
  }, () => requestFrame(), undefined, semanticScene)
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
  const commands = new Map<bigint, ReturnType<typeof deferred<ScatterReceipt>>>()
  const queries = new Map<bigint, ReturnType<typeof deferred<SemanticScene>>>()
  const beforeReady = new Map<bigint, Extract<WorkerOutput, { type: "receipt" }>>()
  const waiters = new Set<{ revision: number, done: ReturnType<typeof deferred<{ revision: number }>> }>()
  let nextId = 0n
  let frameRequest: { id: bigint, minimum: number, fullOnly: boolean } | undefined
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
    frameRequest = undefined
    projectionModule = undefined
    project = undefined
    if (!disposing) failure = { revision: view.committedRevision, cause: error }
    if (!initialized) ready.reject(error)
    for (const [id, request] of commands) {
      commands.delete(id)
      request.reject(error)
    }
    retryMeasurement = false
    beforeReady.clear()
    for (const query of queries.values()) query.reject(error)
    queries.clear()
    for (const waiter of waiters) {
      waiters.delete(waiter)
      waiter.done.reject(error)
    }
    worker.onmessage = worker.onerror = worker.onmessageerror = null
    try { worker.terminate() } finally { view.dispose() }
  }

  function takeCommand(id: bigint) {
    const pending = commands.get(id)
    if (!consume(!!stopped, pending !== undefined)) return
    commands.delete(id)
    beforeReady.delete(id)
    return pending
  }

  function dispatch(command: ScatterCommand) {
    return send({ type: "command", command })
  }

  function send(input: { type: "command", command: ScatterCommand } | { type: "push", rows: InputRow | InputRow[] } | { type: "setData", rows: InputRow[] }): Promise<ScatterReceipt> {
    const decision = admission(!!stopped, commands.size)
    if (decision === "closed") return Promise.reject(stopped)
    if (decision === "full") return Promise.resolve({ error: "queueFull" })
    const id = ++nextId
    const receipt = deferred<ScatterReceipt>()
    // Structured cloning may invoke an authored getter that dispatches or disposes.
    try {
      postCommand(commands, id, receipt, worker, { ...input, id })
    } catch (error) {
      const pending = takeCommand(id)
      if (error instanceof DOMException && error.name === "DataCloneError") pending?.resolve({ error: "invalidInput" })
      else pending?.reject(error)
    }
    return receipt.promise
  }

  async function semanticScene(offset = 0, limit = 100) {
    checkPage(offset, limit)
    if (stopped) throw stopped
    if (admission(false, queries.size) === "full") throw new ScatterError({ error: "queueFull" })
    const id = ++nextId
    const pending = deferred<SemanticScene>()
    queries.set(id, pending)
    try { post({ type: "semantics", id, offset, limit }) }
    catch (error) { queries.delete(id); throw error }
    return pending.promise
  }

  function presented(revision: number): Promise<{ revision: number }> {
    const painted = initialized ? view.presentedRevision : undefined
    switch (presentation(!!stopped, revision, painted, failure?.revision, waiters.size)) {
      case "closed": return Promise.reject(stopped)
      case "invalid": return Promise.reject(new RangeError("Expected an unsigned 32-bit revision"))
      case "presented": return Promise.resolve({ revision: view.presentedRevision })
      case "failed": return Promise.reject(failure!.cause)
      case "full": return Promise.reject(new ScatterError({ error: "queueFull" }))
    }
    const done = deferred<{ revision: number }>()
    waiters.add({ revision, done })
    return done.promise
  }

  function requestFrame(fullOnly = false) {
    if (!canRequestFrame(initialized && !stopped, !!view.animation?.paused, !!frameRequest)) return
    frameRequest = { id: ++nextId, minimum: view.committedRevision, fullOnly }
    try { post({ type: "frame", id: frameRequest.id, baseRevision: view.presentedRevision, fullOnly }) }
    catch (error) { stop(error instanceof Error ? error : new Error(String(error))) }
  }

  function updateWaiters() {
    for (const waiter of waiters) {
      const decision = presentationProgress(waiter.revision, view.presentedRevision, failure?.revision)
      if (decision === "wait") continue
      waiters.delete(waiter)
      if (decision === "presented") waiter.done.resolve({ revision: view.presentedRevision })
      else waiter.done.reject(failure!.cause)
    }
  }

  function failPresentation(revision: number, cause: unknown) {
    failure = { revision, cause }
    view.fail(cause)
    updateWaiters()
  }

  function receive(message: WorkerOutput) {
    if (message.type === "semantics" || message.type === "semanticError") {
      const pending = queries.get(message.id)
      queries.delete(message.id)
      if (message.type === "semantics") pending?.resolve(message.page)
      else pending?.reject(workerError(message.error))
      return
    }
    if (stopped) return
    if (message.type === "fatal") {
      stop(workerError(message.error))
      return
    }
    if (!initialized && message.type !== "ready") {
      // Hold the first actual receipt for each live command in delivery order.
      if (message.type === "receipt" && commands.has(message.id) && !beforeReady.has(message.id)) {
        beforeReady.set(message.id, message)
      }
      return
    }
    if (message.type === "ready") {
      if (initialized) return
      view.presentInitial(message.frame)
      if (stopped) return
      projectionModule = message.projectionModule
      initialized = true
      ready.resolve()
      updateWaiters()
      for (const reply of beforeReady.values()) receive(reply)
      return
    }
    if (message.type === "receipt") {
      const pending = takeCommand(message.id)
      if (!pending) return
      const receipt = message.receipt
      if ("revision" in receipt && !validRevision(receipt.revision)) {
        pending.reject(new Error("Worker returned an invalid command revision"))
      } else {
        pending.resolve(receipt)
        if ("revision" in receipt && receipt.revision > view.committedRevision) {
          view.commit(receipt.revision, message.sourceChanged)
          requestFrame()
        }
      }
      if (retryMeasurement) {
        retryMeasurement = false
        view.retryResize()
      }
      return
    }
    receiveFrame(message)
  }

  function receiveFrame(message: Extract<WorkerOutput, { type: "frame" | "frameError" }>) {
    if (!matchesFrame(frameRequest?.id, message.id)) return
    const { minimum, fullOnly } = frameRequest!
    frameRequest = undefined
    const revision = message.type === "frameError" ? message.revision
      : "delta" in message ? message.delta.revision : message.frame.scene.sourceRevision
    const kind = message.type === "frameError" ? "error" : "delta" in message ? "delta" : "full"
    const action = decideFrame(minimum, view.committedRevision, view.presentedRevision, !!view.animation?.paused,
      fullOnly, kind, revision, "delta" in message ? message.delta.baseRevision : undefined,
      "frame" in message ? message.frame.scene.sceneRevision : undefined)
    // A coherent reply can precede the receipt for the same commit.
    if (confirmsRevision(action) && revision > view.committedRevision) view.commit(revision)
    const retry = nextFrameRequest(action, fullOnly)
    if (retry !== undefined) return requestFrame(retry)
    switch (action) {
      case "invalid":
        return failPresentation(view.committedRevision, new Error("Worker returned an invalid frame revision"))
      case "hold":
      case "defer": return
      case "unexpectedDelta":
        return failPresentation(view.committedRevision, new Error("Worker returned a delta for a full frame request"))
    }
    if (action !== "paint" || message.type === "frameError") {
      const cause = message.type === "frameError" ? workerError(message.error) : new Error("Worker frame could not be presented")
      return failPresentation(view.committedRevision, cause)
    }
    try {
      const previous = view.presentedRevision
      if ("delta" in message) {
        if (message.delta.geometry && !project && projectionModule) {
          project = scatterProjector(projectionModule)
          projectionModule = undefined
        }
        view.presentDelta(message.delta, project, message.chrome, message.stamp)
      } else view.present(message.frame, message.stamp)
      skipped += Math.max(0, revision - previous - 1)
      failure = undefined
    } catch (cause) {
      return failPresentation(revision, cause)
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
    post({ type: "open", request: initialRequest(request), source, canvas: view.renderer === "canvas" })
  } catch (error) {
    stop(error instanceof DOMException && error.name === "DataCloneError"
      ? new ScatterError({ error: "invalidInput" }) : error instanceof Error ? error : new Error(String(error)))
  }

  return {
    ready: ready.promise,
    get sizes() { return view.fit() },
    get animation() { return view.animation },
    setAnimation(spec, source) { view.setAnimation(selectAnimation(spec, request.animation), source) },
    setAnswerAnnotations: view.setAnswerAnnotations,
    annotationScene: view.annotationScene,
    state: view.state,
    subscribe: view.subscribe,
    select: view.select, highlightSurface: view.highlightSurface, brush: view.brush,
    get committedRevision() { return view.committedRevision },
    get presentedRevision() { return view.presentedRevision },
    get presentationError() { return failure?.cause ?? view.presentationError },
    get skippedPresentations() { return skipped },
    setData: rows => send({ type: "setData", rows }),
    push: rows => send({ type: "push", rows }),
    dispatch, presented,
    semanticScene,
    snapshot() {
      if (stopped) throw stopped
      if (!initialized) throw new DOMException("The scatterplot is still initializing", "InvalidStateError")
      return view.snapshot()
    },
    dispose() { stop(new DOMException("The scatterplot was disposed", "InvalidStateError"), true) }
  }
}
