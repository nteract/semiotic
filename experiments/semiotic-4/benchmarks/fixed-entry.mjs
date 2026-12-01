import { prepare } from "benchmark-delivery"

const query = new URLSearchParams(location.search)
const start = performance.now()
const response = await fetch("./" + query.get("fixture") + ".json")
if (!response.ok) throw Error("Benchmark fixture failed to load")
const bytes = new Uint8Array(await response.arrayBuffer())
const acquired = performance.now()
const mount = await prepare(bytes)
const prepared = performance.now()
const charts = []
for (let i = 0; i < Number(query.get("charts")); i++) {
  const element = document.createElement("section")
  document.querySelector("main").append(element)
  charts.push(await mount(element))
}
const mounted = performance.now()
await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
window.fixed = {
  start,
  acquired,
  prepared,
  mounted,
  ready: performance.now(),
  charts,
  dispose() {
    for (const chart of charts) chart.dispose()
    charts.length = 0
    document.querySelector("main").replaceChildren()
  }
}
