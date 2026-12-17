/**
 * StreamOrdinalFrame — canvas-based ordinal chart renderer.
 *
 * Renders bar, stacked bar, grouped bar, pie/donut, swarm, box, violin,
 * histogram, ridgeline, dot, funnel, and swimlane charts via a streaming
 * pipeline backed by OrdinalPipelineStore.
 *
 * Key dependencies:
 *   OrdinalPipelineStore  — data ingestion, scale computation, scene layout
 *   DataSourceAdapter     — static vs streaming data source abstraction
 *   OrdinalSVGOverlay     — annotations, axes, legends (SVG layer above canvas)
 *   OrdinalBrushOverlayLazy — d3-brush overlay, loaded only when brush is enabled
 *   ordinalSceneBuilders/ — per-chartType layout algorithms
 *   SceneToSVG            — SSR fallback (scene nodes → SVG elements)
 *
 * Consumed by: all ordinal HOC charts (BarChart, SwarmPlot, Histogram, etc.)
 * via StreamOrdinalFrameProps. HOCs set chartType + style functions; the
 * frame owns rendering, interaction, and accessibility.
 */
"use client"
import { withAudienceNoteDescriptions } from "../charts/shared/annotationAudienceText"
import * as React from "react"
import { RadialCenterContent } from "../charts/shared/radialCenterContent"
import { forwardRef, memo, useCallback, useEffect, useMemo, useRef, useState } from "react"
import type {
  HoverData,
  OrdinalLayout,
  OrdinalPipelineConfig,
  OrdinalScales,
  StreamOrdinalFrameHandle,
  StreamOrdinalFrameProps
} from "./ordinalTypes"
import { DataSourceAdapter } from "./DataSourceAdapter"
import { OrdinalPipelineStore } from "./OrdinalPipelineStore"
import { useOrdinalFrameHandle } from "./useOrdinalFrameHandle"
import { SceneRevisionDiagnosticsObserver, useSceneRevisionDiagnostics } from "./sceneRevisionDiagnostics"
import { composeOverlays } from "./composeOverlays"
import { wrapWithCustomLayoutSelection } from "./customLayoutSelection"
import { useConfigSync, useLayoutSelectionSync } from "./streamStoreSync"
import { ordinalTransitions } from "./ordinalTransitionEngine"
import { useLazyFrameEngine } from "./useLazyFrameEngine"
import { ordinalHitToHover, resolveOrdinalPointerHit } from "./ordinalFrameInteraction"
import { useStalenessCheck } from "./useStalenessCheck"
import { StalenessBadge } from "./StalenessBadge"
import { OrdinalSVGOverlay, OrdinalSVGUnderlay } from "./OrdinalSVGOverlay"
import { FrameInteractiveLayer } from "./FrameInteractiveLayer"
import { resolveAnnotationAccessor, buildEnrichAnnotationData } from "./annotationAccessorResolver"
import { OrdinalBrushOverlayLazy } from "./OrdinalBrushOverlayLazy"
import { isServerEnvironment } from "./isServerEnvironment"
import { useHydration, useWasHydratingFromSSR } from "./useHydration"
import { useStableShallow } from "./useStableShallow"
import { AccessibleDataTableSlot, AriaLiveTooltip, ScreenReaderSummary, computeCanvasAriaLabel } from "./AccessibleDataTable"
import { FocusRing } from "./FocusRing"
import { FlippingTooltip } from "../Tooltip/FlippingTooltip"
import { hasOwnTooltipChrome, hasTooltipContent } from "../Tooltip/tooltipChrome"
import { useFrame } from "./useFrame"
import { useHoverRunState } from "./useHoverRunState"
import { advanceAndReport } from "./transitionEnd"
import type { ActiveTransition } from "./pipelineTransitionUtils"
import { CanvasFrameBackground, useFrameCanvasHost } from "./useCanvasFrameHost"
import { refreshIdlePulse } from "./pulseFrameRefresh"
import { fillPatternMotionClock } from "./fillPattern/runtime"
import { idlePatternMotion, notePatternPaint } from "./patternFrameRefresh"
import { resolveThemeSemanticColors } from "../store/themeCore"
import { filterSparseArray } from "../charts/shared/sparseArray"
import { sceneMarkCursor, setCanvasMarkCursor, syncCanvasMarkCursor, useCanvasMarkCursorCleanup } from "./sceneCursor"
import { shouldHandleFramePointer } from "./frameCursorInteraction"
import { rehitOrdinalFrameCursor } from "./ordinalFrameCursorInteraction"

// Canvas setup / hover
import { syncCanvasSize, getDevicePixelRatio, subscribeToCanvasFontInvalidation } from "./canvasSetup"
import type { HoverPointerCoords } from "./hoverUtils"
import { useLegendCategoryEmission } from "./useLegendCategoryEmission"
import { resolveFrameGraphics } from "./frameGraphics"

import { ORDINAL_CANVAS_RENDERERS as RENDERERS } from "./ordinalCanvasRenderers"
import { paintSceneWithBackend } from "./renderBackend"
import { renderOrdinalSceneListWithBackend } from "./ordinalSceneSVG"
import { DefaultOrdinalTooltip } from "./ordinalDefaultTooltip"
import { observationInputType } from "../charts/shared/semanticInteractions"
import { isAnnotationActivationTarget } from "../charts/shared/annotationActivation"
import { useSemanticFrameInteractions } from "./useSemanticFrameInteractions"
import { useOrdinalKeyboardNavigation } from "./frameKeyboardNavigation"
import { normalizeGradient } from "../charts/shared/gradient"
import { ordinalFrameDefaultMargin } from "./frameDefaultMargins"
import { ordinalFrameLegendOptions } from "./frameLegendOptions"
import { withDisplayName } from "../charts/shared/withDisplayName"


