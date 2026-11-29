"use client"

import { withAudienceNoteDescriptions } from "../../charts/shared/annotationAudienceText"
// Retain the released React namespace spelling in this component's inferred declaration.
import type * as React from "react"
import {
  forwardRef,
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useId,
  useRef,
  useMemo,
  useState
} from "react"
import type { FrameMargin } from "../useFrame"
import { fillPatternMotionClock } from "../fillPattern/runtime"
import { idlePatternMotion, notePatternPaint, patternFrameDue } from "../patternFrameRefresh"
import { useFrame } from "../useFrame"
import { useHydration, useWasHydratingFromSSR } from "../useHydration"
import {
  CanvasFrameBackground,
  useFrameCanvasHost
} from "../useCanvasFrameHost"
import { isServerEnvironment } from "../isServerEnvironment"
import { getDevicePixelRatio, prepareCanvas, subscribeToCanvasFontInvalidation } from "../canvasSetup"
import {
  createPhysicsCanvasThemeCache,
  physicsCanvasColorWithAlpha,
  physicsCanvasThemeCSSValue,
  physicsThemeVariables
} from "./PhysicsCanvasTheme"
import { resolveCanvasPaint } from "../renderers/canvasRenderHelpers"
import { PhysicsSVGOverlay } from "./PhysicsSVGOverlay"
import { usePhysicsAnnotationAnchors } from "./usePhysicsAnnotationAnchors"
import type { PhysicsBodyState } from "./PhysicsKernel"
import type { PhysicsWorkerExecution } from "./physicsWorkerStartup"
import {
  PhysicsPipelineStore,
  type PhysicsObservationEvent,
  type PhysicsPipelineSnapshot,
  type PhysicsQueuedSpawn,
  type PhysicsSpawnPacingOptions
} from "./PhysicsPipelineStore"
import {
  createPhysicsFrameStore,
  defaultPhysicsFrameClock
} from "./physicsFrameSetup"
import { createPhysicsSettledSVG } from "./PhysicsSettledSVGElement"
import type { PhysicsSettledBodyStyleContext } from "./PhysicsSettledScene"
import { renderPhysicsSettledChrome } from "./physicsSettledChrome"
import { composePhysicsControllers } from "./PhysicsControllers"
import {
  DEFAULT_PHYSICS_WORKER_BODY_THRESHOLD,
  isPhysicsWorkerConfigSupported,
  isPhysicsWorkerPacingSupported,
  shouldUsePhysicsWorker,
  type PhysicsWorkerCommand,
  type PhysicsWorkerFrame
} from "./PhysicsWorkerProtocol"
import { PhysicsWorkerHostMutations, physicsWorkerPayloadFrame, replacesPhysicsMirror, type PhysicsWorkerHostMutation } from "./physicsWorkerHostMutations"
import {
  isPhysicsDocumentVisible,
  usePhysicsFrameLifecyclePolicy
} from "./usePhysicsFrameLifecyclePolicy"
import { FocusRing } from "../FocusRing"
import {
  SceneRevisionDiagnosticsObserver,
  useSceneRevisionDiagnostics
} from "../sceneRevisionDiagnostics"
import {
  AccessibleTablePortal,
  ScreenReaderSummary,
  SkipToTableLink
} from "../AccessibleDataTable"
import {
  drawBody,
  drawPopAnimations,
  physicsBodyRadius,
  type StreamPhysicsPopAnimation
} from "./physicsBodyCanvas"
import {
  cloneRegionStateSnapshot,
  ensureInternalRegionState,
  mergeRegionAttributes,
  publicRegionState,
  regionSensorId,
  regionToSemanticItem,
  regionRuntimeEffectsRequireSync,
  resolveRegionCharge,
  resolveRegionVector,
  resolveStyle,
  runPhysicsPostTick,
  runPhysicsObservedSteps,
  type InternalStreamPhysicsBodyRegionState
} from "./physicsRegionRuntime"
import type {
  PhysicsCanvasPaintContext,
  PhysicsSemanticItem,
  StreamPhysicsBodyForce,
  StreamPhysicsFrameHandle,
  StreamPhysicsFrameProps,
  StreamPhysicsRegionEffect,
  StreamPhysicsRegionEffectContext,
  StreamPhysicsRegionEvent,
  StreamPhysicsRegionVector
} from "./StreamPhysicsTypes"
import { usePhysicsFrameObservationEmitter } from "./physicsFrameObservations"
import { resolvePhysicsFramePipelineConfig } from "./physicsFramePipelineConfig"
import { usePhysicsCanvasPointer } from "./usePhysicsCanvasPointer"
import { usePhysicsItemHover } from "./usePhysicsItemHover"
import { usePhysicsSemanticNavigation } from "./usePhysicsSemanticNavigation"

export type {
  PhysicsBodyMark,
  StreamPhysicsPopOptions
} from "./physicsBodyCanvas"
export type {
  PhysicsBodySelection,
  PhysicsBodySemanticItemAccessor,
  PhysicsBodySemanticItemContext,
  PhysicsBodyStyleContext,
  PhysicsCanvasPaintContext,
  PhysicsHoverData,
  PhysicsSemanticItem,
  StreamPhysicsBodyForce,
  StreamPhysicsBodyForceContext,
  StreamPhysicsBodyRegionState,
  StreamPhysicsExecutionState,
  StreamPhysicsFrameHandle,
  StreamPhysicsFrameProps,
  StreamPhysicsRegionEffect,
  StreamPhysicsRegionEffectContext,
  StreamPhysicsRegionEvent,
  StreamPhysicsRegionKind,
  StreamPhysicsRegionVector
} from "./StreamPhysicsTypes"

import {
  renderPhysicsTooltip,
  PhysicsSemanticDataTable,
  renderPhysicsAnnouncements
} from "./physicsSemanticUI"
import { withDisplayName } from "../../charts/shared/withDisplayName"

const DEFAULT_SIZE: [number, number] = [640, 360]
const EMPTY_REGION_EFFECTS: StreamPhysicsRegionEffect[] = []
const DEFAULT_MARGIN: FrameMargin = { top: 0, right: 0, bottom: 0, left: 0 }
const CHART_TYPE = "StreamPhysicsFrame"
const SETTLED_THEME_BACKGROUND = /* @__PURE__ */ physicsCanvasThemeCSSValue("background")
const SETTLED_THEME_PRIMARY = /* @__PURE__ */ physicsCanvasThemeCSSValue("primary")
const SETTLED_THEME_TEXT = /* @__PURE__ */ physicsCanvasThemeCSSValue("text")
const DEFAULT_SELECTED_BODY_STYLE = {
  stroke: SETTLED_THEME_TEXT,
  strokeWidth: 2,
  opacity: 1
}

