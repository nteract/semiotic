import { encode, loadEngine } from "./engine.mjs"
import { animateOwner, animationOptions, countMarks, needsMarks } from "./animation.mjs"

export async function createCountChart(request, options = {}) {
  const { animation, ...inputRequest } = request
  options = animationOptions(options, animation)
  const input = encode(inputRequest)
  const engine = await loadEngine(options.source ?? new URL("./dist/count-feed.wasm", import.meta.url))
  const initial = engine.call("feed_open", input)
  const snapshot = () => JSON.parse(engine.call("feed_snapshot"))
  // Only occupied cells need an animation identity. A push patches this index from the native sparse receipt.
  const scene = needsMarks(options.animation) && !options.projectAnimation ? JSON.parse(initial) : undefined
  const cells = scene && new Map()
  if (scene) {
    scene.counts.forEach((n, i) => { if (n) cells.set(i, n) })
    delete scene.counts
  }
  const motion = await animateOwner(options, () => countMarks(cells, scene, options.animationPlot), snapshot)
  return {
    animation: motion?.controller,
    get presentationError() { return motion?.error ?? null },
    push(rows) {
      const update = JSON.parse(engine.call("feed_push", encode(rows)))
      if (motion && update.work.offered) {
        if (cells) for (const [i, n] of update.changes) { if (n) cells.set(i, n); else cells.delete(i) }
        if (cells && !motion.error && motion.controller.canPatch) {
          const upsert = [], remove = []
          for (const cell of update.changes) {
            if (cell[1]) upsert.push(cell)
            else remove.push("bin:" + cell[0])
          }
          motion.patch(countMarks(upsert, scene, options.animationPlot), remove)
        } else motion.update()
      }
      return update
    },
    snapshot,
    dispose() { motion?.controller.dispose(); cells?.clear(); engine.dispose() }
  }
}
