import { encode, loadEngine } from "./engine.mjs"

/** Bounded waterfall and swarm with initial data and subsequent pushes on the same Rust owner. */
export async function createTimeChart(request, { source = new URL("./dist/time-plot.wasm", import.meta.url) } = {}) {
  const bytes = encode(request)
  const engine = await loadEngine(source)
  engine.call("feed_open", bytes)
  return {
    push(rows) { return JSON.parse(engine.call("feed_push", encode(rows))) },
    snapshot() { return JSON.parse(engine.call("feed_snapshot")) },
    dispose: engine.dispose
  }
}
