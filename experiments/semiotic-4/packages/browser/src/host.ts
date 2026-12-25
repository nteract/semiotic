import { selectAnimation, type AnimationController, type AnimationSource, type AnimationSpec } from "@semiotic-experiment/host-core/animation.js"
import { initialRequest, nextMarkStamp, pushCommand, scatterSetting } from "./input.js"
import { followsFrame } from "./frame-policy.js"
import type { InputRow, ScatterCommand, ScatterOwner, ScatterReceipt, ScatterInput, ScatterRuntime, ScatterScene } from "./runtime.js"
import type { ScatterFit } from "./types.js"
import { createScatterView } from "./view.js"
import type { ScatterMountOptions } from "./view.js"
export type { ScatterMountOptions } from "./view.js"

export interface MountedScatter {
  /** What the reader is doing: the hovered, focused and selected points, and what is brushed. The record is frozen. */
  state: ReturnType<typeof createScatterView>["state"]
  /** Hear every later change of `state()`. Returns the function that stops it. */
  subscribe: ReturnType<typeof createScatterView>["subscribe"]
  /** Select the point with this source ID, or clear the selection with null. Returns whether the request was sent. */
  select: ReturnType<typeof createScatterView>["select"]
  highlightSurface: ReturnType<typeof createScatterView>["highlightSurface"]
  /** Set what is brushed, or clear the brush with null. `state().brushed` reports it. Throws on a chart whose axes asked for no brush. */
  brush: ReturnType<typeof createScatterView>["brush"]
  readonly animation?: AnimationController
  setAnimation(spec?: AnimationSpec, source?: AnimationSource): void
  setAnswerAnnotations: ReturnType<typeof createScatterView>["setAnswerAnnotations"]
  annotationScene: ReturnType<typeof createScatterView>["annotationScene"]
  readonly committedRevision: number
  readonly presentedRevision: number
  readonly presentationError: unknown
  dispatch(command: ScatterCommand): ScatterReceipt
  setData(rows: InputRow[]): ScatterReceipt
  push(rows: InputRow | InputRow[]): ScatterReceipt
  semanticScene(offset?: number, limit?: number): import("@semiotic-experiment/host-core/core/semantic.js").SemanticScene
  snapshot(): ScatterScene
  /** The sizes the points are drawn at in the plot shown, and what the request or its mode left out. Empty until a frame is shown. */
  readonly sizes: ScatterFit
  dispose(): void
}

/** Mount one synchronously presented chart after the runtime has loaded. */
export function mountScatter(container: HTMLElement, runtime: ScatterRuntime, request: ScatterInput,
    options: ScatterMountOptions = {}): MountedScatter {
  const { inline, reading, leftOut, brushes, labels } = scatterSetting(request, options.tooltip)
  const view: ReturnType<typeof createScatterView> = createScatterView(container, { ...options, inline, reading, leftOut, brushes, labels,
    animation: selectAnimation(options.animation, request.animation) }, command => { dispatch(command) }, () => {
    if (!disposed && owner) view.present(frame(), stamp)
  }, (revision, x, y) => owner?.hit?.(revision, x, y), (offset, limit) => owner.semanticScene?.(offset, limit))
  let owner: ScatterOwner
  let stamp = { generation: 0, revision: 0 }
  let disposed = false

  function frame() {
    return view.renderer === "canvas" && owner.scene ? { scene: owner.scene(), svg: "" } : owner.frame()
  }

  function dispatch(command: ScatterCommand): ScatterReceipt {
    if (disposed) throw new DOMException("The scatterplot has been disposed", "InvalidStateError")
    const receipt = owner.dispatch(command)
    if ("revision" in receipt) {
      const dataChanged = !["select", "resizeViewport", "setCapacity"].includes(command.op)
      // Reading an authored property may have dispatched a newer commit.
      if (disposed || receipt.revision < view.committedRevision) return receipt
      stamp = nextMarkStamp(stamp, command, receipt.revision)
      view.commit(receipt.revision, dataChanged)
      if (view.animation?.paused) return receipt
      try {
        const delta = owner.delta?.(view.presentedRevision)
        if (delta && delta.revision === receipt.revision && followsFrame(view.presentedRevision, delta.baseRevision, delta.revision)
          && (!delta.geometry || (owner.project && (view.renderer === "canvas" || owner.chrome)))) {
          view.presentDelta(delta, owner.project, delta.geometry && view.renderer === "svg" ? owner.chrome!() : undefined, stamp)
        } else view.present(frame(), stamp)
      } catch (error) {
        view.fail(error)
      }
    }
    return receipt
  }

  function dispose() {
    if (disposed) return
    disposed = true
    view.dispose()
    owner?.dispose()
  }

  try {
    owner = runtime.createOwner(initialRequest(request))
    view.presentInitial(frame())
  } catch (error) {
    dispose()
    throw error
  }
  return {
    get animation() { return view.animation },
    setAnimation(spec, source) { view.setAnimation(selectAnimation(spec, request.animation), source) },
    setAnswerAnnotations: view.setAnswerAnnotations,
    annotationScene: view.annotationScene,
    state: view.state,
    subscribe: view.subscribe,
    select: view.select, highlightSurface: view.highlightSurface, brush: view.brush,
    get committedRevision() { return view.committedRevision },
    get presentedRevision() { return view.presentedRevision },
    get presentationError() { return view.presentationError },
    setData: rows => dispatch({ op: "replace", rows, expectedRevision: view.committedRevision }),
    push: rows => dispatch(pushCommand(rows, view.committedRevision)),
    semanticScene(offset, limit) {
      if (!owner.semanticScene) throw new Error("This chart engine does not support semantic scenes")
      return owner.semanticScene(offset, limit)
    },
    get sizes() { return view.fit() },
    dispatch, snapshot: view.snapshot, dispose
  }
}
