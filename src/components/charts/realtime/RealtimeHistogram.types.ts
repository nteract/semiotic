import type { CoercibleNumber } from "../../stream/accessorUtils"
import type { CSSProperties, ReactNode } from "react"
import type { ValueBand } from "../../realtime/types"
import type {
  AnnotationContext,
  ArrowOfTime,
  DecayConfig,
  HoverAnnotationConfig,
  HoverData,
  PulseConfig,
  StalenessConfig,
  StreamXYFrameProps,
  TransitionConfig,
  WindowMode
} from "../../stream/types"
import type { AnimateProp } from "../../stream/pipelineTransitionUtils"
import type { XYBrushEndMeta, XYBrushExtent, XYBrushExtentInput } from "../../stream/xyBrushTypes"
import type { BinSizeSpec, XZone } from "../../stream/xZoneTypes"
import type { XYFrameAxisConfig } from "../../stream/xyFrameAxisTypes"
import type { OnObservationCallback } from "../../store/ObservationStore"
import type { AutoPlaceAnnotations } from "../../recipes/annotationLayout"
import type { MobileVisualizationContract } from "../shared/auditMobileVisualization"
import type { ResponsiveRule } from "../shared/responsiveRules"
import type { LegendInteractionMode, LegendPosition } from "../shared/hooks"
import type {
  ChartAccessor,
  ChartMode,
  LinkedHoverProp,
  MobileInteractionProp,
  SelectionConfig
} from "../shared/types"
import type { Datum } from "../shared/datumTypes"
import type { StyleRule } from "../shared/styleRules"
import type { LegendValue } from "../../types/legendTypes"
import type { PartialMargin } from "../../types/marginType"
import type {
  RealtimeAccessibilityProps,
  RealtimeData,
  RealtimePointIdAccessor,
  RealtimeTooltipProp
} from "./realtimeChartTypes"

export type RealtimeHistogramDirection = "up" | "down"

/**
 * How wide a bar is drawn inside its bin: a share of the bin's width (0–1),
 * or that share with pixel limits. A bar is never wider than its bin.
 */
export type HistogramBarWidth = number | { ratio?: number; min?: number; max?: number }

/**
 * Frame props the histogram sets from its own props. `frameProps` cannot
 * replace them; use the named prop instead.
 */
export type HistogramOwnedFrameProps =
  | "chartType"
  | "runtimeMode"
  | "data"
  | "size"
  | "timeAccessor"
  | "valueAccessor"
  | "categoryAccessor"
  | "binSize"
  | "binBoundaries"
  | "binAlign"
  | "binAggregation"
  | "minBarWidth"
  | "xZones"
  | "windowMode"
  | "windowSize"

export interface RealtimeHistogramProps<
  TDatum extends Datum = Datum
