import { initialRequest, pushCommand } from "./input.js"
import type { InputRow, ScatterCommand, ScatterOwner, ScatterReceipt, ScatterInput, ScatterRuntime, ScatterScene } from "./runtime.js"
import { createScatterView } from "./view.js"
import type { ScatterMountOptions } from "./view.js"
export type { ScatterMountOptions } from "./view.js"

export interface MountedScatter {
  readonly committedRevision: number
  readonly presentedRevision: number
  readonly presentationError: unknown
  dispatch(command: ScatterCommand): ScatterReceipt
  setData(rows: InputRow[]): ScatterReceipt
  push(rows: InputRow | InputRow[]): ScatterReceipt
  snapshot(): ScatterScene
  dispose(): void
}

/** Mount one synchronously presented chart after the runtime has loaded. */
export function mountScatter(container: HTMLElement, runtime: ScatterRuntime, request: ScatterInput,
    options: ScatterMountOptions = {}): MountedScatter {
  const renderer = options.renderer ?? "svg"
  const view = createScatterView(container, options, command => { dispatch(command) })
  let owner: ScatterOwner
  let disposed = false

  function frame() {
    return renderer === "canvas" && owner.scene ? { scene: owner.scene(), svg: "" } : owner.frame()
  }

  function dispatch(command: ScatterCommand): ScatterReceipt {
    if (disposed) throw new DOMException("The scatterplot has been disposed", "InvalidStateError")
    const receipt = owner.dispatch(command)
    if ("revision" in receipt) {
      view.commit(receipt.revision)
      try {
        const delta = owner.delta?.(view.presentedRevision)
        if (delta && (!delta.geometry || (owner.project && (renderer === "canvas" || owner.chrome)))) {
          view.presentDelta(delta, owner.project, delta.geometry && renderer === "svg" ? owner.chrome!() : undefined)
        } else view.present(frame())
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
    const initial = frame()
    view.commit(initial.scene.sourceRevision)
    view.present(initial)
  } catch (error) {
    dispose()
    throw error
  }
  return {
    get committedRevision() { return view.committedRevision },
    get presentedRevision() { return view.presentedRevision },
    get presentationError() { return view.presentationError },
    setData: rows => dispatch({ op: "replace", rows, expectedRevision: view.committedRevision }),
    push: rows => dispatch(pushCommand(rows, view.committedRevision)),
    dispatch, snapshot: view.snapshot, dispose
  }
}
