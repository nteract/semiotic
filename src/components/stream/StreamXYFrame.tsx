"use client"
import { withAudienceNoteDescriptions } from "../charts/shared/annotationAudienceText"
import type { Datum } from "../charts/shared/datumTypes"
import type * as React from "react"
import {
  forwardRef,
  lazy,
  memo,
  Suspense,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  Fragment
} from "react"
import type {
  HoverAnnotationConfig,
  HoverData,
  SceneNode,
  StreamScales,
  StreamXYFrameHandle,
  StreamXYFrameProps
} from "./types"
import { XYBrushOverlayLazy, brushTouchAction } from "./XYBrushOverlayLazy"
import { FrameInteractiveLayer } from "./FrameInteractiveLayer"
import { DataSourceAdapter } from "./DataSourceAdapter"
import { resolveThemeSemanticColors } from "../store/themeCore"
import { resolveBinBoundaries } from "./binBoundaries"
import { PipelineStore, type PipelineConfig } from "./PipelineStore"
import { useXYFrameHandle } from "./useXYFrameHandle"
import { SceneRevisionDiagnosticsObserver, useSceneRevisionDiagnostics } from "./sceneRevisionDiagnostics"
import { composeOverlays } from "./composeOverlays"
import { wrapWithCustomLayoutSelection } from "./customLayoutSelection"
import { useConfigSync, useLayoutSelectionSync } from "./streamStoreSync"
import { attachMultiHover } from "./xyMultiHover"
import { enrichDatumWithBand } from "./xySceneBuilders/ribbonScene"
import { useStalenessCheck } from "./useStalenessCheck"
import { resolveStaleness } from "./stalenessBands"
import { StalenessBadge } from "./StalenessBadge"
import { SVGOverlay, SVGUnderlay } from "./SVGOverlay"
import { collectMarginalValues } from "./MarginalGraphicsLazy"
import { useMarginalValues } from "./useMarginalValues"
import { createXYSceneSVGRenderer } from "./SceneToSVGXY"
import { isServerEnvironment } from "./isServerEnvironment"
import { useLazyFrameEngine } from "./useLazyFrameEngine"
import { xyTransitions } from "./pipelineTransitionEngine"
import { useHydration, useWasHydratingFromSSR } from "./useHydration"
import { useStableShallow } from "./useStableShallow"
import { paintCanvasPreRenderers, useUnderLayerBandRenderers } from "./underLayerBands"
import { resolveFrameSurfaceBackground } from "./canvasBackground"
import { needsInteractionCanvasPaint } from "./paintNeeds"
import { createFrameThemeColorCache, LIGHT_FRAME_THEME } from "./frameThemeColors"

export { withAlpha } from "./frameThemeColors"
import { AccessibleDataTableSlot, AriaLiveTooltip, ScreenReaderSummary, computeCanvasAriaLabel } from "./AccessibleDataTable"
import { FocusRing } from "./FocusRing"
import { useFrame } from "./useFrame"
import { useHoverRunState } from "./useHoverRunState"
import { advanceAndReport } from "./transitionEnd"
import type { ActiveTransition } from "./pipelineTransitionUtils"
import { CanvasFrameBackground, useFrameCanvasHost } from "./useCanvasFrameHost"
import { refreshIdlePulse } from "./pulseFrameRefresh"
import { idlePatternMotion, notePatternPaint, patternFrameDue } from "./patternFrameRefresh"
import { resolveFrameGraphics } from "./frameGraphics"

import { prepareCanvas, getDevicePixelRatio, syncCanvasSize, subscribeToCanvasFontInvalidation } from "./canvasSetup"
import { buildHoverData, getPointerHitRadius, resolveHistogramHoverXValue, type HoverPointerCoords } from "./hoverUtils"
import { useLegendCategoryEmission } from "./useLegendCategoryEmission"
import { filterSparseArray } from "../charts/shared/sparseArray"
import { resolveAnnotationAccessor, buildEnrichAnnotationData } from "./annotationAccessorResolver"
import { resolveFrameAutoXFormat } from "./xyDateTicks"
import { invertHeatmapBandValue } from "./heatmapBandTicks"
import { collectAnnotationAnchors } from "./xyAnnotationAnchors"
import { getXYCanvasRenderers, getXYPlugin } from "./xyPlugins/registry"
import { useEnsureXYPlugins } from "./useEnsureCustomXYRenderers"
import { paintSceneWithBackend, renderSceneElements } from "./renderBackend"
import { resolveCurveFactory } from "./renderers/canvasRenderHelpers"
import { drawCrosshair, drawLineHighlight } from "./xyCrosshair"
import { XYFrameTooltip } from "./xyDefaultTooltip"
import { observationInputType } from "../charts/shared/semanticInteractions"
import { isAnnotationActivationTarget } from "../charts/shared/annotationActivation"
import { useSemanticFrameInteractions } from "./useSemanticFrameInteractions"
import { useXYKeyboardNavigation } from "./xyKeyboardNavigation"
import { normalizeColorGradient, normalizeGradient } from "../charts/shared/gradient"
import { normalizeXYData } from "./normalizeXYData"
import { sceneHasAuthoredCursor, sceneMarkCursor, setCanvasMarkCursor, useCanvasMarkCursorCleanup } from "./sceneCursor"
import { shouldHandleFramePointer } from "./frameCursorInteraction"
import { hitXYFramePoint, rehitXYFrameCursor, xyPlotPosition } from "./xyFrameCursorInteraction"
import { AXIS_FRAME_DEFAULT_MARGIN } from "./frameDefaultMargins"
import { xyFrameLegendOptions } from "./frameLegendOptions"
import { withDisplayName } from "../charts/shared/withDisplayName"

// ── Defaults ───────────────────────────────────────────────────────────
const DEFAULT_MARGIN = AXIS_FRAME_DEFAULT_MARGIN

// Theme colors live in frameThemeColors.ts (shared across Stream Frames).
const LIGHT_THEME = LIGHT_FRAME_THEME

// The SVG hover cursor is opt-in (`crosshair.render`), so its code loads on
// the first hover of a chart that asks for it.
const HoverCursor = /* @__PURE__ */ lazy(() => import("./HoverCursor"))

// ── StreamXYFrame ──────────────────────────────────────────────────────

