import type { AnimationSpec, AnimationSource, AnimationController } from "./animation.js"
import type { ChartAnnotation } from "./annotation-spec.js"
import type { LineCurve, LinePoint } from "./svg-marks.js"
export type { LineCurve } from "./svg-marks.js"

export type * from "./core/semantic.js"
export type * from "./core/theme.js"
export type * from "./core/intent.js"
import type { ResolvedTheme, StyleRule, Theme } from "./core/theme.js"
import type { Intent, IntentReceipt } from "./core/intent.js"
import type { ChartState } from "./core/observations.js"

export type { ChartState, ObservedMark } from "./core/observations.js"
import type { AnswerCallout, BarContributionTrace, PlacedAnnotationScene, SemanticScene } from "./core/semantic.js"

export interface StaticLabels {
  title: string
  xLabel: string
  yLabel: string
  seriesLabel: string
}

interface Size { width: number; height: number }
interface LineRow { id: string; series?: string; x: number | null; y: number | null; lowerBounds?: number | null; upperBounds?: number | null
  window?: { start: number; end: number; count: number; partial: boolean; sampleRange?: { minimum: number; maximum: number } } }
interface BarRow { id: string; category: string; value: number | null; barTrace?: BarContributionTrace }

interface StaticOptions {
  version: 3
  capacity?: number
  /** The plot's width and height. Required unless `mode` is `"sparkline"`. */
  plot?: Size
  /**
   * `"sparkline"` is a shorthand for a chart the size of a word. Unless the
   * request states them itself, the plot is 120 × 24, neither axis nor the
   * legend is drawn, and the chart is `inline`. Another mode is refused.
   */
  mode?: "sparkline"
  /**
   * The chart sits in a line of text. It is one image named by its title and
   * its one-line summary; the title is not drawn, and there is no data table.
   * It answers no pointer or keyboard, and is no tab stop, unless the mount
   * is given a `tooltip` function. A mounted chart keeps this setting.
   */
  inline?: boolean
  /** `false` draws neither axis, and `{ x, y }` chooses each. Both are drawn unless the request says not. */
  axes?: boolean | { x?: boolean; y?: boolean }
  /** `false` draws no legend. */
  legend?: boolean
  /** `false` draws no title above the plot; the title still names the chart. An `inline` chart's is not drawn. */
  drawTitle?: boolean
  yExtent?: [number, number]
  labels?: Partial<StaticLabels>
  /** A preset name, a version 1 theme, or a Semiotic 3 theme object. */
  theme?: Theme
  /** Per-record style, evaluated by the engine against each row. */
  styleRules?: StyleRule[]
  /** What the chart is for and which readings matter most. A line or a bar
   * chart has no setting an aim chooses; the engine validates the intent and
   * reports how each aim stands as `scene.intent`. */
  intent?: Intent
}

type BarSort = "value-asc" | "value-desc" | "magnitude-asc" | "magnitude-desc"

/** A single-line label with a fixed CSS pixel offset from its plotted subject. */
export interface FixedLabel {
  type: "label"
  id: string
  label: string
  placement: "fixed"
  noWrap: true
  dx?: number
  dy?: number
}
type ById = { pointId: string; x?: never; y?: never; category?: never; value?: never }
export type StaticLineLabel = FixedLabel & (ById | { x: number; y: number; pointId?: never })
export type StaticBarLabel = FixedLabel & (ById | { category: string; value: number; pointId?: never })

/** Display a three-letter uppercase currency code and pad short amounts. */
export interface CurrencyUnit {
  currency: string
  /** 0–6, default 2. Extra decimal places are preserved. */
  minimumFractionDigits?: number
}

export type TimeUnit = { time: "utc" } | {
  time: "local"
  start: number
  end: number
  offsetMinutes: number
  transitions: [epoch: number, offsetMinutes: number][]
}

