import { ScatterError } from "./runtime.js"
import type { AnimationSpec } from "./animation.js"
import type { InputRow, Plot, ScatterCommand, ScatterFit, ScatterRequest, ScatterSetting } from "./types.js"
import { plainJson } from "./core/theme.js"

// Follow the source through skipped worker frames and paused presentation.
// Selection has an engine revision but leaves the mark index intact.
export interface MarkStamp { generation: number; revision: number }
export function nextMarkStamp(previous: MarkStamp, command: ScatterCommand, revision: number): MarkStamp {
  if (command.op === "select") return previous
  const replaced = command.op === "replace" || command.op === "clear"
  return { revision, generation: previous.generation + (replaced ? 1 : 0) }
}

/** A request as a mount takes it: a sparkline's needs no plot. */
type Native = Omit<ScatterRequest, "plot"> & { plot?: Plot }
export type ScatterInput = (Native | (Omit<Native, "commands"> & { data?: InputRow[], commands?: never })) & ScatterSetting & { animation?: AnimationSpec }

/** The plot a sparkline is drawn in unless its request says another. */
const sparklinePlot = { width: 120, height: 24 }

/**
 * What a request's `mode` and `inline` ask of the view. A sparkline is a
 * shorthand: each member it sets gives way to the one the request states.
 */
export function scatterSetting(input: ScatterInput, tooltip: unknown) {
  const { mode, inline: stated } = input
  if (mode !== undefined && mode !== "sparkline") throw new TypeError("Unknown mode " + String(mode))
  if (stated !== undefined && typeof stated !== "boolean") throw new TypeError("Expected inline to be a boolean")
  const sparkline = mode === "sparkline"
  const inline = stated ?? sparkline
  // A chart in a line of text is read, not explored, unless its host words a tooltip for it.
  const reading = !inline || typeof tooltip === "function"
  const axes = input.axes ?? (sparkline ? false : undefined)
  const legend = input.legend ?? (sparkline ? false : undefined)
  const noAxes = axes === false || (typeof axes === "object" && axes.x === false && axes.y === false)
  const leftOut = [noAxes && "axes", legend === false && "legend", (inline || input.drawTitle === false) && "title",
    inline && "table", !reading && "reading"].filter(Boolean) as ScatterFit["leftOut"]
  return { sparkline, inline, reading, leftOut }
}

export function initialRequest(input: ScatterInput): ScatterRequest {
  const { animation: _presentation, mode: _mode, inline: _inline, ...native } = input
  const { sparkline, inline } = scatterSetting(input, undefined)
  input = {
    ...native,
    ...(sparkline && native.plot === undefined && { plot: { ...sparklinePlot } }),
    ...(sparkline && native.axes === undefined && { axes: false }),
    ...(sparkline && native.legend === undefined && { legend: false }),
    // An inline chart's title is its name, not words above it.
    ...(inline && { drawTitle: false })
  } as ScatterInput
  // A theme builder's unset optional fields must not fail the whole request.
  if (input.theme !== undefined && typeof input.theme === "object") input = { ...input, theme: plainJson(input.theme) }
  if ("commands" in input) {
    if ("data" in input) throw new ScatterError({ error: "invalidInput" })
    return input as ScatterRequest
  }
  const { data, ...request } = input
  if (data !== undefined && !Array.isArray(data)) throw new ScatterError({ error: "invalidInput" })
  // The engine refuses a request without a plot.
  return { ...request, commands: data === undefined ? [] : [{ op: "replace", expectedRevision: 0, rows: data }] } as ScatterRequest
}

export function pushCommand(rows: InputRow | InputRow[], expectedRevision: number): ScatterCommand {
  return Array.isArray(rows) ? { op: "appendBatch", rows, expectedRevision } : { op: "append", row: rows, expectedRevision }
}
