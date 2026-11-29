import type { CoercibleNumber } from "../../stream/accessorUtils"
import * as React from "react"
import { useRef, forwardRef, useCallback, useMemo } from "react"
import StreamXYFrame from "../../stream/StreamXYFrame"
import { ensureXYPlugin } from "../../stream/xyPlugins/registry"
import { waterfallXYPlugin } from "../../stream/xyPlugins/waterfallPlugin"
import type {
  ArrowOfTime,
  WindowMode,
  WaterfallStyle,
  HoverAnnotationConfig,
  HoverData,
  AnnotationContext,
  StreamXYFrameHandle,
  DecayConfig,
  PulseConfig,
  StalenessConfig,
  TransitionConfig
} from "../../stream/types"
import type { AnimateProp } from "../../stream/pipelineTransitionUtils"
import type { RealtimeFrameHandle } from "../../realtime/types"
import type { CSSProperties, ReactNode } from "react"
import {
  useChartLegendAndMargin,
  useChartSelection,
  getCrosshairProps,
  useLegendInteraction
} from "../shared/hooks"
import type { LegendInteractionMode, LegendPosition } from "../shared/hooks"
import type {
  ChartMode,
  ChartAccessor,
  LinkedHoverProp,
  SelectionConfig,
  MobileInteractionProp
} from "../shared/types"
import type { OnObservationCallback } from "../../store/ObservationStore"
import { buildWaterfallTooltip } from "./defaultRealtimeTooltip"
import {
  renderLoadingState,
  renderEmptyState
} from "../shared/withChartWrapper"
import { resolveRealtimeWindowSize } from "./resolveWindowSize"
import type { Datum } from "../shared/datumTypes"
import type { AutoPlaceAnnotations } from "../../recipes/annotationLayout"
import type { MobileVisualizationContract } from "../shared/auditMobileVisualization"
import type { ResponsiveRule } from "../shared/responsiveRules"
import { buildCustomBehaviorProps } from "../shared/streamPropsHelpers"
import { resolveTooltipContent } from "../../Tooltip/Tooltip"
import type {
  RealtimeAccessibilityProps,
  RealtimeData,
  RealtimePointIdAccessor,
  RealtimeTooltipProp
} from "./realtimeChartTypes"
import type { LegendValue } from "../../types/legendTypes"
import type { PartialMargin } from "../../types/marginType"
import {
  buildRealtimeFrameChromeProps,
  useRealtimeChartMode,
  useRealtimeFrameHandle,
  useRealtimeSelectionStyle,
  resolveRealtimeHover
} from "./realtimeChartRuntime"
import {
  composeStyleRules,
  makeXYRuleContext,
  type StyleRule,
} from "../shared/styleRules"
import { withChartErrorBoundary } from "../shared/withChartErrorBoundary"

// Registered at render (not import) so unused charts stay tree-shakeable.
function ensureRealtimeWaterfallChartRegistrations(): void {
  ensureXYPlugin(waterfallXYPlugin)
}