type BaseRequest = StaticOptions & (
  | (LineIngestionOptions & {
      chart: "line"
      /** Epoch milliseconds on x, amounts on y. Raw semantic cells remain numbers. */
      units?: { x: TimeUnit; y?: CurrencyUnit } | { x?: TimeUnit; y: CurrencyUnit }
      /** Stable x order within each uninterrupted run, after retention. */
      sort?: "x"
      /** Change y at the midpoint, first x or second x. Direction cues require linear lines. */
      curve?: LineCurve
      directLabel?: boolean | { position?: "start" | "end", fontSize?: number }
      fillArea?: boolean | string[]
      areaOpacity?: number
      /** Ordered palette and legend keys. Each observation must name one key. */
      series?: string[]
      /** Expand the observed horizontal domain without dropping observations. */
      xExtent?: [number, number]
      /** Mark the latest step once if there is room. Independent of playback. */
      direction?: boolean
      forecastSteps?: number
      rows: Array<{ id: string; series?: string; x?: number | null; y?: number | null; lowerBounds?: number | null; upperBounds?: number | null }>
    })
  | ({
      chart: "bar"
      /** Follows the amount in either orientation. */
      units?: { value: CurrencyUnit }
      direction?: never
      /** Stable display order. Absent values always come last. */
      sort?: BarSort
      /** Supplying barTrace publishes source IDs and values in scene, semantic and SVG output. */
      rows: Array<{ id: string; category: string; value?: number | null; barTrace?: BarContributionTrace }>
    } & (
      | { orientation?: "vertical"; xExtent?: never }
      | { orientation: "horizontal"; xExtent?: [number, number]; yExtent?: never }
    ))
)

export type StaticRequest = BaseRequest & (
  | { chart: "line"; annotations?: readonly StaticLineLabel[] }
  | { chart: "bar"; annotations?: readonly StaticBarLabel[] }
)

/** Stateless connected paths require complete numeric pairs already in display order. */
export type StaticEvidenceRequest = StaticRequest | (Omit<StaticOptions, "mode" | "inline" | "plot"> & {
  chart: "connected-scatterplot"
  plot: Size
  xExtent?: [number, number]
  direction?: boolean
  rows: Array<{ id: string; x: number; y: number }>
})

export interface LineIngestionOptions<Duration = number> {
  eventTime?: { lateness: Duration; latePolicy?: "drop" | "keep" }
  aggregate?: { size: Duration; stat?: "mean" | "sum" | "min" | "max" | "count"; retain?: number } & (
    { window?: "tumbling"; hop?: never } | { window: "hopping"; hop?: Duration }
  )
}

export type StaticRow = StaticRequest["rows"][number]
type DataInput<T> = T extends { rows: infer R } ? Omit<T, "rows"> & { data?: R; rows?: never } : never
export type ChartRequest = (BaseRequest | DataInput<BaseRequest>) & {
  /** Fit the inner plot to available width after measuring the axes. The authored width is the maximum. */
  fitWidth?: boolean
  animation?: AnimationSpec
  annotations?: readonly ChartAnnotation[]
}

/** Semantic evidence for the committed line or bar data, including the layers
 * on which each frame applies. IDs use the v4 frame vocabulary. */
export interface SemanticFrameReport {
  version: 1
  origin: "static"
  layers: Array<{ id: string; facts: string[] }>
  matches: Array<{ frame: string; layers: string[] }>
}

export interface MountedChart {
  /** Advances on restyling that can change geometry without changing the data. */
  readonly geometryRevision?: number
  readonly animation?: AnimationController
  setAnimation(spec?: AnimationSpec, source?: AnimationSource): void
  (): void
  readonly ready: Promise<void>
  /** Focus a displayed source mark and read its tooltip. Returns false if it is unavailable. */
  focusMark(id: string): boolean
  /** What the reader is doing: the hovered, focused and selected marks. The record is frozen. */
  state(): ChartState
  /** Hear every later change of `state()`. Returns the function that stops it. */
  subscribe(listener: (state: ChartState) => void): () => void
  /** Select the mark with this source ID, or clear the selection with null.
   * Returns whether that mark is drawn; false until the chart is ready. */
  select(id: string | null): boolean
  highlightSurface(): import("./core/keyed-table.js").HighlightSurface
  /** Available for individual line observations with authored IDs and for bars with published traces. */
  contributorFrame?(): Omit<import("./core/continuity.js").ContributorFrame, "generation">
  push(rows: StaticRow | StaticRow[]): Promise<StaticFrame>
  /** Replace the theme and style rules, keeping the chart's rows. Either
   * argument left out returns to the built-in default. Rejects with a
   * `ThemeError` naming the refused field, and leaves the chart unchanged. */
  setTheme(theme?: Theme, styleRules?: StyleRule[]): Promise<StaticFrame>
  /** Show another request of the same chart type in place: the plot, table,
   * focus and tooltip are kept, as across a push. A request equal to the last
   * one asked for does nothing. A refused request rejects and leaves the
   * chart as it was. */
  setRequest(request: ChartRequest): Promise<void>
  semanticScene(offset?: number, limit?: number): Promise<SemanticScene<string>>
  /**
   * Paint up to two answer callouts. Resolves false when the chart has moved
   * on from `expectedRevision`, or from `expectedGeneration` when it is given:
   * a new request restarts the revision count under the next generation.
   */
  setAnswerAnnotations(notes: readonly AnswerCallout[], expectedRevision: number, expectedGeneration?: number): Promise<boolean>
  annotationScene(): Promise<PlacedAnnotationScene>
  semanticFrames(): Promise<SemanticFrameReport>
  /** The sizes the marks are drawn at in the plot shown, and what the request or its mode left out. Empty until the chart is ready. */
  readonly sizes: ChartFit
  dispose(): void
}

