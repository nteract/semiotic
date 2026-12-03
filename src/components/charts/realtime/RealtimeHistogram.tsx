import { readRealtimeNumber, readRealtimeTime } from "./realtimeAccessors"
import * as React from "react"
import { useRef, forwardRef, useCallback, useMemo } from "react"
import StreamXYFrame from "../../stream/StreamXYFrame"
import { ensureXYPlugin } from "../../stream/xyPlugins/registry"
import { barXYPlugin } from "../../stream/xyPlugins/barPlugin"
import type {
  BarStyle,
  Style,
  HoverData,
  StreamXYFrameHandle
} from "../../stream/types"
import type { RealtimeFrameHandle } from "../../realtime/types"
import {
  useChartLegendAndMargin,
  useChartSelection,
  getCrosshairProps,
  useLegendInteraction
} from "../shared/hooks"
import { extractCategoryDomain } from "../../stream/categoryDomain"
import { buildHistogramMultiTooltip, buildHistogramTooltip } from "./defaultRealtimeTooltip"
import { histogramBinSelectionDatum } from "./histogramSelectionCoverage"
import {
  renderLoadingState,
  renderEmptyState
} from "../shared/withChartWrapper"
import { useXYBrush } from "../shared/useXYBrush"
import { resolveRealtimeWindowSize } from "./resolveWindowSize"
import type { Datum } from "../shared/datumTypes"
import { buildCustomBehaviorProps } from "../shared/streamPropsHelpers"
import {
  histogramBarGeometry,
  histogramFrameProps,
  histogramMarginDefaults,
  resolveHistogramAxes
} from "./temporalHistogramConfig"
import { resolveXYAxisChrome } from "../../legendLayout"
import { resolveMultiCapableTooltip } from "../../Tooltip/Tooltip"
import { useStableDeep } from "../../stream/useStableShallow"
import type { RealtimeHistogramProps, TemporalHistogramProps } from "./RealtimeHistogram.types"
import { useStreamingLegend } from "../shared/useStreamingLegend"
import {
  buildRealtimeFrameChromeProps,
  useRealtimeChartMode,
  useRealtimeFrameHandle,
  useRealtimeSelectionStyle,
  resolveRealtimeHover
} from "./realtimeChartRuntime"
import { useRealtimeCategoryColors } from "./useRealtimeCategoryColors"
import { composeStyleRules } from "../shared/styleRules"
import { makeHistogramRuleContext } from "./realtimeStyleRules"
import { withChartErrorBoundary } from "../shared/withChartErrorBoundary"

// Registered at render (not import) so unused charts stay tree-shakeable.
function ensureRealtimeHistogramRegistrations(): void {
  ensureXYPlugin(barXYPlugin)
}

export type {
  HistogramBarWidth,
  RealtimeHistogramDirection,
  RealtimeHistogramProps,
  RealtimeTemporalHistogramProps,
  TemporalHistogramProps
} from "./RealtimeHistogram.types"

const EMPTY_LEGEND_DATA: Datum[] = []

/**
 * RealtimeHistogram - Streaming temporal histogram.
 *
 * Wraps StreamXYFrame with `chartType="bar"` and `runtimeMode="streaming"`,
 * binning pushed data points into time-windowed bars. Supports both simple
 * and stacked (categorical) modes.
 *
 * Edge bins that only partially fall within the visible time window are
 * rendered at proportionally narrower widths (Datadog-style).
 *
 * @example
 * ```tsx
 * // Simple temporal histogram — push each event, the chart bins by time
 * <RealtimeHistogram
 *   ref={ref}
 *   binSize={20}
 *   fill="#007bff"
 *   enableHover
 * />
 * ```
 *
 * @example
 * ```tsx
 * // Stacked by category — same push API, color by status field
 * <RealtimeHistogram
 *   ref={ref}
 *   binSize={25}
 *   categoryAccessor="category"
 *   colors={{ errors: "#dc3545", warnings: "#fd7e14", info: "#007bff" }}
 *   enableHover
 * />
 * ```
 */