export interface RealtimeWaterfallChartProps<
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
  /** Value accessor (positive = gain, negative = loss) */
  valueAccessor?: ChartAccessor<TDatum, number>
  /** Fixed time domain */
  timeExtent?: [number, number]
  /** Fixed value domain */
  valueExtent?: [number | undefined, number | undefined] | [number]
  /** Round open value-domain ends after padding and final plot layout. */
  axisExtent?: import("../shared/axisExtent").AxisExtentMode
  /** Extent padding factor */
  extentPadding?: number
  /** Age-based opacity decay for streaming bars. */
  decay?: DecayConfig
  /** Arrival pulse for newly pushed bars. */
  pulse?: PulseConfig
  /** Dim or badge stale streaming values. */
  staleness?: StalenessConfig
  /** Mark transition configuration. */
  transition?: TransitionConfig
  /**
   * Declarative animation: `true` for defaults, or `{ duration, easing,
   * intro }`. `intro` chooses how marks enter on first render: a kind, or
   * `{ kind, stagger, order, delay, replayKey }`.
   */
  animate?: AnimateProp
  /** Color for positive (gain) bars */
  /** Initial cumulative balance. Evicted deltas carry forward until clear or data replacement. */
  initialValue?: number
  positiveColor?: string
  /** Color for negative (loss) bars */
  negativeColor?: string
  /** Connector line stroke color (omit to hide connectors) */
  connectorStroke?: string
  /** Connector line width */
  connectorWidth?: number
  /** Gap between bars in pixels */
  gap?: number
  /** Bar stroke color */
  stroke?: string
  /** Bar stroke width */
  strokeWidth?: number
  /** Uniform bar opacity (0–1). */
  opacity?: number
  /** Presentation-only CSS cursor for retained marks; does not add click, keyboard, or observation behavior. */
  cursor?: CSSProperties["cursor"]
  /** Ordered data-aware bar styling. Rule `value`/`y` is the displayed delta. */
  styleRules?: StyleRule[]
  /** Show canvas-drawn axes */
  showAxes?: boolean
  /** Background fill color */
  background?: string
  /** Enable hover interaction */
  enableHover?: boolean | HoverAnnotationConfig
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
  /** Show a loading skeleton placeholder */
  loading?: boolean
  /** Custom content rendered in place of the default skeleton while `loading` is true. */
  loadingContent?: React.ReactNode | false
  /** Custom content to render when data is empty. Set to `false` to disable empty state. */
  emptyContent?: ReactNode | false
  /** Visual emphasis level for dashboard hierarchy. "primary" spans two columns in ChartGrid. */
  emphasis?: "primary" | "secondary"
  /** Show a legend */
  showLegend?: boolean
  /** Legend position */
  legendPosition?: LegendPosition
  /** Legend interaction mode */
  legendInteraction?: LegendInteractionMode
  /** ID accessor for remove()/update() on the push API */
  pointIdAccessor?: RealtimePointIdAccessor<TDatum>
}

/**
 * RealtimeWaterfallChart - Simplified wrapper for streaming waterfall charts.
 *
 * Wraps StreamXYFrame with `chartType="waterfall"` and `runtimeMode="streaming"`,
 * exposing waterfall styling as top-level props. Visualizes cumulative deltas as
 * connected bars rising and falling from a running baseline.
 *
 * @example
 * ```tsx
 * // Trade-flow waterfall — push each delta, the chart accumulates from baseline
 * <RealtimeWaterfallChart
 *   ref={ref}
 *   positiveColor="#28a745"
 *   negativeColor="#dc3545"
 *   connectorStroke="#999"
 *   windowSize={300}
 * />
 * ```
 *
 * @example
 * ```tsx
 * // Themed via CSS variables — same chart, brand colors via the theme provider
 * <ThemeProvider theme="bi-tool">
 *   <RealtimeWaterfallChart
 *     ref={ref}
 *     positiveColor="var(--semiotic-success)"
 *     negativeColor="var(--semiotic-danger)"
 *     stroke="var(--semiotic-border)"
 *   />
 * </ThemeProvider>
 * ```
 */
