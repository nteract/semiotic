import { mountScatter } from "@semiotic-experiment/scatter-host"
import { loadBenchRuntime } from "benchmark-engine"
import example from "benchmark-fixture"

const runtime = await loadBenchRuntime()
const container = document.querySelector("main")
const options = { renderer: "canvas" }
const chart = mountScatter(container, runtime, example, options)
const mountMs = performance.now()
await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
window.benchmark = {
  mountMs,
  usableMs: performance.now(),
  chart,
  runtime,
  container,
  options,
  example,
  mountScatter
}
