import { mountSnapshot } from "@semiotic-experiment/snapshot"

export async function prepare(bytes) {
  return async (element) => {
    const session = await mountSnapshot(element, bytes, { renderer: "canvas" })
    return {
      selected: () => session.state().selected,
      commit: () => session.state().sourceRevision,
      variant: () => session.state().variantId,
      dispose: () => session.dispose()
    }
  }
}
