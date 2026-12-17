/**
 * Canvas paint tick for StreamNetworkFrame.
 * Extracted so the React component stays focused on wiring/state.
 */
import { resolveStaleness } from "./stalenessBands"
import { getDevicePixelRatio, prepareCanvas } from "./canvasSetup"
import { paintCanvasBackground } from "./canvasBackground"
import { needsDataCanvasPaint } from "./paintNeeds"
import { computeNetworkAriaLabel } from "./AccessibleDataTable"
import { networkEdgeRenderer } from "./renderers/networkEdgeRenderer"
import { networkRectRenderer } from "./renderers/networkRectRenderer"
import { networkCircleRenderer } from "./renderers/networkCircleRenderer"
import { networkArcRenderer } from "./renderers/networkArcRenderer"
import { networkSymbolRenderer } from "./renderers/symbolCanvasRenderer"
import { networkGlyphRenderer } from "./renderers/glyphCanvasRenderer"
import {
  renderNetworkParticles,
  spawnNetworkParticles
} from "./renderers/networkParticleRenderer"
import type { NetworkPipelineStore } from "./NetworkPipelineStore"
import type { SceneRevisionDiagnostics } from "./sceneRevisionDiagnostics"
import type {
  NetworkPipelineConfig,
  ParticleStyle,
  RealtimeEdge,
  NetworkSceneNode,
  NetworkSceneEdge
} from "./networkTypes"
import type { MarginType } from "../types/marginType"
import type {
  DecayConfig,
  PulseConfig,
  StalenessConfig,
  SceneRenderMode
} from "./types"
import { paintSceneWithBackend } from "./renderBackend"
import type { DataStateLooks } from "./dataStateStyle"
import { notePatternPaint, patternFrameDue, type PatternMotionFrame } from "./patternFrameRefresh"
import { paintNetworkNodesInOrder } from "./renderers/networkNodePaintOrder"
import type { NetworkViewTransform } from "./networkViewportTypes"
import { normalizeNetworkView } from "./networkViewTransform"

export interface NetworkFramePaintContext {
  canvas: HTMLCanvasElement
  store: NetworkPipelineStore
  sceneRevisionDiagnostics?: SceneRevisionDiagnostics
  size: [number, number]
  margin: MarginType
  adjustedWidth: number
  adjustedHeight: number
  background?: string
  /** Theme surface fallback used when `background` is unset. */
  themeBackground?: string
  /** The theme's `dataStates`, replacing default looks per state and mark type. */
  dataStateLooks?: DataStateLooks
  maxDevicePixelRatio?: number
  renderMode?: SceneRenderMode<NetworkSceneNode | NetworkSceneEdge>
  /** SVG owns scene marks; keep this transparent canvas for animated particles. */
  svgScene?: boolean
  viewTransform?: NetworkViewTransform
  /** Reproject retained pixels without advancing layout/animation, even paused. */
  cameraOnly?: boolean
  /** Skip opaque canvas fill when an SVG backgroundGraphics layer is present. */
  hasBackgroundGraphics?: boolean
  dirtyRef: { current: boolean }
  /**
   * Browser zoom / maxDevicePixelRatio — re-rasterize only, do not rebuild
   * the network scene. Cleared by this paint function after consumption.
   */
  resolutionDirtyRef?: { current: boolean }
  lastFrameTimeRef: { current: number }
  /**
   * Whether the last data paint drew a fill pattern with motion, and when.
   * The frame passes one; a caller painting a single frame can leave it out.
   */
  patternMotion?: PatternMotionFrame
  /** FrameRuntime logical timestamp for this paint. */
  now: number
  /** FrameRuntime random source for particle placement/spawn sampling. */
  random: () => number
  reducedMotion: boolean
  showParticles: boolean
  isContinuous: boolean
  /** Truthy animate (boolean or config object) enables topology-diff pulses. */
  animate: unknown
  decay?: DecayConfig
  pulse?: PulseConfig
  thresholds?: NetworkPipelineConfig["thresholds"]
  staleness?: StalenessConfig
  particleStyle: ParticleStyle
  getParticleColor: (edge: RealtimeEdge, node?: unknown) => string
  /** A custom layout run that React has not committed (HTML marks, overlays). */
  layoutCommitPending?: boolean
  pendingAnnotationFrameRef: { current: boolean }
  lastAnnotationFrameTimeRef: { current: number }
  setAnnotationFrame: (updater: (f: number) => number) => void
  scheduleNextFrame: () => void
  /** Resync color caches from scene fills after an invalidating rebuild. */
  syncColorMap?: () => void
  /** Refresh cursor inventory/presentation after scene mutations. */
  onSceneOrStyleChange?: (change: {
    inventoryChanged: boolean
    geometryChanged: boolean
  }) => void
}