> extends RealtimeAccessibilityProps {
  /** Fit the container width. */
  responsiveWidth?: boolean
  /** Fit a container with a definite height. */
  responsiveHeight?: boolean
  /** Display mode: "primary" (full chrome), "context" (compact), "sparkline" (inline) */
  mode?: ChartMode
  /** Semantic responsive transformations applied before chart-mode defaults. */
  responsiveRules?: ResponsiveRule[]
  /** Phone/mobile contract consumed by audits, recipes, adapters, and agents. */
  mobileSemantics?: MobileVisualizationContract
  /** Touch-first interaction policy for phone-sized chart slots. */
  mobileInteraction?: MobileInteractionProp
  /**
   * Time interval for binning. An array is a ladder: the chart uses the
   * smallest interval whose bins are at least `minBarWidth` px wide, so bars
   * stay readable as the time extent or the chart width changes. Required
   * unless `binBoundaries` is set.
   */
  binSize?: BinSizeSpec
  /**
   * Bin edges, for bins that aren't all one size: calendar months, d3's nice
   * ticks, or bins made elsewhere (pass their edges and one row per bin). Each
   * bin runs from one boundary to the next and includes its start; the last
   * also includes its end. Rows outside the first and last boundary are left
   * out, and the time axis spans them unless `timeExtent` is set. Replaces
   * `binSize`, the zones' own sizes, and `binAlign`; a `snap: "bin"` brush
   * snaps to these edges. With `xZones`, a bin reports the zone containing its start.
   */
  binBoundaries?: readonly number[]
  /** With a ladder `binSize`: the narrowest a bin may be drawn, in px. @default 20 */
  minBarWidth?: number
  /** Zero-anchored bin alignment. Centered bins span timestamp ± binSize/2. @default "start" */
  binAlign?: "start" | "center"
  /** Chart dimensions as [width, height] */
  size?: [number, number]
  /** Chart width (alternative to size) */
  width?: number
  /** Chart height (alternative to size) */
  height?: number
  /** Maximum canvas backing-store DPR; large canvases also use the shared backing-store budget. */
  maxDevicePixelRatio?: number
  /** Chart margins */
  margin?: PartialMargin
  /** CSS class name */
  className?: string
  onObservation?: OnObservationCallback
  chartId?: string
  /** Direction time flows */
  arrowOfTime?: ArrowOfTime
  /** Data retention strategy */
  windowMode?: WindowMode
  /** Alias for `windowSize` — ring-buffer capacity, not the aggregation window. */
  capacity?: number
  /** Alias for `windowMode`. */
  capacityMode?: WindowMode
  /** Ring buffer capacity */
  windowSize?: number
  /** Maximum live rows retained in growing mode. Defaults to 100,000. */
  maxCapacity?: number
  /** Controlled data array */
  data?: RealtimeData<TDatum>
  /** Time accessor returning a number, Date, or numeric/date string. */
  timeAccessor?: ChartAccessor<TDatum, CoercibleNumber>
  /** Value accessor */
  valueAccessor?: ChartAccessor<TDatum, number>
  /**
   * What each bin totals. `"sum"` adds `valueAccessor` per bin. `"count"`
   * counts events instead — every row with a valid time counts once and
   * `valueAccessor` is ignored — so streams without a numeric field (click
   * or log events) still bin. `"mean"` averages `valueAccessor` over the
   * bin's rows, for a rate or gauge sampled several times per bin; stacked
   * segments are each category's mean.
   * @default "sum"
   */
  aggregation?: "sum" | "count" | "mean"
  /** Fixed time domain */
  timeExtent?: [number, number]
  /** Fixed value domain */
  valueExtent?: [number | undefined, number | undefined] | [number]
  /** Round open value-domain ends after padding and final plot layout. */
  axisExtent?: import("../shared/axisExtent").AxisExtentMode
  /**
   * Direction bars grow from the baseline.
   * "up" uses the normal y-domain. "down" flips the resolved value
   * domain so bars grow downward from the top, useful for mirrored
   * histogram layouts. Explicit valueExtent is reversed.
   * @default "up"
   */
  direction?: RealtimeHistogramDirection
  /** Extent padding factor */
  extentPadding?: number
  /**
   * Category accessor for stacked bars.
   * When provided, bars are stacked by category within each bin.
   */
  categoryAccessor?: ChartAccessor<TDatum, string>
  /**
   * Category-to-color map for stacked bars.
   * Keys also determine stack order (listed keys first, then alphabetical).
   */
  colors?: Record<string, string>
  /** Bar fill color, or fallback for categories missing from `colors`. */
  fill?: string
  /** Bar stroke color */
  stroke?: string
  /** Bar stroke width */
  strokeWidth?: number
  /** Uniform bar opacity (0–1). Pairs with `color` / `stroke` / `strokeWidth` for the designer-facing primitive vocabulary. */
  opacity?: number
  /** Presentation-only CSS cursor for retained marks; does not add click, keyboard, or observation behavior. */
  cursor?: CSSProperties["cursor"]
  /**
   * Ordered styling for displayed bins. Rule `value` is `categoryValue` for a
   * stacked segment or `total` for an unstacked bin; `x` is the bin center.
   */
  styleRules?: StyleRule[]
  /**
   * Split each bar's fill at value edges, e.g. solid up to 5, hatched up to
   * 10, a warning hatch above: `[{ upTo: 5, fill: "#4e79a7" }, { upTo: 10,
   * fill: hatch }, { fill: warningHatch }]`. Each bar stays one mark with its
   * bin datum, so hover, selection, `hoverHighlight`, and tooltips are
   * unchanged. Values no band covers keep the bar's own fill. Applies to
   * unstacked bins; stacked (`categoryAccessor`) bins ignore it.
   */
  valueBands?: ValueBand[]
  /** Gap between bars in pixels. @default 1, or 0 when `barWidth` is set */
  gap?: number
  /**
   * Bar width inside its bin: a share of the bin (`0.62`), or
   * `{ ratio, min, max }` to also limit it in px. Unset, bars fill their bins.
   */
  barWidth?: HistogramBarWidth
  /** Corner radius in px for the end of each bar (or stack) away from the baseline. */
  roundedTop?: number
  /**
   * Split the time axis into consecutive zones that share the plot width by
   * weight, not by span: `[{ to: now - hour, label: "Past" }, { to: now,
   * label: "Live" }, { label: "Forecast", focus: true }]`. Each zone can bin
   * at its own `binSize`, and each bin's datum reports its `zone`, so
   * `styleRules` can match it. The laid-out zones are on `getScales().xZones`.
   */
  xZones?: readonly XZone[]
  /** Show axis baselines, ticks, and labels */
  showAxes?: boolean
  /** Show grid lines. Set grid: false on the bottom axis for horizontal lines only. */
  showGrid?: boolean
  /** Show the temporal axis; hidden axes reserve no default margin. */
  showTimeAxis?: boolean
  /** Show the value axis; hidden axes reserve no default margin. */
  showValueAxis?: boolean
  /**
   * Shared XY axis configuration. Its entries override the visibility
   * conveniences; an orientation it leaves out still follows `showTimeAxis` /
   * `showValueAxis`.
   */
  axes?: XYFrameAxisConfig[]
  /** Background fill color */
  background?: string
  /** Enable hover interaction */
  enableHover?: boolean | HoverAnnotationConfig
  /** Dim other time bins on hover, keeping every segment of the hovered column highlighted. */
  hoverHighlight?: boolean
  /** Custom tooltip renderer */
  tooltipContent?: (d: HoverData) => ReactNode
  /** Callback on hover */
  onHover?: (d: HoverData | null) => void
  /** Annotation objects */
  annotations?: Datum[]
  /** Opt into automatic placement for note-like annotations without manual offsets. */
  autoPlaceAnnotations?: AutoPlaceAnnotations
  /** SVG annotation render function */
  svgAnnotationRules?: (
    annotation: Datum,
    index: number,
    context: AnnotationContext
  ) => ReactNode
  /** Custom formatter for time axis ticks */
  tickFormatTime?: (value: number) => string
  /** Custom formatter for value axis ticks */
  tickFormatValue?: (value: number) => string
  /** Declarative tooltip config or the legacy full-HoverData callback. */
  tooltip?: RealtimeTooltipProp
  /** Enable linked hover selection events for cross-chart highlighting */
  linkedHover?: LinkedHoverProp
  /** Consume a named selection — dims unselected elements */
  selection?: SelectionConfig
  /** Configurable opacity decay for older data */
  decay?: DecayConfig
  /** Flash effect on newly inserted data */
  pulse?: PulseConfig
  /** Frame-level data liveness indicator */
  staleness?: StalenessConfig
  /** Smooth position interpolation on data change */
  transition?: TransitionConfig
  /**
   * Declarative animation: `true` for defaults, or `{ duration, easing,
   * intro }`. The intro grows bars from the baseline; `intro: { stagger: 0.3 }`
   * starts them one after another along the time axis.
   */
  animate?: AnimateProp
  /** Show a loading skeleton placeholder */
  loading?: boolean
  /** Custom content rendered in place of the default skeleton while `loading` is true. */
  loadingContent?: React.ReactNode | false
  /** Custom content to render when data is empty. Set to `false` to disable empty state. */
  emptyContent?: ReactNode | false
  /** Brush configuration. `true` defaults to `{ dimension: "x", snap: "bin" }`. */
  brush?:
    | boolean
    | "x"
    | {
        dimension?: "x" | "y" | "xy"
        /**
         * "bin" keeps the time range on bin edges: a drag snaps out to whole bins, and an arrow
         * key moves an end to the edge nearest its usual 5% step, at least one bin.
         */
        snap?: "continuous" | "bin"
        /** Actual bin boundary values for data-driven snapping (auto-populated from histogram bins when omitted) */
        binBoundaries?: number[]
        /** When true, snap during drag (not just on release). Default false. */
        snapDuring?: boolean
      }
  /** Callback when brush selection changes. Called with data-space extent, or null when cleared. */
  onBrush?: (
    extent: { x: [number, number]; y: [number, number] } | null
  ) => void
  /** Controlled brush selection in the shape `onBrush` reports; `null` clears it. Unset: uncontrolled. */
  brushExtent?: XYBrushExtentInput | null
  /** Called once per brush release, keyboard step or reset that changed the selection. */
  onBrushEnd?: (extent: XYBrushExtent | null, meta: XYBrushEndMeta) => void
  /** Linked brush for cross-chart coordination via LinkedCharts */
  linkedBrush?: string | { name: string; xField?: string; yField?: string }
  /** Visual emphasis level for dashboard hierarchy. "primary" spans two columns in ChartGrid. */
  emphasis?: "primary" | "secondary"
  /** Show a legend */
  showLegend?: boolean
  /** Additional legend content. Categorical groups follow the inferred category legend. */
  legend?: LegendValue
  /** Legend position */
  legendPosition?: LegendPosition
  /** Legend interaction mode */
  legendInteraction?: LegendInteractionMode
  /** ID accessor for remove()/update() on the push API */
  pointIdAccessor?: RealtimePointIdAccessor<TDatum>
  /**
   * Any other StreamXYFrame prop, for control the chart does not expose
   * (`foregroundGraphics`, `xScaleType`, …). Props the histogram sets from its
   * own props are left out.
   */
  frameProps?: Partial<Omit<StreamXYFrameProps, HistogramOwnedFrameProps>>
}

export interface TemporalHistogramProps<
  TDatum extends Datum = Datum
> extends Omit<
  RealtimeHistogramProps<TDatum>,
  "data" | "windowMode" | "windowSize"
> {
  /** Static data array for a bounded temporal histogram. */
  data: TDatum[]
}

/** @deprecated Use `RealtimeHistogramProps` instead. Same component, just the
 *  pre-rename type alias. */
export type RealtimeTemporalHistogramProps<TDatum extends Datum = Datum> =
  RealtimeHistogramProps<TDatum>
