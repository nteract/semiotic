import { withAudienceNoteDescriptions } from "../charts/shared/annotationAudienceText"
import { staticTitleText } from "./staticTitle"
import { filterAnnotationsByStatus } from "../charts/shared/annotationStatusFilter"
import { directLabelDescription } from "../charts/shared/directLabels"
import { filterSparseArray } from "../charts/shared/sparseArray"
import { Fragment } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { PipelineStore, type PipelineConfig } from "../stream/PipelineStore"
import { registerServerXYPlugins } from "./registerServerXYPlugins"
import { getXYPlugin } from "../stream/xyPlugins/registry"

// Static charts select their scene builder at runtime; install SVG-only
// defaults on import while preserving registered client/custom plugins.
registerServerXYPlugins()
import type { StreamXYFrameProps } from "../stream/types"
import { resolveThemeSemanticColors } from "../store/themeCore"
import {
  buildEvidence,
  numericDomain,
  type EvidenceSink
} from "./renderEvidence"
import { createStandaloneSeriesRenderer, isSplitSeries } from "./staticSeriesParts"
import { createXYSceneSVGRenderer } from "../stream/SceneToSVGXY"
import { renderSceneListWithBackend } from "../stream/renderBackend"
import { xScaleExtension } from "../stream/xScaleExtension"
import { resolveCurveFactory } from "../stream/renderers/canvasRenderHelpers"
import { resolveTheme } from "./themeResolver"
import {
  extractCategories
} from "./staticLegend"
import {
  renderStaticAnnotations,
  type StaticAnnotationRenderResult,
} from "./staticAnnotations"
import { hasTextTitle, reserveTitleMargin } from "../stream/titleLayout"
import type { ThemeAwareProps } from "./staticSVGChrome"
import {
  chartUID,
  reserveFrameLegendMargin,
  renderFrameLegend,
  wrapSVG,
  generateAxesSVG
} from "./staticSVGChrome"
import { primaryXYTicks } from "../stream/xyAxisTicks"
import { renderGridSVG } from "./staticXYGrid"
import { resolveFrameAutoXFormat } from "../stream/xyDateTicks"
import { isUnderLayerBand, underBandSVGRenderer } from "../stream/underLayerBands"
import { normalizeColorGradient, normalizeGradient } from "../charts/shared/gradient"
import { normalizeXYData } from "../stream/normalizeXYData"
import { resolveFrameGraphics } from "../stream/frameGraphics"
import { AXIS_FRAME_DEFAULT_MARGIN } from "../stream/frameDefaultMargins"
import { renderPairedRightAxisSVG } from "./staticXYAxes"
import { reserveBottomAxisTitle, resolveXYAxisChrome, xTickRightRoom } from "../legendLayout"
import { ensureServerFillPatterns } from "./serverFillPattern"

