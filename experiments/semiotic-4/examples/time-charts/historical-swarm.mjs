import { encode, loadEngine } from "../../packages/layout-feed/engine.mjs"

/** Replays v3's time/value point profile for this historical comparison. */
export async function openHistoricalSwarm(request, options = {}) {
  if (request.chart !== "swarm") throw TypeError("Expected the historical swarm profile")
  const input = encode(request)
  const engine = await loadEngine(options.source ?? new URL("../../target/wasm32-unknown-unknown/release/examples/time_plot_replay.wasm", import.meta.url))
  try {
    engine.call("feed_open", input)
    return {
      snapshot: () => JSON.parse(engine.call("feed_snapshot")),
      push: rows => JSON.parse(engine.call("feed_push", encode(rows))),
      dispose: engine.dispose
    }
  } catch (error) { engine.dispose(); throw error }
}
