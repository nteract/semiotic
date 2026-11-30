// Only the admitted Canvas benchmark uses this adapter. The packaged host owns
// paint, hit testing, keyboard behavior and the accessible table for both arms.
import { AuthoredLiveScatter } from "../packages/control-ts/authored-live.mts"
import { preparePresentation } from "../packages/control-ts/chart.mts"
import type { ScatterRequest, ScatterCommand } from "../packages/browser/src/types.ts"

export async function loadBenchRuntime() {
  return {
    createOwner(request: ScatterRequest) {
      let engine: AuthoredLiveScatter | undefined = new AuthoredLiveScatter(
        request.capacity,
        request.plot,
        request.idType
      )
      for (const command of request.commands) {
        const receipt = engine.apply(command)
        if ("error" in receipt) throw new Error(receipt.error)
      }
      const active = () => {
        if (!engine) throw new DOMException("Owner disposed", "InvalidStateError")
        return engine
      }
      return {
        dispatch(command: ScatterCommand) {
          return active().apply(command)
        },
        scene() {
          const scene = active().snapshot()
          return {
            ...scene,
            version: 2,
            sceneRevision: scene.sourceRevision,
            presentation: preparePresentation(scene, scene.selected, request.labels)
          }
        },
        frame(): never {
          throw new Error("The control benchmark uses the Canvas scene interface")
        },
        dispose() {
          engine = undefined
        }
      }
    }
  }
}