export function renderStreamXYFrame(props: StreamXYFrameProps & ThemeAwareProps, sink?: EvidenceSink): string {
  ensureServerFillPatterns()
  const theme = resolveTheme(props.theme)
  const defaultMargin = AXIS_FRAME_DEFAULT_MARGIN
  const size = props.size || [500, 300]
  const margin = reserveTitleMargin({ ...defaultMargin, ...props.margin }, staticTitleText(props.title))
  const hasVisibleTitle = hasTextTitle(staticTitleText(props.title))
  const data = normalizeXYData(filterSparseArray(props.data), props.lineDataAccessor)
  const xyLegendCategories = props.showLegend
    ? extractCategories(data, props.colorAccessor || props.groupAccessor || props.categoryAccessor)
    : []

  // Axis chrome is shared with the live overlay, including labels supplied
  // through `axes[]` and top/side axes adjacent to a legend.
  const legendAxisChrome = resolveXYAxisChrome({
    showAxes: props.showAxes,
    xLabel: props.xLabel,
    yLabel: props.yLabel,
    yLabelRight: props.yLabelRight,
    axes: props.axes,
  })

  reserveBottomAxisTitle(margin, legendAxisChrome)
  // Expand margin for legend BEFORE calculating inner dimensions
  reserveFrameLegendMargin(margin, {
    props: { ...props, axisChrome: legendAxisChrome },
    categories: xyLegendCategories,
    theme,
    size,
    hasTitle: hasVisibleTitle,
  })
  const width = Math.max(1, size[0] - margin.left - margin.right)
  const height = Math.max(1, size[1] - margin.top - margin.bottom)

  const isStreaming = props.runtimeMode === "streaming" ||
    ["bar", "swarm", "waterfall"].includes(props.chartType)

  // Use theme's categorical palette when no explicit colorScheme provided
  const effectiveColorScheme = props.colorScheme || theme.colors.categorical
  const yAxis = props.axes?.find(axis => axis.orient === "left")
    ?? props.axes?.find(axis => axis.orient === "right")
  const yAxisExtent = yAxis?.extent ?? props.axisExtent

  const pipelineConfig: PipelineConfig = {
    chartType: props.chartType,
    runtimeMode: isStreaming ? "streaming" : "bounded",
    windowSize: props.windowSize ?? props.capacity ?? 200,
    windowMode: props.windowMode ?? props.capacityMode ?? "sliding",
    arrowOfTime: isStreaming ? (props.arrowOfTime ?? "right") : "right",
    extentPadding: props.extentPadding ?? 0.1,
    xAccessor: props.xAccessor,
    yAccessor: props.yAccessor,
    timeAccessor: isStreaming ? props.timeAccessor : undefined,
    valueAccessor: props.valueAccessor,
    colorAccessor: props.colorAccessor,
    sizeAccessor: props.sizeAccessor,
    // Scatterplot symbolBy resolves through symbolAccessor/symbolMap in the pipeline.
    symbolAccessor: props.symbolAccessor,
    symbolMap: props.symbolMap,
    groupAccessor: props.groupAccessor || (props.lineDataAccessor ? "_lineGroup" : undefined),
    categoryAccessor: props.categoryAccessor,
    lineDataAccessor: props.lineDataAccessor,
    xExtent: props.xExtent,
    yExtent: props.yExtent,
    invertY: props.invertY,
    // Share domain and tick settings with the browser pipeline.
    axisExtent: props.axisExtent,
    yAxisExtent,
    yAxisTicks: yAxis?.ticks ?? yAxis?.tickCount,
    yAxisTickValues: yAxis?.tickValues,
    sizeRange: props.sizeRange,
    xScaleType: props.xScaleType,
    yScaleType: props.yScaleType,
    scalePadding: props.scalePadding,
    binSize: props.binSize,
    binBoundaries: props.binBoundaries,
    binAlign: props.binAlign,
    minBarWidth: props.minBarWidth,
    binAggregation: props.binAggregation,
    xZones: props.xZones,
    normalize: props.normalize,
    // StackedArea baseline selects streamgraph, silhouette, or diverging offsets.
    baseline: props.baseline,
    stackOrder: props.stackOrder,
    boundsAccessor: props.boundsAccessor,
    boundsStyle: props.boundsStyle,
    // LineChart/AreaChart bands normalize to ribbons in the shared pipeline.
    band: props.band,
    // Mixed frames use y0Accessor and areaGroups to distinguish filled series.
    // The HOC supplies an array; pipeline membership checks use a Set.
    y0Accessor: props.y0Accessor,
    areaGroups: props.areaGroups
      ? (props.areaGroups instanceof Set ? props.areaGroups : new Set(props.areaGroups as Iterable<string>))
      : undefined,
    curve: props.curve,
    gradientFill: normalizeGradient(props.gradientFill),
    lineGradient: normalizeColorGradient(props.lineGradient),
    semanticLineStops: props.semanticLineStops,
    openAccessor: props.openAccessor,
    highAccessor: props.highAccessor,
    lowAccessor: props.lowAccessor,
    closeAccessor: props.closeAccessor,
    candlestickStyle: props.candlestickStyle,
    lineStyle: props.lineStyle,
    pointStyle: props.pointStyle,
    areaStyle: props.areaStyle,
    xStyleSegments: props.xStyleSegments,
    barStyle: props.barStyle,
    waterfallStyle: props.waterfallStyle,
    initialValue: props.initialValue,
    swarmStyle: props.swarmStyle,
    colorScheme: effectiveColorScheme,
    themeCategorical: theme.colors.categorical,
    themeSequential: theme.colors.sequential,
    themeDiverging: theme.colors.diverging,
    themeSemantic: resolveThemeSemanticColors(theme),
    customLayout: props.customLayout,
    layoutConfig: props.layoutConfig,
    layoutMargin: margin,
    layoutSelection: props.layoutSelection,
    barColors: props.barColors,
    // Heatmap labels are scene metadata consumed by both renderers.
    showValues: props.showValues,
    heatmapValueFormat: props.heatmapValueFormat,
    heatmapColorScale: props.heatmapColorScale,
    heatmapAggregation: props.heatmapAggregation,
    heatmapXBins: props.heatmapXBins,
    heatmapYBins: props.heatmapYBins,
    pointIdAccessor: props.pointIdAccessor,
    onLayoutError: props.onLayoutError,
  }

  const store = new PipelineStore(pipelineConfig)

  if (props.data) {
    store.ingest({ inserts: data, bounded: true })
  }

  store.computeScene({ width, height })
  // Rendered after the scene: a heatmap legend reads its domain from the
  // drawn cells, exactly as the browser frame does.
  const sceneLegend = getXYPlugin(props.chartType)?.resolveLegend?.(props.legend, store.scene, pipelineConfig)
  const legend = renderFrameLegend({
    props: {
      ...props,
      ...(sceneLegend !== undefined && { legend: sceneLegend }),
      axisChrome: legendAxisChrome,
    },
    categories: xyLegendCategories,
    theme,
    size,
    margin,
    hasTitle: hasVisibleTitle,
  })
  const resolvedBackgroundGraphics = resolveFrameGraphics(
    props.backgroundGraphics,
    size,
    margin,
    store.scales
  )
  const resolvedForegroundGraphics = resolveFrameGraphics(
    props.foregroundGraphics,
    size,
    margin,
    store.scales
  )

  const labelDescription = directLabelDescription(props.annotations)
  const chartDescription = labelDescription ? `${props.description || props.title || "Line chart."}${labelDescription}` : props.description
  const description = withAudienceNoteDescriptions(chartDescription, props.annotations, props.autoPlaceAnnotations)

  if (!store.scales) {
    let annotationRender: StaticAnnotationRenderResult | undefined
    const annotationNodes = props.annotations ? renderStaticAnnotations({
      annotations: props.annotations,
      autoPlaceAnnotations: props.autoPlaceAnnotations,
      svgAnnotationRules: props.svgAnnotationRules,
      annotationData: data,
      scales: {},
      layout: { width, height },
      theme,
      idPrefix: props._idPrefix,
      onRender: result => { annotationRender = result },
    }) : null
    if (sink) {
      sink.evidence = buildEvidence({
        frameType: "xy",
        width: size[0], height: size[1],
        marks: [],
        title: props.title, description,
        annotations: props.annotations,
        annotationRender,
        extraWarnings: store.scales ? [] : ["NO_SCALES"],
        margin,
      })
    }
    const emptyContent = resolvedBackgroundGraphics || resolvedForegroundGraphics || props.annotations
      ? (
        <>
          {resolvedBackgroundGraphics}
          {annotationNodes}
          {resolvedForegroundGraphics}
        </>
      )
      : null
    return renderToStaticMarkup(
      wrapSVG(emptyContent, {
        width: size[0], height: size[1],
        className: `stream-xy-frame${props.className ? ` ${props.className}` : ""}`,
        title: props.title, description, background: props.background,
        theme, innerTransform: `translate(${margin.left},${margin.top})`,
        innerWidth: width, innerHeight: height,
        legend,
        idPrefix: props._idPrefix,
      })
    )
  }

  const idPfx = (props as ThemeAwareProps)._idPrefix
  const portableParts = props._seriesParts === "paths" && store.scene.some(isSplitSeries)
  const renderedScene = renderSceneListWithBackend({
    nodes: store.scene,
    renderMode: props.renderMode,
    resolveCurve: resolveCurveFactory,
    dataStateLooks: theme.dataStates,
    fallback: portableParts
      ? createStandaloneSeriesRenderer(idPfx, props.hoverRadius ?? 30, width, height)
      : createXYSceneSVGRenderer(idPfx, props.hoverRadius ?? 30),
  })

  const autoXFormat = !props.xFormat && !props.tickFormatTime
    ? resolveFrameAutoXFormat(store, store.scales, isStreaming)
    : undefined
  const showAxes = props.showAxes !== false
  const layout = { width, height }
  const ticks = primaryXYTicks(
    showAxes || props.showGrid ? store.scales : null, layout,
    {
      axes: props.axes, axisExtent: props.axisExtent,
      xFormat: props.xFormat || props.tickFormatTime || autoXFormat, yFormat: props.yFormat || props.tickFormatValue
    },
    { min: -margin.left, max: width + xTickRightRoom(margin.right, props, Boolean(legend)) },
    theme.typography.tickSize
  )
  const grid = props.showGrid ? renderGridSVG(ticks, layout, theme, idPfx, props.axes) : null

  const dataMarks = renderedScene.map(entry => entry.element)
  const plotClipId = `${chartUID(props)}-plot-clip`

  const axes = showAxes
    ? generateAxesSVG(
        ticks,
        layout,
        props,
        theme,
        idPfx,
        margin,
        legendAxisChrome,
        Boolean(legend),
      )
    : null
  const pairedRightAxis = showAxes
    ? renderPairedRightAxisSVG({
        scales: store.scales,
        layout: { width, height },
        props,
        theme,
        leftAxis: ticks.primary.leftAxis,
        rightAxis: ticks.primary.rightAxis,
        margin,
        axisChrome: legendAxisChrome,
        hasRenderedLegend: Boolean(legend),
      })
    : null

  // Annotations — honor `svgAnnotationRules` so custom overlays (e.g. a
  // RangeChart mean/median bulb+pill) serialize through renderChart the same
  // way they paint on the client SVG overlay.
  let annotationRender: StaticAnnotationRenderResult | undefined
  const annotationNodes = props.annotations ? renderStaticAnnotations({
    annotations: props.annotations,
    margin,
    autoPlaceAnnotations: props.autoPlaceAnnotations,
    svgAnnotationRules: props.svgAnnotationRules,
    annotationData: data,
    scales: { x: store.scales.x, y: store.scales.y },
    layout: { width, height },
    theme,
    xAccessor: typeof props.xAccessor === "string" ? props.xAccessor : undefined,
    yAccessor: typeof props.yAccessor === "string" ? props.yAccessor : undefined,
    idPrefix: idPfx,
    underLayerBands: true,
    onRender: result => { annotationRender = result },
  }) : null

  if (sink) {
    sink.evidence = buildEvidence({
      frameType: "xy",
      width: size[0], height: size[1],
      marks: renderedScene.map(entry => entry.node),
      title: props.title, description,
      annotations: props.annotations,
      annotationRender,
      xDomain: numericDomain(store.scales.x?.domain?.()),
      yDomain: numericDomain(store.scales.y?.domain?.()),
      legendItems: xyLegendCategories.length > 0 ? xyLegendCategories.length : undefined,
      margin,
    })
  }

  // svgPreRenderers run after scene compute so they can position via the
  // resolved scales (used by QuadrantChart for the four quadrant fills +
  // centerlines and by anything else that paints background chrome under
  // the data layer).
  const svgPreRendererNodes = (props.svgPreRenderers && store.scales)
    ? props.svgPreRenderers
        .map((fn, i) => {
          try {
            return <Fragment key={`pre-${i}`}>{fn(store.scene, store.scales!, { width, height })}</Fragment>
          } catch (error) {
            if (process.env.NODE_ENV !== "production") {
              console.warn(`[Semiotic] SVG pre-renderer ${i} failed.`, error)
            }
            return null
          }
        })
        .filter(Boolean)
    : null

  // `layer: "under"` bands fill beneath the marks, clipped to the plot like
  // the canvas pre-render pass.
  const underBands = filterAnnotationsByStatus(props.annotations ?? []).filter(isUnderLayerBand)
  const underBandNodes = underBands.length > 0
    ? underBandSVGRenderer(
        underBands,
        `${chartUID(props)}-under-band`,
        theme.colors.primary || theme.colors.annotation || theme.colors.text
      )(store.scene, store.scales, { width, height })
    : null

  const content = (
    <>
      {resolvedBackgroundGraphics}
      {svgPreRendererNodes}
      {grid}
      {portableParts ? (
        <svg width={width} height={height} overflow="hidden">{underBandNodes}{dataMarks}</svg>
      ) : (
        <>
          <defs>
            <clipPath id={plotClipId}>
              <rect x={0} y={0} width={width} height={height} />
            </clipPath>
          </defs>
          <g clipPath={`url(#${plotClipId})`}>{underBandNodes}{dataMarks}</g>
        </>
      )}
      {xScaleExtension(store.scales.x)?.chrome({
        height,
        labels: showAxes,
        colors: { separator: theme.colors.border, label: theme.colors.textSecondary }
      })}
      {axes}
      {pairedRightAxis}
      {annotationNodes}
      {resolvedForegroundGraphics}
      {store.customLayoutOverlays}
    </>
  )

  return renderToStaticMarkup(
    wrapSVG(content, {
      width: size[0], height: size[1],
      className: `stream-xy-frame${props.className ? ` ${props.className}` : ""}`,
      title: props.title, description, background: props.background,
      theme, innerTransform: `translate(${margin.left},${margin.top})`,
      innerWidth: width, innerHeight: height,
      legend,
      markCount: renderedScene.length,
      idPrefix: (props as ThemeAwareProps)._idPrefix,
    })
  )
}

// ── Helper functions for building RealtimeNodes/Edges from props ────────