const StreamXYFrame = /* @__PURE__ */ withDisplayName(/* @__PURE__ */ memo(/* @__PURE__ */ forwardRef<StreamXYFrameHandle, StreamXYFrameProps>(
  function StreamXYFrame(props, ref) {
    const {
      chartType,
      runtimeMode,
      data,
      chunkThreshold,
      chunkSize,
      xAccessor,
      yAccessor,
      accessorRevision,
      colorAccessor,
      sizeAccessor,
      symbolAccessor,
      symbolMap,
      groupAccessor,
      lineDataAccessor,
      curve,
      normalize,
      baseline,
      stackOrder,
      binSize, binBoundaries: rawBoundaries, minBarWidth, binAggregation, xZones,
      binAlign,
      valueAccessor,
      arrowOfTime = "right",
      windowMode: windowModeProp,
      capacityMode,
      windowSize: windowSizeProp,
      maxCapacity,
      capacity,
      timeAccessor,
      xExtent,
      yExtent,
      invertY,
      extentPadding = 0.1,
      scalePadding,
      sizeRange,
      size: sizeProp = [500, 300],
      responsiveWidth,
      responsiveHeight,
      margin: marginProp,
      className,
      background,
      maxDevicePixelRatio,
      renderMode,
      lineStyle,
      pointStyle,
      areaStyle, xStyleSegments,
      barStyle,
      waterfallStyle,
      initialValue,
      swarmStyle,
      barColors,
      colorScheme,
      boundsAccessor,
      boundsStyle,
      y0Accessor,
      band,
      gradientFill,
      lineGradient,
      semanticLineStops,
      areaGroups,
      openAccessor,
      highAccessor,
      lowAccessor,
      closeAccessor,
      candlestickStyle,
      showAxes = true,
      axes: axesConfig,
      xLabel,
      yLabel,
      yLabelRight,
      xFormat,
      yFormat,
      axisExtent,
      tickFormatTime,
      tickFormatValue,
      hoverAnnotation,
      tooltipContent,
      customHoverBehavior: customHoverBehaviorProp,
      customClickBehavior: customClickBehaviorProp,
      onObservation,
      annotationObservationCallback,
      chartId,
      enableHover,
      hoverRadius = 30,
      tooltipMode,
      annotations,
      onAnnotationActivate,
      autoPlaceAnnotations,
      svgAnnotationRules,
      showGrid,
      legend,
      legendHoverBehavior,
      legendClickBehavior,
      legendHighlightedCategory,
      legendIsolatedCategories,
      legendPosition,
      legendLayout,
      legendCategoryAccessor,
      onCategoriesChange,
      backgroundGraphics,
      foregroundGraphics,
      interactiveGraphics,
      interactiveGraphicsLabel,
      canvasPreRenderers: authoredCanvasPreRenderers,
      svgPreRenderers: authoredSvgPreRenderers,
      title,
      categoryAccessor,
      brush,
      onBrush,
      brushExtent,
      onBrushEnd,
      decay,
      pulse,
      transition: transitionProp,
      animate,
      onTransitionEnd,
      staleness,
      frameScheduler,
      clock: clockProp,
      random: randomProp,
      seed,
      paused = false,
      suspendWhenHidden = true,
      heatmapAggregation,
      heatmapXBins,
      heatmapYBins,
      showValues,
      heatmapValueFormat,
      heatmapColorScale,
      onColorDomainChange,
      marginalGraphics,
      pointIdAccessor,
      xScaleType,
      yScaleType,
      accessibleTable = true,
      tabIndex = 0,
      description,
      summary,
      linkedCrosshairName,
      linkedCrosshairSourceId,
      customLayout,
      onLayoutError,
      layoutConfig,
      layoutSelection,
    } = props
    const { canvasPreRenderers, svgPreRenderers } = useUnderLayerBandRenderers(annotations, authoredCanvasPreRenderers, authoredSvgPreRenderers)

    const binBoundaries = useMemo(() => resolveBinBoundaries(rawBoundaries) ?? undefined, [rawBoundaries])
    const windowMode = windowModeProp ?? capacityMode ?? "sliding"
    const windowSize = windowSizeProp ?? capacity ?? 200

    const { customHoverBehavior, customClickBehavior, hasClickBehavior } =
      useSemanticFrameInteractions<HoverData>({
        customHoverBehavior: customHoverBehaviorProp,
        customClickBehavior: customClickBehaviorProp,
        onObservation,
        chartId,
        chartType: "StreamXYFrame"
      })

    // Stable per-instance prefix for SVG ids that must be unique on the
    // page (e.g. `<clipPath id>` from area `clipRect`). React's `useId`
    // produces an SSR-safe, hydration-stable string.
    const svgInstanceId = useId().replace(/:/g, "")

    // ── Frame composition (Tier A concerns; see useFrame.ts) ─────────────
    // dirtyRef is declared before useFrame so it can be threaded in for
    // the theme-change effect. XY is the only frame that inits this to
    // `false`; Ordinal/Network/Geo init to `true`. See investigation
    // note #3.
    const dirtyRef = useRef(false)
    const onTransitionEndRef = useRef(onTransitionEnd)
    onTransitionEndRef.current = onTransitionEnd
    const trackedTransitionRef = useRef<ActiveTransition | null>(null)

    // Last plot dimensions a computeScene ran at. A responsive width change
    // must re-solve the scene even mid-transition — otherwise the canvas keeps
    // the pre-measure width while the viewBox-scaled SVG overlay already
    // reflects the new width, drifting custom-layout overlays off their canvas
    // scene nodes (progressively, since the error scales with x) until the
    // transition ends.
    const lastSceneDimsRef = useRef({ w: -1, h: -1 })
    const pulseFramePendingRef = useRef(false)
    const patternMotionRef = useRef(idlePatternMotion())
    // XY resolves foreground/background locally because marginal graphics
    // use the final margin and must not invoke function props twice.
    const frame = useFrame({
      sizeProp,
      responsiveWidth,
      responsiveHeight,
      userMargin: marginProp,
      marginDefault: DEFAULT_MARGIN,
      title,
      legend,
      legendPosition,
      ...xyFrameLegendOptions(props, legend),
      animate,
      transitionProp,
      frameScheduler,
      clock: clockProp,
      random: randomProp,
      seed,
      paused,
      suspendWhenHidden,
      themeDirtyRef: dirtyRef,
    })
    // ── Hydration boundary ───────────────────────────────────────────────
    // SVG-branch gate: `isServerEnvironment || (!hydrated && wasHydratingFromSSR)`.
    //   - `isServerEnvironment` covers the Node SSR pass.
    //   - `!hydrated && wasHydratingFromSSR` covers the first client
    //      render *after* SSR rehydration, so the React tree we
    //      produce matches the server-emitted HTML byte-for-byte.
    //   - Pure CSR mounts (no SSR HTML) skip the SVG branch entirely
    //      and go straight to canvas — the SVG render would just be
    //      overwritten by the post-commit re-render anyway.
    //
    // `useCanvasFrameHost` further down handles the post-swap
    // paint kick from inside an isomorphic layout effect:
    // cancelIntroAnimation if rehydrating, mark dirtyRef, then
    // synchronously call `renderFnRef.current()` (no rAF — that
    // would defer the paint to the next frame and produce a
    // one-frame blank-canvas flash). See `HYDRATION.md` for the
    // full recipe.
    const hydrated = useHydration()
    const wasHydratingFromSSR = useWasHydratingFromSSR()

    const {
      reducedMotionRef,
      responsiveRef,
      size,
      currentTheme,
      transition,
      introEnabled,
      tableId,
      rafRef,
      renderFnRef,
      scheduleRender,
      frameRuntime,
    } = frame

    useEffect(() => subscribeToCanvasFontInvalidation(() => {
      dirtyRef.current = true
      scheduleRender()
    }), [scheduleRender])

    // XY post-expands margin to at least 60px on any side that has a
    // configured marginal graphic. Copy the hook's margin before mutating
    // so the memoized object stays clean for next render.
    let margin = frame.margin
    if (marginalGraphics) {
      const MIN_MARGINAL = 60
      const m = { ...frame.margin }
      if (marginalGraphics.top && m.top < MIN_MARGINAL) m.top = MIN_MARGINAL
      if (marginalGraphics.bottom && m.bottom < MIN_MARGINAL) m.bottom = MIN_MARGINAL
      if (marginalGraphics.left && m.left < MIN_MARGINAL) m.left = MIN_MARGINAL
      if (marginalGraphics.right && m.right < MIN_MARGINAL) m.right = MIN_MARGINAL
      margin = m
    }
    // foreground/background graphics are resolved *after* `currentScales` is
    // declared (below), so a function form can anchor to the frame's resolved
    // scales — see `resolveFrameGraphics`.

    const adjustedWidth = Math.max(1, size[0] - margin.left - margin.right)
    const adjustedHeight = Math.max(1, size[1] - margin.top - margin.bottom)
    const yAxis = axesConfig?.find(axis => axis.orient === "left")
      ?? axesConfig?.find(axis => axis.orient === "right")
    const yAxisExtent = yAxis?.extent ?? axisExtent
    const yAxisTicks = yAxis?.ticks ?? yAxis?.tickCount
    const yAxisTickValues = yAxis?.tickValues
    const safeData = useMemo(() => filterSparseArray(data), [data])

    // Determine effective hover annotation config
    const effectiveHoverAnnotation = hoverAnnotation ?? enableHover
    // An SVG cursor replaces the canvas crosshair: the overlay draws the line
    // and pips, so CSS can style and animate them.
    const cursorConfig = effectiveHoverAnnotation as HoverAnnotationConfig | undefined
    const crosshair = cursorConfig?.crosshair
    const cursorRender = typeof crosshair === "object" ? crosshair.render : undefined
    const svgCursor = Boolean(cursorRender) && cursorRender !== "canvas"

    // ── Refs ─────────────────────────────────────────────────────────────

    // Canvas refs and the lifecycle around them are installed below once this
    // family has created its store and data adapter. rAF scheduling and theme
    // change handling come from useFrame above.

    const [annotationFrame, setAnnotationFrame] = useState(0)
    const lastAnnotationFrameTimeRef = useRef(0)

    // Scales state: updated after each scene computation so SVGOverlay re-renders
    const [currentScales, setCurrentScales] = useState<StreamScales | null>(null)

    const resolvedForeground = resolveFrameGraphics(foregroundGraphics, size, margin, currentScales)
    const resolvedBackground = resolveFrameGraphics(backgroundGraphics, size, margin, currentScales)

    // Hover state: ref for canvas (sync), React state for tooltip (async)
    const hoverRef = useRef<HoverData | null>(null)
    const sceneHasAuthoredCursorRef = useRef(false)
    const hoveredNodeRef = useRef<SceneNode | null>(null)
    const lastPointerTypeRef = useRef<string | undefined>(undefined)
    const [hoverPoint, setHoverPoint] = useHoverRunState(frameRuntime.wallNow)

    // Cached theme primary — updated by the render loop. The hover handler
    // reads from here instead of re-resolving theme colors on every pointermove.
    const themePrimaryRef = useRef<string>(LIGHT_THEME.primary)
    const themeColorCacheRef = useRef(createFrameThemeColorCache())
    /** True when the interaction canvas last painted hover/highlight content. */
    const interactionHasContentRef = useRef(false)
    const sceneRevisionDiagnosticsRef = useSceneRevisionDiagnostics("StreamXYFrame")

    // Staleness state — initialized here, set by useStalenessCheck below
    const [isStale, setIsStale] = useState(false)

    // renderFnRef comes from useFrame (above).

    // ── Pipeline ─────────────────────────────────────────────────────────

    const isStreaming = runtimeMode === "streaming" || ["bar", "swarm", "waterfall"].includes(chartType)

    // animate → transition + introEnabled comes from useFrame above.

    const trackHoverRows = !!customHoverBehavior
    const pipelineConfig = useMemo((): PipelineConfig => ({
      chartType,
      runtimeMode: isStreaming ? "streaming" : "bounded",
      windowSize,
      maxCapacity,
      windowMode,
      arrowOfTime: isStreaming ? arrowOfTime : "right",
      extentPadding,
      scalePadding,
      axisExtent,
      yAxisExtent,
      yAxisTicks,
      yAxisTickValues,
      // Forward `xAccessor`/`yAccessor` even when `isStreaming` is true.
      // The store's streaming-mode resolution chain
      // (`timeAccessor || xAccessor || "time"`) already gives `timeAccessor`
      // priority for the bar/swarm/waterfall families. Streaming scatter and
      // bubble charts can therefore supply non-temporal x/y accessors.
      xAccessor,
      yAccessor,
      accessorRevision,
      timeAccessor: isStreaming ? timeAccessor : undefined,
      valueAccessor,
      colorAccessor,
      sizeAccessor,
      symbolAccessor,
      symbolMap,
      groupAccessor: groupAccessor || (lineDataAccessor ? "_lineGroup" : undefined),
      categoryAccessor,
      lineDataAccessor,
      xScaleType,
      yScaleType,
      xExtent,
      yExtent,
      invertY,
      sizeRange,
      binSize, binBoundaries, minBarWidth, binAggregation, xZones,
      binAlign,
      normalize,
      baseline,
      stackOrder,
      boundsAccessor,
      boundsStyle,
      y0Accessor,
      band,
      gradientFill: normalizeGradient(gradientFill),
      areaGroups: areaGroups ? new Set(areaGroups) : undefined,
      lineGradient: normalizeColorGradient(lineGradient),
      semanticLineStops,
      openAccessor,
      highAccessor,
      lowAccessor,
      closeAccessor,
      candlestickStyle,
      lineStyle,
      trackHoverRows,
      pointStyle,
      areaStyle, xStyleSegments,
      swarmStyle,
      waterfallStyle,
      initialValue,
      colorScheme,
      barColors,
      barStyle,
      annotations,
      decay,
      pulse,
      transition,
      introAnimation: introEnabled,
      staleness,
      clock: frameRuntime.now,
      activityClock: frameRuntime.wallNow,
      heatmapAggregation,
      heatmapXBins,
      heatmapYBins,
      showValues,
      heatmapValueFormat,
      heatmapColorScale,
      pointIdAccessor,
      curve,
      themeCategorical: currentTheme?.colors?.categorical,
      themeSemantic: resolveThemeSemanticColors(currentTheme),
      themeSequential: currentTheme?.colors?.sequential,
      themeDiverging: currentTheme?.colors?.diverging,
      customLayout,
      onLayoutError,
      layoutConfig,
      layoutMargin: margin,
    }), [chartType, isStreaming, windowSize, maxCapacity, windowMode, arrowOfTime, extentPadding, scalePadding, axisExtent, yAxisExtent, yAxisTicks, yAxisTickValues, xAccessor, yAccessor, accessorRevision, timeAccessor, valueAccessor, colorAccessor, sizeAccessor, symbolAccessor, symbolMap, groupAccessor, lineDataAccessor, categoryAccessor, xScaleType, yScaleType, xExtent, yExtent, invertY, sizeRange, binSize, binBoundaries, minBarWidth, binAggregation, xZones, binAlign, normalize, baseline, stackOrder, boundsAccessor, boundsStyle, y0Accessor, band, gradientFill, areaGroups, lineGradient, semanticLineStops, openAccessor, highAccessor, lowAccessor, closeAccessor, candlestickStyle, lineStyle, trackHoverRows, pointStyle, areaStyle, xStyleSegments, swarmStyle, waterfallStyle, initialValue, colorScheme, barColors, barStyle, annotations, decay, pulse, transition, introEnabled, staleness, frameRuntime.now, frameRuntime.wallNow, heatmapAggregation, heatmapXBins, heatmapYBins, showValues, heatmapValueFormat, heatmapColorScale, pointIdAccessor, curve, currentTheme, customLayout, onLayoutError, layoutConfig, margin])

    // Stabilize the config reference so inline-object / inline-array
    // props don't shed identity on every parent render. Without this
    // the `updateConfig` effect would depend on raw `pipelineConfig`
    // and re-fire every render → dirty + scheduleRender → rAF render
    // loop fires `setAnnotationFrame((f) => f + 1)` → React re-renders
    // → pipelineConfig recomputes (inline ref again) → the cycle trips
    // React 19's "Maximum update depth exceeded" guard. See
    // `useStableShallow.ts` for why a one-level shallow compare is
    // enough for the typical config shape (primitives, sub-objects of
    // primitives, primitive arrays).
    const stablePipelineConfig = useStableShallow(pipelineConfig)

    const storeRef = useRef<PipelineStore | null>(null)
    if (!storeRef.current) {
      storeRef.current = new PipelineStore(stablePipelineConfig)
    }

    // scheduleRender comes from useFrame above.

    const emitLegendCategories = useLegendCategoryEmission(storeRef, legendCategoryAccessor, onCategoriesChange, store => store.getData())
    const colorDomainEmissionRef = useRef({ onColorDomainChange, chartType })
    const previousColorDomainRef = useRef<[number, number] | null | undefined>(undefined)
    colorDomainEmissionRef.current = { onColorDomainChange, chartType }
    const emitColorDomain = useCallback(() => {
      const { onColorDomainChange, chartType } = colorDomainEmissionRef.current
      if (!onColorDomainChange || chartType !== "heatmap") return
      let min = Infinity
      let max = -Infinity
      for (const node of storeRef.current?.scene ?? []) {
        if (node.type !== "heatcell") continue
        const value = Number(node.value ?? (node.datum as Datum | undefined)?.value)
        if (!Number.isFinite(value)) continue
        if (value < min) min = value
        if (value > max) max = value
      }
      const next: [number, number] | null = Number.isFinite(min) && Number.isFinite(max)
        ? [min, max]
        : null
      const previous = previousColorDomainRef.current
      if (previous === null && next === null) return
      if (previous && next && previous[0] === next[0] && previous[1] === next[1]) return
      previousColorDomainRef.current = next
      onColorDomainChange(next)
    }, [])

    useEnsureXYPlugins(chartType, customLayout, dirtyRef, scheduleRender, storeRef)
    useConfigSync(storeRef, stablePipelineConfig, dirtyRef, scheduleRender)
    const transitionEnginePendingRef = useLazyFrameEngine(Boolean(transition), xyTransitions, "XY transition engine", () => {
      dirtyRef.current = true
      scheduleRender()
    })

    // Bridge the resolved custom-layout selection into the scene store +
    // repaint. See useLayoutSelectionSync for why this is a legitimate
    // React→canvas sync (selection is React-assembled), not a store relay.
    useLayoutSelectionSync(storeRef, layoutSelection, dirtyRef, scheduleRender)

    // Theme-change repaint (clearCSSColorCache + dirty + scheduleRender)
    // is handled by useFrame above when themeDirtyRef is provided.

    // ── DataSourceAdapter ────────────────────────────────────────────────

    const dataInteractionRef = useRef<(resetFocus?: boolean) => void>(() => {})
    const invalidateInteraction = useCallback((resetFocus?: boolean) => dataInteractionRef.current(resetFocus), [])
    // A push stream's hover goes stale when its window changes. A controlled array re-hits after its rebuild instead.
    useEffect(() => { if (data === undefined) invalidateInteraction() }, [data, windowSize, windowMode, maxCapacity, invalidateInteraction])
    const adapterRef = useRef<DataSourceAdapter | null>(null)
    if (!adapterRef.current) {
      adapterRef.current = new DataSourceAdapter((changeset) => {
        const store = storeRef.current
        if (!store) return
        const needsRender = store.ingest(changeset)
        if (needsRender) {
          if (!changeset.bounded && !changeset.boundedAppend) dataInteractionRef.current()
          dirtyRef.current = true
          // Legend-category emission deferred to the post-computeScene path
          // in the render loop — that's the single canonical emit point per
          // data change, already rAF-throttled. Calling here too would scan
          // the full buffer twice per push at high streaming frequencies.
          scheduleRender()
        }
      }, { chunkThreshold, chunkSize })
    }

    // Update chunk options on the existing adapter when props change
    useEffect(() => {
      adapterRef.current?.updateChunkOptions({ chunkThreshold, chunkSize })
    }, [chunkThreshold, chunkSize])

    // ── Push API (ref handle) ────────────────────────────────────────────

    useXYFrameHandle(ref, {
      storeRef,
      adapterRef,
      dirtyRef,
      scheduleRender,
      invalidateInteraction
    })

    // ── Controlled data prop ─────────────────────────────────────────────

    useEffect(() => {
      if (!data) return
      adapterRef.current?.setBoundedData(normalizeXYData(safeData, lineDataAccessor))
    }, [data, safeData, lineDataAccessor])

    const { marginalXValues, marginalYValues, refreshMarginalValues } = useMarginalValues(
      storeRef,
      marginalGraphics,
      safeData,
      xAccessor,
      yAccessor,
    )

    const { canvasRef, interactionCanvasRef, resolutionDirtyRef } = useFrameCanvasHost(frame, {
      storeRef,
      dirtyRef,
      hydrated,
      wasHydratingFromSSR,
      maxDevicePixelRatio,
      // maxDevicePixelRatio is handled as resolution-only dirty by the host —
      // do not put it here or zoom/cap changes would rebuild the scene graph.
      canvasPaintDependencies: [chartType, adjustedWidth, adjustedHeight, showAxes, background, backgroundGraphics, lineStyle, renderMode, canvasPreRenderers, scheduleRender],
    })

    // ── Hover handlers ───────────────────────────────────────────────────
    // hoverHandlerRef + hoverLeaveRef + onPointerMove/Leave + cleanup all
    // come from useFrame above; frame still owns the closure bodies.
    const {
      hoverHandlerRef,
      hoverLeaveRef,
      onPointerMove,
      onPointerLeave,
      flushPointerMove,
      pointerStateRef
    } = frame

    const clearHover = () => {
      if (!hoverRef.current) return
      hoverRef.current = null
      hoveredNodeRef.current = null
      setHoverPoint(null)
      customHoverBehavior?.(null)
      scheduleRender()
    }

    const pointerHoverData = (datum: Datum, x: number, y: number, store: PipelineStore) => {
      const scale = store.scales?.x
      const domainX = typeof scale?.invert === "function" ? invertHeatmapBandValue(scale, x) : undefined
      const xValue = chartType === "bar" ? resolveHistogramHoverXValue(datum, domainX) : domainX
      return buildHoverData(datum, x, y, xValue != null ? { xValue, xPx: x } : undefined)
    }

    hoverHandlerRef.current = (e: HoverPointerCoords, refresh = false) => {
      const canvas = canvasRef.current
      if (!canvas) return
      const point = xyPlotPosition(canvas, e, margin, adjustedWidth, adjustedHeight)
      if (!point) {
        setCanvasMarkCursor(canvas)
        if (effectiveHoverAnnotation) clearHover()
        return
      }

      const store = storeRef.current
      if (!store || store.scene.length === 0) {
        onPointerLeave()
        return
      }

      // Hit test against scene graph — use quadtree for O(log n) point lookup when available
      const hitRadius = getPointerHitRadius(hoverRadius, e.pointerType)
      const hit = hitXYFramePoint(store, point, hitRadius)
      setCanvasMarkCursor(canvas, sceneMarkCursor(hit?.node))
      if (!effectiveHoverAnnotation) return
      const isMulti = tooltipMode === "multi"

      // Without a hit, only multi-tooltip (hover-anywhere) mode has anything
      // to show — series values across the plot. Otherwise
      // there's nothing under the cursor and we clear.
      if (!hit && !isMulti) {
        clearHover()
        return
      }

      // In multi mode, anchor the hover to the cursor regardless of whether a
      // node was hit. Using `hit.x/hit.y` would snap to the nearest top-path
      // sample whenever findNearestNode succeeds, producing a visible jump as
      // the cursor passes data points. The real hit's `node` is still used
      // below for highlight tracking.
      const posX = isMulti || !hit ? point.x : hit.x
      const posY = isMulti || !hit ? point.y : hit.y

      // Band enrichment: when band(s) are configured, evaluate accessors
      // on the hovered datum and attach `datum.band` / `datum.bands` so
      // user tooltip functions and the default-tooltip band rows can
      // read the envelope values directly. Shallow-merge so we don't
      // mutate the original data row.
      const hitDatum = hit?.datum
        ? enrichDatumWithBand(hit.datum, store.resolvedRibbons)
        : {}
      let hover = pointerHoverData(hitDatum, posX, posY, store)

      // Multi-tooltip mode: attach every series value at this x. Padding
      // outside the data snaps to the first/last sample. The theme primary is
      // cached from the render loop so rows without a color of their own
      // don't re-read computed styles on every pointermove.
      if (isMulti) {
        hover = attachMultiHover(hover, store, props, themePrimaryRef.current,
          Math.max(hitRadius, adjustedWidth), hit?.x)
      }

      // Hover-anywhere with no real hit and no series to read is nothing to
      // show — clear instead of rendering an empty tooltip at the cursor.
      if (!hit && !hover.allSeries?.length) {
        clearHover()
        return
      }

      hoverRef.current = hover
      hoveredNodeRef.current = hit?.node ?? null
      setHoverPoint(hover)
      // Hover paint lives on the interaction canvas / tooltip — do not dirty
      // the retained scene (avoids replaying transitions on every move).
      // Selection restyle flows through React state → style fn → useConfigSync.
      if (!refresh) customHoverBehavior?.(hover)
      scheduleRender()
    }

    hoverLeaveRef.current = () => {
      setCanvasMarkCursor(canvasRef.current)
      clearHover()
    }

    useCanvasMarkCursorCleanup(canvasRef)

    // pointermove coalescing + onPointerLeave come from useFrame above.

    // ── Click handler (for click-to-lock crosshair, etc.) ──────────────

    const clickHandlerRef = useRef<(e: React.MouseEvent) => void>(() => {})
    clickHandlerRef.current = (e: React.MouseEvent) => {
      if (isAnnotationActivationTarget(e.target)) return
      if (!customClickBehavior) return
      flushPointerMove(e)
      const canvas = canvasRef.current
      if (!canvas) return
      const point = xyPlotPosition(canvas, e, margin, adjustedWidth, adjustedHeight)
      if (!point) {
        customClickBehavior(null)
        return
      }
      const store = storeRef.current
      if (!store || store.scene.length === 0) { customClickBehavior(null); return }
      const hitRadius = getPointerHitRadius(hoverRadius, lastPointerTypeRef.current)
      const hit = hitXYFramePoint(store, point, hitRadius)
      if (!hit) { customClickBehavior(null); return }
      customClickBehavior(pointerHoverData(hit.datum || {}, hit.x, hit.y, store), {
        type: "activate",
        inputType: observationInputType(lastPointerTypeRef.current)
      })
    }
    const onClick = useCallback(
      (e: React.MouseEvent) => clickHandlerRef.current(e),
      []
    )

    // ── Keyboard navigation ───────────────────────────────────────────

    const { kbFocusIndexRef, focusedNavPointRef, onKeyDown, onBlur, clearFocus, refreshKeyboardFocus } =
      useXYKeyboardNavigation({
        clearPointerHover: onPointerLeave,
        storeRef,
        hoverRef,
        hoveredNodeRef,
        setHoverPoint,
        customHoverBehavior,
        customClickBehavior,
        scheduleRender,
        decorateHover: tooltipMode === "multi" || chartType === "bar"
          ? (hover, store) => {
              if (chartType === "bar") {
                hover = {
                  ...hover,
                  xValue: resolveHistogramHoverXValue(hover.data, store.scales?.x.invert?.(hover.x)),
                  xPx: hover.x
                }
              }
              return tooltipMode === "multi"
                ? attachMultiHover(hover, store, props, themePrimaryRef.current, adjustedWidth, hover.x)
                : hover
            }
          : undefined
      })

    // Clear keyboard focus on mouse interaction; reuses the rAF-coalesced
    // hover path so the per-frame work cap still applies.
    dataInteractionRef.current = (resetFocus = false) => {
      if (resetFocus) clearFocus()
      else if (kbFocusIndexRef.current < 0 && hoverRef.current) onPointerLeave()
    }

    const onPointerMoveWrapped = useCallback((e: React.PointerEvent) => {
      if (!shouldHandleFramePointer(
        pointerStateRef, e, Boolean(effectiveHoverAnnotation),
        sceneHasAuthoredCursorRef.current, canvasRef.current
      )) return
      lastPointerTypeRef.current = e.pointerType
      kbFocusIndexRef.current = -1
      focusedNavPointRef.current = null
      onPointerMove(e)
    }, [canvasRef, effectiveHoverAnnotation, focusedNavPointRef, kbFocusIndexRef, onPointerMove, pointerStateRef])

    const onMouseMoveFallback = useCallback((e: React.MouseEvent) => {
      if (!shouldHandleFramePointer(
        pointerStateRef, e, Boolean(effectiveHoverAnnotation),
        sceneHasAuthoredCursorRef.current, canvasRef.current, "mouse"
      )) return
      lastPointerTypeRef.current = "mouse"
      kbFocusIndexRef.current = -1
      focusedNavPointRef.current = null
      onPointerMove({ clientX: e.clientX, clientY: e.clientY, pointerType: "mouse" })
    }, [canvasRef, effectiveHoverAnnotation, focusedNavPointRef, kbFocusIndexRef, onPointerMove, pointerStateRef])

    const onPointerDown = useCallback((e: React.PointerEvent) => {
      lastPointerTypeRef.current = e.pointerType
    }, [])

    // ── Render function ──────────────────────────────────────────────────

    renderFnRef.current = () => {
      rafRef.current = null
      if (!frameRuntime.isActive) return
      const canvas = canvasRef.current
      const interactionCanvas = interactionCanvasRef.current
      if (!canvas || !interactionCanvas) return

      const store = storeRef.current
      if (!store) return
      // Preserve the previous scene until the engine can snapshot it, including
      // when transitions are enabled after mount. Hydration's initial paint
      // cancels its intro; subsequent updates must still wait for the engine.
      if (transitionEnginePendingRef.current && !(wasHydratingFromSSR && lastSceneDimsRef.current.w === -1)) return

      const now = frameRuntime.now()

      // Advance transition animation (before scene rebuild)
      // When reduced motion is active, skip animation — treat as instant
      // Fast-forward transitions when reduced motion is active so target positions
      // are applied immediately and transition state is cleared properly
      const transitionWasActive = store.activeTransition != null
      const transitionActive = advanceAndReport(
        store, reducedMotionRef.current ? Infinity : now, trackedTransitionRef, onTransitionEndRef.current
      )
      const isTransitioning = reducedMotionRef.current ? false : transitionActive

      // A responsive resize must re-solve the scene at the new dimensions even
      // mid-transition, so canvas scene nodes and the viewBox-scaled SVG overlay
      // stay aligned (otherwise custom-layout overlays drift off their nodes
      // until the transition ends).
      const dimsChanged = store.scalePlanAnimating || // an easing x scale re-solves like a resize
        lastSceneDimsRef.current.w !== adjustedWidth || lastSceneDimsRef.current.h !== adjustedHeight

      // Use frame-start state so the terminal transition snap is painted.
      // resolutionDirty (browser zoom / maxDevicePixelRatio) re-rasterizes only —
      // it must not force a scene rebuild.
      const needsResolutionRepaint = resolutionDirtyRef.current
      const needsDataRepaint = dirtyRef.current || transitionWasActive || dimsChanged
      const transitionFinishedThisFrame = transitionWasActive && !transitionActive
      // A custom-layout restyle mutates scene styles in place (no rebuild) and
      // asks for a repaint via this flag — OR'd into the paint gate below, but
      // NOT into the scene-recompute gate, so the restyle isn't overwritten.
      const stylePaintPending = store.consumeStylePaintPending()
      let computedSceneThisFrame = false
      const updateResult = store.getLastUpdateResult()
      const sceneRevisionCheck = sceneRevisionDiagnosticsRef.current.beforeCompute(updateResult, isTransitioning)

      // Compute scene graph (scales + scene nodes) — when data changed, or when
      // the dimensions changed (the latter wins over an active transition).
      if ((dirtyRef.current || dimsChanged) && (!isTransitioning || dimsChanged)) {
        store.computeScene({ width: adjustedWidth, height: adjustedHeight })
        refreshKeyboardFocus()
        // A controlled parent may recreate data when observing hover. Refresh
        // the hit against the new scene without feeding that observation back.
        if (kbFocusIndexRef.current < 0 && hoverRef.current && pointerStateRef.current.inside) {
          hoverHandlerRef.current(pointerStateRef.current, true)
        }
        lastSceneDimsRef.current = { w: adjustedWidth, h: adjustedHeight }
        computedSceneThisFrame = true
        emitLegendCategories()
        emitColorDomain()
      }
      if (computedSceneThisFrame || stylePaintPending) {
        sceneHasAuthoredCursorRef.current = sceneHasAuthoredCursor(store.scene)
        if (!sceneHasAuthoredCursorRef.current) setCanvasMarkCursor(canvas)
      }
      if (
        sceneHasAuthoredCursorRef.current &&
        (transitionWasActive || computedSceneThisFrame || stylePaintPending)
      ) {
        rehitXYFrameCursor({
          canvas, pointer: pointerStateRef.current, store, margin,
          width: adjustedWidth, height: adjustedHeight, hoverRadius,
          geometryMoved: transitionWasActive || computedSceneThisFrame
        })
      }
      sceneRevisionDiagnosticsRef.current.afterCompute(sceneRevisionCheck, computedSceneThisFrame, dimsChanged)

      const pulseRefresh = refreshIdlePulse(store, now, computedSceneThisFrame, pulseFramePendingRef)
      const dpr = getDevicePixelRatio(maxDevicePixelRatio, size)

      // Canvas geometry is host lifecycle, not interaction-paint state. Keep
      // both stacked layers aligned on the initial synchronous mount paint,
      // responsive resizes, and DPR changes even when hover is disabled or no
      // pointer has entered the chart yet.
      const { resized: backingStoreChanged } = syncCanvasSize(canvas, size, dpr)
      syncCanvasSize(interactionCanvas, size, dpr)

      const theme = themeColorCacheRef.current.resolve(canvas)
      // Cache the theme primary for the hover handler — avoids re-running
      // getComputedStyle on every pointermove event at high pointer rates.
      themePrimaryRef.current = theme.primary

      // Staleness check (used by both canvases). `resolveStaleness`
      // handles both the binary flip and the graded (banded) ramp.
      const idleMs = store.activity.elapsed()
      const resolvedStaleness = resolveStaleness(staleness, idleMs)
      const currentlyStale = staleness && resolvedStaleness.isStale

      // ── Data canvas: repaint when data/props changed, restyle/pulse, or resolution-only ─
      if (needsDataRepaint || stylePaintPending || pulseRefresh.changed || needsResolutionRepaint || backingStoreChanged || patternFrameDue(patternMotionRef.current, now)) {
        const ctx = prepareCanvas(canvas, size, margin, dpr)
        if (ctx) {
          ctx.clearRect(-margin.left, -margin.top, size[0], size[1])

          if (staleness && resolvedStaleness.alpha < 1) {
            ctx.globalAlpha = resolvedStaleness.alpha
          }

          // Keep the mark canvas transparent: the SVG surface and grid
          // underneath it own the background, so gridlines cannot cover marks.

          // Clip and render data marks
          ctx.save()
          if (typeof ctx.rect === "function") {
            ctx.beginPath()
            ctx.rect(0, 0, adjustedWidth * (store.introReveal ?? 1), adjustedHeight)
            ctx.clip()
          }

          // Pre-renderers (under-layer bands, then e.g. connecting lines under points)
          paintCanvasPreRenderers(ctx, canvasPreRenderers, store.scene, store.scales, { width: adjustedWidth, height: adjustedHeight })

          // When customLayout is provided, the user can emit any node type.
          // Use the "custom" renderer set (every renderer, each self-filtering)
          // regardless of chartType so a layout that emits, e.g., rects on a
          // chartType="line" frame still draws.
          const renderers = getXYCanvasRenderers(chartType, Boolean(customLayout))
          notePatternPaint(patternMotionRef.current, now, paintSceneWithBackend({
            context: ctx,
            nodes: store.scene,
            renderMode,
            pixelRatio: dpr, now: reducedMotionRef.current ? undefined : now,
            resolveCurve: resolveCurveFactory, dataStateLooks: currentTheme.dataStates,
            paintBuiltIn: (nodes) => {
              if (!renderers || !store.scales) return
              for (const renderer of renderers) {
                renderer(ctx, nodes, store.scales, { width: adjustedWidth, height: adjustedHeight })
              }
            }
          }))

          ctx.restore()

          if (staleness && resolvedStaleness.alpha < 1) {
            ctx.globalAlpha = 1
          }
        }
      }

      // ── Interaction canvas: only when hover / highlight is active ──
      // Idle transition/pulse frames skip clear+draw on the interaction
      // layer. When hover ends, `interactionHasContentRef` forces one
      // clear so the previous crosshair does not stick.
      const hasHoverOverlay =
        Boolean(effectiveHoverAnnotation && hoverRef.current && store.scales) && !svgCursor
      const highlightEntry = hoveredNodeRef.current && Array.isArray(hoverAnnotation)
        ? hoverAnnotation.find(a => a && typeof a === "object" && a.type === "highlight")
        : undefined
      const interactionActive = hasHoverOverlay || Boolean(highlightEntry)
      const needsInteractionRepaint = needsInteractionCanvasPaint(
        interactionActive,
        interactionHasContentRef.current
      )
      if (needsInteractionRepaint) {
        const ictx = prepareCanvas(interactionCanvas, size, margin, dpr)
        if (ictx) {
          // Clear previous frame (crosshair, highlights, etc.)
          ictx.clearRect(-margin.left, -margin.top, size[0], size[1])

          // Crosshair on hover
          if (hasHoverOverlay && hoverRef.current) {
            const config: HoverAnnotationConfig =
              typeof effectiveHoverAnnotation === "object" ? effectiveHoverAnnotation : {}
            drawCrosshair(
              ictx,
              hoverRef.current,
              adjustedWidth,
              adjustedHeight,
              config,
              hoveredNodeRef.current,
              theme
            )
          }

          // Line highlight on hover
          if (highlightEntry && hoveredNodeRef.current) {
            drawLineHighlight(ictx, store.scene, hoveredNodeRef.current, highlightEntry, theme)
          }
        }
        interactionHasContentRef.current = interactionActive
      }

      // ── Update canvas aria-label imperatively after scene changes ──
      if (needsDataRepaint && canvas) {
        canvas.setAttribute("aria-label", computeCanvasAriaLabel(store.scene, chartType + " chart"))
      }

      // ── React state updates ──────────────────────────────────────────
      const wasDirty = dirtyRef.current
      // If a prop/layout/size change arrives while a transition is active,
      // computeScene is deferred. Keep the dirty flag set so
      // the next non-transition frame applies the new responsive dimensions
      // instead of leaving canvas scene nodes and SVG overlays out of sync.
      dirtyRef.current = wasDirty && isTransitioning && !computedSceneThisFrame
      // Resolution-only repaints are complete once prepareCanvas ran above.
      resolutionDirtyRef.current = false

      // Push scales into React state so SVGOverlay renders axes/grid
      if (wasDirty || dimsChanged) {
        // A rebuilt scale can change mapping or tick intervals without changing
        // domain/range endpoints (linear → log, or numeric → calendar time).
        if (currentScales !== store.scales) {
          setCurrentScales(store.scales)
        }

        if (marginalGraphics) {
          refreshMarginalValues(store.getData())
        }
      }

      // Trigger React re-render for SVG annotations and custom-layout overlays.
      // CustomLayout overlays are stored on PipelineStore during computeScene;
      // without this, responsive first paint can leave the canvas scene at the
      // latest measured width while overlay glyphs remain from the prior solve
      // until another React state change happens.
      // During transitions, scene nodes are interpolated imperatively on the
      // store between React renders. Throttle overlay invalidation so SVG
      // annotations track the canvas without asking React to reconcile at 60Hz.
      const hasSvgOverlayContent = (annotations && annotations.length > 0) || customLayout
      const wantsAnnotationFrame = hasSvgOverlayContent && (computedSceneThisFrame || transitionWasActive)
      if (
        (transitionWasActive && (showAxes || showGrid) && !store.activeTransition?.intro) ||
        wantsAnnotationFrame &&
        (computedSceneThisFrame || transitionFinishedThisFrame ||
          now - lastAnnotationFrameTimeRef.current >= 33)
      ) {
        setAnnotationFrame(f => f + 1)
        lastAnnotationFrameTimeRef.current = now
      }

      // Update staleness React state for badge
      if (staleness?.showBadge) {
        setIsStale(!!currentlyStale)
      }

      // Continue transitions and active pulse frames.
      const needsContinuation = isTransitioning || store.activeTransition != null || pulseRefresh.pending || store.scalePlanAnimating || patternMotionRef.current.animating
      if (needsContinuation) {
        scheduleRender()
      }
    }

    // Staleness check timer
    useStalenessCheck(staleness, storeRef, dirtyRef, scheduleRender, isStale, setIsStale)

    // ── Auto-detect date x-axis formatting ──────────────────────────────
    const autoDateXFormat = useMemo(
      () => (xFormat || tickFormatTime ? undefined : resolveFrameAutoXFormat(storeRef.current, currentScales, isStreaming)),
      [xFormat, tickFormatTime, currentScales, isStreaming]
    )

    const effectiveXFormat: StreamXYFrameProps["xFormat"] = xFormat || (tickFormatTime as StreamXYFrameProps["xFormat"]) || (autoDateXFormat as StreamXYFrameProps["xFormat"])

    // ── Keyboard focus ring ──────────────────────────────────────────────

    const fnp = focusedNavPointRef.current
    const focusRing = (
      <FocusRing
        active={kbFocusIndexRef.current >= 0}
        hoverPoint={hoverPoint}
        margin={margin}
        size={size}
        shape={fnp?.shape}
        width={fnp?.w}
        height={fnp?.h}
      />
    )

    // ── Annotation accessor resolution ─────────────────────────────────
    // SVGOverlay needs string keys to look up coordinates in
    // annotationData. When accessors are functions, we bake resolved
    // values under synthetic keys. Priority: string accessor →
    // function accessor (resolved) → string fallback
    // (timeAccessor/valueAccessor) → function fallback (resolved) →
    // undefined.
    //
    // Helpers live in `./annotationAccessorResolver` so
    // StreamOrdinalFrame can share the same plumbing.
    const xResolved = resolveAnnotationAccessor(xAccessor, timeAccessor, "__semiotic_resolvedX", "__semiotic_resolvedTime")
    const yResolved = resolveAnnotationAccessor(yAccessor, valueAccessor, "__semiotic_resolvedY", "__semiotic_resolvedValue")
    const annXAccessor = xResolved.key
    const annYAccessor = yResolved.key
    const hasAnnotations = (annotations && annotations.length > 0) || false
    const enrichAnnotationData = buildEnrichAnnotationData(xResolved, yResolved, hasAnnotations)
    const directLabelDescriptionId = annotations?.some((a) => a._directLabel || a._directLabelRequest)
      ? `${tableId}-direct-labels`
      : undefined

    const overlaySize = { width: adjustedWidth, height: adjustedHeight, totalWidth: size[0], totalHeight: size[1], margin }
    const tickMotion = reducedMotionRef.current ? undefined : xyTransitions.get()?.tickMotion(storeRef.current?.activeTransition)
    const overlayAxes = { tickMotion, showAxes, axes: axesConfig, axisExtent, showGrid, yFormat: yFormat || (tickFormatValue as StreamXYFrameProps["yFormat"]) }

    function renderOverlay({
      foregroundGraphics: foreground, ...layout
    }: Pick<React.ComponentProps<typeof SVGOverlay>,
      "scales" | "foregroundGraphics" | "xFormat" | "xValues" | "yValues" | "legend" |
      "annotationFrame" | "underlayRendered" | "canvasObscuresUnderlay">) {
      return <SVGOverlay
        decorative
        {...overlaySize}
        title={title} description={description} directLabelDescriptionId={directLabelDescriptionId}
        {...overlayAxes}
        xLabel={xLabel} yLabel={yLabel} yLabelRight={yLabelRight}
        legendHoverBehavior={legendHoverBehavior} legendClickBehavior={legendClickBehavior}
        legendHighlightedCategory={legendHighlightedCategory} legendIsolatedCategories={legendIsolatedCategories}
        legendPosition={legendPosition} legendLayout={legendLayout}
        foregroundGraphics={composeOverlays(foreground, wrapWithCustomLayoutSelection(storeRef.current?.customLayoutOverlays, layoutSelection ?? null))}
        marginalGraphics={marginalGraphics} annotations={annotations}
        onAnnotationActivate={onAnnotationActivate} onObservation={annotationObservationCallback ?? onObservation}
        chartId={chartId} chartType="StreamXYFrame" autoPlaceAnnotations={autoPlaceAnnotations}
        svgAnnotationRules={svgAnnotationRules} xAccessor={annXAccessor} yAccessor={annYAccessor}
        annotationData={enrichAnnotationData(storeRef.current?.getData())}
        pointNodes={collectAnnotationAnchors(storeRef.current?.scene)}
        curve={typeof curve === "string" ? curve : undefined}
        linkedCrosshairName={linkedCrosshairName} linkedCrosshairSourceId={linkedCrosshairSourceId}
        {...layout}
      />
    }
    const ariaLabel = description || (typeof title === "string" ? title : "XY chart")

    function renderAccessibleData(scene: PipelineStore["scene"], sceneRevision?: number) {
      return <>
        <AccessibleDataTableSlot accessibleTable={accessibleTable} scene={scene} sceneRevision={sceneRevision}
          chartType={chartType + " chart"} tableId={tableId} chartTitle={typeof title === "string" ? title : undefined} />
        <ScreenReaderSummary summary={withAudienceNoteDescriptions(summary, annotations, autoPlaceAnnotations)} />
      </>
    }
    const frameClassName = `stream-xy-frame${className ? ` ${className}` : ""}`
    const frameStyle: React.CSSProperties = {
      position: "relative",
      fontFamily: "var(--semiotic-font-family, sans-serif)",
      width: responsiveWidth ? "100%" : size[0],
      height: responsiveHeight ? "100%" : size[1],
    }

    // ── SSR + hydration path: render SVG instead of canvas ─────────────
    //
    // Fires on the server pass (so the framework gets pre-rendered SVG
    // it can ship as initial HTML) AND on the first client render
    // *after SSR hydration* (so the markup matches what the server
    // emitted, and React's hydration check passes). Pure CSR mounts —
    // where `getServerSnapshot` was never called and there's no
    // server HTML to match — go straight to the canvas branch and
    // skip the wasted SVG render that would be overwritten on the
    // post-commit re-render anyway.
    //
    // After the post-hydration re-render (`hydrated === true`),
    // control falls through to the canvas branch below — same DOM
    // root, the inner content is reconciled.

    // A heatmap legend reads its domain from the built scene. Resolving it in
    // both render paths keeps SSR, hydration, and canvas paints identical.
    const resolveSceneLegend = (store: PipelineStore | null) =>
      (store && getXYPlugin(chartType)?.resolveLegend?.(legend, store.scene, stablePipelineConfig)) ?? legend

    if (isServerEnvironment || (!hydrated && wasHydratingFromSSR)) {
      // Compute scene synchronously for server rendering
      const store = storeRef.current
      if (store && data) {
        store.ingest({
          inserts: normalizeXYData(safeData, lineDataAccessor),
          bounded: true
        })
        store.computeScene({ width: adjustedWidth, height: adjustedHeight })
        // The SVG branch (server render and the hydration pass that must
        // match it) paints the final state; an intro only runs on canvas.
        store.cancelIntroAnimation()
      }

      const scene = store?.scene ?? []
      const scales = store?.scales ?? null
      // SSR has no `currentScales` state — re-resolve graphics with the scene's
      // synchronously-computed scales so server overlays anchor correctly too.
      const ssrForeground = resolveFrameGraphics(foregroundGraphics, size, margin, scales)
      const ssrBackground = resolveFrameGraphics(backgroundGraphics, size, margin, scales)
      const ssrSurface = resolveFrameSurfaceBackground({
        background,
        hasBackgroundGraphics: Boolean(backgroundGraphics),
        themeBackground: currentTheme?.colors.background,
      })
      const plotClipId = `${svgInstanceId}-plot-clip`

      // SSR: compute date format from SSR-computed scales (currentScales is null in SSR)
      const ssrXFormat: StreamXYFrameProps["xFormat"] =
        effectiveXFormat || (resolveFrameAutoXFormat(store, scales, isStreaming) as StreamXYFrameProps["xFormat"])

      const ssrMarginal = marginalGraphics && store
        ? collectMarginalValues(store.getData(), xAccessor, yAccessor)
        : { xValues: [] as number[], yValues: [] as number[] }

      return (
        <div
          // `responsiveRef` is attached on both the SVG and canvas
          // branches so the ResizeObserver in `useResponsiveSize` latches
          // on at first commit. Without it, the observer would only
          // attach after hydration flips to the canvas branch — and
          // because the observer's useEffect deps don't include the ref,
          // it would never re-run to see the now-attached element.
          ref={responsiveRef}
          className={frameClassName}
          role="group"
          aria-label={ariaLabel}
          style={frameStyle}
        >
          {renderAccessibleData(scene)}
          <div role="img" aria-label={ariaLabel} aria-describedby={directLabelDescriptionId}>
          <svg role="presentation"
            xmlns="http://www.w3.org/2000/svg"
            width={size[0]}
            height={size[1]}
            style={{ position: "absolute", left: 0, top: 0 }}
          >
            <defs>
              <clipPath id={plotClipId}>
                <rect width={adjustedWidth} height={adjustedHeight} />
              </clipPath>
            </defs>
            {ssrSurface && (
              <rect x={0} y={0} width={size[0]} height={size[1]} fill={ssrSurface} />
            )}
            <g transform={`translate(${margin.left},${margin.top})`}>
              {ssrBackground}
            </g>
            <g transform={`translate(${margin.left},${margin.top})`} clipPath={`url(#${plotClipId})`}>
              {svgPreRenderers && scales && svgPreRenderers.map((renderer, ri) => (
                <Fragment key={`svgpre-${ri}`}>{renderer(scene, scales, { width: adjustedWidth, height: adjustedHeight })}</Fragment>
              ))}
              {renderSceneElements(
                scene, renderMode, createXYSceneSVGRenderer(svgInstanceId, hoverRadius),
                { resolveCurve: resolveCurveFactory, dataStateLooks: currentTheme.dataStates }
              ).filter(Boolean)}
            </g>
          </svg>
          {renderOverlay({
            scales, xFormat: ssrXFormat, foregroundGraphics: ssrForeground, legend: resolveSceneLegend(store),
            xValues: ssrMarginal.xValues, yValues: ssrMarginal.yValues, annotationFrame: 0
          })}
          </div>
        </div>
      )
    }

    // ── Render ───────────────────────────────────────────────────────────
    const sceneLegend = resolveSceneLegend(storeRef.current)

    const pointerHandlers = {
      onPointerMove: onPointerMoveWrapped,
      onMouseMove: onMouseMoveFallback,
      onPointerLeave,
      onMouseLeave: onPointerLeave,
      onPointerDown: effectiveHoverAnnotation || hasClickBehavior ? onPointerDown : undefined,
      onClick: hasClickBehavior ? onClick : undefined
    }

    return (
      <div
        ref={responsiveRef}
        className={frameClassName}
        role="group"
        aria-label={ariaLabel}
        tabIndex={tabIndex}
        style={{
          ...frameStyle,
          overflow: "visible",
          touchAction: brushTouchAction(brush),
        }}
        onKeyDown={onKeyDown}
        onBlur={onBlur}
      >
        {process.env.NODE_ENV !== "production" && storeRef.current && (
          <SceneRevisionDiagnosticsObserver
            store={storeRef.current}
            diagnostics={sceneRevisionDiagnosticsRef.current}
          />
        )}
        {renderAccessibleData(storeRef.current?.scene ?? [], storeRef.current?.getUpdateSnapshot().revisions.accessibility)}
        {/* Live region MUST live outside the role="img" wrapper — AT treats the
            image as atomic and never announces content nested inside it. */}
        <AriaLiveTooltip active={kbFocusIndexRef.current >= 0} hoverPoint={hoverPoint} />
        <div
          role="img" aria-label={ariaLabel} aria-describedby={directLabelDescriptionId}
          style={{ position: "relative", width: "100%", height: "100%" }}
          {...pointerHandlers}
        >
        <CanvasFrameBackground
          size={size}
          margin={margin}
          backdropFill={resolveFrameSurfaceBackground({
            background,
            hasBackgroundGraphics: Boolean(backgroundGraphics),
            themeBackground: `var(--semiotic-bg, ${currentTheme.colors.background})`,
          }) ?? undefined}
        >
          {resolvedBackground}
        </CanvasFrameBackground>
        <SVGUnderlay
          {...overlaySize}
          legend={sceneLegend} legendPosition={legendPosition} legendLayout={legendLayout}
          yLabel={yLabel} yLabelRight={yLabelRight}
          scales={currentScales}
          {...overlayAxes}
          xFormat={effectiveXFormat}
        />
        {/* CSS box from the frame size at commit, so paused or hidden-tab mounts lay out before their first paint. */}
        <canvas aria-hidden="true" ref={canvasRef} aria-label={computeCanvasAriaLabel(storeRef.current?.scene ?? [], chartType + " chart")} style={{ position: "absolute", left: 0, top: 0, width: size[0], height: size[1] }} />
        <canvas ref={interactionCanvasRef} style={{ position: "absolute", left: 0, top: 0, width: size[0], height: size[1], pointerEvents: "none" }} />
        {renderOverlay({
          scales: currentScales, xFormat: effectiveXFormat, foregroundGraphics: resolvedForeground, legend: sceneLegend,
          xValues: marginalXValues, yValues: marginalYValues, annotationFrame,
          underlayRendered: true, canvasObscuresUnderlay: false
        })}
        {focusRing}
        {svgCursor && hoverPoint && (
          <Suspense fallback={null}>
            <HoverCursor
              hoverPoint={hoverPoint}
              config={cursorConfig!}
              node={hoveredNodeRef.current}
              fallbackColor={themePrimaryRef.current}
              margin={margin}
              width={adjustedWidth}
              height={adjustedHeight}
            />
          </Suspense>
        )}
        <XYFrameTooltip
          enabled={Boolean(effectiveHoverAnnotation)}
          hoverPoint={hoverPoint}
          tooltipContent={tooltipContent}
          containerWidth={adjustedWidth}
          containerHeight={adjustedHeight}
          margin={margin}
        />
        </div>
        {(brush || onBrush) && (
          <div style={{ position: "absolute", inset: 0, pointerEvents: "none" }} {...pointerHandlers}>
            <XYBrushOverlayLazy
              {...overlaySize}
              dimension={brush?.dimension ?? "xy"}
              scales={currentScales}
              tabIndex={tabIndex}
              onBrush={onBrush ?? (() => {})}
              binSize={typeof binSize === "number" ? binSize : undefined}
              snap={brush?.snap}
              binBoundaries={brush?.binBoundaries ?? (chartType === "bar" ? binBoundaries ?? storeRef.current?.getBinBoundaries() : undefined)}
              snapDuring={brush?.snapDuring}
              streaming={runtimeMode === "streaming"}
              extent={brushExtent}
              onBrushEnd={onBrushEnd}
            />
          </div>
        )}
        {staleness?.showBadge && (
          <StalenessBadge
            isStale={isStale}
            position={staleness.badgePosition}
            state={staleness.state}
            settling={staleness.settling}
          />
        )}
        {/* Controls stay outside role="img" so assistive technology reaches them. */}
        <FrameInteractiveLayer
          graphics={interactiveGraphics}
          size={size}
          margin={margin}
          scales={currentScales}
          label={interactiveGraphicsLabel}
        />
      </div>
    )
  }
)), "StreamXYFrame")

export default StreamXYFrame
