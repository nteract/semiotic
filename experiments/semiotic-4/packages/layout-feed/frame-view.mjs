import { HostError } from "@semiotic-experiment/host-core/core/errors.js"
import { ThemeError } from "@semiotic-experiment/host-core/core/theme.js"
import { encode, seatEngine } from "./engine.mjs"

const decoder = new TextDecoder()

/** A refusal is a `HostError`. A refused theme, style rule or intent is a `ThemeError` that says which field and why. */
function refusal(diagnostic) {
  const { error, code, path, detail } = diagnostic
  return code === undefined ? new HostError(diagnostic) : new ThemeError(error, code, path, detail)
}

/**
 * One chart's furniture view, at its own handle in the instance every chart's
 * furniture shares. It resolves a chart's theme, style rules and intent, and
 * for each drawn frame decides the ticks, labels, margins, legend and colors
 * around a plot whose marks the host draws on Canvas. It is the same module
 * that draws the rect charts.
 *
 * A view keeps only what it was opened and restyled with. When another chart
 * stops the shared instance, this one opens again in a fresh instance before
 * its next operation and carries on.
 */
export async function loadFramePresentation(source = new URL("./dist/rect-view.wasm", import.meta.url)) {
  let opened, look
  function send(wasm, handle, operation, bytes) {
    const ptr = wasm.view_input(bytes.length)
    if (!ptr) throw new HostError({ error: "inputTooLarge" }, "Input exceeds the chart limit")
    new Uint8Array(wasm.memory.buffer, ptr, bytes.length).set(bytes)
    const status = wasm[operation](handle)
    const output = JSON.parse(decoder.decode(new Uint8Array(wasm.memory.buffer, wasm.view_output_ptr(), wasm.view_output_len())))
    if (status !== 0) throw refusal(output)
    return output
  }
  const seat = await seatEngine(source, {
    what: "chart furniture",
    lane: "frame_close",
    fault: message => new HostError({ error: "engineFault" }, message),
    check(wasm) {
      if (wasm.view_abi?.() !== 2 || typeof wasm.frame_open !== "function" || typeof wasm.frame_sizes !== "function")
        throw new HostError({ error: "incompatibleWasm" }, "Unsupported chart furniture module")
    },
    restore(wasm, handle) {
      if (opened) send(wasm, handle, "frame_open", opened)
      if (look) send(wasm, handle, "frame_restyle", look)
    }
  })
  const call = (operation, bytes) => seat.enter((wasm, handle) => send(wasm, handle, operation, bytes))
  const view = {
    /** Open on `{ chart, theme?, styleRules?, intent?, normalize? }`. Returns the resolved theme, its diagnostics, the intent receipt and any setting intent chose. */
    open(request) {
      const bytes = encode(request), report = call("frame_open", bytes)
      opened = bytes
      look = undefined
      return report
    },
    /** Place the axes, legend and colors one drawn frame asks for. */
    present(frame) { return call("frame_present", encode(frame)) },
    /** The radius and stroke of everything a Canvas view draws in `{ plot }`, and the ones the plot was too small for. */
    sizes(request) { return call("frame_sizes", encode(request)) },
    /** Replace the theme and style rules. A refused look leaves the one in force. */
    restyle(next) {
      const bytes = encode(next), report = call("frame_restyle", bytes)
      look = bytes
      return report
    },
    dispose() { seat.leave() }
  }
  seat.follow(view)
  return view
}