/** Keep React renders and imperative paints on the same scene label. */
export function networkFrameAriaLabel(store: NetworkPipelineStore): string {
  return computeNetworkAriaLabel(
    store.sceneNodes.length,
    store.sceneEdges.length,
    store.perspective.label("Network chart")
  )
}

/**
 * Run one paint tick. Returns whether another rAF should be scheduled
 * (also invoked via scheduleNextFrame for continuous modes).
 */
export function paintNetworkFrame(ctx: NetworkFramePaintContext): void {
  const {
    canvas,
    store,
    sceneRevisionDiagnostics,
    size,
    margin,
    adjustedWidth,
    adjustedHeight,
    background,
    themeBackground,
    maxDevicePixelRatio,
    renderMode,
    hasBackgroundGraphics = false,
    dirtyRef,
    resolutionDirtyRef,
    lastFrameTimeRef,
    now,
    random,
    reducedMotion,
    showParticles,
    isContinuous,
    animate,
    decay,
    pulse,
    thresholds,
    staleness,
    particleStyle,
    getParticleColor,
    pendingAnnotationFrameRef,
    lastAnnotationFrameTimeRef,
    setAnnotationFrame,
    scheduleNextFrame,
    syncColorMap,
    onSceneOrStyleChange
  } = ctx

  const c2d = canvas.getContext("2d")
  if (!c2d) return

  const deltaTime = lastFrameTimeRef.current
    ? Math.min((now - lastFrameTimeRef.current) / 1000, 0.1)
    : 0.016
  if (!ctx.cameraOnly) lastFrameTimeRef.current = now

  const transitionWasActive = !ctx.cameraOnly && store.transition != null
  const transitionActive =
    !ctx.cameraOnly && store.advanceTransition(reducedMotion ? Infinity : now)
  const isTransitioning = reducedMotion ? false : transitionActive
  const transitionFinishedThisFrame = transitionWasActive && !transitionActive

  const animationTicked =
    reducedMotion || ctx.cameraOnly
      ? false
      : store.tickAnimation([adjustedWidth, adjustedHeight], deltaTime)

  // Perspective tweens rebuild the projected scene each frame (including the
  // final snap); reduced motion lands on the target immediately.
  const perspectiveTicked =
    !ctx.cameraOnly && store.advancePerspectiveTransition(now, reducedMotion)

  const wasDirty = !ctx.cameraOnly && dirtyRef.current
  const sceneRevisionCheck =
    !ctx.cameraOnly &&
    sceneRevisionDiagnostics?.beforeCompute(
      store.getLastUpdateResult(),
      isTransitioning
    )
  // The final transition step mutates/snap-aligns geometry while returning
  // false. Rebuild once for that step too so paint and pointer geometry reach
  // the same target.
  const computedScene =
    transitionWasActive || wasDirty || animationTicked || perspectiveTicked
  if (computedScene) {
    store.buildScene([adjustedWidth, adjustedHeight])
    canvas.setAttribute("aria-label", networkFrameAriaLabel(store))
    // Resync particle/hover color caches from the freshly rebuilt scene fills
    // only on an invalidating rebuild (an effect / mount paint set `dirtyRef`),
    // NOT on pure transition/animation frames whose fills are unchanged. This
    // covers the mount hydration-lifecycle paint (which owns the first build);
    // post-mount ingest/layout pre-builds sync in `rebuildSceneNow` directly.
    if (wasDirty) syncColorMap?.()
  }
  if (sceneRevisionCheck) {
    // Network scene rebuilds may be consumed synchronously before paint.
    sceneRevisionDiagnostics?.afterCompute(
      sceneRevisionCheck,
      computedScene,
      true
    )
  }

  const particlesWanted =
    showParticles && !reducedMotion && !!store.particlePool
  const liveEncoding =
    !!decay ||
    !!pulse ||
    !!thresholds ||
    (animate !== false && store.hasActiveTopologyDiff) ||
    store.hasActivePulses ||
    store.hasActiveThresholds
  // A custom-layout restyle mutates scene styles in place (no rebuild, above)
  // and asks for a repaint via this flag — folded into the paint gate only.
  // resolutionDirty is the same paint-only path for browser zoom / DPR caps.
  const stylePaintPending = store.consumeStylePaintPending()
  if (
    computedScene ||
    stylePaintPending ||
    ctx.cameraOnly ||
    (ctx.svgScene && liveEncoding)
  ) {
    onSceneOrStyleChange?.({
      // Pure force/orbit motion preserves the authored style inventory. Avoid
      // a second O(n+m) scan on every animation frame; the frame caches this
      // bit from invalidating/style rebuilds.
      inventoryChanged: wasDirty || stylePaintPending,
      geometryChanged: computedScene
    })
  }
  const needsResolutionRepaint = resolutionDirtyRef?.current === true
  const needsDataRepaint = needsDataCanvasPaint({
    // `advanceTransition` returns false on the terminal frame after snapping
    // geometry to its target. `computedScene` includes that
    // frame, so it must drive the paint gate as well as the scene rebuild.
    dirtyOrRebuilt: computedScene,
    transitioning: isTransitioning,
    animationTicked,
    continuous: particlesWanted || isContinuous || (!!ctx.patternMotion && patternFrameDue(ctx.patternMotion, now)),
    liveEncoding,
    forced: stylePaintPending || needsResolutionRepaint || ctx.cameraOnly
  })
  if (resolutionDirtyRef) resolutionDirtyRef.current = false

  const stale = resolveStaleness(staleness, store.activity.elapsed())
  const currentlyStale = stale.isStale

  if (needsDataRepaint) {
    const dpr = getDevicePixelRatio(maxDevicePixelRatio, size)
    if (!prepareCanvas(canvas, size, margin, dpr)) return
    c2d.clearRect(-margin.left, -margin.top, size[0], size[1])

    if (!ctx.svgScene)
      paintCanvasBackground(c2d, {
        background,
        themeBackground,
        hasBackgroundGraphics,
        x: -margin.left,
        y: -margin.top,
        width: size[0],
        height: size[1]
      })

    c2d.save()
    if (ctx.viewTransform) {
      const view = normalizeNetworkView(ctx.viewTransform)
      c2d.beginPath()
      c2d.rect(0, 0, adjustedWidth, adjustedHeight)
      c2d.clip()
      c2d.translate(view.x, view.y)
      c2d.scale(view.k, view.k)
    }

    if (!ctx.cameraOnly) {
      if (decay) store.applyDecay()
      if (pulse) store.applyPulse(now)
      if (thresholds) store.applyThresholds(now)
      if (animate !== false) store.applyTopologyDiff(now)
    }

    c2d.globalAlpha = stale.alpha

    // Particles ride their edges: a projected scene paints them with the edges, under the
    // standing marks, so a block hides the particles behind it.
    const paintParticles = () => {
      if (!particlesWanted || currentlyStale) return
      const edges = store.edgesArray
      if (edges.length > 0) {
        if (!ctx.cameraOnly)
          spawnNetworkParticles(
            store.particlePool!,
            edges,
            deltaTime,
            particleStyle,
            random
          )
        const speed = (particleStyle.speedMultiplier ?? 1) * 0.5

        let edgeSpeedMultipliers: number[] | undefined
        if (particleStyle.proportionalSpeed) {
          const maxValue = edges.reduce(
            (max, e) => Math.max(max, e.value || 1),
            1
          )
          edgeSpeedMultipliers = edges.map((e) => {
            const ratio = (e.value || 1) / maxValue
            return 0.3 + ratio * 1.7
          })
        }

        if (!ctx.cameraOnly)
          store.particlePool!.step(
            deltaTime,
            speed,
            edges,
            edgeSpeedMultipliers
          )
        renderNetworkParticles(
          c2d,
          store.particlePool!,
          edges,
          particleStyle,
          getParticleColor,
          store.perspective.projectParticle
        )
      }
    }

    if (!ctx.svgScene) {
      // Perspective ground chrome (grid, plates, regions, shadows) sits under edges.
      if (store.perspective.underlay.length) {
        networkEdgeRenderer(c2d, store.perspective.underlay)
      }

      // A fill pattern with motion (live data) keeps the frame running while it is drawn.
      const patternNow = reducedMotion ? undefined : now
      const edgesMoving = paintSceneWithBackend<NetworkSceneNode | NetworkSceneEdge>({
        context: c2d,
        nodes: store.sceneEdges,
        renderMode,
        pixelRatio: dpr,
        now: patternNow,
        dataStateLooks: ctx.dataStateLooks,
        paintBuiltIn: (edges) =>
          networkEdgeRenderer(c2d, edges as NetworkSceneEdge[])
      })

      if (store.perspective.frame) paintParticles()

      const nodesMoving = paintSceneWithBackend<NetworkSceneNode | NetworkSceneEdge>({
        context: c2d,
        nodes: store.sceneNodes,
        renderMode,
        pixelRatio: dpr,
        now: patternNow,
        dataStateLooks: ctx.dataStateLooks,
        paintBuiltIn: (nodes) => {
          const builtInNodes = nodes as NetworkSceneNode[]
          // A projected scene is depth-sorted across mark types; flat scenes
          // use one pass per scene type.
          if (store.perspective.frame) {
            paintNetworkNodesInOrder(c2d, builtInNodes)
            return
          }
          networkRectRenderer(c2d, builtInNodes)
          networkCircleRenderer(c2d, builtInNodes)
          networkArcRenderer(c2d, builtInNodes)
          networkSymbolRenderer(c2d, builtInNodes)
          networkGlyphRenderer(c2d, builtInNodes)
        }
      })
      if (ctx.patternMotion) notePatternPaint(ctx.patternMotion, now, edgesMoving || nodesMoving)
    } else if (ctx.patternMotion) {
      // The scene is drawn as SVG: patterns hold their still frame.
      notePatternPaint(ctx.patternMotion, now, false)
    }

    if (ctx.svgScene || !store.perspective.frame) paintParticles()

    c2d.restore()
  }

  if (ctx.cameraOnly) return
  dirtyRef.current = false

  // Throttle overlay renders for animation and transition frames. A rebuild
  // from new data or config, or an uncommitted layout run, commits in the
  // frame that paints it so HTML marks and overlays match the canvas.
  const commitNow = wasDirty || !!ctx.layoutCommitPending
  const wantsAnnotationUpdate =
    computedScene || commitNow || pendingAnnotationFrameRef.current
  if (
    wantsAnnotationUpdate &&
    (commitNow ||
      transitionFinishedThisFrame ||
      now - lastAnnotationFrameTimeRef.current >= 33)
  ) {
    setAnnotationFrame((f) => f + 1)
    lastAnnotationFrameTimeRef.current = now
    pendingAnnotationFrameRef.current = false
  } else if (wantsAnnotationUpdate) {
    pendingAnnotationFrameRef.current = true
  } else {
    pendingAnnotationFrameRef.current = false
  }

  if (
    isContinuous ||
    isTransitioning ||
    store.transition != null ||
    store.perspective.transitioning ||
    animationTicked ||
    store.hasActivePulses ||
    store.hasActiveThresholds ||
    (animate !== false && store.hasActiveTopologyDiff) ||
    ctx.patternMotion?.animating ||
    pendingAnnotationFrameRef.current
  ) {
    scheduleNextFrame()
  }
}
