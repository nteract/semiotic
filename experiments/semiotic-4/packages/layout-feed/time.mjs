import { encode, loadEngine } from "./engine.mjs"
import { animateOwner, animationOptions, timeMarks } from "./animation.mjs"

/** Bounded waterfall with initial data and subsequent pushes on the same Rust owner. */
export async function createTimeChart(request, options = {}) {
  if (request.chart !== "waterfall") throw TypeError("Expected a waterfall. Use mountScatterplot for time/value points.")
  const { animation, ...inputRequest } = request
  options = animationOptions(options, animation)
  const bytes = encode(inputRequest)
  const engine = await loadEngine(options.source ?? new URL("./dist/time-plot.wasm", import.meta.url))
  engine.call("feed_open", bytes)
  const snapshot = () => JSON.parse(engine.call("feed_snapshot"))
  const motion = await animateOwner(options, () => timeMarks(snapshot()), snapshot)
  return {
    animation: motion?.controller,
    get presentationError() { return motion?.error ?? null },
    push(rows) {
      const result = JSON.parse(engine.call("feed_push", encode(rows)))
      if (!Array.isArray(rows) || rows.length) motion?.update()
      return result
    },
    snapshot,
    dispose() { motion?.controller.dispose(); engine.dispose() }
  }
}
