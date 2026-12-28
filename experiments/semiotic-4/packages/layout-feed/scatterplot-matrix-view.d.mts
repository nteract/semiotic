import type { SolverAnimation, TransitionHandle, TransitionOptionsForMount } from "./solver-mounts.mjs"
import type { SemanticScene } from "@semiotic-experiment/host-core/core/semantic.js"
import type { Intent, IntentReceipt } from "@semiotic-experiment/host-core/core/intent.js"
import type { AxisRequest } from "@semiotic-experiment/host-core/core/furniture-request.js"
import type { LinkBrush, LinkCheckpoint, LinkState } from "@semiotic-experiment/host-core/core/link-charts.js"
import type { LinkStyles } from "@semiotic-experiment/host-core/core/highlight-layer.js"
import type { ChartReading, LegendRequest, StyleRule, Theme, ThemeDiagnostic, TitleRequest } from "./chart-frame.mjs"
import type { mountPlot } from "./author-view.mjs"
import type { mountCountChart } from "./count-view.mjs"

type WasmSource = string | URL | WebAssembly.Module | BufferSource

/**
 * The most fields a matrix draws, which is that number squared in charts on
 * the page, the most rows, and the most points across its plots: its rows
 * times its pairs of fields.
 */
export const MAX_MATRIX_FIELDS: 6
export const MAX_MATRIX_ROWS: 4096
export const MAX_MATRIX_POINTS: 30000

export interface ScatterplotMatrixRow {
  /** Names the row in every panel. A number is read as its text. */
  id: string | number
  /** One number for each of the data's `series`, in their order. */
  values: number[]
  /** Colors the point and gives it a legend entry. Every row has one, or none does. */
  category?: string
}
export interface ScatterplotMatrixData { series: string[]; rows?: ScatterplotMatrixRow[] }
/** The ticks along one edge of the matrix: whether they are drawn, and how many a panel asks for. */
export type ScatterplotMatrixAxis = boolean | Pick<AxisRequest, "ticks" | "draw">

/**
 * A scatterplot matrix is a composition of linked charts: a plot for each
 * pair of fields and a histogram for each field. It takes what the charts
 * share among them, and the panels take the rest from it.
 */
export interface ScatterplotMatrixRequest {
  data: ScatterplotMatrixData
  /** The plots of all the panels together, without the ticks around them. 480 by 360 unless stated. */
  plot?: { width: number; height: number }
  title?: TitleRequest
  description?: string
  animation?: SolverAnimation
  /**
   * Lets a reader brush every panel, and says how the brushes combine.
   * "crossfilter" shows in each panel the rows inside every other panel's
   * brush, "intersect" the rows inside every brush and "union" the rows
   * inside any. Left out or false, the panels take no brush.
   */
  brush?: LinkBrush | false
  /**
   * The ticks along the bottom and the left of the matrix. A panel's axes are
   * named by its two fields and run to their limits, so an axis takes only
   * `ticks` and `draw`.
   */
  axes?: boolean | { x?: ScatterplotMatrixAxis; y?: ScatterplotMatrixAxis }
  /**
   * One legend for every panel, drawn when rows name a category.
   * `{ interaction: "highlight" }`, the default, brings a category forward in
   * every panel. `{ interaction: "filter" }` takes a category out of them.
   */
  legend?: boolean | LegendRequest
  theme?: Theme
  styleRules?: readonly StyleRule[]
  intent?: Intent
}

export interface ScatterplotMatrixOptions extends TransitionOptionsForMount {
  /** The counting engine behind the histograms, when it is not fetched from this package. */
  source?: WasmSource
  /** The drawing module, when it is not fetched from this package. */
  viewSource?: WasmSource
  /** The record index behind the link, when it is not fetched from this package. */
  indexSource?: WasmSource
  /** `false` shows no tooltip. A function words the one of every panel. */
  tooltip?: false | ((reading: ChartReading) => string)
  /** A function for each field that words its ticks, its tooltips and its column of the table. */
  format?: Record<string, ((value: number) => string) | undefined>
  /** Names the link, and the checkpoints saved from it. "scatterplot-matrix" unless stated. */
  scope?: string
  /** What a reader chose on an earlier matrix of the same data, from its `checkpoint()`. */
  resume?: LinkCheckpoint
  styles?: LinkStyles
  /** How rows the brushes leave out are washed out: the wash's color, and its strength from 0 to 1. */
  veil?: { fill?: string; opacity?: number }
  /** Called with `state()` after a highlight, a brush, what the legend hides, or the data, changed. */
  onChange?(state: ScatterplotMatrixState): void
  /** Hears what failed after the mount resolved, such as reading the panels again. Left out, it is thrown. */
  onError?(error: unknown): void
}

