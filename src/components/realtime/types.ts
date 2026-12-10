import type { CSSProperties, ReactNode } from "react"
import type { ScaleBand, ScaleLinear } from "d3-scale"
import type { CoercibleNumber } from "../stream/accessorUtils"
import type { Datum } from "../charts/shared/datumTypes"
import type { HatchFill } from "../charts/shared/hatchFill"
import type { AutoPlaceAnnotations } from "../recipes/annotationLayout"

/**
 * Direction of the streaming time axis. `left` and `right` are the supported
 * XY layouts. `up` and `down` remain accepted for 3.x source compatibility
 * and safely use the default rightward layout.
 */
export type ArrowOfTime = "up" | "down" | "left" | "right"
export type WindowMode = "sliding" | "growing"
export type ThresholdType = "greater" | "lesser"

export interface LineStyle {
  stroke?: string
  strokeWidth?: number
  strokeDasharray?: string
  opacity?: number
  cursor?: CSSProperties["cursor"]
}

/**
 * How an annotation's anchor is resolved across renders. Shared between
 * the streaming runtime (which implements the resolution) and the
 * `semiotic/ai` annotation lifecycle surface (which exposes the choice
 * to authors via `lifecycle.anchor`).
 *
 * - `"fixed"` (default): anchored to specific datum coordinates;
 *   disappears when out of view.
 * - `"latest"`: annotation re-pins to the most recent datum each frame.
 * - `"sticky"`: annotation stays at its last known pixel position
 *   after the target datum scrolls off; uses `stickyPositionCache`
 *   on `AnnotationContext`.
 * - `"semantic"`: re-resolves via `provenance.stableId` when new data
 *   arrives, falling back to the recorded coordinate if the anchor
 *   can no longer be located.
 */
export type AnnotationAnchor = "fixed" | "latest" | "sticky" | "semantic"

/**
 * @deprecated Use {@link AnnotationAnchor}. Kept as a back-compat alias
 * because earlier 3.x releases shipped this name from the streaming
 * surface; the `Mode` suffix added nothing semantically.
 */
export type AnnotationAnchorMode = AnnotationAnchor

export interface AnnotationContext {
  scales?: {
    x?: ScaleLinear<number, number>
    y?: ScaleLinear<number, number>
    time?: ScaleLinear<number, number>
    value?: ScaleLinear<number, number>
    /** The raw ordinal band scale (only in ordinal frames). Has .bandwidth(). */
    o?: ScaleBand<string>
  } | null
  /** @deprecated Use scales.x / scales.y instead */
  timeAxis?: "x" | "y"
  xAccessor?: string
  yAccessor?: string
  width?: number
  height?: number
  data?: Datum[]
  frameType?: "xy" | "ordinal" | "network"
  /** Ordinal projection direction (only in ordinal frames) */
  projection?: "vertical" | "horizontal"
  /** Point scene nodes for point-anchored annotations */
  pointNodes?: { pointId?: string; x: number; y: number; r: number }[]
  /** Curve interpolation type from the parent chart */
  curve?: string
  /** Cache of last known pixel positions for sticky annotations, keyed by annotation index */
  stickyPositionCache?: Map<number, { x: number; y: number }>
}

export interface CrosshairStyle {
  stroke?: string
  strokeWidth?: number
  strokeDasharray?: string
  /**
   * How the hover cursor is drawn (XY charts). `"canvas"` (default) paints
   * it on the interaction canvas. `"svg"` renders the line and series pips as
   * an SVG layer whose parts carry `data-semiotic-cursor-*` attributes and
   * take their place from a CSS transform, so CSS can style and animate
   * them. A function draws the layer's SVG content itself.
   */
  render?: "canvas" | "svg" | ((cursor: HoverCursorContext) => ReactNode)
}

/** One series dot on the SVG hover cursor. */
export interface HoverCursorPip {
  /** The series, or `"point"` for the single hovered mark. */
  key: string
  /** Plot-pixel position. */
  x: number
  y: number
  color: string
}

/** What a custom hover cursor renderer is given. Coordinates are plot pixels. */
export interface HoverCursorContext {
  hover: HoverData
  /** Where the cursor line sits. */
  x: number
  /** The hovered mark's y, when the hover is on a single mark. */
  y?: number
  pips: HoverCursorPip[]
  /** Plot size. */
  width: number
  height: number
  /** The hover's place in its run: `"first"` or `"continuing"`. */
  hoverRun?: "first" | "continuing"
}