export const RealtimeHistogram = /* @__PURE__ */ withChartErrorBoundary(/* @__PURE__ */ forwardRef(function RealtimeHistogram<
  TDatum extends Datum = Datum
>(props: RealtimeHistogramProps<TDatum>, ref: React.Ref<RealtimeFrameHandle<TDatum>>) {
  ensureRealtimeHistogramRegistrations()
  // Thread mode-aware dimensions and axes through so `sparkline` and
  // `context` strip the appropriate chrome.
  const resolved = useRealtimeChartMode(props)

  const {
    binSize,
    binBoundaries,
    binAlign,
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
    aggregation = "sum",
    direction = "up",
    timeExtent,
    valueExtent,
    extentPadding,
    categoryAccessor,
    colors,
    fill,
    stroke,
    strokeWidth,
    opacity,
    cursor,
    styleRules,
    valueBands,
    gap,
    barWidth,
    roundedTop,
    minBarWidth,
    xZones: xZonesProp,
    animate,
    frameProps,
    brushExtent,
    onBrushEnd,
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
    decay,
    pulse,
    staleness,
    transition,
    onObservation,
    chartId,
    loading,
    loadingContent,
    emptyContent,
    emphasis,
    legendPosition: legendPositionProp,
    legend: additionalLegend,
    brush: brushProp,
    onBrush: userOnBrush,
    linkedBrush
  } = props

  const showAxes = resolved.showAxes
  const axes = useMemo(() => resolveHistogramAxes({ axes: props.axes, showTimeAxis: props.showTimeAxis, showValueAxis: props.showValueAxis }), [props.axes, props.showTimeAxis, props.showValueAxis])
  const axisChrome = resolveXYAxisChrome({ showAxes, axes })
  const marginDefaults = histogramMarginDefaults(resolved.marginDefaults, axes, showAxes, !!resolved.title)
  const enableHover = resolveRealtimeHover(resolved.enableHover, props.enableHover)
  const showHistogramLegend = resolved.showLegend !== false
  const resolvedSize: [number, number] = size ?? [
    resolved.width,
    resolved.height
  ]
  const streamingCategories = useStreamingLegend({
    isPushMode: data === undefined,
    colorBy: categoryAccessor,
    colorScheme: colors,
    // This wrapper builds the visible legend from the shared mark scale below.
    // Keep this hook focused on push-mode category-domain discovery.
    showLegend: false,
    legendPosition: legendPositionProp,
    trackCategoryDomain: showHistogramLegend,
    registerLinkedCategories: false
  })
  const controlledCategories = useMemo(
    // Use the same coercion as push-mode frame emission. Realtime stack keys
    // preserve nullish values as "null" and "undefined".
    () => extractCategoryDomain(data ?? [], categoryAccessor),
    [data, categoryAccessor]
  )
  const activeCategories =
    data === undefined ? streamingCategories.categories : controlledCategories
  const { colorScale: categoryColorScale, colorMap: resolvedCategoryColors } =
    useRealtimeCategoryColors({
      enabled: !!categoryAccessor,
      categories: activeCategories,
      colors,
      fallbackColor: fill,
      order: "explicit-then-alpha",
      domainKey: categoryAccessor
    })
  const histogramLegendCategories = useMemo(() => {
    if (!resolvedCategoryColors) return activeCategories
    const active = new Set(activeCategories)
    return Object.keys(resolvedCategoryColors).filter((category) =>
      active.has(category)
    )
  }, [activeCategories, resolvedCategoryColors])
  const legendColorAccessor = useCallback(
    (datum: Datum) => {
      if (datum.category != null) return String(datum.category)
      const value =
        typeof categoryAccessor === "function"
          ? categoryAccessor(datum as TDatum)
          : categoryAccessor
            ? datum[categoryAccessor]
            : ""
      return String(value)
    },
    [categoryAccessor]
  )
  const { legend, margin, legendPosition, hasAutomaticLegend } =
    useChartLegendAndMargin({
      // `activeCategories` is authoritative here. Keeping sample rows out of
      // legend construction ensures function category accessors that happen to
      // return CSS color names still map through the categorical scale, exactly
      // like the retained marks do.
      data: EMPTY_LEGEND_DATA,
      colorBy: categoryAccessor,
      colorScale: categoryColorScale,
      showLegend: resolved.showLegend,
      legendPosition: legendPositionProp,
      userMargin,
      defaults: marginDefaults,
      categories: histogramLegendCategories,
      additionalLegend,
      chartWidth: resolvedSize[0],
      chartHeight: resolvedSize[1],
      // Reserve the bottom-axis band a bottom legend is placed beyond.
      axisChrome
    })
  const legendState = useLegendInteraction(
    props.legendInteraction,
    categoryAccessor ? legendColorAccessor : undefined,
    histogramLegendCategories,
    hasAutomaticLegend,
    true
  )
  // See RealtimeLineChart for the data-space-vs-pixel-space tooltip rationale.
  // Multi mode lists every stacked category in the hovered bin.
  const tooltipProps = resolveMultiCapableTooltip({
    tooltip,
    defaultTooltipContent: buildHistogramTooltip({ timeAccessor, valueAccessor, aggregation, formatTime: tickFormatTime }),
    multiDefaultContent: buildHistogramMultiTooltip({ timeAccessor, valueAccessor, aggregation, formatTime: tickFormatTime }),
    customFunctionContext: "hover"
  })
  const resolvedTooltip = tooltipContent ?? tooltipProps.tooltipContent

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
    hoverHighlight: props.hoverHighlight,
    hoverHighlightField: "binStart",
    unwrapData: true,
    onObservation,
    chartType: "RealtimeHistogram",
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

  // ── Brush wiring ──
  // Normalize brush prop: true defaults to x-dimension with bin snapping
  const normalizedBrush =
    brushProp === true
      ? { dimension: "x" as const, snap: "bin" as const }
      : brushProp === "x"
        ? { dimension: "x" as const }
        : typeof brushProp === "object"
          ? brushProp
          : undefined

  const combinedOnBrush = useCallback(
    (extent: { x: [number, number]; y: [number, number] } | null) => {
      // Fire user callback
      if (userOnBrush) userOnBrush(extent)

      // Fire observation event
      if (onObservation) {
        if (extent) {
          onObservation({
            type: "brush",
            extent,
            timestamp: Date.now(),
            chartType: "RealtimeHistogram",
            chartId
          })
        } else {
          onObservation({
            type: "brush-end",
            timestamp: Date.now(),
            chartType: "RealtimeHistogram",
            chartId
          })
        }
      }
    },
    [userOnBrush, onObservation, chartId]
  )
  const { brushStreamProps } = useXYBrush({
    linkedBrush,
    xAccessor: typeof timeAccessor === "string" ? timeAccessor : "time",
    defaultDimension: "x",
    onBrush: combinedOnBrush,
  })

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

  const barStyle: BarStyle = {}
  if (fill != null) barStyle.fill = fill
  if (stroke != null) barStyle.stroke = stroke
  if (strokeWidth != null) barStyle.strokeWidth = strokeWidth
  if (opacity != null) barStyle.opacity = opacity
  if (cursor != null) barStyle.cursor = cursor
  if (gap != null) barStyle.gap = gap
  if (valueBands != null) barStyle.valueBands = valueBands
  Object.assign(barStyle, histogramBarGeometry({ barWidth, roundedTop }))
  // An inline `xZones` literal is a new array each render; only its content
  // should read as a change (and start a zone ease).
  const xZones = useStableDeep(xZonesProp)
  const categoricalBarStyle = useMemo<
    ((datum: Datum) => Style) | undefined
  >(() => {
    if (!categoryAccessor || !categoryColorScale) return undefined
    return (datum: Datum) =>
      datum.category == null
        ? {}
        : { fill: categoryColorScale(String(datum.category)) }
  }, [categoryAccessor, categoryColorScale])
  const histogramRuleContext = useMemo(
    () => makeHistogramRuleContext(),
    [],
  )
  const ruledBarStyle = useMemo(
    () => composeStyleRules(categoricalBarStyle, styleRules, histogramRuleContext),
    [categoricalBarStyle, styleRules, histogramRuleContext],
  )
  const resolvedBarStyle = useMemo(
    () => (datum: Datum) => ({
      ...ruledBarStyle(datum),
      ...(!categoryAccessor && fill != null && { fill }),
      ...(stroke != null && { stroke }),
      ...(strokeWidth != null && { strokeWidth }),
      ...(opacity != null && { opacity }),
      ...(cursor != null && { cursor }),
    }),
    [ruledBarStyle, categoryAccessor, fill, stroke, strokeWidth, opacity, cursor],
  )
  const effectiveSelectionHook =
    hoverSelectionHook || legendState.legendSelectionHook || activeSelectionHook
  // Bins match selected times inside [binStart, binEnd) on the time field
  // (the same field linkedBrush publishes).
  const coverageField = typeof timeAccessor === "string" ? timeAccessor : "time"
  const binSelectionDatum = useMemo(
    () => histogramBinSelectionDatum(coverageField),
    [coverageField]
  )
  const interactiveBarStyle = useRealtimeSelectionStyle(
    resolvedBarStyle,
    [effectiveSelectionHook],
    selection,
    binSelectionDatum
  )

  const resolvedClassName = emphasis
    ? `${className || ""} semiotic-emphasis-${emphasis}`.trim()
    : className

  const numericTime = useCallback((datum: Datum) => readRealtimeTime(datum as TDatum, timeAccessor, "time") ?? NaN, [timeAccessor])
  const numericValue = useCallback(
    (datum: Datum) => aggregation === "count" ? 1 : readRealtimeNumber(datum as TDatum, valueAccessor, "value") ?? NaN,
    [aggregation, valueAccessor]
  )
  const windowMode = windowModeProp ?? capacityMode ?? "sliding"
  const windowSize = resolveRealtimeWindowSize(windowSizeProp, data, capacity)
  // ── Loading / empty guards (deferred to after all hooks) ───────────────
  if (loadingEl) return loadingEl
  if (emptyEl) return emptyEl

  return (
    <StreamXYFrame
      ref={frameRef}
      {...getCrosshairProps(linkedHover, crosshairSourceId)}
      chartType="bar"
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
      timeAccessor={numericTime}
      valueAccessor={numericValue}
      xExtent={timeExtent}
      yExtent={valueExtent}
      axisExtent={props.axisExtent}
      invertY={direction === "down"}
      extentPadding={extentPadding}
      binSize={binSize}
      binBoundaries={binBoundaries}
      binAlign={binAlign}
      binAggregation={aggregation === "mean" ? "mean" : undefined}
      minBarWidth={minBarWidth}
      xZones={xZones}
      categoryAccessor={categoryAccessor}
      barColors={resolvedCategoryColors}
      barStyle={barStyle}
      areaStyle={interactiveBarStyle}
      showAxes={showAxes}
      showGrid={resolved.showGrid}
      axes={axes}
      background={background}
      hoverAnnotation={enableHover}
      tooltipContent={resolvedTooltip}
      tooltipMode={tooltipProps.tooltipMode}
      {...buildCustomBehaviorProps({
        linkedHover,
        selection,
        hoverHighlight: props.hoverHighlight,
        onObservation,
        forceHoverBehavior: true,
        mobileInteraction: resolved.mobileInteraction,
        customHoverBehavior: combinedHoverBehavior,
        customClickBehavior
      })}
      annotations={annotations}
      autoPlaceAnnotations={autoPlaceAnnotations}
      svgAnnotationRules={svgAnnotationRules}
      tickFormatTime={tickFormatTime}
      tickFormatValue={tickFormatValue}
      decay={decay}
      pulse={pulse}
      staleness={staleness}
      transition={transition}
      {...(animate != null && { animate })}
      pointIdAccessor={props.pointIdAccessor}
      legend={legend}
      legendPosition={legendPosition}
      {...streamingCategories.categoryDomainProps}
      brush={
        normalizedBrush ||
        (linkedBrush ? brushStreamProps.brush : undefined)
      }
      onBrush={normalizedBrush || linkedBrush ? brushStreamProps.onBrush : undefined}
      {...(brushExtent !== undefined && { brushExtent })}
      {...(onBrushEnd && { onBrushEnd })}
      {...histogramFrameProps(frameProps)}
    />
  )
}), "RealtimeHistogram") as unknown as {
  /** Compatibility overload for refs authored against the loose 3.x handle. */
  <TDatum extends Datum = Datum>(
    props: RealtimeHistogramProps<TDatum> &
      React.RefAttributes<RealtimeFrameHandle>
  ): React.ReactElement | null
  /** Typed refs retain the authored row through mutation and readback. */
  <TDatum extends Datum = Datum>(
    props: RealtimeHistogramProps<TDatum> &
      React.RefAttributes<RealtimeFrameHandle<TDatum>>
  ): React.ReactElement | null
  displayName?: string
}

/**
 * Static-data sibling for temporal histograms. Use this when the data is a
 * bounded array rather than a ref-driven stream; the realtime push API is not
 * part of this public surface.
 */
export const TemporalHistogram = /* @__PURE__ */ withChartErrorBoundary(function TemporalHistogram<TDatum extends Datum = Datum>(
  props: TemporalHistogramProps<TDatum>
) {
  return (
    <RealtimeHistogram
      {...(props as RealtimeHistogramProps<TDatum>)}
      windowMode="growing"
    />
  )
}, "TemporalHistogram")

/** @deprecated Use `RealtimeHistogram` (the canonical public name) instead. The
 *  `RealtimeTemporalHistogram` alias is preserved for back-compat with code
 *  written before the rename and will be removed in a future major version. */
export const RealtimeTemporalHistogram = RealtimeHistogram