/** What a reader chose across the panels. `brushed` names each brushed panel as the JSON of its `[x, y]` fields. */
export interface ScatterplotMatrixState extends LinkState {
  /** The categories the legend holds out of the drawing. */
  hidden: readonly string[]
  /** Advances when the rows change, as `sourceRevision` does. No mark drawn before is kept. */
  generation: number
  sourceRevision: number
}

export interface ScatterplotMatrixPanel {
  x: string
  y: string
  chart: "plot" | "histogram"
  /** Where the panel's plot sits in the matrix's plot. */
  left: number
  top: number
  width: number
  height: number
  /** A plot's limits along each axis, which every panel of the same field shares. */
  extent?: { x: [number, number]; y: [number, number] }
  /** A histogram's bins. They span the limits of its field. */
  bins?: { start: number; step: number; bins: number }
}
export interface ScatterplotMatrixSnapshot {
  chart: "scatterplot-matrix"
  width: number
  height: number
  sourceRevision: number
  series: string[]
  rows: (ScatterplotMatrixRow & { id: string })[]
  hidden: string[]
  panels: ScatterplotMatrixPanel[]
}

type Plot = Awaited<ReturnType<typeof mountPlot<ScatterplotMatrixRow & { id: string }>>>
type Histogram = Awaited<ReturnType<typeof mountCountChart>>

export interface ScatterplotMatrixHandle extends TransitionHandle {
  /** The chart drawn for a pair of fields. With one field, or the same field twice, it is that field's histogram. */
  cell(x: string, y?: string): Plot | Histogram
  /** What the reader chose across the panels, and what the legend holds out. The record is frozen. */
  state(): ScatterplotMatrixState
  subscribe(listener: (state: ScatterplotMatrixState) => void): () => void
  /** Let go of every brush, pin and legend highlight. */
  clear(): void
  /** What the reader chose, to hand back as `options.resume` on a matrix of the same data. */
  checkpoint(): LinkCheckpoint
  /** Draw these rows of the same fields in place of the ones drawn. An empty list leaves them. */
  push(input: ScatterplotMatrixRow | ScatterplotMatrixRow[]): Promise<ScatterplotMatrixSnapshot>
  /** Replace the fields and the rows. The brushes are kept when the fields are. */
  reset(data: ScatterplotMatrixData): Promise<ScatterplotMatrixSnapshot>
  /** Change the theme or the style rules of every panel. A refused look leaves the one in force. */
  update(change: { theme?: Theme; styleRules?: readonly StyleRule[] }): Promise<ThemeDiagnostic[]>
  snapshot(): ScatterplotMatrixSnapshot
  /** One reading for each row in each plot, named by the JSON of `[x, y, id]`. */
  semanticScene(offset?: number, limit?: number): SemanticScene<string>
  contributorFrame(): { sourceRevision: number; marks: { id: string; members: string[] }[] }
  /** What the matrix did with the request's intent. Undefined without one. */
  readonly intent: IntentReceipt | undefined
  /**
   * With a legend that filters: hide exactly these categories, or none. Hiding
   * every category is refused. Returns the names now hidden, which
   * `state().hidden` also reports.
   */
  hide?(names: readonly string[] | ReadonlySet<string> | null): string[]
  dispose(): void
}

export function mountScatterplotMatrix(container: HTMLElement, request: ScatterplotMatrixRequest, options?: ScatterplotMatrixOptions): Promise<ScatterplotMatrixHandle>