export interface HoverAnnotationConfig {
  crosshair?: boolean | CrosshairStyle
  snapToPoint?: boolean
  /** Color of the hover indicator dot. Defaults to the hovered element's color (stroke for lines, fill for points). Set a CSS color string to override. */
  pointColor?: string
}

/**
 * Datum of a RealtimeHistogram / TemporalHistogram bar, as tooltips, hover
 * callbacks, and observations receive it. `getSourceRows(datum)` returns the
 * rows binned into it; for a stacked segment that is its category's rows.
 */
export interface HistogramBinDatum {
  binStart: number
  binEnd: number
  /** Sum of every category in the bin. */
  total: number
  /** Stacked segments: the hovered segment's category and value. */
  category?: string
  categoryValue?: number
  /**
   * Stacked segments: every non-zero category in the bin, bottom to top. The
   * same array is shared by all of the bin's segments; `getSourceRows` on an
   * entry returns that category's rows, and on the array the bin's rows.
   */
  categories?: ReadonlyArray<{ category: string; value: number }>
}

export interface HoverData {
  /** The raw datum from the user's data array (may be an object, array, or null for exit nodes) */
  data: Datum | null
  /** Pixel X coordinate of the hovered element */
  x: number
  /** Pixel Y coordinate of the hovered element */
  y: number
  /** @internal Explicit marker used to distinguish Semiotic hover wrappers from raw user data. */
  __semioticHoverData?: true
  /**
   * The hover's place in its run: `"first"` for the hover that started a run
   * of hovers, `"continuing"` for later targets and for a hover that resumes
   * shortly after the last one ended. Set by XY and ordinal frames, so a
   * consumer can animate a marker in once and leave the rest still.
   */
  hoverRun?: "first" | "continuing"

  // ── XY-specific ──────────────────────────────────────────────────────
  /** All series values at hovered X (multi-point tooltip mode) */
  allSeries?: Array<{ group: string; value: number; valuePx?: number; color: string; datum: Datum }>
  /** Pixel X of hover position (may differ from x for multi-point snap) */
  xPx?: number
  /** Raw X domain value at hover position */
  xValue?: unknown

  // ── Ordinal-specific ─────────────────────────────────────────────────
  /** Distribution statistics for boxplot/violin/ridgeline */
  stats?: { n: number; min: number; q1: number; median: number; q3: number; max: number; mean: number }
  /** Category label of hovered element */
  category?: string
  /** @internal Category accessor name for tooltip rendering */
  __oAccessor?: string
  /** @internal Value accessor name for tooltip rendering */
  __rAccessor?: string
  /** @internal Chart type hint for tooltip rendering */
  __chartType?: string

  // ── Network-specific ─────────────────────────────────────────────────
  /** Whether the hovered element is a node or edge */
  nodeOrEdge?: "node" | "edge"

  // ── Geo-specific ─────────────────────────────────────────────────────
  /** GeoJSON feature properties (flattened for convenience) */
  properties?: Datum
}

/**
 * One band of a value-banded bar fill. Bands are ordered by `upTo`; each
 * covers the values from the previous band's `upTo` (or the lowest value)
 * up to its own. A last band without `upTo` reaches every value above.
 */
export interface ValueBand {
  /** Upper value edge of the band. Omit on the last band to cover all higher values. */
  upTo?: number
  /** Solid color or `HatchFill` for the part of each bar inside the band. */
  fill: string | HatchFill
}

export interface BarStyle {
  fill?: string
  stroke?: string
  strokeWidth?: number
  opacity?: number
  /** Px between neighbouring bars. @default 1, or 0 when `widthRatio` is set */
  gap?: number
  /** Bar width as a share of its bin's width, 0–1. Unset, the bar fills the bin less `gap`. */
  widthRatio?: number
  /** Narrowest and widest a `widthRatio` bar may be, in px. A bar is never wider than its bin. */
  minWidth?: number
  maxWidth?: number
  /** Corner radius in px for the end of each bar (or stack) away from the baseline. */
  roundedTop?: number
  cursor?: CSSProperties["cursor"]
  /**
   * Split each unstacked bar's fill at these value edges. The bar stays one
   * mark with one datum, so hover, selection, and tooltips are unchanged.
   * Values the bands don't cover keep the bar's own fill. Ignored for
   * stacked (category) bins.
   */
  valueBands?: ValueBand[]
}

export interface WaterfallStyle {
  positiveColor?: string
  negativeColor?: string
  connectorStroke?: string
  connectorWidth?: number
  gap?: number
  stroke?: string
  strokeWidth?: number
  opacity?: number
  cursor?: CSSProperties["cursor"]
}

