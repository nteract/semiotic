import { createAxisSolver } from "../../packages/axis-labels/solver.mjs"

export async function initAxisSolver() {
  if (typeof __SEMIOTIC_AXIS_WASM__ === "string") {
    return createAxisSolver(Uint8Array.from(atob(__SEMIOTIC_AXIS_WASM__), char => char.charCodeAt(0)))
  }
  const wasm = new URL("../../target/wasm32-unknown-unknown/release/semiotic_static_wasm.wasm", import.meta.url)
  const response = await fetch(wasm)
  if (!response.ok) throw new Error("Axis solver could not load (" + response.status + ")")
  return createAxisSolver(await response.arrayBuffer())
}
