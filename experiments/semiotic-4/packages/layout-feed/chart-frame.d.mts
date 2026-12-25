import type { AnswerCallout, PlacedAnnotation, PlacedAnnotationScene } from "@semiotic-experiment/host-core/core/semantic.js"
import type { Intent, IntentReceipt } from "@semiotic-experiment/host-core/core/intent.js"
import type { ChartState, ObservedMark } from "@semiotic-experiment/host-core/core/observations.js"
import type { AxesRequest, LegendRequest } from "@semiotic-experiment/host-core/core/furniture-request.js"
import type { ResolvedTheme, StyleRule, Theme, ThemeDiagnostic } from "@semiotic-experiment/host-core/core/theme.js"

export type { ChartState, ObservedMark } from "@semiotic-experiment/host-core/core/observations.js"
export type { Theme, StyleRule, ThemeDiagnostic, ResolvedTheme } from "@semiotic-experiment/host-core/core/theme.js"
export type { Intent, IntentReceipt } from "@semiotic-experiment/host-core/core/intent.js"
export type { AxesRequest, AxisRequest, BrushRequest, LegendRequest, TitleRequest } from "@semiotic-experiment/host-core/core/furniture-request.js"

/**
 * What every chart mount reads besides its own data. Rust decides every tick,
 * label, margin and color; these members say what to ask it for.
 */
export interface ChartFrameRequest {
  /**
   * The chart's axes. They are drawn unless this is false, or the one axis
   * is. A chart with no axes of its own ignores `true` and `false` and
   * refuses an axis it does not have. `y2` is the right-hand axis of a chart
   * with two.
   */
  axes?: AxesRequest
  /** The chart's legend. It is drawn unless this is false. */
  legend?: boolean | LegendRequest
  /**
   * A theme object, or the name of a preset. A refused theme rejects the
   * mount with a `ThemeError` that carries `code`, `path` and `detail`.
   * Without a theme a chart keeps its built-in look.
   */
  theme?: Theme
  /** Rules that may test a reading's `id`, `category`, `value`, `x`, `y` and `index`. */
  styleRules?: readonly StyleRule[]
  /**
   * What the chart is for and which readings matter most. A malformed intent
   * rejects the mount with a `ThemeError` whose `error` is `invalidIntent`.
   */
  intent?: Intent
  /**
   * `"sparkline"` is a shorthand for the members a word-sized chart sets:
   * a 120 by 24 plot, no axes, no legend, and `inline`. A member the request
   * states itself wins. Any other mode is refused.
   */
  mode?: "sparkline"
  /**
   * The chart sits in a line of text. It is one image named by its title and
   * its one-line summary, with no summary line and no data table under it.
   * It answers no pointer or keyboard, and is no tab stop, unless the mount
   * is given a `tooltip` function. `semanticScene()`, `state()` and
   * `snapshot()` answer as they always do.
   */
  inline?: boolean
}

/** The radius and stroke of everything a Canvas view draws, fitted to its plot. */
export interface ChartSizes {
  /** A point that encodes nothing by its size. */
  point: number
  /** The largest mark whose size encodes a value. */
  mark: number
  /** The largest symbol on a map. */
  symbol: number
  /** A line. */
  stroke: number
  /** An edge of a network. */
  edge: number
  /** The ring around the cursor's mark. */
  cursor: number
  /** The outline a solver mark is drawn with under the cursor. */
  outline: number
  /** The ring around the selected mark. A theme's `selection.strokeWidth` is its value at the usual size. */
  selection: number
  /** The hole of a ring whose request states none, as a share of its outer radius. Always below 1. */
  innerRatio: number
}

/** How a chart was fitted to its plot. */
export interface ChartFit {
  /** The plot's width and height. */
  box: [number, number]
  /** Every radius and stroke the chart is drawn with. Each is above zero and at most a quarter of the plot's short side. */
  used: ChartSizes
  /** The sizes the plot was too small to give their floor, and `"ring"` when a ring is thinner than 2 pixels. */
  crowded: (keyof ChartSizes | "ring")[]
  /** What the request or its mode left out: `"axes"`, `"legend"`, `"summary"`, `"table"` and `"reading"`. */
  leftOut: ("axes" | "legend" | "summary" | "table" | "reading")[]
}

/** What a host is told about a reading before it words the tooltip itself. */
export interface ChartReading {
  /** The reading's source ID, as the data table and `state()` carry it. */
  id: string
  /** The reading's table cells, as text. */
  cells: string[]
  /** The table's column names. */
  columns: string[]
  /** The text the chart would show. */
  text: string
}

/** The layer a mount paints answers with. `readingAnnotations()` from the static host builds one. */
export type ChartAnswerLayer<Surface extends HTMLCanvasElement | SVGSVGElement = HTMLCanvasElement> = (doc: Document) => {
  readPlaced?(): PlacedAnnotation[]
  setAnswers?(notes: readonly AnswerCallout[]): void
  paint(surface: Surface, scene: {
    viewport: { width: number; height: number; plot: { x: number; y: number; width: number; height: number } }
    marks: { id: string; box: { left: number; top: number; width: number; height: number } }[]
  }): void
  dispose(): void
}

