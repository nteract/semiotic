import { ScatterError } from "./runtime.js"
import type { AnimationSpec } from "@semiotic-experiment/host-core/animation.js"
import type { InputRow, Plot, ScatterCommand, ScatterFit, ScatterFurniture, ScatterRequest, ScatterSetting } from "./types.js"
import { plainJson } from "@semiotic-experiment/host-core/core/theme.js"
import { readAxes, readLegend, readTitle, type ReadAxes } from "@semiotic-experiment/host-core/core/furniture-request.js"

// Follow the source through skipped worker frames and paused presentation.
// Selection has an engine revision but leaves the mark index intact.
export interface MarkStamp { generation: number; revision: number }
export function nextMarkStamp(previous: MarkStamp, command: ScatterCommand, revision: number): MarkStamp {
  if (command.op === "select") return previous
  const replaced = command.op === "replace" || command.op === "clear"
  return { revision, generation: previous.generation + (replaced ? 1 : 0) }
}

export type { ScatterAxis, ScatterFurniture } from "./types.js"

/** A request as a mount takes it: a sparkline's needs no plot. */
type Authored = Omit<ScatterRequest, "plot"> & { plot?: Plot }
export type ScatterInput = (Authored | (Omit<Authored, "commands"> & { data?: InputRow[], commands?: never })) & ScatterSetting & { animation?: AnimationSpec }

/**
 * Read the title, axes and legend of a request, for the brushes and the
 * sizes the view answers itself. The engine reads the same members; the view
 * refuses first what a scatterplot cannot do, in words an author can act on.
 */
function readFurniture(input: ScatterFurniture) {
  const axes = readAxes(input.axes)
  if (input.axes && typeof input.axes === "object" && "y2" in input.axes) throw new TypeError("This chart has no right-hand axis")
  if (axes.ticks.x !== undefined || axes.ticks.y !== undefined) throw new TypeError("This chart places its own ticks")
  if (axes.extents.x !== undefined || axes.extents.y !== undefined) throw new TypeError("This chart sets the limits of its own axes")
  const legend = readLegend(input.legend)
  if (legend.interaction !== undefined) throw new TypeError("This chart's legend takes no interaction")
  if (input.seriesLabel !== undefined && typeof input.seriesLabel !== "string") throw new TypeError("Expected seriesLabel to be text")
  return { axes, legend: legend.shown, title: readTitle(input.title) }
}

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
  const { axes, legend, title } = readFurniture({ ...input, ...(sparkline && input.axes === undefined && { axes: false }),
    ...(sparkline && input.legend === undefined && { legend: false }) })
  if ((axes.brushes.x || axes.brushes.y) && (inline || !reading)) throw new TypeError("A chart in a line of text has no brush")
  const leftOut = [!axes.x && !axes.y && "axes", legend === false && "legend", (inline || !title.draw) && "title",
    inline && "table", !reading && "reading"].filter(Boolean) as ScatterFit["leftOut"]
  return { sparkline, inline, reading, leftOut, brushes: axes.brushes as ReadAxes["brushes"], labels: axes.labels, axes, legend, title }
}

/** The request the engine opens: the authored one without what only the view reads, with what a sparkline or an inline chart leaves out stated. */
export function initialRequest(authored: ScatterInput): ScatterRequest {
  const { animation: _presentation, mode: _mode, inline: _inline, ...native } = authored
  // A tooltip makes an inline chart readable, which the engine has no part in.
  const { sparkline, inline, title } = scatterSetting(authored, () => "")
  let input = {
    ...native,
    ...(sparkline && native.plot === undefined && { plot: { ...sparklinePlot } }),
    ...(sparkline && native.axes === undefined && { axes: false }),
    ...(sparkline && native.legend === undefined && { legend: false }),
    // An inline chart's title is its name, not words above it.
    ...(inline && { title: { ...(title.text !== undefined && { text: title.text }), draw: false } })
  } as (ScatterRequest | (Omit<ScatterRequest, "commands"> & { data?: InputRow[], commands?: never }))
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