/** What a line or a bar chart draws its marks at, fitted to its plot. */
export interface ChartFit {
  /** The plot's width and height. */
  box: [number, number]
  /** The radius of a point and the width of a line no rule sizes. Each is above zero and at most a quarter of the plot's short side. */
  used: { point: number; stroke: number }
  /** The sizes the plot was too small to give their floor. */
  crowded: ("point" | "stroke")[]
  /** What the request or its mode left out: `"axes"`, `"legend"`, `"title"`, `"table"` and `"reading"`. */
  leftOut: ("axes" | "legend" | "title" | "table" | "reading")[]
}

interface Tick { label: string; pixel: number }

export interface StaticScene {
  /** Intrinsic plot-local anchors and label boxes of the exported frame. */
  annotations?: Array<{ id: string; label: string; pointId?: string; x: number; y: number; left: number; top: number; width: number }>
  ingestion?: { latestEventTime: number | null; releasedThrough: number | null; held: number; lateCount: number }
  version: 3
  chart: "line" | "bar"
  orientation?: "vertical" | "horizontal"
  sort?: "x" | BarSort
  curve?: LineCurve
  /** The same order explanation used in the SVG description and table caption. */
  sortDescription?: string
  series?: string[]
  /** Last retained row before display sorting, present on nonempty sorted charts. */
  lastRetainedId?: string
  plot: Size
  viewport: Size
  plotRect: Size & { x: number; y: number }
  labels: StaticLabels
  xDomain: [number, number] | null
  yDomain: [number, number] | null
  categories: string[]
  baseline: number | null
  ticks: { x: Tick[]; y: Tick[] }
  segments: LinePoint[][]
  areaSegments?: number[]
  directLabels?: { pointId: string, series: number | null, label: string, x: number, y: number, textX: number, textY: number, fontSize: number }[]
  bars: Array<Size & { id: string; category: string; value: number; x: number; y: number }>
  rows: Array<LineRow | BarRow>
  /** Aligned with rows. Null keeps the raw field or its missing-value text. */
  displayCells?: Array<[string | null, string | null]>
  omissions: Array<{ id: string; fields: string[] }>
  navigation: string[]
  /** Present when style rules are in force: `[segment, first, last]` for
   * each drawn line path, in document order. */
  lineRuns?: Array<[segment: number, first: number, last: number]>
  /** Plot-space clearance for a nonzero last step. Placement also checks the displayed size and annotations. */
  direction?: {
    from: string
    to: string
    description: string
    stroke: number
    tangent: [number, number]
    sites: { x: number; y: number; clearance: number }[]
  }
  /** Pending or projected drawable records, keyed by source ID. */
  dataStates?: Record<string, "pending" | "projected">
  /** The resolved theme, present when the request named a theme or rules. */
  theme?: ResolvedTheme
  /** What the chart did with the request's intent. Absent without one. */
  intent?: IntentReceipt
  /** The point radius and line width the marks are drawn at, reported when
   * the plot was too small for the theme's own or the request left part of
   * the chart's surroundings out. */
  sizes?: { pointRadius: number; lineWidth: number; crowded: ("point" | "stroke")[] }
}

export interface StaticFrame { scene: StaticScene; svg: string }
export type StaticWasmSource = string | URL | WebAssembly.Module
export interface StaticChartInputs {
  renderer?: "canvas" | "svg"
  request: ChartRequest
  fallback?: StaticFrame
  source?: StaticWasmSource
  animation?: AnimationSpec
  animationSource?: AnimationSource
  onChartChange?: (chart: MountedChart | null) => void
  /** The chart could not be mounted, or refused a changed request. */
  onChartError?: (error: unknown) => void
  /** `false` shows no tooltip. A function words it; what it returns is shown as text. */
  tooltip?: false | ((reading: { id: string; cells: string[]; columns: string[]; text: string }) => string)
  /** Hears the chart's `state()` after the hovered, focused or selected mark, or the data, changed. */
  onChartState?: (state: ChartState) => void
}
