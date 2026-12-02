import { encode, loadEngine } from "./engine.mjs"

export async function createCountChart(request, { source = new URL("./dist/count-feed.wasm", import.meta.url) } = {}) {
  const input = encode(request)
  const engine = await loadEngine(source)
  engine.call("feed_open", input)
  return {
    push(rows) { return JSON.parse(engine.call("feed_push", encode(rows))) },
    snapshot() { return JSON.parse(engine.call("feed_snapshot")) },
    dispose: engine.dispose
  }
}
