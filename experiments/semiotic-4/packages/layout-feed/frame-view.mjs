import { HostError } from "./dist/errors.js"
import { ThemeError } from "./dist/theme.js"
import { compileEngine, encode, guardEngine } from "./engine.mjs"

const decoder = new TextDecoder()

/** A refusal is a `HostError`. A refused theme, style rule or intent is a `ThemeError` that says which field and why. */
function refusal(diagnostic) {
  const { error, code, path, detail } = diagnostic
  return code === undefined ? new HostError(diagnostic) : new ThemeError(error, code, path, detail)
}

/**
 * One Rust furniture view with its own state and memory. It resolves a
 * chart's theme, style rules and intent, and for each drawn frame decides the
 * ticks, labels, margins, legend and colors around a plot whose marks the
 * host draws on Canvas. It is the same module that draws the rect charts.
 */
export async function loadFramePresentation(source = new URL("./dist/rect-view.wasm", import.meta.url)) {
  let wasm = (await WebAssembly.instantiate(await compileEngine(source))).exports
  if (wasm.view_abi?.() !== 1 || typeof wasm.frame_open !== "function" || typeof wasm.frame_sizes !== "function")
    throw new HostError({ error: "incompatibleWasm" }, "Unsupported chart furniture module")
  const guard = guardEngine("chart furniture", () => { wasm = null }, message => new HostError({ error: "engineFault" }, message))
  function call(operation, input) {
    return guard(() => {
      if (!wasm) throw Error("Chart is disposed")
      const bytes = encode(input)
      const ptr = wasm.view_input(bytes.length)
      if (!ptr) throw new HostError({ error: "inputTooLarge" }, "Input exceeds the chart limit")
      new Uint8Array(wasm.memory.buffer, ptr, bytes.length).set(bytes)
      const status = wasm[operation]()
      const output = JSON.parse(decoder.decode(new Uint8Array(wasm.memory.buffer, wasm.view_output_ptr(), wasm.view_output_len())))
      if (status !== 0) throw refusal(output)
      return output
    })
  }
  return {
    /** Open on `{ chart, theme?, styleRules?, intent?, normalize? }`. Returns the resolved theme, its diagnostics, the intent receipt and any setting intent chose. */
    open(request) { return call("frame_open", request) },
    /** Place the axes, legend and colors one drawn frame asks for. */
    present(frame) { return call("frame_present", frame) },
    /** The radius and stroke of everything a Canvas view draws in `{ plot }`, and the ones the plot was too small for. */
    sizes(request) { return call("frame_sizes", request) },
    /** Replace the theme and style rules. A refused look leaves the one in force. */
    restyle(look) { return call("frame_restyle", look) },
    dispose() { wasm = null }
  }
}