export const RealtimeWaterfallChart = /* @__PURE__ */ withChartErrorBoundary(/* @__PURE__ */ forwardRef(
  function RealtimeWaterfallChart<TDatum extends Datum = Datum>(
    props: RealtimeWaterfallChartProps<TDatum>,
    ref: React.Ref<RealtimeFrameHandle<TDatum>>
  ) {
    ensureRealtimeWaterfallChartRegistrations()
    const resolved = useRealtimeChartMode(props)

    const {
      size,
      margin: userMargin,
      className,
      arrowOfTime = "right",
      windowMode: windowModeProp,
      capacityMode,
      windowSize: windowSizeProp,
    maxCapacity,
      capacity,
      data,
      timeAccessor,
      valueAccessor,
      timeExtent,
      valueExtent,
      extentPadding,
      decay,
      pulse,
      staleness,
      transition,
      animate,
      positiveColor,
      negativeColor,
      connectorStroke,
      connectorWidth,
      gap,
      stroke,
      strokeWidth,
      opacity,
      cursor,
      styleRules,
      background,
      tooltipContent,
      tooltip,
      onHover,
      annotations,
      autoPlaceAnnotations,
      svgAnnotationRules,
      tickFormatTime,
      tickFormatValue,
      linkedHover,
      selection,
      onObservation,
      chartId,
      loading,
      loadingContent,
      emptyContent,
      emphasis,
      legendPosition: legendPositionProp
    } = props

    const showAxes = resolved.showAxes
    const enableHover = resolveRealtimeHover(resolved.enableHover, props.enableHover)
    const resolvedSize: [number, number] = size ?? [
      resolved.width,
      resolved.height
    ]
    const waterfallLegend = useMemo<LegendValue | undefined>(() => {
      if (!resolved.showLegend) return undefined
      return {
        legendGroups: [
          {
            label: "Change",
            type: "fill",
            items: [
              { label: "Positive", color: positiveColor },
              { label: "Negative", color: negativeColor }
            ],
            styleFn: (item) => ({
              fill:
                item.color ||
                (item.label === "Positive"
                  ? "var(--semiotic-success, #28a745)"
                  : "var(--semiotic-danger, #dc3545)")
            })
          }
        ]
      }
    }, [negativeColor, positiveColor, resolved.showLegend])
    const legendValueAccessor = useCallback(
      (datum: Datum) => {
        const raw =
          datum.delta ??
          (typeof valueAccessor === "function"
            ? valueAccessor(datum as TDatum)
            : datum[valueAccessor ?? "value"])
        return Number(raw) >= 0 ? "Positive" : "Negative"
      },
      [valueAccessor]
    )
    const legendState = useLegendInteraction(
      props.legendInteraction,
      legendValueAccessor,
      ["Positive", "Negative"]
    )
    const { legend, margin, legendPosition } = useChartLegendAndMargin({
      data: [],
      colorBy: undefined,
      colorScale: undefined,
      showLegend: false,
      legendPosition: legendPositionProp,
      userMargin,
      defaults: resolved.marginDefaults,
      additionalLegend: waterfallLegend,
      chartWidth: resolvedSize[0],
      chartHeight: resolvedSize[1],
      axisChrome: { hasAxis: resolved.showAxes !== false }
    })
    // Waterfall-aware default tooltip. Each bar's height represents
    // the per-tick `delta`, but its TOP ends at the running
    // cumulative total — the value the bar's projection on the
    // y-axis is actually telling you. The waterfall scene builder
    // enriches each rect's datum with `baseline`, `cumEnd`, and
    // `delta`; surface those so a hovered bar reads "x: <time>",
    // "Δ: +5.2", "total: 87.4" instead of just "y: 5.2".
    const resolvedTooltip =
      tooltipContent ??
      resolveTooltipContent({
        tooltip,
        defaultTooltipContent: buildWaterfallTooltip({
          timeAccessor,
          valueAccessor
        }),
        customFunctionContext: "hover"
      }).tooltipContent

    const frameRef = useRef<StreamXYFrameHandle>(null)

    // ── Linked hover via shared hook ──
    const {
      activeSelectionHook,
      hoverSelectionHook,
      customHoverBehavior: linkedHoverBehavior,
      customClickBehavior,
      crosshairSourceId
    } = useChartSelection({
      selection,
      linkedHover,
      unwrapData: true,
      onObservation,
      chartType: "RealtimeWaterfallChart",
      chartId,
      mobileInteraction: resolved.mobileInteraction
    })

    const combinedHoverBehavior = useCallback(
      (d: HoverData | null) => {
        if (onHover) onHover(d)
        linkedHoverBehavior(d)
      },
      [onHover, linkedHoverBehavior]
    )

    useRealtimeFrameHandle(ref, frameRef)

    // ── Loading / empty states (computed early, returned after all hooks) ───
    const loadingEl = renderLoadingState(
      loading,
      resolvedSize[0],
      resolvedSize[1],
      loadingContent, props)
    const emptyEl = !loadingEl
      ? renderEmptyState(data, resolvedSize[0], resolvedSize[1], emptyContent, props)
      : null

    const waterfallStyle: WaterfallStyle = {}
    if (positiveColor != null) waterfallStyle.positiveColor = positiveColor
    if (negativeColor != null) waterfallStyle.negativeColor = negativeColor
    if (connectorStroke != null)
      waterfallStyle.connectorStroke = connectorStroke
    if (connectorWidth != null) waterfallStyle.connectorWidth = connectorWidth
    if (gap != null) waterfallStyle.gap = gap
    if (stroke != null) waterfallStyle.stroke = stroke
    if (strokeWidth != null) waterfallStyle.strokeWidth = strokeWidth
    if (opacity != null) waterfallStyle.opacity = opacity
    if (cursor != null) waterfallStyle.cursor = cursor
    const effectiveSelectionHook =
      hoverSelectionHook ||
      legendState.legendSelectionHook ||
      activeSelectionHook
    const waterfallRuleContext = useMemo(
      () => makeXYRuleContext(
        (timeAccessor ?? "time") as string | ((d: Datum) => unknown),
        (valueAccessor ?? "value") as string | ((d: Datum) => unknown),
      ),
      [timeAccessor, valueAccessor],
    )
    const ruledBarStyle = useMemo(
      () => composeStyleRules(undefined, styleRules, waterfallRuleContext),
      [styleRules, waterfallRuleContext],
    )
    const resolvedBarStyle = useMemo(
      () => (datum: Datum) => ({
        ...ruledBarStyle(datum),
        ...(stroke != null && { stroke }),
        ...(strokeWidth != null && { strokeWidth }),
        ...(opacity != null && { opacity }),
        ...(cursor != null && { cursor }),
      }),
      [ruledBarStyle, stroke, strokeWidth, opacity, cursor],
    )
    const interactiveBarStyle = useRealtimeSelectionStyle(
      resolvedBarStyle,
      [effectiveSelectionHook],
      selection
    )

    const resolvedClassName = emphasis
      ? `${className || ""} semiotic-emphasis-${emphasis}`.trim()
      : className

    const windowMode = windowModeProp ?? capacityMode ?? "sliding"
    const windowSize = resolveRealtimeWindowSize(windowSizeProp, data, capacity)

    // ── Loading / empty guards (deferred to after all hooks) ───────────────
    if (loadingEl) return loadingEl
    if (emptyEl) return emptyEl

    return (
      <StreamXYFrame
        ref={frameRef}
      {...getCrosshairProps(linkedHover, crosshairSourceId)}
        chartType="waterfall"
        initialValue={props.initialValue}
        runtimeMode="streaming"
        size={resolvedSize}
        maxDevicePixelRatio={props.maxDevicePixelRatio}
        margin={margin}
        className={resolvedClassName}
        {...buildRealtimeFrameChromeProps(
          resolved,
          legendState,
          props.legendInteraction
        )}
        arrowOfTime={arrowOfTime}
        windowMode={windowMode}
        windowSize={windowSize}
      maxCapacity={maxCapacity}
        data={data}
        timeAccessor={timeAccessor}
        valueAccessor={valueAccessor}
        xExtent={timeExtent}
        yExtent={valueExtent}
        axisExtent={props.axisExtent}
        extentPadding={extentPadding}
        decay={decay}
        pulse={pulse}
        staleness={staleness}
        transition={transition}
        {...(animate != null && { animate })}
        waterfallStyle={waterfallStyle}
        areaStyle={interactiveBarStyle}
        showAxes={showAxes}
        background={background}
        hoverAnnotation={enableHover}
        tooltipContent={resolvedTooltip}
        {...buildCustomBehaviorProps({
          linkedHover,
          selection,
          onObservation,
          forceHoverBehavior: true,
          mobileInteraction: resolved.mobileInteraction,
          customHoverBehavior: combinedHoverBehavior as (
            d: Datum | null
          ) => void,
          customClickBehavior
        })}
        annotations={annotations}
        autoPlaceAnnotations={autoPlaceAnnotations}
        svgAnnotationRules={svgAnnotationRules}
        tickFormatTime={tickFormatTime}
        tickFormatValue={tickFormatValue}
        legend={legend}
        legendPosition={legendPosition}
        pointIdAccessor={props.pointIdAccessor}
      />
    )
  }
), "RealtimeWaterfallChart") as unknown as {
  /** Compatibility overload for refs authored against the loose 3.x handle. */
  <TDatum extends Datum = Datum>(
    props: RealtimeWaterfallChartProps<TDatum> &
      React.RefAttributes<RealtimeFrameHandle>
  ): React.ReactElement | null
  /** Typed refs retain the authored row through mutation and readback. */
  <TDatum extends Datum = Datum>(
    props: RealtimeWaterfallChartProps<TDatum> &
      React.RefAttributes<RealtimeFrameHandle<TDatum>>
  ): React.ReactElement | null
  displayName?: string
}
