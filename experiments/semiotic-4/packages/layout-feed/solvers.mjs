import { encode, loadEngine } from "./engine.mjs"

/** Compile once, then synchronously solve independent frames on the instance every chart shares. */
export async function loadChartSolvers(source = new URL("./dist/chart-solvers.wasm", import.meta.url)) {
  const engine = await loadEngine(source, { renews: true })
  return {
    solve(request) { return JSON.parse(engine.call("solve_chart", encode(request))) },
    dispose() { engine.dispose() }
  }
}
