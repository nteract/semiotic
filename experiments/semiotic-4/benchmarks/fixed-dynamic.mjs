import { mountScatter } from "@semiotic-experiment/scatter-host"
import { loadBenchRuntime } from "benchmark-engine"

export async function prepare(bytes) {
  const request = JSON.parse(new TextDecoder().decode(bytes))
  const runtime = await loadBenchRuntime()
  return (element) => {
    const chart = mountScatter(element, runtime, request, { renderer: "canvas", autoResize: false })
    return {
      selected: () => chart.snapshot().selected,
      commit: () => chart.snapshot().sourceRevision,
      dispose: () => chart.dispose()
    }
  }
}
