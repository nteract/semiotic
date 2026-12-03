import { encode, loadEngine } from "./engine.mjs"
import { animateOwner, animationOptions, countMarkId, countMarks, needsMarks } from "./animation.mjs"

export async function createCountChart(request, options = {}) {
  const { animation, ...inputRequest } = request
  options = animationOptions(options, animation)
  const input = encode(inputRequest)
  const engine = await loadEngine(options.source ?? new URL("./dist/count-feed.wasm", import.meta.url))
  try {
    const initial = engine.call("feed_open", input)
    const snapshot = () => JSON.parse(engine.call("feed_snapshot"))
    const indexMarks = needsMarks(options.animation) && !options.projectAnimation
    const frame = indexMarks || options.onInitialFrame ? JSON.parse(initial) : undefined
    // Only occupied cells need an animation identity. Reuse this first native
    // snapshot for a mounted renderer as well as for the headless projection.
    const cells = indexMarks ? new Map() : undefined
    if (cells) frame.counts.forEach((n, i) => { if (n) cells.set(i, n) })
    const scene = cells && { x: frame.x, y: frame.y, capacity: frame.capacity }
    options.onInitialFrame?.(frame)
    const motion = await animateOwner(options, () => countMarks(cells, scene, options.animationPlot), snapshot)

    function write(payload, reset) {
      const update = JSON.parse(engine.call("feed_push", encode(payload)))
      if (motion && (update.work.offered || reset)) {
        if (cells) {
          if (update.axes) Object.assign(scene, update.axes)
          for (const [i, n] of update.changes) {
            if (n) cells.set(i, n)
            else cells.delete(i)
          }
        }
        if (cells && !reset && !update.axes && !motion.error && motion.controller.canPatch) {
          const upsert = [], remove = []
          for (const cell of update.changes) {
            if (cell[1]) upsert.push(cell)
            else remove.push(countMarkId(cell[0], scene))
          }
          motion.patch(countMarks(upsert, scene, options.animationPlot), remove)
        } else {
          const trailing = update.axes?.x.firstBin !== undefined || update.axes?.y?.firstBin !== undefined
          motion.update(reset || Boolean(update.axes && !trailing))
        }
      }
      return update
    }
    return {
      animation: motion?.controller,
      get presentationError() { return motion?.error ?? null },
      push(rows) { return write(rows, false) },
      reset(rows = []) { return write(["reset", rows], true) },
      clear() { return write(["reset", []], true) },
      snapshot,
      dispose() { motion?.controller.dispose(); cells?.clear(); engine.dispose() }
    }
  } catch (error) {
    engine.dispose()
    throw error
  }
}