type WasmSource = string | URL | WebAssembly.Module | BufferSource

/** The mount options every chart shares. */
export interface ChartFrameOptions {
  /** The furniture module, when it is not fetched from this package's `dist/rect-view.wasm`. */
  viewSource?: WasmSource
  /** `false` shows no tooltip. A function words it; what it returns is shown as text. */
  tooltip?: false | ((reading: ChartReading) => string)
  /**
   * Word numeric ticks and corresponding readings. Matrix charts use y for
   * measurements and ordinal charts use value. A normalized scale formats
   * shares only. Semantic cells and raw totals keep their original units.
   */
  format?: { x?(value: number): string; y?(value: number): string; value?(value: number): string }
  /** Called with `state()` after the hovered, focused or selected mark, what is brushed or hidden, or the data, changed. */
  onChange?(state: ChartState): void
  /** The layer answers are painted with. Without one a chart answers in text only. */
  annotations?: ChartAnswerLayer
}

/** What `update()` takes: the look, and the settings a chart can change without being mounted again. */
export type ChartUpdate<Settings = {}> = { theme?: Theme; styleRules?: readonly StyleRule[] } & Partial<Settings>

/** The handle members every chart shares. `Settings` are the members its `update()` takes besides the look. */
export interface ChartFrameHandle<Data, Settings = {}> {
  contributorFrame?(): { sourceRevision: number; marks: readonly { id: string; members: readonly (string | number)[] }[] }
  /** Advances on restyling that can change geometry without changing the data. */
  readonly geometryRevision?: number
  /** What the reader is doing: the hovered, focused and selected marks, what is brushed and what the legend holds out. The record is frozen. */
  state(): ChartState
  /** Hear every later change of `state()`. Returns the function that stops it. */
  subscribe(listener: (state: ChartState) => void): () => void
  /** Select the mark with this source ID, or clear the selection with null. Returns whether that mark is drawn. */
  select(id: string | null): boolean
  highlightSurface(): import("@semiotic-experiment/host-core/core/keyed-table.js").HighlightSurface
  /**
   * Set what is brushed, or clear every brush with null. Each key is an axis
   * whose request asked for a brush; the two axes of a rectangle are given
   * together. An extent is fitted to its axis. Throws on a chart with no brush.
   */
  brush(extent: Readonly<Record<string, readonly [number, number]>> | null): void
  /**
   * Replace the data whole. The view, its table and the reader's place in it
   * are kept, and `state().generation` moves on.
   */
  reset(data: Data): unknown
  /**
   * Change settings in place: the theme and style rules, and whatever else
   * the chart names as changeable. Resolves with the theme's diagnostics once
   * the chart is redrawn. A member the chart cannot change in place is refused
   * by name, and a refused look rejects and leaves the one in force. Data
   * goes through `reset`, and what a reader chose through `select`, `brush`
   * and `hide`.
   */
  update(change: ChartUpdate<Settings>): Promise<ThemeDiagnostic[]>
  /** Present when the request stated an intent: what each aim chose or why it chose nothing. */
  readonly intent?: IntentReceipt
  /** How the chart was fitted to its plot: the sizes it is drawn with, the ones it had no room for, and what was left out. */
  readonly sizes: ChartFit
  /**
   * Paint up to two answer callouts beside the readings they name. Resolves
   * false when the mount was given no `annotations` layer, or when the chart
   * has moved on from `expectedRevision`, or from `expectedGeneration` when it
   * is given: replaced data can reach a revision number the old data also had.
   */
  setAnswerAnnotations(notes: readonly AnswerCallout[], expectedRevision: number, expectedGeneration?: number): Promise<boolean>
  /** The callouts now painted and where each was placed. */
  annotationScene(): PlacedAnnotationScene
}

/** The look a Canvas view paints with, as `openChartFrame` resolves it. */
export interface CanvasLook {
  readonly themed: boolean
  readonly forced: boolean
  readonly theme: ResolvedTheme | null
  ink(role: "series" | "text" | "muted" | "edge" | "neutral" | "grid" | "cursor" | "selection" | "rise" | "fall" | "caution" | "note" | "surface",
    fallback: string): string
  series(index: number, fallback: string): string
  heat(index: number, fallback: string): string
  style(index: number): { fill?: string; stroke?: string; dash?: number[]; fillOpacity?: number; strokeWidth?: number
    strokeOpacity?: number; opacity?: number; radius?: number; state?: string } | undefined
  font(fallback: string): string
  /** Every radius and stroke, fitted to the plot. */
  readonly sizes: ChartSizes
  readonly selection: { opacity: number; strokeWidth: number }
}

/** What a Canvas view draws in a plot of the usual size. */
export const usualSizes: Readonly<ChartSizes>
/** The short side from which a plot is drawn with `usualSizes`. */
export const sizesSettle: number
/** The plot a sparkline is drawn in unless its request says another. */
export const sparklinePlot: Readonly<{ width: number; height: number }>

export function splitFrameRequest<R extends object>(request: R):
  [Pick<R, Extract<keyof R, keyof ChartFrameRequest>>, Omit<R, keyof ChartFrameRequest>]
