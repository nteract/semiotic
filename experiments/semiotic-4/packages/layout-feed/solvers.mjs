import { encode, loadEngine } from "./engine.mjs"

/** Compile once, then synchronously solve independent frames on this instance. */
export async function loadChartSolvers(source = new URL("./dist/chart-solvers.wasm", import.meta.url)) {
  const engine = await loadEngine(source)
  return {
    solve(request) { return JSON.parse(engine.call("solve_chart", encode(request))) },
    dispose() { engine.dispose() }
  }
}