export const StreamPhysicsFrame = /* @__PURE__ */ withDisplayName(/* @__PURE__ */ memo(
  /* @__PURE__ */ forwardRef<StreamPhysicsFrameHandle, StreamPhysicsFrameProps>(
    function StreamPhysicsFrame(props, ref) {
      const {
        accessibleTable = true,
        annotations,
        onAnnotationActivate,
        autoPlaceAnnotations,
        background,
        backgroundGraphics,
        backgroundGraphicsBackdrop,
        maxDevicePixelRatio,
        bodySemanticItemLimit = 200,
        bodySemanticItems = false,
        bodySemanticUpdateMs = 200,
        bodyForces,
        bodyStyle,
        chartId,
        className,
        frameScheduler,
        clock,
        random,
        seed,
        color,
        config,
        controllers,
        continuous = false,
        description,
        emphasis,
        chartMode,
        enableHover = true,
        foregroundGraphics,
        hoverRadius = 16,
        initialSpawns,
        initialSpawnPacing,
        legend,
        legendClickBehavior,
        legendHighlightedCategory,
        legendHoverBehavior,
        legendIsolatedCategories,
        legendLayout,
        legendPosition,
        margin: marginProp,
        onClick,
        onObservation,
        onRegionEvent,
        onSimulationExecutionChange,
        onBodyHover,
        onBodyPointerDown,
        onSemanticItemActivate,
        onSemanticItemFocus,
        onTick,
        opacity,
        paused = false,
        regionEffects = EMPTY_REGION_EFFECTS,
        responsiveHeight,
        responsiveWidth,
        selectedBodyStyle = DEFAULT_SELECTED_BODY_STYLE,
        selection,
        semanticItems = [],
        semanticItemTooltipContent,
        simulationExecution = "auto",
        size: sizeProp = DEFAULT_SIZE,
        stroke,
        strokeWidth,
        summary,
        theme,
        suspendWhenHidden = true,
        svgAnnotationRules,
        title,
        tooltipContent,
        workerBodyThreshold = DEFAULT_PHYSICS_WORKER_BODY_THRESHOLD,
        renderBody: renderBodyProp,
        beforePaint,
        afterPaint
      } = props
      const stylePrimitives = useMemo(
        () => ({ color, stroke, strokeWidth, opacity }),
        [color, opacity, stroke, strokeWidth]
      )
      const onObservationRef = useRef(onObservation)
      onObservationRef.current = onObservation
      const chartIdRef = useRef(chartId)
      chartIdRef.current = chartId

      const regionStateRef = useRef<
        Map<string, InternalStreamPhysicsBodyRegionState>
      >(new Map())
      const regionEffectsRef = useRef(regionEffects)
      regionEffectsRef.current = regionEffects
      const bodyForcesRef = useRef(bodyForces)
      const onRegionEventRef = useRef(onRegionEvent)
      onRegionEventRef.current = onRegionEvent
      const onTickRef = useRef(onTick)
      onTickRef.current = onTick
      const onFrameRef = useRef(props.onFrame)
      onFrameRef.current = props.onFrame
      const steppingRef = useRef(false)
      const readyToStepRef = useRef(false)
      const reducedRunRef = useRef<{
        store: PhysicsPipelineStore
        revision: number
        bodyForces: StreamPhysicsBodyForce | undefined
        controllers: typeof composedControllers
        regionEffects: typeof regionEffects
        paused: boolean
        visible: boolean
      } | null>(null)
      const composedControllers = useMemo(
        () => composePhysicsControllers(controllers),
        [controllers]
      )
      const composedControllersRef = useRef(composedControllers)
      composedControllersRef.current = composedControllers
      const continuousEffective =
        continuous || Boolean(composedControllers?.continuous)
      const continuousRef = useRef(continuousEffective)
      continuousRef.current = continuousEffective

      const composedBodyForces = useMemo<
        StreamPhysicsBodyForce | undefined
      >(() => {
        if (!composedControllers?.controllers.some((controller) => controller.bodyForce)) return bodyForces
        if (!bodyForces) return composedControllers.bodyForce
        const controllerForce = composedControllers.bodyForce
        return (context) => {
          const a =
            typeof bodyForces === "function" ? bodyForces(context) : bodyForces
          const b =
            typeof controllerForce === "function"
              ? controllerForce(context)
              : controllerForce
          if (!a && !b) return null
          return {
            x: (a?.x ?? 0) + (b?.x ?? 0),
            y: (a?.y ?? 0) + (b?.y ?? 0)
          }
        }
      }, [bodyForces, composedControllers])
      bodyForcesRef.current = composedBodyForces

      const regionBySensorId = useMemo(() => {
        return new Map(
          regionEffects.map((region) => [regionSensorId(region), region])
        )
      }, [regionEffects])
      const regionById = useMemo(() => {
        return new Map(regionEffects.map((region) => [region.id, region]))
      }, [regionEffects])
      const regionSemanticItems = useMemo(
        () =>
          regionEffects
            .map(regionToSemanticItem)
            .filter((item): item is PhysicsSemanticItem => item != null),
        [regionEffects]
      )
      const [bodySemanticItemsSnapshot, setBodySemanticItemsSnapshot] =
        useState<PhysicsSemanticItem[]>([])
      const allSemanticItems = useMemo(
        () =>
          bodySemanticItemsSnapshot.length || regionSemanticItems.length
            ? [
                ...semanticItems,
                ...bodySemanticItemsSnapshot,
                ...regionSemanticItems
              ]
            : semanticItems,
        [bodySemanticItemsSnapshot, regionSemanticItems, semanticItems]
      )
      const hasRuntimeRegionEffects = useMemo(
        () => regionRuntimeEffectsRequireSync(regionEffects),
        [regionEffects]
      )
      const hasRuntimeBodyForces = Boolean(composedBodyForces)
      const storeRef = useRef<PhysicsPipelineStore | null>(null)
      const wallClockRef = useRef<() => number>(
        clock ?? defaultPhysicsFrameClock
      )
      wallClockRef.current = clock ?? defaultPhysicsFrameClock

      const applyRegionImpulse = useCallback(
        (
          bodyId: string,
          region: StreamPhysicsRegionEffect,
          vector:
            | StreamPhysicsRegionVector
            | ((
                context: StreamPhysicsRegionEffectContext
              ) => StreamPhysicsRegionVector | null | undefined)
            | undefined
        ) => {
          const store = storeRef.current
          if (!store || !vector) return false
          const body = store
            .readBodies()
            .find((candidate) => candidate.id === bodyId)
          const internalState = regionStateRef.current.get(bodyId)
          const regionState = publicRegionState(internalState)
          if (!body || !regionState) return false
          const resolved = resolveRegionVector(vector, {
            body,
            region,
            regionState
          })
          if (!resolved || (!resolved.x && !resolved.y)) return false
          store.applyImpulse(bodyId, resolved.x ?? 0, resolved.y ?? 0)
          return true
        },
        []
      )

      const emitRegionEvent = useCallback(
        (
          type: StreamPhysicsRegionEvent["type"],
          region: StreamPhysicsRegionEffect,
          observation: PhysicsObservationEvent
        ) => {
          if (!observation.bodyId) return
          const publicState = publicRegionState(
            regionStateRef.current.get(observation.bodyId)
          )
          if (!publicState) return
          const event: StreamPhysicsRegionEvent = {
            bodyId: observation.bodyId,
            datum: observation.datum,
            observation,
            region,
            regionState: publicState,
            type
          }
          if (type === "region-enter") region.onEnter?.(event)
          else region.onExit?.(event)
          onRegionEventRef.current?.(event)
        },
        []
      )

      const handleRegionObservation = useCallback(
        (event: PhysicsObservationEvent) => {
          const region = event.sensorId
            ? regionBySensorId.get(event.sensorId)
            : undefined
          if (!region || !event.bodyId) return
          const internalState = ensureInternalRegionState(
            regionStateRef.current,
            event.bodyId
          )
          const body = storeRef.current
            ?.readBodies()
            .find((candidate) => candidate.id === event.bodyId)
          const publicStateBefore = publicRegionState(internalState)
          const context =
            body && publicStateBefore
              ? { body, region, regionState: publicStateBefore }
              : null

          if (event.type === "physics-proximity-enter") {
            internalState.activeRegionIds.add(region.id)
            internalState.regionIds.add(region.id)
            internalState.energy += region.energyDelta ?? 0
            if (context) {
              mergeRegionAttributes(region, context, internalState)
              const charge = resolveRegionCharge(region, context)
              if (charge !== undefined)
                internalState.charges[region.id] = charge
            }
            applyRegionImpulse(event.bodyId, region, region.impulseOnEnter)
            emitRegionEvent("region-enter", region, event)
          } else if (event.type === "physics-proximity-exit") {
            internalState.activeRegionIds.delete(region.id)
            applyRegionImpulse(event.bodyId, region, region.impulseOnExit)
            emitRegionEvent("region-exit", region, event)
          }
        },
        [applyRegionImpulse, emitRegionEvent, regionBySensorId]
      )

      const dirtyRef = useRef(true)
      const frame = useFrame({
        sizeProp,
        responsiveWidth,
        responsiveHeight,
        userMargin: marginProp,
        marginDefault: DEFAULT_MARGIN,
        legend,
        legendPosition,
        legendLayout,
        themeDirtyRef: dirtyRef,
        skipInitialThemeInvalidation: true,
        foregroundGraphics,
        backgroundGraphics,
        frameScheduler,
        clock,
        random,
        seed,
        paused,
        suspendWhenHidden
      })
      const {
        margin,
        rafRef,
        reducedMotion,
        reducedMotionRef,
        renderFnRef,
        cancelRender,
        resolvedBackground,
        resolvedForeground,
        responsiveRef,
        scheduleRender,
        size,
        frameRuntime,
        currentTheme
      } = frame

      useEffect(() => subscribeToCanvasFontInvalidation(() => {
        dirtyRef.current = true
        scheduleRender()
      }), [scheduleRender])

      const frameWidth = size[0]
      const frameHeight = size[1]
      const plotWidth = Math.max(1, frameWidth - margin.left - margin.right)
      const plotHeight = Math.max(1, frameHeight - margin.top - margin.bottom)

      const augmentedConfig = useMemo(
        () =>
          resolvePhysicsFramePipelineConfig({
            annotations,
            chartId,
            chartType: CHART_TYPE,
            config,
            onRegionObservation: handleRegionObservation,
            regionEffects,
            seed,
            size: [plotWidth, plotHeight]
          }),
        [
          annotations,
          chartId,
          config,
          handleRegionObservation,
          regionEffects,
          seed,
          plotWidth,
          plotHeight
        ]
      )
      const hadConfiguredCollidersRef = useRef(
        augmentedConfig?.colliders !== undefined
      )

      if (!storeRef.current) {
        const store = createPhysicsFrameStore(
          augmentedConfig,
          initialSpawns,
          initialSpawnPacing
        )
        store.setPaused(paused)
        if (suspendWhenHidden) store.setVisible(isPhysicsDocumentVisible())
        storeRef.current = store
      }

      const lastFrameTimeRef = useRef<number | null>(null)
      const themeCacheRef = useRef<ReturnType<
        typeof createPhysicsCanvasThemeCache
      > | null>(null)
      if (!themeCacheRef.current) {
        themeCacheRef.current = createPhysicsCanvasThemeCache()
      }
      const sceneRevisionDiagnosticsRef =
        useSceneRevisionDiagnostics("StreamPhysicsFrame")
      const executionStateKeyRef = useRef("")
      const svgInstanceId = useId().replace(/:/g, "")
      const workerExecutionRef = useRef<PhysicsWorkerExecution>({ phase: "sync" })
      const [hostMutations] = useState(() => new PhysicsWorkerHostMutations())
      const logicalClockRef = useRef<() => number>(frameRuntime.now)
      logicalClockRef.current = frameRuntime.now
      const hydrated = useHydration()
      const wasHydratingFromSSR = useWasHydratingFromSSR()
      const popAnimationsRef = useRef(
        new Map<string, StreamPhysicsPopAnimation>()
      )
      const liveRegionId = `${svgInstanceId}-physics-live`
      const emitObservation = usePhysicsFrameObservationEmitter({
        onObservationRef,
        chartIdRef,
        wallClockRef
      })
      const {
        keyboardOwnsFocus,
        clearSemanticFocus,
        resolveSemanticBody,
        clearHover,
        focusedBodyIdRef,
        focusedSemanticItem,
        handleCanvasPointerDown,
        hoverData,
        hoverDataRef,
        onKeyDown,
        setFocusedSemanticItem,
        setHoverData,
        syncBodySemanticItems
      } = usePhysicsSemanticNavigation({
        margin,
        allSemanticItems,
        bodySemanticItemLimit,
        bodySemanticItems,
        bodySemanticUpdateMs,
        emitObservation,
        enableHover,
        hoverRadius,
        logicalClockRef,
        onBodyHover,
        onBodyPointerDown,
        onClick,
        onSemanticItemActivate,
        onSemanticItemFocus,
        setBodySemanticItemsSnapshot,
        storeRef
      })

      const [annotationAnchors, syncAnnotationAnchors] = usePhysicsAnnotationAnchors(annotations)

      const { canvasRef, resolutionDirtyRef } = useFrameCanvasHost(frame, {
        hydrated,
        wasHydratingFromSSR,
        storeRef,
        dirtyRef,
        manageFrameRuntime: false,
        skipInitialCanvasPaintInvalidation: true,
        maxDevicePixelRatio,
        // Physics always paints via its own loop; resolutionDirty covers zoom/DPR
        // without a full dirty rebuild. maxDevicePixelRatio is host-owned.
        canvasPaintDependencies: [
          background,
          backgroundGraphics,
          scheduleRender
        ]
      })
      const itemHover = usePhysicsItemHover(allSemanticItems, margin, enableHover, emitObservation, clearSemanticFocus, clearHover)
      const physicsCanvasPointer = usePhysicsCanvasPointer({
        keyboardOwnsFocus,
        margin,
        clearKeyboardFocus: clearSemanticFocus,
        hoverDataRef,
        resolveSemanticBody,
        canvasRef,
        clearHover,
        emitObservation,
        enableHover,
        hoverRadius,
        onBodyHover,
        setHoverData,
        storeRef
      })

      const patternMotionRef = useRef(idlePatternMotion())
      const paint = useCallback((forceSemanticUpdate = false) => {
        const canvas = canvasRef.current
        const store = storeRef.current
        if (!canvas || !store) return
        const sceneRevisionCheck =
          sceneRevisionDiagnosticsRef.current.beforeCompute(
            store.getLastUpdateResult(),
            false
          )
        // Consume resolution dirty (browser zoom) so a paint-only invalidation
        // does not stick; physics paint always re-rasterizes when scheduled.
        resolutionDirtyRef.current = false
        const dpr = getDevicePixelRatio(maxDevicePixelRatio, size)
        const ctx = prepareCanvas(canvas, size, margin, dpr)
        if (!ctx) {
          sceneRevisionDiagnosticsRef.current.afterCompute(
            sceneRevisionCheck,
            false,
            false
          )
          return
        }

        const theme = themeCacheRef.current!.resolve(ctx)
        const paintContext: PhysicsCanvasPaintContext = {
          theme,
          resolvePaint: (paint, fallback) =>
            resolveCanvasPaint(ctx, paint, fallback),
          withAlpha: physicsCanvasColorWithAlpha
        }
        ctx.clearRect(-margin.left, -margin.top, size[0], size[1])
        if (!backgroundGraphics && background !== "transparent") {
          ctx.fillStyle =
            background == null
              ? theme.background
              : paintContext.resolvePaint(background, theme.background)
          ctx.fillRect(-margin.left, -margin.top, size[0], size[1])
        }
        // Physics bodies render in plot-local coordinates just like the other
        // frame families. Keep that scene inside the legend/title-reserved
        // rectangle rather than letting a direct-frame legend paint over it.
        ctx.save()
        ctx.beginPath()
        ctx.rect(0, 0, plotWidth, plotHeight)
        ctx.clip()

        const snapshot = store.runtimeState()
        const bodies = store.readBodies()
        const camera = store.viewTransform()
        ctx.translate(camera.x, camera.y)
        const bodyCursors = physicsCanvasPointer.begin()
        // Throttle moving frames, but always publish the final navigation
        // geometry when motion stops or a caller advances the model manually.
        syncBodySemanticItems(
          bodies, snapshot.simulationState,
          forceSemanticUpdate || reducedMotionRef.current || snapshot.simulationState !== "running"
        )
        const paintTime = logicalClockRef.current()
        syncAnnotationAnchors(bodies, camera, paintTime)
        if (beforePaint) {
          ctx.save()
          beforePaint(ctx, bodies, paintContext)
          ctx.restore()
        }
        const patternClock = fillPatternMotionClock(
          !reducedMotionRef.current && snapshot.visible && !snapshot.paused ? paintTime : undefined
        )
        for (const body of bodies) {
          const internalRegionState = regionStateRef.current.get(body.id)
          const activeRegions = internalRegionState
            ? Array.from(internalRegionState.activeRegionIds)
                .map((id) => regionById.get(id))
                .filter(
                  (region): region is StreamPhysicsRegionEffect =>
                    region != null
                )
            : []
          const style = resolveStyle(
            body,
            snapshot.simulationState,
            bodyStyle,
            selectedBodyStyle,
            selection,
            publicRegionState(internalRegionState),
            activeRegions,
            theme.primary,
            theme.text,
            stylePrimitives
          )
          physicsCanvasPointer.collect(
            bodyCursors,
            body,
            style,
            !!renderBodyProp
          )
          if (renderBodyProp) {
            ctx.save()
            renderBodyProp(ctx, body, style, paintContext)
            ctx.restore()
          } else {
            drawBody(ctx, body, style, currentTheme.dataStates, patternClock)
          }
        }
        if (notePatternPaint(patternMotionRef.current, paintTime, patternClock?.animated ?? false)) scheduleRender()
        physicsCanvasPointer.syncBodyCursors(canvas, store, bodyCursors)
        if (afterPaint) {
          ctx.save()
          afterPaint(ctx, bodies, paintContext)
          ctx.restore()
        }
        // Reduced motion stops the animation loop. Retiring effects here also
        // clears a burst already in flight when the preference changes.
        if (reducedMotionRef.current) {
          popAnimationsRef.current.clear()
        } else {
          drawPopAnimations(
            ctx,
            popAnimationsRef.current,
            logicalClockRef.current()
          )
        }
        ctx.restore()
        sceneRevisionDiagnosticsRef.current.afterCompute(
          sceneRevisionCheck,
          // Painting an unchanged retained world is not another scene rebuild.
          sceneRevisionCheck.wasUnconsumed,
          // Theme/style invalidation requests a repaint of retained geometry.
          dirtyRef.current
        )
        dirtyRef.current = false
        onFrameRef.current?.(store)
      }, [
        canvasRef,
        resolutionDirtyRef,
        sceneRevisionDiagnosticsRef,
        size,
        margin,
        plotWidth,
        plotHeight,
        backgroundGraphics,
        background,
        maxDevicePixelRatio,
        syncBodySemanticItems,
        syncAnnotationAnchors,
        beforePaint,
        afterPaint,
        bodyStyle,
        selectedBodyStyle,
        selection,
        stylePrimitives,
        renderBodyProp,
        regionById,
        physicsCanvasPointer,
        currentTheme.dataStates,
        scheduleRender,
        reducedMotionRef
      ])

      // Execution listeners may be inline callbacks. Keep worker teardown and
      // config effects stable when a parent replaces only that listener.
      const executionListenerRef = useRef(onSimulationExecutionChange)
      executionListenerRef.current = onSimulationExecutionChange
      const reportExecutionState = useCallback(
        (execution: "sync" | "worker", reason?: string) => {
          const store = storeRef.current
          const key = `${simulationExecution}:${execution}:${reason ?? ""}`
          if (executionStateKeyRef.current === key) return
          executionStateKeyRef.current = key
          executionListenerRef.current?.({
            execution,
            liveBodies: store?.liveBodyCount() ?? 0,
            queuedBodies: store?.queueSize() ?? 0,
            reason,
            requested: simulationExecution
          })
        },
        [simulationExecution]
      )

      const stopWorker = useCallback(
        (reason?: string, report = true, failed = false) => {
          const previous = workerExecutionRef.current
          // Revoke ownership before termination rejects pending promises.
          workerExecutionRef.current = { phase: failed ? "failed" : "sync" }
          if ("session" in previous) previous.session?.terminate()
          hostMutations.clear()
          if (report) reportExecutionState("sync", reason)
        },
        [hostMutations, reportExecutionState]
      )

      const workerUnsupportedReason = useCallback((): string | null => {
        if (!hydrated) return "hydrating"
        if (typeof window === "undefined" || typeof Worker === "undefined") return "worker unavailable"
        if (hasRuntimeRegionEffects)
          return "runtime region effects require sync"
        if (hasRuntimeBodyForces) return "body forces require sync"
        if (composedControllers) return "physics controllers require sync"
        if (onTick) return "fixed-step onTick requires sync"
        if (!isPhysicsWorkerConfigSupported(augmentedConfig ?? {})) {
          return "config is not worker-cloneable"
        }
        if (!isPhysicsWorkerPacingSupported(initialSpawnPacing)) {
          return "spawn pacing is not worker-cloneable"
        }
        if (workerExecutionRef.current.phase === "failed") return "worker fallback"
        return null
      }, [
        augmentedConfig,
        composedControllers,
        hasRuntimeBodyForces,
        hasRuntimeRegionEffects,
        hydrated,
        onTick,
        initialSpawnPacing
      ])

      const workerChoice = useCallback(() => {
        const store = storeRef.current
        const reason = workerUnsupportedReason()
        if (!store || reason) return { reason, useWorker: false }
        const liveBodies = store.liveBodyCount()
        const queuedBodies = store.queueSize()
        const useWorker = shouldUsePhysicsWorker(
          simulationExecution,
          liveBodies,
          queuedBodies,
          workerBodyThreshold
        )
        return {
          reason: useWorker
            ? simulationExecution === "worker"
              ? "forced worker"
              : "body threshold"
            : "below threshold",
          useWorker
        }
      }, [simulationExecution, workerBodyThreshold, workerUnsupportedReason])

      const applyWorkerFrame = useCallback(
        (frame: PhysicsWorkerFrame, replayObservations = true) => {
          const store = storeRef.current
          if (!store) return store
          store.applyWorkerFrame(frame)
          hostMutations.reapply(store, frame)
          // Worker callbacks are stripped for structured cloning. Deliver their
          // observations after restoring bodies so region callbacks have context.
          if (replayObservations)
            for (const event of frame.result.observations) {
              augmentedConfig?.observation?.onObservation?.(event)
            }
          dirtyRef.current = true
          return store
        },
        [augmentedConfig, hostMutations]
      )

      const finishWorkerFrame = useCallback(
        (
          frame: PhysicsWorkerFrame,
          notifyTick = true,
          replayObservations = true
        ) => {
          const store = applyWorkerFrame(frame, replayObservations)
          if (!store) return
          if (notifyTick) onTick?.(frame.result, store.controls())
          paint()

          const latest = store.runtimeState()
          const popAnimationsActive = popAnimationsRef.current.size > 0
          if (
            (frame.result.shouldContinue || popAnimationsActive) &&
            !latest.paused &&
            latest.visible &&
            !reducedMotionRef.current
          ) {
            scheduleRender()
          }
        },
        [applyWorkerFrame, onTick, paint, reducedMotionRef, scheduleRender]
      )

      const handleWorkerError = useCallback(
        (error: unknown) => {
          const message = error instanceof Error ? error.message : String(error)
          stopWorker(`worker failed: ${message || "unknown error"}`, true, true)
        },
        [stopWorker]
      )

      const startWorkerIfNeeded = useCallback(() => {
        const store = storeRef.current
        if (!store) return false

        const choice = workerChoice()
        const execution = workerExecutionRef.current
        const ownsWorker = "session" in execution
        if (!choice.useWorker) {
          if (ownsWorker) {
            stopWorker(choice.reason ?? "sync fallback")
          } else {
            reportExecutionState("sync", choice.reason ?? "sync")
          }
          return false
        }

        if (ownsWorker) return true

        const starting: Extract<PhysicsWorkerExecution, { phase: "starting" }> = {
          phase: "starting",
          session: null
        }
        workerExecutionRef.current = starting
        let owner: PhysicsWorkerExecution = starting

        import("./PhysicsWorkerClient")
          .then(({ PhysicsWorkerSession, initializeCurrentPhysicsWorker }) => {
            if (workerExecutionRef.current !== starting) return null
            const session = new PhysicsWorkerSession()
            starting.session = session
            return initializeCurrentPhysicsWorker(session, store, augmentedConfig ?? {},
              () => workerExecutionRef.current === starting)
          })
          .then((frame) => {
            if (!frame || workerExecutionRef.current !== starting || !starting.session) return
            owner = {
              phase: "active",
              session: starting.session,
              pending: null
            }
            workerExecutionRef.current = owner
            applyWorkerFrame(frame)
            if (workerExecutionRef.current !== owner) return
            reportExecutionState("worker", choice.reason ?? "worker")
            if (workerExecutionRef.current !== owner) return
            paint()
            const latest = storeRef.current?.workerState()
            if (
              frame.result.shouldContinue &&
              latest &&
              !latest.paused &&
              latest.visible &&
              !reducedMotionRef.current
            ) {
              lastFrameTimeRef.current = null
              scheduleRender()
            }
          })
          .catch((error) => {
            if (workerExecutionRef.current !== owner) return
            handleWorkerError(error)
            scheduleRender()
          })

        return true
      }, [
        applyWorkerFrame,
        augmentedConfig,
        handleWorkerError,
        paint,
        reducedMotionRef,
        reportExecutionState,
        scheduleRender,
        stopWorker,
        workerChoice
      ])

      const postWorkerCommand = useCallback(
        (command: PhysicsWorkerCommand, notifyTick = true, mutation?: PhysicsWorkerHostMutation, supersedes = false) => {
          const execution = workerExecutionRef.current
          if (execution.phase !== "active") return
          const { session } = execution
          const token = mutation && hostMutations.track(mutation, supersedes)
          session
            .request(command)
            .then((payload) => {
              if (workerExecutionRef.current !== execution) return
              hostMutations.acknowledge(token)
              const frame = physicsWorkerPayloadFrame(payload)
              // Imperative tick/settle already deliver observations in the
              // synchronous mirror used to provide their immediate return value.
              if (frame)
                finishWorkerFrame(
                  frame,
                  notifyTick,
                  command.type !== "tick" && command.type !== "settle"
                )
            })
            // Replacing a worker rejects its pending commands; only the current one can fail.
            .catch((error) => { if (workerExecutionRef.current === execution) handleWorkerError(error) })
        },
        [finishWorkerFrame, handleWorkerError, hostMutations]
      )

      const runObservedSteps = useCallback((options: { deltaSeconds?: number; maxSteps?: number } = {}) => {
        const store = storeRef.current!
        const wasStepping = steppingRef.current
        steppingRef.current = true
        try {
          if (!composedControllersRef.current && !onTickRef.current && !bodyForcesRef.current &&
            !regionRuntimeEffectsRequireSync(regionEffectsRef.current)) {
            const result = options.deltaSeconds === undefined
              ? store.settleWithObservations(options.maxSteps)
              : store.tick(options.deltaSeconds)
            return { result, snapshot: store.runtimeState(), regionEffectsApplied: false, bodyForcesApplied: false }
          }
          return runPhysicsObservedSteps(store, (result) => runPhysicsPostTick({
            store,
            result,
            regionEffects: regionEffectsRef.current,
            regionState: regionStateRef.current,
            bodyForces: bodyForcesRef.current,
            composed: composedControllersRef.current,
            onTick: onTickRef.current
          }), {
            ...options,
            continueWhile: () => Boolean(continuousRef.current ||
              bodyForcesRef.current || regionRuntimeEffectsRequireSync(regionEffectsRef.current))
          })
        } finally {
          steppingRef.current = wasStepping
        }
      }, [])

      const frameDrivenWork = continuousEffective || hasRuntimeBodyForces || hasRuntimeRegionEffects
      const requestRender = useCallback(() => {
        const store = storeRef.current
        // A controller may use the frame ref to push/pop during a step. The
        // active run will consume that work and paint; never recursively settle.
        if (!store || !readyToStepRef.current || steppingRef.current) return
        const usingWorker = startWorkerIfNeeded()
        const snapshot = store.runtimeState()
        if (
          snapshot.paused ||
          !snapshot.visible ||
          (!store.hasPendingWork() && !frameDrivenWork) ||
          reducedMotionRef.current
        ) {
          renderFnRef.current()
          return
        }
        if (usingWorker && workerExecutionRef.current.phase === "starting") return
        // Do NOT null lastFrameTime here. Pause/resume/visibility already reset
        // the clock; wiping it on every kick (React re-renders, push, config
        // patches) forces zero-delta ticks and stalls motion under thrash.
        scheduleRender()
      }, [
        frameDrivenWork,
        reducedMotionRef,
        renderFnRef,
        scheduleRender,
        startWorkerIfNeeded
      ])

      const renderFrame = useCallback(() => {
        cancelRender()
        rafRef.current = null
        const store = storeRef.current
        if (!store || !readyToStepRef.current) return

        // A reduced-motion settle does not advance from the RAF clock. Clear the
        // animated-path timestamp before both worker and sync settles so the first
        // frame after the preference is disabled resumes with a zero delta.
        const reducedMotionForFrame = reducedMotionRef.current
        if (reducedMotionForFrame) {
          lastFrameTimeRef.current = null
          const previous = reducedRunRef.current
          const state = store.runtimeState()
          if (previous?.store === store && previous.revision === store.version() &&
            previous.bodyForces === bodyForcesRef.current &&
            previous.controllers === composedControllersRef.current &&
            previous.regionEffects === regionEffectsRef.current &&
            previous.paused === state.paused && previous.visible === state.visible) {
            paint()
            return
          }
        }

        // A settled world's texture can keep moving without ticking the simulation or worker.
        if (patternMotionRef.current.animating && !reducedMotionForFrame &&
          !frameDrivenWork &&
          !popAnimationsRef.current.size && !store.hasPendingWork()) {
          const state = store.runtimeState()
          if (dirtyRef.current || resolutionDirtyRef.current || state.paused || !state.visible ||
            patternFrameDue(patternMotionRef.current, logicalClockRef.current())) paint()
          else scheduleRender()
          return
        }

        const execution = workerExecutionRef.current
        if (execution.phase === "active") {
          if (execution.pending) {
            // A media-query change can arrive while the previous worker frame is
            // in flight. Remember the request so entering reduced motion still
            // settles, and leaving it still restarts the RAF path after the worker
            // response lands.
            execution.pending.renderRequested = true
            return
          }
          let deltaSeconds = 0
          if (!reducedMotionForFrame) {
            const now = logicalClockRef.current()
            deltaSeconds =
              lastFrameTimeRef.current !== null
                ? (now - lastFrameTimeRef.current) / 1000
                : 0
            lastFrameTimeRef.current = now
          }
          const { session } = execution
          const pending = { renderRequested: false }
          execution.pending = pending
          const request = reducedMotionForFrame
            ? session.settle()
            : session.tick(deltaSeconds)
          request
            .then((frame) => {
              if (workerExecutionRef.current !== execution || execution.pending !== pending) return
              execution.pending = null
              const { renderRequested } = pending
              finishWorkerFrame(frame)
              if (renderRequested) requestRender()
            })
            .catch((error) => {
              if (workerExecutionRef.current !== execution ||
                (execution.pending !== null && execution.pending !== pending)) return
              execution.pending = null
              const { renderRequested } = pending
              handleWorkerError(error)

              runObservedSteps(reducedMotionForFrame ? {} : { deltaSeconds })
              paint()
              if (renderRequested) requestRender()
            })
          return
        }

        let deltaSeconds: number | undefined
        if (!reducedMotionForFrame) {
          const now = logicalClockRef.current()
          const last = lastFrameTimeRef.current
          lastFrameTimeRef.current = now
          deltaSeconds = last === null ? 0 : (now - last) / 1000
        }
        const outcome = runObservedSteps({ deltaSeconds })
        if (reducedMotionForFrame) reducedRunRef.current = {
          store, revision: store.version(), bodyForces: bodyForcesRef.current,
          controllers: composedControllersRef.current, regionEffects: regionEffectsRef.current,
          paused: outcome.snapshot.paused, visible: outcome.snapshot.visible
        }
        const {
          result,
          regionEffectsApplied,
          bodyForcesApplied,
          snapshot: latest
        } = outcome
        paint()

        const popAnimationsActive = popAnimationsRef.current.size > 0
        if (
          (continuousRef.current ||
            result.shouldContinue ||
            regionEffectsApplied ||
            bodyForcesApplied ||
            popAnimationsActive) &&
          !latest.paused &&
          latest.visible &&
          !reducedMotionRef.current
        ) {
          scheduleRender()
        }
      }, [
        frameDrivenWork,
        resolutionDirtyRef,
        finishWorkerFrame,
        handleWorkerError,
        paint,
        cancelRender,
        requestRender,
        runObservedSteps,
        scheduleRender,
        reducedMotionRef,
        rafRef
      ])

      renderFnRef.current = renderFrame

      useEffect(() => {
        const store = storeRef.current
        const update = store?.updateConfigWithResult(augmentedConfig ?? {})
        const changed = Boolean(update?.changeSet.keys?.length) ||
          (augmentedConfig?.colliders === undefined && hadConfiguredCollidersRef.current)
        if (changed) stopWorker("config changed", false)
        // Frame props describe the complete authored + frame-owned collider
        // set. Clear the world once when the last configured collider source
        // disappears, without revising collider-free worlds on every rerender.
        if (
          store &&
          augmentedConfig?.colliders === undefined &&
          hadConfiguredCollidersRef.current
        ) {
          store.setColliders([])
        }
        hadConfiguredCollidersRef.current =
          augmentedConfig?.colliders !== undefined
        requestRender()
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [augmentedConfig, stopWorker])

      useEffect(() => {
        if (workerExecutionRef.current.phase === "failed")
          workerExecutionRef.current = { phase: "sync" }
        requestRender()
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [hydrated, simulationExecution, workerBodyThreshold])

      useEffect(() => {
        // `reducedMotionRef` keeps frame closures current, while this reactive
        // value makes a runtime media-query change actively enter the settle path
        // or restart RAF work when motion is allowed again.
        requestRender()
      }, [reducedMotion, requestRender, composedBodyForces, composedControllers, regionEffects])

      usePhysicsFrameLifecyclePolicy({
        cancelRender,
        frameRuntime,
        lastFrameTimeRef,
        paused,
        postWorkerCommand,
        requestRender,
        storeRef,
        suspendWhenHidden
      })

      useEffect(() => {
        return () => stopWorker("unmount", false)
      }, [stopWorker])

      useEffect(() => {
        paint()
      }, [paint])

      const enqueueSpawns = useCallback((spawns: PhysicsQueuedSpawn[], pacing?: PhysicsSpawnPacingOptions) => {
        storeRef.current!.enqueue(spawns, pacing)
        if (isPhysicsWorkerPacingSupported(pacing))
          postWorkerCommand({ type: "enqueue", spawns, pacing }, true, (store, frame) => { if (replacesPhysicsMirror(frame)) store.enqueue(spawns, pacing) })
        else if ("session" in workerExecutionRef.current) stopWorker("spawn pacing is not worker-cloneable")
        requestRender()
      }, [postWorkerCommand, requestRender, stopWorker])
      useImperativeHandle(
        ref,
        (): StreamPhysicsFrameHandle => ({
          ...storeRef.current!.controls(),
          applyImpulse: (id, ix, iy) => {
            storeRef.current!.applyImpulse(id, ix, iy)
            postWorkerCommand({ type: "applyImpulse", id, ix, iy })
            requestRender()
          },
          clear: () => {
            storeRef.current!.clear()
            regionStateRef.current.clear()
            popAnimationsRef.current.clear()
            postWorkerCommand({ type: "clear" }, true, (store) => store.clear(), true)
            requestRender()
          },
          clearRegionState: (bodyId) => {
            if (bodyId) regionStateRef.current.delete(bodyId)
            else regionStateRef.current.clear()
            reducedRunRef.current = null
            requestRender()
          },
          getData: () => storeRef.current!.readBodies(),
          getRegionState: (bodyId) =>
            bodyId
              ? publicRegionState(regionStateRef.current.get(bodyId))
              : cloneRegionStateSnapshot(regionStateRef.current),
          getStore: () => storeRef.current!,
          pause: () => {
            frameRuntime.setPaused(true)
            lastFrameTimeRef.current = null
            cancelRender()
            storeRef.current!.setPaused(true)
            postWorkerCommand({ type: "setPaused", paused: true }, false, (store) => store.setPaused(true))
            requestRender()
          },
          push: (spawn, pacing) => enqueueSpawns([spawn], pacing),
          pushMany: enqueueSpawns,
          popBodies: (ids, options = {}) => {
            const store = storeRef.current!
            const bodyById = new Map(
              store.readBodies().map((body) => [body.id, body])
            )
            const removed = store.remove(ids)
            const now = logicalClockRef.current()
            for (const id of removed) {
              const body = bodyById.get(id)
              if (!body) continue
              regionStateRef.current.delete(id)
              if (!reducedMotionRef.current) {
                popAnimationsRef.current.set(id, {
                  body,
                  color: options.color ?? "#f59e0b",
                  durationMs: Math.max(120, options.durationMs ?? 520),
                  radius: options.radius ?? physicsBodyRadius(body),
                  scale:
                    options.scale != null && options.scale > 0
                      ? options.scale
                      : 1,
                  startedAt: now
                })
              }
              if (focusedBodyIdRef.current === id) {
                focusedBodyIdRef.current = null
                setFocusedSemanticItem(null)
              }
              setHoverData((current) => (current?.id === id ? null : current))
            }
            if (removed.length) {
              postWorkerCommand({ type: "remove", ids: removed }, true, (store) => { store.remove(removed) })
              requestRender()
            }
            return removed
          },
          remove: (ids) => {
            const removed = storeRef.current!.remove(ids)
            for (const id of ids) regionStateRef.current.delete(id)
            postWorkerCommand({ type: "remove", ids }, true, (store) => { store.remove(ids) })
            requestRender()
            return removed
          },
          restore: (snapshot: PhysicsPipelineSnapshot) => {
            storeRef.current!.restore(snapshot)
            regionStateRef.current.clear()
            popAnimationsRef.current.clear()
            postWorkerCommand({ type: "restore", snapshot }, false, (store) => store.restore(snapshot), true)
            requestRender()
          },
          resume: () => {
            frameRuntime.setPaused(false)
            lastFrameTimeRef.current = null
            storeRef.current!.setPaused(false)
            postWorkerCommand({ type: "setPaused", paused: false }, false, (store) => store.setPaused(false))
            requestRender()
          },
          settle: (maxSteps) => {
            const steps = runObservedSteps({ maxSteps }).result.steps
            postWorkerCommand({ type: "settle", maxSteps })
            paint(true)
            return steps
          },
          settleWithObservations: (maxSteps) => {
            const { result } = runObservedSteps({ maxSteps })
            postWorkerCommand({ type: "settle", maxSteps })
            paint(true)
            return result
          },
          step: (deltaSeconds) => {
            const { result } = runObservedSteps({ deltaSeconds })
            postWorkerCommand({ type: "tick", deltaSeconds })
            paint(true)
            return result
          }
        }),
        [
          cancelRender,
          enqueueSpawns,
          focusedBodyIdRef,
          frameRuntime,
          paint,
          postWorkerCommand,
          reducedMotionRef,
          requestRender,
          runObservedSteps,
          setFocusedSemanticItem,
          setHoverData
        ]
      )

      // Canvas-host layout effects can request a render before this frame's
      // imperative ref is attached. Controllers may use that ref, so start
      // execution only after the handle exists.
      useEffect(() => {
        readyToStepRef.current = true
        requestRender()
        return () => { readyToStepRef.current = false }
      }, [requestRender])
      useEffect(() => {
        themeCacheRef.current?.invalidate()
        dirtyRef.current = true
        requestRender()
      }, [theme, requestRender])

      const serverLikeRender =
        isServerEnvironment || (!hydrated && wasHydratingFromSSR)
      const wrapperClassName = [
        "stream-physics-frame",
        chartMode ? `stream-physics-frame--mode-${chartMode}` : null,
        emphasis ? `stream-physics-frame--emphasis-${emphasis}` : null,
        className
      ]
        .filter(Boolean)
        .join(" ")
      const ariaLabel =
        description ??
        (typeof title === "string" ? title : undefined) ??
        "Physics chart"
      const tableId = `${svgInstanceId}-physics-table`
      const tooltipElement = renderPhysicsTooltip({
        enableHover,
        hoverData,
        itemHover: itemHover.hover,
        tooltipContent,
        semanticItemTooltipContent,
        plotWidth,
        plotHeight,
        margin
      })
      const table = accessibleTable ? (
        <AccessibleTablePortal accessibleTable={accessibleTable}>
          <SkipToTableLink tableId={tableId} />
          <PhysicsSemanticDataTable
            chartTitle={typeof title === "string" ? title : description}
            items={allSemanticItems}
            tableId={tableId}
          />
        </AccessibleTablePortal>
      ) : null

      if (serverLikeRender) {
        const store =
          storeRef.current ??
          createPhysicsFrameStore(
            augmentedConfig,
            initialSpawns,
            initialSpawnPacing
          )
        const titleText = typeof title === "string" ? title : undefined
        const settledBodyStyle = (
          body: PhysicsBodyState,
          context: PhysicsSettledBodyStyleContext
        ) => {
          const internalRegionState = regionStateRef.current.get(body.id)
          const activeRegions = internalRegionState
            ? Array.from(internalRegionState.activeRegionIds)
                .map((id) => regionById.get(id))
                .filter(
                  (region): region is StreamPhysicsRegionEffect =>
                    region != null
                )
            : []
          return resolveStyle(
            body,
            context.simulationState,
            bodyStyle,
            selectedBodyStyle,
            selection,
            publicRegionState(internalRegionState),
            activeRegions,
            SETTLED_THEME_PRIMARY,
            SETTLED_THEME_TEXT,
            stylePrimitives
          )
        }
        const { element } = createPhysicsSettledSVG(store, {
          dataStateLooks: currentTheme.dataStates,
          maxSteps: store.isEventDropLive() ? 0 : undefined,
          decorative: true,
          width: size[0],
          height: size[1],
          title: titleText,
          description,
          background:
            backgroundGraphics || background === "transparent"
              ? undefined
              : (background ?? SETTLED_THEME_BACKGROUND),
          backgroundGraphics: resolvedBackground,
          backgroundGraphicsBackdrop,
          className: "stream-physics-frame__svg",
          foregroundGraphics: resolvedForeground,
          idPrefix: `physics-${svgInstanceId}`,
          margin,
          bodyStyle: settledBodyStyle,
          renderChrome: (scene) =>
            renderPhysicsSettledChrome(scene, props, size, margin, CHART_TYPE)
        })
        return (
          <div
            ref={responsiveRef}
            className={wrapperClassName}
            data-semiotic-mode={chartMode}
            role="group"
            aria-label={ariaLabel}
            style={{
              ...physicsThemeVariables(theme),
              width: responsiveWidth ? "100%" : size[0],
              height: responsiveHeight ? "100%" : size[1]
            }}
          >
            {table}
            <ScreenReaderSummary summary={withAudienceNoteDescriptions(summary, annotations, autoPlaceAnnotations)} />
            <div role="img" aria-label={ariaLabel}>
              {element}
            </div>
          </div>
        )
      }

      return (
        <div
          ref={responsiveRef}
          className={wrapperClassName}
          data-semiotic-mode={chartMode}
          role="group"
          aria-label={ariaLabel}
          aria-describedby={focusedSemanticItem ? liveRegionId : undefined}
          tabIndex={0}
          style={{
            ...physicsThemeVariables(theme),
            position: "relative",
            width: responsiveWidth ? "100%" : size[0],
            height: responsiveHeight ? "100%" : size[1]
          }}
          onKeyDown={onKeyDown}
        >
          {process.env.NODE_ENV !== "production" && storeRef.current && (
            <SceneRevisionDiagnosticsObserver
              store={storeRef.current}
              diagnostics={sceneRevisionDiagnosticsRef.current}
            />
          )}
          {table}
          <ScreenReaderSummary summary={withAudienceNoteDescriptions(summary, annotations, autoPlaceAnnotations)} />
          {renderPhysicsAnnouncements(
            allSemanticItems,
            focusedSemanticItem,
            hoverData,
            liveRegionId
          )}
          <div
            role="img"
            aria-label={ariaLabel}
            style={{ position: "relative", width: "100%", height: "100%" }}
            onPointerMoveCapture={itemHover.onPointerMoveCapture}
            onPointerLeave={itemHover.clear}
          >
            <CanvasFrameBackground
              size={size}
              margin={margin}
              backdropFill={backgroundGraphicsBackdrop}
            >
              {resolvedBackground}
            </CanvasFrameBackground>
            <canvas
              aria-hidden="true"
              ref={canvasRef}
              width={size[0]}
              height={size[1]}
              style={{
                position: "absolute",
                left: 0,
                top: 0,
                display: "block"
              }}
              onPointerDown={handleCanvasPointerDown}
              onPointerMove={physicsCanvasPointer.handlePointerMove}
              onPointerLeave={physicsCanvasPointer.handlePointerLeave}
            />
            {resolvedForeground}
            <PhysicsSVGOverlay
              width={plotWidth}
              height={plotHeight}
              totalWidth={size[0]}
              totalHeight={size[1]}
              margin={margin}
              title={title}
              legend={legend}
              legendPosition={legendPosition}
              legendLayout={legendLayout}
              legendHoverBehavior={legendHoverBehavior}
              legendClickBehavior={legendClickBehavior}
              legendHighlightedCategory={legendHighlightedCategory}
              legendIsolatedCategories={legendIsolatedCategories}
              pointNodes={annotationAnchors}
              annotations={annotations}
              onAnnotationActivate={onAnnotationActivate}
              onObservation={onObservation}
              chartId={chartId}
              chartType={CHART_TYPE}
              autoPlaceAnnotations={autoPlaceAnnotations}
              svgAnnotationRules={svgAnnotationRules}
            />
            <FocusRing
              active={focusedSemanticItem != null}
              hoverPoint={
                focusedSemanticItem
                  ? { x: focusedSemanticItem.x, y: focusedSemanticItem.y }
                  : null
              }
              margin={margin}
              size={size}
              shape={focusedSemanticItem?.shape}
              width={focusedSemanticItem?.width}
              height={focusedSemanticItem?.height}
              pathData={focusedSemanticItem?.pathData}
            />
            {tooltipElement}
          </div>
        </div>
      )
    }
  )
), "StreamPhysicsFrame")

export default StreamPhysicsFrame