// ── Component ──────────────────────────────────────────────────────────

const StreamOrdinalFrame = /* @__PURE__ */ withDisplayName(/* @__PURE__ */ memo(/* @__PURE__ */ forwardRef<StreamOrdinalFrameHandle, StreamOrdinalFrameProps>(
  function StreamOrdinalFrame(props, ref) {
    const {
      chartType,
      runtimeMode,
      data,
      oAccessor = "category",
      rAccessor = "value",
      colorAccessor,
      symbolAccessor,
      symbolMap,
      stackBy,
      groupBy,
      multiAxis,
      timeAccessor,
      valueAccessor,
      categoryAccessor,
      accessorRevision,
      projection = "vertical",
      size: sizeProp = [600, 400],
      responsiveWidth,
      responsiveHeight,
      margin: userMargin,
      maxDevicePixelRatio,
      barPadding,
      roundedTop,
      gradientFill,
      trackFill,
      baselinePadding,
      innerRadius,
      cornerRadius,
      normalize,
      startAngle,
      sweepAngle,
      dynamicColumnWidth,
      bins,
      showOutliers,
      outlierRadius,
      showIQR,
      amplitude,
      connectorOpacity,
      showLabels,
      connectorAccessor,
      connectorStyle,
      dataIdAccessor,
      rExtent,
      oExtent,
      extentPadding = 0.05,
      oSort,
      windowMode = "sliding",
      windowSize = 200,
      maxCapacity,
      pieceStyle,
      summaryStyle,
      renderMode,
      colorScheme,
      barColors,
      showAxes = true,
      showCategoryTicks,
      categoryLabel, valueLabel, categoryFormat, valueFormat,
      oLabel: oLabelLegacy, rLabel: rLabelLegacy,
      oFormat: oFormatLegacy, rFormat: rFormatLegacy,
      rTickValues,
      tickLabelEdgeAlign,
      axisExtent,
      enableHover = true,
      hoverRadius = 30,
      hoverAnnotation,
      tooltipContent,
      customHoverBehavior: customHoverBehaviorProp,
      customClickBehavior: customClickBehaviorProp,
      onObservation,
      annotationObservationCallback,
      chartId,
      annotations,
      onAnnotationActivate,
      autoPlaceAnnotations,
      svgAnnotationRules,
      showGrid = false,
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
      title,
      className,
      background,
      centerContent,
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
      brush,
      onBrush: onBrushProp,
      brushExtent,
      onBrushEnd,
      accessibleTable = true,
      description,
      summary,
      customLayout,
      onLayoutError,
      layoutConfig,
      layoutSelection,
    } = props

    const { customHoverBehavior, customClickBehavior, hasClickBehavior } =
      useSemanticFrameInteractions<HoverData>({
        customHoverBehavior: customHoverBehaviorProp,
        customClickBehavior: customClickBehaviorProp,
        onObservation,
        chartId,
        chartType: "StreamOrdinalFrame"
      })

    // HOC-style accessor names are the canonical public API. Resolve them
    // once so bounded data, hover/keyboard metadata, and annotations all use
    // the same fields as the streaming path.
    const effectiveOAccessor = categoryAccessor ?? oAccessor
    const effectiveRAccessor = valueAccessor ?? rAccessor
    // Resolve labels before frame chrome so a direct bottom legend reserves
    // the exact same band as its SVG overlay.
    const oLabel = categoryLabel ?? oLabelLegacy
    const rLabel = valueLabel ?? rLabelLegacy
    const oFormat = categoryFormat ?? oFormatLegacy
    const rFormat = valueFormat ?? rFormatLegacy
    // dirtyRef is declared before useFrame so it can be threaded in for
    // the theme-change effect. Initial value `true` is family-specific
      // (Ordinal requires an initial paint).
      const dirtyRef = useRef(true)
      const onTransitionEndRef = useRef(onTransitionEnd)
      onTransitionEndRef.current = onTransitionEnd
      const trackedTransitionRef = useRef<ActiveTransition | null>(null)

    // ── Frame composition (Tier A + B concerns; see useFrame.ts) ─────────
    const frame = useFrame({
      sizeProp,
      responsiveWidth,
      responsiveHeight,
      userMargin,
      marginDefault: ordinalFrameDefaultMargin(chartType),
      title,
      legend,
      legendPosition,
      ...ordinalFrameLegendOptions(props, legend),
      // foreground/background are resolved in this frame's body so a function
      // form can anchor to the resolved `{o, r, projection}` scales (below).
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
    const {
      reducedMotionRef,
      responsiveRef,
      size,
      margin,
      adjustedWidth,
      adjustedHeight,
      currentTheme,
      transition,
      introEnabled,
      tableId,
      rafRef, renderFnRef, scheduleRender, frameRuntime,
    } = frame

    useEffect(() => subscribeToCanvasFontInvalidation(() => {
      dirtyRef.current = true
      scheduleRender()
    }), [scheduleRender])

    // ── Hydration boundary ───────────────────────────────────────────────
    // See `HYDRATION.md` for the full recipe + `StreamXYFrame` for the
    // canonical comment. SVG-branch gate is
    // `isServerEnvironment || (!hydrated && wasHydratingFromSSR)`:
    // SSR pass + first client render after SSR get the SVG branch
    // (matches server output); pure CSR mounts skip it.
    const hydrated = useHydration()
    const wasHydratingFromSSR = useWasHydratingFromSSR()
    const safeData = useMemo(() => filterSparseArray(data), [data])

    // ── Refs ─────────────────────────────────────────────────────────────

    const hoverRef = useRef<HoverData | null>(null)
    const sceneHasAuthoredCursorRef = useRef(false)
    // ── State ────────────────────────────────────────────────────────────

    const [hoverPoint, setHoverPoint] = useHoverRunState(frameRuntime.wallNow)
    const [currentScales, setCurrentScales] = useState<OrdinalScales | null>(null)

    const resolvedForeground = resolveFrameGraphics(foregroundGraphics, size, margin, currentScales)
    const resolvedBackground = resolveFrameGraphics(backgroundGraphics, size, margin, currentScales)
    // Keep an opaque chart background below the SVG underlay rather than in
    // the retained mark canvas. A canvas background would hide SVG gridlines;
    // copying those lines into the overlay makes them visible, but incorrectly
    // puts them on top of bars and other marks. SVG resolves both literal
    // colors and CSS custom properties, so this preserves the former canvas
    // fill behavior while keeping the layer order: background → grid → marks.
    // With backgroundGraphics, the ordinary theme fallback remains opt-out so
    // custom graphics can be transparent by default. An explicitly requested
    // solid background is composed immediately before those graphics.
    const resolvedCanvasBackground =
      !backgroundGraphics && background !== "transparent" ? (
        <rect
          className="semiotic-canvas-background"
          data-semiotic-layer="canvas-background"
          x={-margin.left}
          y={-margin.top}
          width={size[0]}
          height={size[1]}
          fill={background ||
              `var(--semiotic-bg, ${currentTheme.colors.background})`
            }
        />
      ) : null
    const resolvedCombinedBackground =
      backgroundGraphics && background && background !== "transparent" ? (
        <rect
          className="semiotic-canvas-background semiotic-canvas-background--combined"
          data-semiotic-layer="canvas-background"
          x={-margin.left}
          y={-margin.top}
          width={size[0]}
          height={size[1]}
          fill={background}
        />
      ) : null
    const [annotationFrame, setAnnotationFrame] = useState(0)
    const lastAnnotationFrameTimeRef = useRef(0)
    const [isStale, setIsStale] = useState(false)
    const lastSceneDimsRef = useRef({ w: -1, h: -1 })
    const pulseFramePendingRef = useRef(false)
    const patternMotionRef = useRef(idlePatternMotion())
    const sceneRevisionDiagnosticsRef = useSceneRevisionDiagnostics("StreamOrdinalFrame")
    // customLayout overlays are read straight from store.customLayoutOverlays at
    // render time (see the foregroundGraphics composition below) — same pattern
    // as StreamXYFrame / StreamNetworkFrame. The render loop's `setAnnotationFrame`
    // re-render (fired on `wasDirty`, after `computeScene` refreshes the store)
    // picks up fresh overlays, so no separate React state / setState is needed.
    // ── Hover config ─────────────────────────────────────────────────────

    const effectiveHoverAnnotation = enableHover || hoverAnnotation

    // ── Pipeline ─────────────────────────────────────────────────────────

    const isStreaming = runtimeMode === "streaming"

    // animate → transition + introEnabled comes from useFrame above.

    const pipelineConfig = useMemo((): OrdinalPipelineConfig => ({
      chartType,
      runtimeMode: isStreaming ? "streaming" : "bounded",
      windowSize,
      maxCapacity,
      windowMode,
      extentPadding,
      projection,
      oAccessor: isStreaming ? undefined : effectiveOAccessor,
      rAccessor: isStreaming ? undefined : effectiveRAccessor,
      accessorRevision,
      colorAccessor,
      symbolAccessor,
      symbolMap,
      stackBy,
      groupBy,
      multiAxis,
      timeAccessor: isStreaming ? timeAccessor : undefined,
      valueAccessor: isStreaming
        ? valueAccessor ||
          (typeof effectiveRAccessor === "string" || typeof effectiveRAccessor === "function"
            ? effectiveRAccessor
            : undefined)
        : undefined,
      categoryAccessor: isStreaming ? effectiveOAccessor : undefined,
      rExtent,
      oExtent,
      axisExtent,
      rTickValues,
      barPadding,
      roundedTop,
      gradientFill: normalizeGradient(gradientFill),
      trackFill,
      baselinePadding,
      innerRadius,
      cornerRadius,
      normalize,
      startAngle,
      sweepAngle,
      dynamicColumnWidth,
      bins,
      showOutliers,
      outlierRadius,
      showIQR,
      amplitude,
      connectorOpacity,
      showLabels,
      connectorAccessor,
      connectorStyle,
      dataIdAccessor,
      oSort,
      pieceStyle,
      summaryStyle,
      colorScheme,
      themeCategorical: currentTheme?.colors?.categorical,
      themeSemantic: resolveThemeSemanticColors(currentTheme),
      themeSequential: currentTheme?.colors?.sequential,
      themeDiverging: currentTheme?.colors?.diverging,
      barColors,
      decay,
      pulse,
      transition,
      introAnimation: introEnabled,
      staleness,
      clock: frameRuntime.now,
      activityClock: frameRuntime.wallNow,
      customLayout,
      onLayoutError,
      layoutConfig,
      layoutMargin: margin,
    }), [chartType, isStreaming, windowSize, maxCapacity, windowMode, extentPadding, projection, effectiveOAccessor, effectiveRAccessor, accessorRevision, colorAccessor, symbolAccessor, symbolMap, stackBy, groupBy, multiAxis, timeAccessor, valueAccessor, rExtent, oExtent, axisExtent, rTickValues, barPadding, roundedTop, gradientFill, trackFill, baselinePadding, innerRadius, cornerRadius, normalize, startAngle, sweepAngle, dynamicColumnWidth, bins, showOutliers, outlierRadius, showIQR, amplitude, connectorOpacity, showLabels, connectorAccessor, connectorStyle, dataIdAccessor, oSort, pieceStyle, summaryStyle, colorScheme, currentTheme, barColors, decay, pulse, transition, introEnabled, staleness, frameRuntime.now, frameRuntime.wallNow, customLayout, onLayoutError, layoutConfig, margin])

    // Stabilize the config reference so inline-object / inline-array
    // props don't shed identity every parent render. See
    // StreamNetworkFrame for the full incident write-up; the same loop
    // applies here.
    const stablePipelineConfig = useStableShallow(pipelineConfig)

    const storeRef = useRef<OrdinalPipelineStore | null>(null)
    if (!storeRef.current) {
      storeRef.current = new OrdinalPipelineStore(stablePipelineConfig)
    }

    // scheduleRender comes from useFrame above.

    const emitLegendCategories = useLegendCategoryEmission(storeRef, legendCategoryAccessor, onCategoriesChange,
        (store) => store.getData())

    useConfigSync(storeRef, stablePipelineConfig, dirtyRef, scheduleRender)
    const transitionEnginePendingRef = useLazyFrameEngine(Boolean(transition), ordinalTransitions, "ordinal transition engine", () => {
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
          // in the render loop — single canonical emit point per data change,
          // already rAF-throttled. Calling here too would scan the full
          // buffer twice per push at high streaming frequencies.
          scheduleRender()
        }
      })
    }

    // ── Push API ─────────────────────────────────────────────────────────

    useOrdinalFrameHandle(ref, {
      storeRef,
      adapterRef,
      dirtyRef,
      scheduleRender,
      invalidateInteraction
    })

    // ── Controlled data prop ─────────────────────────────────────────────

    useEffect(() => {
      if (!data) return
      adapterRef.current?.setBoundedData(safeData)
    }, [data, safeData])

    const { canvasRef, resolutionDirtyRef } = useFrameCanvasHost(frame, {
      storeRef,
      dirtyRef,
      hydrated,
      wasHydratingFromSSR,
      maxDevicePixelRatio,
      canvasPaintDependencies: [chartType, adjustedWidth, adjustedHeight, showAxes, background, backgroundGraphics, renderMode, scheduleRender],
    })

    // ── Hover handlers ───────────────────────────────────────────────────

    const {
      hoverHandlerRef,
      hoverLeaveRef,
      onPointerMove,
      onPointerLeave,
      flushPointerMove,
      pointerStateRef
    } = frame

    hoverHandlerRef.current = (e: HoverPointerCoords, refresh = false) => {
      const canvas = canvasRef.current
      if (!canvas) return
      const store = storeRef.current
      if (!store) {
        setCanvasMarkCursor(canvas)
        return
      }
      const result = resolveOrdinalPointerHit({
        pointer: e,
        canvasRect: canvas.getBoundingClientRect(),
        margin: { left: margin.left, top: margin.top },
        width: adjustedWidth,
        height: adjustedHeight,
        projection,
        hoverRadius,
        scene: store.scene,
        pointQuadtree: store.pointQuadtree,
        maxPointRadius: store.maxPointRadius
      })
      setCanvasMarkCursor(
        canvas,
        result.kind === "hit" ? sceneMarkCursor(result.hit.node) : undefined
      )
      if (!effectiveHoverAnnotation) return
      if (result.kind !== "hit") {
        if (hoverRef.current) {
          hoverRef.current = null
          setHoverPoint(null)
          if (customHoverBehavior) customHoverBehavior(null)
          scheduleRender()
        }
        return
      }

      const hover = ordinalHitToHover(result.hit, {
        oAccessor: effectiveOAccessor,
        rAccessor: effectiveRAccessor,
        chartType
      })

      hoverRef.current = hover
      setHoverPoint(hover)
      // Hover itself only drives the tooltip/ARIA overlay. Do not mark the
      // retained scene dirty — that re-runs computeScene and (with animate)
      // restarts transitions on every pointermove. Selection-driven restyle
      // (hoverHighlight / linkedHover) updates React state → pieceStyle →
      // useConfigSync, which dirties only when styles actually change.
      if (!refresh) customHoverBehavior?.(hover)
      scheduleRender()
    }

    hoverLeaveRef.current = () => {
      setCanvasMarkCursor(canvasRef.current)
      if (hoverRef.current) {
        hoverRef.current = null
        setHoverPoint(null)
        customHoverBehavior?.(null)
        scheduleRender()
      }
    }

    useCanvasMarkCursorCleanup(canvasRef)

    const onClick = useCallback((e: React.MouseEvent) => {
      if (isAnnotationActivationTarget(e.target)) return
      if (!customClickBehavior) return
      flushPointerMove(e)
      const canvas = canvasRef.current
      if (!canvas) {
        customClickBehavior(null)
        // Selection/click handlers update React state; do not dirty geometry.
        scheduleRender()
        return
      }
      const store = storeRef.current
      if (!store) {
        customClickBehavior(null)
        scheduleRender()
        return
      }
      const result = resolveOrdinalPointerHit({
        pointer: e,
        canvasRect: canvas.getBoundingClientRect(),
        margin: { left: margin.left, top: margin.top },
        width: adjustedWidth,
        height: adjustedHeight,
        projection,
        hoverRadius,
        scene: store.scene,
        pointQuadtree: store.pointQuadtree,
        maxPointRadius: store.maxPointRadius
      })
      if (result.kind !== "hit") {
        customClickBehavior(null)
        scheduleRender()
        return
      }

      customClickBehavior(ordinalHitToHover(result.hit, {
        oAccessor: effectiveOAccessor,
        rAccessor: effectiveRAccessor,
        chartType
      }), {
        type: "activate",
        inputType: observationInputType(
          (e.nativeEvent as MouseEvent & { pointerType?: string }).pointerType
        )
      })
      // Click does not alter retained geometry. Selection restyle flows through
      // React state → pieceStyle → useConfigSync (same as hover). Dirtying here
      // restarted transitions under animate/intro.
      scheduleRender()
    }, [customClickBehavior, canvasRef, margin.left, margin.top, adjustedWidth, adjustedHeight, projection, hoverRadius, effectiveOAccessor, effectiveRAccessor, chartType, scheduleRender, flushPointerMove])

    // useFrame coalesces pointer moves; this frame owns the hit-test closures.

    // ── Keyboard navigation ───────────────────────────────────────────

    const { kbFocusIndexRef, focusedNavPointRef, onKeyDown, onBlur, clearFocus, refreshKeyboardFocus } =
      useOrdinalKeyboardNavigation({
        clearPointerHover: onPointerLeave,
        storeRef,
        hoverRef,
        setHoverPoint,
        customHoverBehavior,
        customClickBehavior,
        scheduleRender,
        chartType,
        dataIdAccessor,
        oAccessor: effectiveOAccessor,
        rAccessor: effectiveRAccessor
      })

    dataInteractionRef.current = (resetFocus = false) => {
      if (resetFocus) clearFocus()
      else if (kbFocusIndexRef.current < 0 && hoverRef.current) onPointerLeave()
    }

    const onMouseMoveWrapped = useCallback((e: React.MouseEvent) => {
      if (!shouldHandleFramePointer(
        pointerStateRef, e, Boolean(effectiveHoverAnnotation),
        sceneHasAuthoredCursorRef.current, canvasRef.current, "mouse"
      )) return
      kbFocusIndexRef.current = -1
      focusedNavPointRef.current = null
      onPointerMove(e)
    }, [canvasRef, effectiveHoverAnnotation, focusedNavPointRef, kbFocusIndexRef, onPointerMove, pointerStateRef])

    // ── Render function ──────────────────────────────────────────────────

    renderFnRef.current = () => {
      rafRef.current = null
      if (!frameRuntime.isActive) return
      const canvas = canvasRef.current
      if (!canvas) return

      const ctx = canvas.getContext("2d")
      if (!ctx) return

      const store = storeRef.current
      if (!store) return
      // Keep the previous scene (or a blank intro) until the engine can
      // animate it. Hydration's first paint cancels its intro, so it goes ahead.
      if (transitionEnginePendingRef.current && !(wasHydratingFromSSR && lastSceneDimsRef.current.w === -1)) return
      const now = frameRuntime.now()

      // Advance transition animation
      // Fast-forward transitions when reduced motion is active so target positions
      // are applied immediately and transition state is cleared properly
      const transitionWasActive = store.activeTransition != null
      const transitionActive = advanceAndReport(
        store, reducedMotionRef.current ? Infinity : now, trackedTransitionRef, onTransitionEndRef.current
      )
      const isTransitioning = reducedMotionRef.current ? false : transitionActive

      const dimsChanged =
        lastSceneDimsRef.current.w !== adjustedWidth || lastSceneDimsRef.current.h !== adjustedHeight
      const wasDirty = dirtyRef.current
      const stylePaintPending = store.consumeStylePaintPending()
      let computedSceneThisFrame = false
      const sceneRevisionCheck = sceneRevisionDiagnosticsRef.current.beforeCompute(
        store.getLastUpdateResult(),
        isTransitioning
      )

      // Scene rebuild only on data/layout dirty — not on resolutionDirty
      // (browser zoom / maxDevicePixelRatio is paint-only).
      if ((wasDirty || dimsChanged) && (!isTransitioning || dimsChanged)) {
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
      }
      if (computedSceneThisFrame || stylePaintPending)
        sceneHasAuthoredCursorRef.current = syncCanvasMarkCursor(canvas, store.scene)
      if (sceneHasAuthoredCursorRef.current && (transitionWasActive || computedSceneThisFrame || stylePaintPending)) {
        rehitOrdinalFrameCursor({
          canvas, pointer: pointerStateRef.current, store,
          margin: { left: margin.left, top: margin.top },
          width: adjustedWidth, height: adjustedHeight, projection, hoverRadius,
          geometryMoved: transitionWasActive || computedSceneThisFrame
        })
      }
      sceneRevisionDiagnosticsRef.current.afterCompute(
        sceneRevisionCheck,
        computedSceneThisFrame,
        dimsChanged
      )
      dirtyRef.current = wasDirty && isTransitioning && !computedSceneThisFrame
      // Ordinal paints whenever scheduled; clear resolution dirty after this
      // pass so a zoom re-rasterizes once without forcing a later rebuild.
      resolutionDirtyRef.current = false

      const pulseRefresh = refreshIdlePulse(store, now, computedSceneThisFrame, pulseFramePendingRef)
      // Update canvas aria-label imperatively after scene changes
      if (computedSceneThisFrame || transitionWasActive) {
        canvas.setAttribute("aria-label", computeCanvasAriaLabel(store.scene, chartType + " chart"))
      }

      const dpr = getDevicePixelRatio(maxDevicePixelRatio, size)
      const { effectiveDprX, effectiveDprY } = syncCanvasSize(canvas, size, dpr)
      ctx.setTransform(effectiveDprX, 0, 0, effectiveDprY, 0, 0)

      // Clear
      ctx.clearRect(0, 0, size[0], size[1])

      // Staleness dimming
      const staleThreshold = staleness?.threshold ?? 5000
      const currentlyStale = staleness && store.activity.elapsed() > staleThreshold

      if (currentlyStale) {
        ctx.globalAlpha = staleness?.dimOpacity ?? 0.5
      }

      // Background paint deliberately lives in the SVG layer below this
      // transparent mark canvas; see `resolvedCanvasBackground` above.

      const isRadial = projection === "radial"

      // Clip to chart area so items outside rExtent don't overflow. A
      // "reveal" intro narrows the clip and wipes the plot in from the left.
      ctx.save()
      ctx.beginPath()
      ctx.rect(margin.left, margin.top, adjustedWidth * (store.introReveal ?? 1), adjustedHeight)
      ctx.clip()

      if (isRadial) {
        // Radial: translate to center of chart area
        ctx.save()
        ctx.translate(margin.left + adjustedWidth / 2, margin.top + adjustedHeight / 2)
      } else {
        ctx.translate(margin.left, margin.top)
      }

      // Custom layouts may emit any node type, so use the self-filtering custom set.
      const renderers = customLayout ? RENDERERS.custom : RENDERERS[chartType] || []
      const layout: OrdinalLayout = { width: adjustedWidth, height: adjustedHeight }
      const scales = store.scales
      // A fill pattern with motion (live data) keeps the frame running while it is drawn.
      const motionClock = fillPatternMotionClock(reducedMotionRef.current || !frameRuntime.isActive ? undefined : now)
      notePatternPaint(patternMotionRef.current, now, !!scales && paintSceneWithBackend({
        context: ctx,
        nodes: store.scene,
        renderMode,
        pixelRatio: dpr, motionClock,
        dataStateLooks: currentTheme.dataStates,
        paintBuiltIn: (nodes) => {
          for (const renderer of renderers) renderer(ctx, nodes, scales, layout, motionClock)
        }
      }))

      if (isRadial) {
        ctx.restore()
      }

      // Restore clip
      ctx.restore()

      // Reset alpha after staleness dimming
      if (currentlyStale) {
        ctx.globalAlpha = 1
      }

      // Push scales to React state for SVG overlay
      if (computedSceneThisFrame || (transitionWasActive && (
        !transitionActive || ((showAxes || showGrid) && !store.activeTransition?.intro) ||
        now - lastAnnotationFrameTimeRef.current >= 33
      ))) {
        if (computedSceneThisFrame) setCurrentScales(store.scales)
        setAnnotationFrame((f) => f + 1)
        lastAnnotationFrameTimeRef.current = now
      }

      // Update staleness badge state
      if (staleness?.showBadge) {
        setIsStale(!!currentlyStale)
      }

      // Continue transitions and active pulse frames.
      const needsContinuation = isTransitioning || store.activeTransition != null || pulseRefresh.pending || patternMotionRef.current.animating
      if (needsContinuation) {
        scheduleRender()
      }
    }

    // Staleness check timer
    useStalenessCheck(staleness, storeRef, dirtyRef, scheduleRender, isStale, setIsStale)

    // ── Tooltip positioning ──────────────────────────────────────────────

    const tooltipRendered = effectiveHoverAnnotation && hoverPoint
      ? (tooltipContent ? (
            tooltipContent(hoverPoint)
          ) : (
            <DefaultOrdinalTooltip hover={hoverPoint} />
          )
        )
      : null

    // For radial projection, hit coords are center-relative — convert back
    // to margin-relative for tooltip positioning
    const isRadialMode = projection === "radial"
    const tooltipX = hoverPoint
      ? isRadialMode ? hoverPoint.x + adjustedWidth / 2 : hoverPoint.x
        : 0
    const tooltipY = hoverPoint
      ? isRadialMode ? hoverPoint.y + adjustedHeight / 2 : hoverPoint.y
        : 0

    const tooltipElement = hasTooltipContent(tooltipRendered) ? (
      <FlippingTooltip
        contentOwnsChrome={hasOwnTooltipChrome(tooltipContent)}
        x={tooltipX}
        y={tooltipY}
        containerWidth={adjustedWidth}
        containerHeight={adjustedHeight}
        margin={margin}
        className="stream-ordinal-tooltip"
        hoverRun={hoverPoint?.hoverRun}
      >
        {tooltipRendered}
      </FlippingTooltip>
    ) : null

    // ── Annotation accessor resolution ─────────────────────────────────
    // OrdinalSVGOverlay needs string keys to read coordinates from
    // annotationData. When the effective ordinal/range accessors are functions
    // we bake resolved values under synthetic stable keys and
    // forward those keys as the annotation context's xAccessor /
    // yAccessor. Without this, annotation rules like `trend` would
    // see `undefined` accessors and silently fail to read the data.
    // Mirrors StreamXYFrame's same pattern; helpers shared via
    // `./annotationAccessorResolver`.
    const annotationXAccessor =
      projection === "horizontal" ? effectiveRAccessor : effectiveOAccessor
    const annotationYAccessor =
      projection === "horizontal" ? effectiveOAccessor : effectiveRAccessor
    const xResolved = resolveAnnotationAccessor(
      annotationXAccessor,
      undefined,
      "__semiotic_resolvedO",
      ""
    )
    const yResolved = resolveAnnotationAccessor(
      annotationYAccessor,
      undefined,
      "__semiotic_resolvedR",
      ""
    )
    const annXAccessor = xResolved.key
    const annYAccessor = yResolved.key
    const hasAnnotations = (annotations && annotations.length > 0) || false
    const enrichAnnotationData = buildEnrichAnnotationData(xResolved, yResolved, hasAnnotations)

    // ── SSR path: render SVG instead of canvas ──────────────────────────

    // SSR + actual SSR-hydration only — pure CSR mounts skip the
    // wasted SVG render. See StreamXYFrame for the full rationale.
    if (isServerEnvironment || (!hydrated && wasHydratingFromSSR)) {
      const store = storeRef.current
      if (store && data) {
        store.ingest({ inserts: safeData, bounded: true })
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
      const isRadial = projection === "radial"
      const translateX = isRadial ? margin.left + adjustedWidth / 2 : margin.left
      const translateY = isRadial ? margin.top + adjustedHeight / 2 : margin.top

      return (
        <div
          // Attached on both the SVG and canvas branches so the
          // `ResizeObserver` in `useResponsiveSize` latches at first
          // commit. See `StreamXYFrame.tsx` for the full rationale.
          ref={responsiveRef}
          className={`stream-ordinal-frame${className ? ` ${className}` : ""}`}
          role="group"
            aria-label={description || (typeof title === "string" ? title : "Ordinal chart")}
          style={{
            position: "relative",
            fontFamily: "var(--semiotic-font-family, sans-serif)",
            width: responsiveWidth ? "100%" : size[0],
            height: responsiveHeight ? "100%" : size[1],
          }}
        >
          <AccessibleDataTableSlot accessibleTable={accessibleTable} scene={scene} chartType={chartType + " chart"} tableId={tableId} chartTitle={typeof title === "string" ? title : undefined} />
          <ScreenReaderSummary summary={withAudienceNoteDescriptions(summary, annotations, autoPlaceAnnotations)} />
          <div
              role="img"
              aria-label={
                description ||
                (typeof title === "string" ? title : "Ordinal chart")
              }
            >
              <svg
                role="presentation"
                xmlns="http://www.w3.org/2000/svg"
            width={size[0]}
            height={size[1]}
            style={{ position: "absolute", left: 0, top: 0 }}
          >
            <defs>
              <clipPath id={`${tableId}-plot-clip`}>
                <rect x={margin.left} y={margin.top} width={adjustedWidth} height={adjustedHeight} />
              </clipPath>
            </defs>
            <g transform={`translate(${margin.left},${margin.top})`}>
              {resolvedCanvasBackground}
              {resolvedCombinedBackground}
              {ssrBackground}
            </g>
            <g clipPath={`url(#${tableId}-plot-clip)`}>
              <g transform={`translate(${translateX},${translateY})`}>
                {renderOrdinalSceneListWithBackend({
                  nodes: scene, renderMode, idPrefix: tableId, dataStateLooks: currentTheme.dataStates
                }).map((entry) => entry.element)}
              </g>
            </g>
          </svg>
          <OrdinalSVGOverlay
                decorative
                width={adjustedWidth}
            height={adjustedHeight}
            totalWidth={size[0]}
            totalHeight={size[1]}
            margin={margin}
            scales={scales}
            columns={store?.columns}
            showAxes={showAxes}
            showCategoryTicks={showCategoryTicks}
            oLabel={oLabel}
            rLabel={rLabel}
            oFormat={oFormat}
            rFormat={rFormat}
            rTickValues={rTickValues}
            tickLabelEdgeAlign={tickLabelEdgeAlign}
            axisExtent={axisExtent}
            showGrid={showGrid}
            title={title}
            description={description}
            legend={legend}
            legendHoverBehavior={legendHoverBehavior}
            legendClickBehavior={legendClickBehavior}
            legendHighlightedCategory={legendHighlightedCategory}
            legendIsolatedCategories={legendIsolatedCategories}
            legendPosition={legendPosition}
            legendLayout={legendLayout}
            foregroundGraphics={
              composeOverlays(ssrForeground, wrapWithCustomLayoutSelection(storeRef.current?.customLayoutOverlays, layoutSelection ?? null))
            }
            annotations={annotations}
            onAnnotationActivate={onAnnotationActivate}
            onObservation={annotationObservationCallback ?? onObservation}
            chartId={chartId}
            chartType="StreamOrdinalFrame"
            autoPlaceAnnotations={autoPlaceAnnotations}
            svgAnnotationRules={svgAnnotationRules}
            annotationFrame={0}
            xAccessor={annXAccessor}
            yAccessor={annYAccessor}
            annotationData={enrichAnnotationData(store?.getData())}
          />
          {centerContent != null && projection === "radial" && (
            <RadialCenterContent content={centerContent}
              centerX={margin.left + adjustedWidth / 2} centerY={margin.top + adjustedHeight / 2}
              width={size[0]} height={size[1]} />
          )}
            </div>
          </div>
      )
    }

    // ── Render ───────────────────────────────────────────────────────────

    // tableId comes from useFrame above (semiotic-table-${React.useId()}).

    const tickMotion = reducedMotionRef.current ? undefined :
      ordinalTransitions.get()?.tickMotion(storeRef.current?.activeTransition)
    return (
      <div
        ref={responsiveRef}
        className={`stream-ordinal-frame${className ? ` ${className}` : ""}`}
        role="group"
        aria-label={description || (typeof title === "string" ? title : "Ordinal chart")}
        tabIndex={0}
        style={{
          position: "relative",
          fontFamily: "var(--semiotic-font-family, sans-serif)",
          width: responsiveWidth ? "100%" : size[0],
          height: responsiveHeight ? "100%" : size[1],
          overflow: "visible",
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
      <AccessibleDataTableSlot accessibleTable={accessibleTable} sceneRevision={storeRef.current?.getUpdateSnapshot().revisions.accessibility} scene={storeRef.current?.scene ?? []} chartType={chartType + " chart"} tableId={tableId} chartTitle={typeof title === "string" ? title : undefined} />
        <ScreenReaderSummary summary={withAudienceNoteDescriptions(summary, annotations, autoPlaceAnnotations)} />
        {/* Live region MUST live outside the role="img" wrapper — AT treats the
            image as atomic and never announces content nested inside it. */}
        <AriaLiveTooltip active={kbFocusIndexRef.current >= 0} hoverPoint={hoverPoint} scene={storeRef.current?.scene} />
        <div
          role="img"
          aria-label={description || (typeof title === "string" ? title : "Ordinal chart")}
          style={{ position: "relative", width: "100%", height: "100%" }}
          onMouseMove={onMouseMoveWrapped}
          onMouseLeave={onPointerLeave}
          onClick={hasClickBehavior ? onClick : undefined}
        >
        <CanvasFrameBackground size={size} margin={margin}>
          {resolvedCombinedBackground}
          {resolvedCanvasBackground}
          {resolvedBackground}
        </CanvasFrameBackground>

        <OrdinalSVGUnderlay
          tickMotion={tickMotion}
          width={adjustedWidth}
          height={adjustedHeight}
          totalWidth={size[0]}
          totalHeight={size[1]}
          margin={margin}
          scales={currentScales}
          showAxes={showAxes}
          showGrid={showGrid}
          rFormat={rFormat}
          rTickValues={rTickValues}
          axisExtent={axisExtent}
        />

        <canvas
              aria-hidden="true"
              ref={canvasRef}
          aria-label={computeCanvasAriaLabel(storeRef.current?.scene ?? [], chartType + " chart")}
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            width: size[0],
            height: size[1]
          }}
        />

        <OrdinalSVGOverlay
          tickMotion={tickMotion}
              decorative
              width={adjustedWidth}
          height={adjustedHeight}
          totalWidth={size[0]}
          totalHeight={size[1]}
          margin={margin}
          scales={currentScales}
          columns={storeRef.current?.columns}
          showAxes={showAxes}
          showCategoryTicks={showCategoryTicks}
          oLabel={oLabel}
          rLabel={rLabel}
          oFormat={oFormat}
          rFormat={rFormat}
          rTickValues={rTickValues}
          axisExtent={axisExtent}
          showGrid={showGrid}
          title={title}
          description={description}
          legend={legend}
          legendHoverBehavior={legendHoverBehavior}
          legendClickBehavior={legendClickBehavior}
          legendHighlightedCategory={legendHighlightedCategory}
          legendIsolatedCategories={legendIsolatedCategories}
          legendPosition={legendPosition}
          legendLayout={legendLayout}
          foregroundGraphics={
            composeOverlays(resolvedForeground, wrapWithCustomLayoutSelection(storeRef.current?.customLayoutOverlays, layoutSelection ?? null))
          }
          annotations={annotations}
          onAnnotationActivate={onAnnotationActivate}
          onObservation={annotationObservationCallback ?? onObservation}
          chartId={chartId}
          chartType="StreamOrdinalFrame"
          autoPlaceAnnotations={autoPlaceAnnotations}
          svgAnnotationRules={svgAnnotationRules}
          annotationFrame={annotationFrame}
          xAccessor={annXAccessor}
          yAccessor={annYAccessor}
          annotationData={enrichAnnotationData(storeRef.current?.getData())}
          underlayRendered
              // The retained mark canvas is transparent. The SVG
              // background and underlay precede it, so no overlay grid copy is
          // needed and gridlines remain behind the marks.
          canvasObscuresUnderlay={false}
        />

        {/* Brush overlay — not supported for radial projection (pie/donut) */}
        {(brush || onBrushProp) && projection !== "radial" && (
          <OrdinalBrushOverlayLazy
            width={adjustedWidth}
            height={adjustedHeight}
            totalWidth={size[0]}
            totalHeight={size[1]}
            margin={margin}
            scales={currentScales}
            onBrush={onBrushProp || (() => {})}
            extent={brushExtent}
            onBrushEnd={onBrushEnd}
          />
        )}

        {/* Donut center content */}
        {centerContent != null && projection === "radial" && (
          <RadialCenterContent content={centerContent}
            centerX={margin.left + adjustedWidth / 2} centerY={margin.top + adjustedHeight / 2}
            width={size[0]} height={size[1]} />
        )}


        <FocusRing
          active={kbFocusIndexRef.current >= 0}
          hoverPoint={hoverPoint}
          margin={margin}
          size={size}
          shape={focusedNavPointRef.current?.shape}
          width={focusedNavPointRef.current?.w}
          height={focusedNavPointRef.current?.h}
          pathData={focusedNavPointRef.current?.pathData}
        />
        {tooltipElement}
        </div>{/* end role="img" */}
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
)), "StreamOrdinalFrame")

export default StreamOrdinalFrame