export interface SwarmStyle {
  radius?: number
  fill?: string
  opacity?: number
  stroke?: string
  strokeWidth?: number
  cursor?: CSSProperties["cursor"]
}

export interface RealtimeFrameProps {
  chartType?: "line" | "swarm" | "candlestick" | "waterfall" | "bar"
  arrowOfTime?: ArrowOfTime
  windowMode?: WindowMode
  windowSize?: number
  data?: Datum[]
  timeAccessor?: string | ((d: Datum) => CoercibleNumber)
  valueAccessor?: string | ((d: Datum) => number)
  timeExtent?: [number, number]
  valueExtent?: [number, number]
  extentPadding?: number
  size?: [number, number]
  margin?: { top?: number; right?: number; bottom?: number; left?: number }
  className?: string
  lineStyle?: LineStyle
  annotations?: Datum[]
  autoPlaceAnnotations?: AutoPlaceAnnotations
  svgAnnotationRules?: (annotation: Datum, index: number, context: AnnotationContext) => ReactNode
  hoverAnnotation?: boolean | HoverAnnotationConfig
  tooltipContent?: (d: HoverData) => ReactNode
  customHoverBehavior?: (d: HoverData | null) => void
  showAxes?: boolean
  background?: string
  categoryAccessor?: string | ((d: Datum) => string)
  binSize?: number
  barColors?: Record<string, string>
  barStyle?: BarStyle
  waterfallStyle?: WaterfallStyle
  swarmStyle?: SwarmStyle
  tickFormatTime?: (value: number) => string
  tickFormatValue?: (value: number) => string
}

/**
 * Imperative push/readback contract shared by streaming-capable HOCs.
 *
 * `TDatum` is the authored input row accepted by `push`/`pushMany`/`replace`.
 * `TReadDatum` defaults to the same type and exists for transforms whose
 * materialized readback is different (RealtimeLineChart's
 * aggregate mode). Omitting both parameters preserves the loose 3.x `Datum`
 * surface.
 */
export interface RealtimeFrameHandle<
  TDatum extends Datum = Datum,
  TReadDatum extends Datum = TDatum
> {
  push(point: TDatum): void
  pushMany(points: TDatum[]): void
  /** Remove data by ID. Requires an ID accessor (pointIdAccessor or dataIdAccessor). */
  remove(id: string | string[]): TReadDatum[]
  /** Update data by ID in place. Requires an ID accessor. Returns previous values. */
  update(id: string | string[], updater: (d: TReadDatum) => TReadDatum): TReadDatum[]
  /**
   * Ordinal-only bounded ingest: replace the buffer while preserving category
   * order and enter/move/exit transitions. XY/network/geo typically omit this.
   */
  replace?(data: TDatum[]): void
  clear(): void
  getData(): TReadDatum[]
  /** Returns the frame's resolved scales, or null if unavailable.
   *
   *  The concrete scales object differs by frame type — XY charts
   *  expose `{ x, y }`, ordinal charts expose `{ o, r, projection }`,
   *  network/geo don't have a meaningful scale concept and may not
   *  implement this method at all.
   *
   *  Typed as `unknown` so the shared handle stays compatible across
   *  chart families. HOCs that want a narrower return type should
   *  export a chart-specific handle (e.g. `LikertChartHandle`) that
   *  extends this interface and narrows `getScales()`. */
  getScales?(): unknown | null
  /** The most recent custom layout result (as returned by the chart's
   *  `layout(ctx)` function) — host readback so a page that needs the computed
   *  placement (stats, inspectors) doesn't re-run the layout function itself.
   *  Null before the first layout completes or when the chart has no custom
   *  layout. A failed retry can retain the prior result; use
   *  `getLayoutFailure()` to distinguish recovery. Typed as `unknown` at this shared boundary; the family frame
   *  handles narrow it to their `LayoutResult` shape. */
  getCustomLayout?(): unknown | null
  /** Latest structured custom-layout failure. Family frame handles narrow this
   * to `CustomLayoutFailureDiagnostic`; absent on frames without layouts. */
  getLayoutFailure?(): unknown | null
  /**
   * Replay the intro animation with the current data. XY, ordinal, and
   * network charts support it; it does nothing without `animate`.
   */
  replayIntro?(): void
}

export interface RealtimeScales {
  time: ScaleLinear<number, number>
  value: ScaleLinear<number, number>
}

export interface RealtimeLayout {
  width: number
  height: number
  timeAxis: "x" | "y"
}

export interface RealtimeAccessors {
  time: (d: Datum) => number
  value: (d: Datum) => number
  category?: (d: Datum) => string
}
