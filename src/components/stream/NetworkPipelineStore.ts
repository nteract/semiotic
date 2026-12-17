import { IngestActivity } from "./IngestActivity"
import {
  explicitNetworkEdgeKey,
  validateNetworkEdgeUpdate,
  rekeyNetworkEdges,
  networkEdgeIdentityChanged
} from "./networkEdgeIdentity"
import { transferNetworkPluginState } from "./networkPluginState"
import { ParticlePool } from "./ParticlePool"
import { getLayoutPlugin } from "./layouts/registry"
import { warnIfLayoutPluginMissing } from "./layouts/missingPlugin"
import type {
  NetworkLayoutResult,
  NetworkHtmlMark
} from "./networkCustomLayout"
import type { CustomLayoutSelection } from "./customLayoutSelection"
import { warnCustomLayoutDiagnostics } from "./customLayoutDiagnostics"
import type { CustomLayoutFailureDiagnostic } from "./customLayoutFailure"
import {
  DEFAULT_INTRO,
  computeEasing,
  computeRawProgress,
  introReplayKey,
  lerp,
  now as getTimestamp
} from "./pipelineTransitionUtils"
import type { ActiveTransition, ResolvedIntro } from "./pipelineTransitionUtils"
import { getNetworkIntroEngine } from "./networkIntroEngine"
import type { NetworkSceneIntro } from "./networkIntro"
import { buildNetworkNodeIndex } from "./networkNodeIndex"
import { diffIds } from "./networkTopologyDiff"
import type { Quadtree } from "d3-quadtree"
import type {
  NetworkPipelineConfig,
  NetworkSceneNode,
  NetworkSceneEdge,
  NetworkCircleNode,
  NetworkLabel,
  RealtimeNode,
  RealtimeEdge,
  EdgePush,
  TensionConfig,
  BezierCache
} from "./networkTypes"
import { createNode, isValidBezierCache } from "./networkPipelineHelpers"
import {
  NETWORK_EDGE_CURVATURE,
  updateEdgeBezier as updateEdgeBezierPure
} from "./networkBezier"
import {
  applyNetworkPulse,
  applyNetworkDecay,
  applyNetworkTopologyDiff,
  hasActiveNetworkTopologyDiff,
  applyNetworkThresholds,
  hasActiveNetworkThresholds,
  hasActiveNetworkPulses,
  type NetworkDecayCache
} from "./networkRealtimeEncoding"
import { DEFAULT_TENSION_CONFIG } from "./networkTypes"
import type { Datum } from "../charts/shared/datumTypes"
import { NetworkPipelineUpdateResults } from "./networkPipelineUpdateResults"
import { normalizeNetworkData, normalizeNetworkValue, readNetworkAccessor, resolveNetworkEdgeDatum } from "./networkDataNormalization"
import {
  snapshotEdgePositions, savePreviousEdgePositions, saveTargetEdgePosition,
  interpolateEdgePosition, restoreTargetEdgePosition, type EdgePositionSnapshots
} from "./networkEdgeTransitions"
import { UpdateResultStoreBase, type UpdateResult } from "./pipelineUpdateStore"
import { runNetworkCustomLayout } from "./networkCustomLayoutRunner"
import { NetworkCustomLayoutCache } from "./networkCustomLayoutCache"
import { applyNetworkCustomLayoutOutput, clearNetworkCustomLayoutOutput } from "./networkCustomLayoutOutput"
import {
  restyleNetworkCustomScene,
  snapshotNetworkCustomStyles
} from "./networkCustomRestyle"
import { NetworkPerspectiveState } from "./networkPerspectiveState"

/**
 * NetworkPipelineStore — stateful store for the StreamNetworkFrame.
 *
 * Absorbs TopologyStore's functionality (mutable Maps, tension tracking,
 * bezier caching) and adds layout plugin dispatch and scene graph generation.
 *
 * For bounded data: ingests nodes/edges arrays, runs layout once, builds scene.
 * For streaming data: ingests edge pushes, tracks tension, relayouts on threshold.
 */
export class NetworkPipelineStore extends UpdateResultStoreBase {
  // ── Topology ──────────────────────────────────────────────────────────

  nodes: Map<string, RealtimeNode> = new Map()
  edges: Map<string, RealtimeEdge> = new Map()
  tension = 0
  /**
   * Monotonic scene/layout-rebuild counter — Network's equivalent of the
   * `version` field on the XY/Ordinal/Geo stores. Shared cross-store
   * convention: bumps on every layout rebuild and on clear(); never resets to
   * a prior value, so a consumer comparing against a last-seen value can
   * always detect "something changed."
   */
  layoutVersion = 0

  // ── Scene graph ───────────────────────────────────────────────────────

  sceneNodes: NetworkSceneNode[] = []
  sceneEdges: NetworkSceneEdge[] = []
  labels: NetworkLabel[] = []
  /** Backgrounds returned from customNetworkLayout (consumed by StreamNetworkFrame). */
  customLayoutBackgrounds: import("react").ReactNode = null
  /** Overlays returned from customNetworkLayout (consumed by StreamNetworkFrame). */
  customLayoutOverlays: import("react").ReactNode = null
  /** Most recent custom layout result for host readback (`getCustomLayout()`).
   *  Null before the first layout or without a custom layout. A failed rerun
   *  retains this last successful result when its rendered scene is reusable. */
  lastCustomLayoutResult: NetworkLayoutResult | null = null
  /** Latest custom-layout failure for frame-handle readback. */
  lastCustomLayoutFailure: CustomLayoutFailureDiagnostic | null = null
  /** HTML marks returned from customNetworkLayout — positioned DOM nodes the
   *  frame renders in a layer above the canvas/overlays (consumed by
   *  StreamNetworkFrame). Empty for built-in chart types. */
  customLayoutHtmlMarks: NetworkHtmlMark[] = []
  private _customLayoutDiagnosticsWarned = new Set<string>()
  private _customLayoutCache = new NetworkCustomLayoutCache((selection) => this.restyleScene(selection))
  /** Post-layout projection (`perspective`): frame, ground chrome and tween. */
  readonly perspective = new NetworkPerspectiveState()
  /** Unprojected custom-layout output, re-projected during perspective tweens. */
  private _rawCustomResult: NetworkLayoutResult | null = null
  /** Monotonic count of successful custom layout runs, including reused results. */
  customLayoutRevision = 0
  /** Unprojected result of the latest custom layout run; layouts may reuse it. */
  get customLayoutRun(): NetworkLayoutResult | null {
    return this._rawCustomResult
  }
  /** Per-frame restyle callbacks from the custom layout result. When set, the
   *  frame routes selection changes through `restyleScene()` (style-only repaint)
   *  instead of a full `buildScene()`. */
  private _customRestyle: NetworkLayoutResult["restyle"] = undefined
  private _customRestyleEdge: NetworkLayoutResult["restyleEdge"] = undefined
  /** True when the active custom layout supplied a `restyle`/`restyleEdge`. */
  hasCustomRestyle = false
  /** Base (as-emitted) style per mark, so a restyle pass starts from the layout's
   *  own style rather than compounding patches across selection changes. */
  private _baseStyles = new WeakMap<object, import("./types").Style>()

  // ── Spatial index for node hit testing ─────────────────────────────────
  // Circle-node hit testing (force/orbit graphs) is O(n) per hover frame
  // without an index. Above a threshold (networkNodeIndex.ts) we lazily build a
  // quadtree over their centers and query it in O(log n), mirroring the
  // XY/ordinal point quadtree. Lazy + revision-keyed so it's only built when a
  // hover actually occurs after the scene changed (not on every animation
  // frame). Hit testing reads `sceneNodes`, which only change in buildScene(),
  // so a quadtree built from them is exactly as fresh as a linear scan.
  private _nodeQuadtree: Quadtree<NetworkCircleNode> | null = null
  private _maxNodeRadius = 0
  /** Committed geometry revision shared by node hit indexes. Unlike pending
   *  config/data invalidations, this advances on relayout, resize and projection
   *  commits even when a layout retains its arrays. Restyles leave it unchanged. */
  sceneVersion = 0
  private _nodeQuadtreeRevision = -1

  // ── Materialized array cache ────────────────────────────────────────────
  // buildScene, tickAnimation, and particle rendering each need the node/edge
  // Maps as arrays every frame during animation. `Array.from` on every frame
  // allocates O(n+m) garbage for a graph that hasn't structurally changed
  // (a 5k-node/10k-edge orbit/sankey churns millions of slots/sec → GC stalls).
  // Cache keyed on layoutVersion, with ingest invalidation for deferred or
  // empty layouts that do not bump it. Animation frames reuse the arrays.
  // Handed only to non-hierarchical layout plugins, which
  // read them (mutating node-object positions in place); hierarchical plugins
  // use the arrays as scratch and get fresh copies.
  private _nodesArrCache: RealtimeNode[] | null = null
  private _edgesArrCache: RealtimeEdge[] | null = null
  private _arrCacheVersion = -1

  // ── Particles ─────────────────────────────────────────────────────────

  particlePool: ParticlePool | null = null

  // ── Config ────────────────────────────────────────────────────────────

  // Built only when needed; subsequent removals touch incident edges only.
  private incidentEdges: Map<string, Set<string>> | null = null

  private edgeIncidence(): Map<string, Set<string>> {
    if (this.incidentEdges) return this.incidentEdges
    const index = new Map<string, Set<string>>()
    for (const [key, edge] of this.edges) {
      const source = typeof edge.source === "string" ? edge.source : edge.source.id
      const target = typeof edge.target === "string" ? edge.target : edge.target.id
      for (const id of [source, target]) {
        if (!index.has(id)) index.set(id, new Set())
        index.get(id)!.add(key)
      }
    }
    this.incidentEdges = index
    return index
  }

  private deleteIndexedEdge(key: string): void {
    const edge = this.edges.get(key)
    if (!edge) return
    const source = typeof edge.source === "string" ? edge.source : edge.source.id
    const target = typeof edge.target === "string" ? edge.target : edge.target.id
    this.incidentEdges?.get(source)?.delete(key)
    this.incidentEdges?.get(target)?.delete(key)
    this.edges.delete(key)
    this.edgeTimestamps.delete(key)
  }

  protected config: NetworkPipelineConfig
  private tensionConfig: TensionConfig
  protected updateResults = new NetworkPipelineUpdateResults()

  /** Keep ingest, live encodings, and transitions on the logical animation clock. */
  private currentTime(): number {
    return this.config.clock?.() ?? getTimestamp()
  }

  // ── Transition animation ──────────────────────────────────────────────

  transition: ActiveTransition | null = null
  private _hasRenderedOnce = false
  /** A fade or scale intro in flight; the engine applies it to each rebuilt scene. */
  private _sceneIntro: NetworkSceneIntro | null = null
  /** Size of the last layout, so an intro can replay without a relayout. */
  private _layoutSize: [number, number] | null = null
  /** Snapshot of node positions from before bounded re-ingestion cleared the maps */
  private _boundedPrevSnapshot: Map<
    string,
    { x0: number; x1: number; y0: number; y1: number }
  > | null = null
  /** Snapshot of edge positions from before bounded re-ingestion cleared the maps */
  private _boundedEdgeSnapshot: EdgePositionSnapshots | null = null

  // ── Realtime encoding timestamps ──────────────────────────────────────

  lastIngestTime = 0
  readonly activity = new IngestActivity(() => this.config.activityClock?.() ?? this.currentTime())
  private nodeTimestamps: Map<string, number> = new Map()
  private edgeTimestamps: Map<string, number> = new Map()

  // ── Decay sort cache ──────────────────────────────────────────────────
  /** Cached sorted node-timestamp entries for applyDecay(); null = needs rebuild */
  private _decaySortedNodes: Array<[string, number]> | null = null
  /** id→age-index map derived from _decaySortedNodes; rebuilt with it, not per frame. */
  private _decayAgeMap: Map<string, number> | null = null

  // ── Topology diffing ───────────────────────────────────────────────────

  /** Node IDs added in the most recent layout */
  addedNodes: Set<string> = new Set()
  /** Node IDs removed in the most recent layout */
  removedNodes: Set<string> = new Set()
  /** Edge keys added in the most recent layout */
  addedEdges: Set<string> = new Set()
  /** Edge keys removed in the most recent layout */
  removedEdges: Set<string> = new Set()
  /** Timestamp of last topology change */
  lastTopologyChangeTime = 0
  // A graph drawn from nothing is all new and gets the intro, so only a change to a drawn graph pulses.
  private pulsedNodes: Set<string> = new Set()
  private previousNodeIds: Set<string> = new Set()
  private previousEdgeKeys: Set<string> = new Set()
  private _networkDecayCache: NetworkDecayCache | null = null

  /** Snapshot of node positions from the last layout — used for force warm-start */
  _lastPositionSnapshot: Map<string, { x: number; y: number }> | null = null

  constructor(config: NetworkPipelineConfig) {
    super()
    this.config = { ...config }
    this.tensionConfig = {
      ...DEFAULT_TENSION_CONFIG,
      ...config.tensionConfig
    }

    // Lazy particle pool — sankey (which sets edge.bezier via the
    // sankey layout) plus any chart using `customNetworkLayout` that
    // wants particles. ProcessSankey is the original
    // customNetworkLayout consumer: it computes its own bezier
    // control points HOC-side and writes them onto each edge before
    // pushing to the frame, so the pool can drive particles through
    // the standard ribbon path math.
    if (
      config.showParticles &&
      (config.chartType === "sankey" || !!config.customNetworkLayout)
    ) {
      this.particlePool = new ParticlePool(2000)
    }
  }

  // ── Config update ─────────────────────────────────────────────────────

  updateConfig(config: Partial<NetworkPipelineConfig>): void {
    this.applyConfig(config)
  }

  hasEdgeIdentityChange(config: NetworkPipelineConfig): boolean {
    return networkEdgeIdentityChanged(this.config, config)
  }

  private applyConfig(
    config: Partial<NetworkPipelineConfig>,
    replacingTopology = false
  ): void {
    // Retain store-owned plugin state when replacing the active configuration
    const prev = this.config
    // Compare a partial patch against the merged active configuration.
    const nextConfig = { ...prev, ...config } as NetworkPipelineConfig
    if (
      !replacingTopology && this.edges.size &&
      prev.edgeIdentity === "id" && nextConfig.edgeIdentity !== "id"
    )
      throw new Error(
        "IDENTITY_EDGE_MODE: clear or replace retained edges before switching to pair identity."
      )
    if (
      !replacingTopology &&
      nextConfig.edgeIdentity === "id" &&
      (prev.edgeIdentity !== "id" || prev.edgeIdAccessor !== nextConfig.edgeIdAccessor)
    ) {
      const replacements = rekeyNetworkEdges(this.edges, nextConfig)
      const timestamps = new Map<string, number>()
      for (const { previous, key } of replacements) {
        const timestamp = this.edgeTimestamps.get(previous)
        if (timestamp !== undefined) timestamps.set(key, timestamp)
      }
      this.edges.clear()
      for (const { key, edge } of replacements) {
        edge._edgeKey = key
        this.edges.set(key, edge)
      }
      this.edgeTimestamps = timestamps
      this.incidentEdges = null
      this._arrCacheVersion = -1
    }
    transferNetworkPluginState(prev, nextConfig)
    if (prev.__hierarchyRoot) nextConfig.__hierarchyRoot = prev.__hierarchyRoot
    // `layoutSelection` is owned by a dedicated frame effect (so a selection
    // change can repaint via restyleScene instead of forcing a rebuild), and is
    // not part of the rebuild-triggering pipelineConfig — preserve
    // it across other config updates.
    if (config.layoutSelection === undefined && prev.layoutSelection != null) {
      nextConfig.layoutSelection = prev.layoutSelection
    }
    // The merged config contains all previous keys, including explicit clears.
    const changedConfigKeys = Object.keys(nextConfig).filter(
      (key) =>
        prev[key as keyof NetworkPipelineConfig] !==
        nextConfig[key as keyof NetworkPipelineConfig],
    )
    this.config = nextConfig
    this.tensionConfig = {
      ...DEFAULT_TENSION_CONFIG,
      ...nextConfig.tensionConfig
    }

    // Create particle pool on demand; keep it alive when toggled off
    // so that toggling showParticles false→true doesn't lose canvas state.
    // Gate matches the constructor — sankey OR customNetworkLayout.
    if (
      nextConfig.showParticles &&
      (nextConfig.chartType === "sankey" || !!nextConfig.customNetworkLayout) &&
      !this.particlePool
    ) {
      this.particlePool = new ParticlePool(2000)
    }
    // A changed replay key plays the intro again from the settled layout.
    if (this._hasRenderedOnce && introReplayKey(nextConfig.introAnimation) !== introReplayKey(prev.introAnimation)) {
      this.replayIntro()
    }
    this.updateResults.recordConfig(changedConfigKeys, nextConfig.chartType)
  }

  /** Additive explicit-result form of {@link updateConfig}. */
  updateConfigWithResult(config: Partial<NetworkPipelineConfig>): UpdateResult {
    this.updateConfig(config)
    return this.updateResults.last
  }

  // ── Hierarchy data ingestion ──────────────────────────────────────────

  /**
   * Ingest hierarchy root data for tree/treemap/circlepack/partition layouts.
   * The hierarchy root is passed to the layout plugin via config.__hierarchyRoot.
   */
  ingestHierarchy(
    rootData: Datum,
    size: [number, number],
    config?: NetworkPipelineConfig
  ): void {
    if (config) this.applyConfig(config, true)
    // Snapshot positions before clearing so data-change transitions work.
    // Stored on _boundedPrevSnapshot; prepareForRelayout uses it as fallback.
    this._boundedPrevSnapshot = new Map()
    for (const [id, node] of this.nodes) {
      if (node.x0 !== 0 || node.x1 !== 0 || node.y0 !== 0 || node.y1 !== 0) {
        this._boundedPrevSnapshot.set(id, {
          x0: node.x0,
          x1: node.x1,
          y0: node.y0,
          y1: node.y1
        })
      }
    }

    this.nodes.clear()
    this.incidentEdges = null
    this.edges.clear()
    this._decaySortedNodes = null; this._networkDecayCache = null

    // Stash hierarchy root on config for the plugin to read
    this.config.__hierarchyRoot = rootData

    // Run layout — the hierarchical plugin will populate nodes/edges
    this.runLayout(size)

    this._boundedPrevSnapshot = null
    this.activity.touch()
    this.updateResults.recordData("replace", 1)
  }

  // ── Bounded data ingestion ────────────────────────────────────────────

  /**
   * Ingest bounded node/edge arrays (from props).
   * Clears existing topology and rebuilds from scratch.
   */
  ingestBounded(
    rawNodes: Datum[],
    rawEdges: Datum[],
    size: [number, number],
    options?: { deferLayout?: boolean; config?: NetworkPipelineConfig }
  ): void {
    const normalized = normalizeNetworkData(rawNodes, rawEdges, {
      ...this.config, ...options?.config
    })
    if (options?.config) this.applyConfig(options.config, true)
    // Snapshot positions before clearing so data-change transitions work.
    // Stored on _boundedPrevSnapshot; prepareForRelayout uses it as fallback.
    this._boundedPrevSnapshot = new Map()
    for (const [id, node] of this.nodes) {
      if (node.x0 !== 0 || node.x1 !== 0 || node.y0 !== 0 || node.y1 !== 0) {
        this._boundedPrevSnapshot.set(id, {
          x0: node.x0,
          x1: node.x1,
          y0: node.y0,
          y1: node.y1
        })
      }
    }
    this._boundedEdgeSnapshot = snapshotEdgePositions(this.edges.values())

    this.nodes.clear()
    this.incidentEdges = null
    this.edges.clear()
    this._decaySortedNodes = null; this._networkDecayCache = null

    // Build node map
    this._arrCacheVersion = -1
    for (const [id, raw] of normalized.nodes) {
      const node = createNode(id)
      node.data = raw
      if (this.config.chartType === "force" && !this.config.customNetworkLayout &&
          Number.isFinite(raw.x) && Number.isFinite(raw.y)) {
        node.x = raw.x as number
        node.y = raw.y as number
        node.__hasPosition = true
      }
      this.nodes.set(id, node)
    }

    // Build edge map (creating nodes if not provided).
    // Use a unique index key so parallel edges (same source→target, different
    // groups) are preserved. ID mode uses stable keys in bounded and push paths.
    for (const resolved of normalized.edges) {
      const raw = resolved.data
      const edge: RealtimeEdge = {
        ...resolved,
        y0: 0,
        y1: 0,
        sankeyWidth: 0
      }
      // For customNetworkLayout charts (e.g. ProcessSankey), `runLayout`
      // short-circuits before `finalizeLayout` would have computed
      // bezier from node positions. The HOC pre-computes bezier
      // control points and attaches them to each edge before push;
      // copy them through here so the particle pool can read them.
      // Harmless for built-in layouts — they overwrite this inside
      // `finalizeLayout` anyway.
      //
      // Validate the shape before assigning — a truthiness-only check
      // would let `bezier: true` or a partial object through and the
      // particle pipeline would then crash reading
      // `edge.bezier.points[0].x` etc.
      if (raw && typeof raw === "object" && isValidBezierCache(raw.bezier)) {
        edge.bezier = raw.bezier as BezierCache
      }
      this.edges.set(resolved._edgeKey, edge)
    }

    // Run layout unless a worker will provide the force positions.
    if (!options?.deferLayout) this.runLayout(size)
    this.activity.touch()
    this.updateResults.recordData("replace", rawNodes.length + rawEdges.length)
  }

  /** Additive explicit-result form of {@link ingestBounded}. */
  ingestBoundedWithResult(
    rawNodes: Datum[],
    rawEdges: Datum[],
    size: [number, number],
    options?: { deferLayout?: boolean; config?: NetworkPipelineConfig },
  ): UpdateResult {
    this.ingestBounded(rawNodes, rawEdges, size, options)
    return this.updateResults.last
  }

  /**
   * Apply worker-computed force positions through the normal layout finalizer.
   * The force plugin still resolves edge endpoints, clamps bounds, records
   * topology diffs, snapshots positions, and prepares transitions; it only
   * skips the expensive simulation itself.
   */
  applyForceLayoutPositions(
    positions: Record<string, { x: number; y: number }>,
    size: [number, number]
  ): void {
    for (const [id, position] of Object.entries(positions)) {
      const node = this.nodes.get(id)
      if (!node) continue
      node.x = position.x
      node.y = position.y
      node.__hasPosition = true
    }
    this.config.__skipForceSimulation = true
    try {
      this.runLayout(size)
    } finally {
      this.config.__skipForceSimulation = undefined
    }
  }

  // ── Streaming data ingestion ──────────────────────────────────────────

  /**
   * Unique key for an edge (same as TopologyStore).
   */
  private edgeKey(source: string, target: string): string {
    return `${source}\0${target}`
  }

  /**
   * Ingest a pushed edge. Creates nodes/edges as needed and accumulates tension.
   * Returns true if a relayout is needed.
   */
  ingestEdge(push: EdgePush): boolean {
    const resolved = resolveNetworkEdgeDatum(push, this.config)
    if (!resolved) {
      this.updateResults.recordNoop("ingest")
      return false
    }
    const { source, target, value } = resolved
    const key = this.config.edgeIdentity === "id" ? explicitNetworkEdgeKey(push, this.config) : this.edgeKey(source, target)
    const existing = this.edges.get(key)
    if (existing) validateNetworkEdgeUpdate(existing, push, this.config)
    const isFirst = this.nodes.size === 0
    let topologyChanged = false
    const now = this.currentTime()
    this.activity.touch()
    this.lastIngestTime = now
    this._decaySortedNodes = null; this._networkDecayCache = null

    if (!this.nodes.has(source)) {
      this.nodes.set(source, createNode(source))
      this.nodeTimestamps.set(source, now)
      this.tension += this.tensionConfig.newNode
      topologyChanged = true
    }

    if (!this.nodes.has(target)) {
      this.nodes.set(target, createNode(target))
      this.nodeTimestamps.set(target, now)
      this.tension += this.tensionConfig.newNode
      topologyChanged = true
    }

    let valueChanged = false
    if (existing) {
      existing.value = this.config.edgeIdentity === "id" ? value : existing.value + value
      existing.data = this.config.edgeIdentity === "id" ? push : { ...existing.data, ...push }
      this.edgeTimestamps.set(key, now)
      this.tension += this.tensionConfig.weightChange
      valueChanged = true
    } else {
      this.incidentEdges = null
      this.edges.set(key, {
        ...resolved,
        y0: 0,
        y1: 0,
        sankeyWidth: 0,
        _edgeKey: key
      })
      this.edgeTimestamps.set(key, now)
      this.tension += this.tensionConfig.newEdge
      topologyChanged = true
    }

    const needsRelayout =
      isFirst ||
      topologyChanged ||
      valueChanged ||
      this.tension >= this.tensionConfig.threshold
    if (topologyChanged) this._arrCacheVersion = -1
    this.updateResults.recordData("ingest", 1)
    return needsRelayout
  }

  /** Additive explicit-result form of {@link ingestEdge}. */
  ingestEdgeWithResult(push: EdgePush): UpdateResult {
    this.ingestEdge(push)
    return this.updateResults.last
  }

  // ── Layout execution ──────────────────────────────────────────────────

  /**
   * Run the layout algorithm via the appropriate plugin.
   */
  runLayout(size: [number, number]): void {
    // customLayout escape hatch — when the user supplies their own layout,
    // skip plugin dispatch entirely. The layout produces scene primitives
    // directly inside `buildScene`; nodes/edges in this.* don't need
    // positions because the scene IS the geometry. We still need to keep
    // the topology-diff bookkeeping in sync so push-mode subscribers
    // (SVG overlays, labels, useTopologyDiff consumers, addedNodes-driven
    // highlighting) observe added/removed nodes and edges.
    if (this.config.customNetworkLayout) {
      this.recordTopologyDiff()
      this.layoutVersion++
      return
    }
    const plugin = getLayoutPlugin(this.config.chartType)
    if (!plugin) {
      warnIfLayoutPluginMissing(this.config.chartType)
      return
    }

    let nodesArr = Array.from(this.nodes.values())
    const edgesArr = Array.from(this.edges.values())

    // For hierarchical plugins the store's Maps are empty — the plugin
    // populates the nodes/edges arrays itself from config.__hierarchyRoot.
    // Skip the early exit so the plugin gets called.
    if (nodesArr.length === 0 && !plugin.hierarchical) return

    // Save previous positions for transition
    this.prepareForRelayout()

    // Only completed layouts supply warm-start positions. Transition geometry
    // also exists for fresh nodes at the origin and cannot establish that a
    // node has actually been positioned.
    if (plugin.supportsStreaming && !plugin.hierarchical) {
      this.config.__previousPositions = this._lastPositionSnapshot ?? undefined
    }

    // Execute layout — hierarchical plugins push into the arrays directly
    plugin.computeLayout(nodesArr, edgesArr, this.config, size)

    // Clean up the stashed positions from config
    this.config.__previousPositions = undefined

    // After hierarchical layout, sync the populated arrays back into the
    // store's Maps so buildScene and getLayoutData work correctly.
    if (plugin.hierarchical && nodesArr.length > 0) {
      this.nodes.clear()
      this.incidentEdges = null
      this.edges.clear()
      this._decaySortedNodes = null; this._networkDecayCache = null
      for (const node of nodesArr) {
        this.nodes.set(node.id, node)
      }
      for (let i = 0; i < edgesArr.length; i++) {
        const edge = edgesArr[i]
        const srcId =
          typeof edge.source === "string" ? edge.source : edge.source.id
        const tgtId =
          typeof edge.target === "string" ? edge.target : edge.target.id
        const key = edge._edgeKey || `${srcId}\0${tgtId}\0${i}`
        edge._edgeKey = key
        this.edges.set(key, edge)
      }

      // For hierarchical layouts, prepareForRelayout ran when the node Maps were
      // empty (cleared before plugin). Apply the bounded snapshot now that the
      // plugin has populated nodes so data-change transitions can fire.
      const snapshot = this._boundedPrevSnapshot
      if (snapshot && snapshot.size > 0) {
        for (const node of this.nodes.values()) {
          const prev = snapshot.get(node.id)
          if (prev) {
            node._prevX0 = prev.x0
            node._prevX1 = prev.x1
            node._prevY0 = prev.y0
            node._prevY1 = prev.y1
          }
        }
      }
      this._boundedPrevSnapshot = null
      this._boundedEdgeSnapshot = null

      // Refresh nodesArr to include the populated nodes (used by hasOldPositions check below)
      nodesArr = Array.from(this.nodes.values())
    }

    // Finalize — update derived properties and bezier caches
    this.finalizeLayout()

    // Snapshot node positions for future warm-start relayouts
    const posSnapshot = new Map<string, { x: number; y: number }>()
    for (const node of this.nodes.values()) {
      if (Number.isFinite(node.x) && Number.isFinite(node.y)) {
        posSnapshot.set(node.id, { x: node.x, y: node.y })
      }
    }
    this._lastPositionSnapshot = posSnapshot

    // Save target positions for animation
    this.saveTargetPositions()

    // Check if we have meaningful previous positions to animate from
    const hasOldPositions = nodesArr.some(
      (n) =>
        n._prevX0 !== undefined &&
        (n._prevX0 !== 0 ||
          n._prevX1 !== 0 ||
          n._prevY0 !== 0 ||
          n._prevY1 !== 0)
    )

    // Resolve transition duration: config.transition (from animate) > tensionConfig
    const transitionDuration =
      this.config.transition?.duration ?? this.tensionConfig.transitionDuration

    // The first layout plays the intro; later ones animate from the previous
    // positions. Either way a relayout ends any scene intro still running.
    this._sceneIntro = null
    const intro = !this._hasRenderedOnce && nodesArr.length > 0
      ? this.armIntro(size, hasOldPositions)
      : null
    if (intro || (hasOldPositions && transitionDuration > 0)) {
      this.beginTransition(transitionDuration, intro)
    }

    this._layoutSize = size
    this._hasRenderedOnce = true

    this.recordTopologyDiff()

    this.layoutVersion++
  }

  /**
   * Compute added/removed node and edge sets relative to the previous
   * layout snapshot, and update `lastTopologyChangeTime` if anything
   * changed. Shared by the plugin path (`runLayout` finalization) and the
   * customLayout escape hatch — without this, `getTopologyDiff()` and
   * built-in topology-diff highlighting silently stop working when a
   * `customNetworkLayout` is supplied.
   */
  private recordTopologyDiff(): void {
    const currentNodeIds = new Set(this.nodes.keys())
    const currentEdgeKeys = new Set(this.edges.keys())

    const nodeDiff = diffIds(this.previousNodeIds, currentNodeIds)
    const edgeDiff = diffIds(this.previousEdgeKeys, currentEdgeKeys)
    this.addedNodes = nodeDiff.added
    this.removedNodes = nodeDiff.removed
    this.addedEdges = edgeDiff.added
    this.removedEdges = edgeDiff.removed
    const wasDrawn = this.previousNodeIds.size > 0 || this.previousEdgeKeys.size > 0
    this.pulsedNodes = wasDrawn ? nodeDiff.added : new Set()

    if (
      this.addedNodes.size > 0 ||
      this.removedNodes.size > 0 ||
      this.addedEdges.size > 0 ||
      this.removedEdges.size > 0
    ) {
      this.lastTopologyChangeTime = this.currentTime()
    }

    this.previousNodeIds = currentNodeIds
    this.previousEdgeKeys = currentEdgeKeys
  }

  /**
   * Build the scene graph from current layout positions.
   */
  /**
   * Re-apply the custom layout's `restyle`/`restyleEdge` to the existing scene
   * for `selection`, mutating styles **in place** off each mark's base style.
   * Does NOT bump the scene revision — positions are unchanged, so the quadtree
   * stays valid and no relayout/repack happens. The frame repaints the canvas
   * after calling this. No-op when the layout supplied no restyle callbacks.
   */
  restyleScene(selection: CustomLayoutSelection | null): void {
    const hasCustomRestyle = restyleNetworkCustomScene({
      nodes: this.sceneNodes,
      edges: this.sceneEdges,
      restyle: this._customRestyle,
      restyleEdge: this._customRestyleEdge,
      baseStyles: this._baseStyles,
      selection
    })
    this.markStylePaintPending()
    this.updateResults.recordRestyle(hasCustomRestyle)
  }

  buildScene(size: [number, number]): void {
    // customLayout escape hatch — short-circuit plugin dispatch and let the
    // user emit scene primitives directly. Hit testing, decay, and SSR keep
    // working because they consume `this.sceneNodes`/`sceneEdges`.
    if (this.config.customNetworkLayout) {
      if (this._customLayoutCache.reuse(
        this.config, size, this.getUpdateSnapshot().revisions.data, this.layoutVersion, this.hasCustomRestyle
      )) {
        if (this.perspective.needsRebuild && this._rawCustomResult) {
          // Reuse layout geometry for tween ticks (including the last) and
          // repaints after the projection engine or extras finish loading.
          this.commitCustomScene(this._rawCustomResult, size)
          this.sceneVersion++
          if (this.hasCustomRestyle) {
            this._baseStyles = snapshotNetworkCustomStyles(this.sceneNodes, this.sceneEdges)
            this.restyleScene(this.config.layoutSelection ?? null)
          }
        }
        return
      }
      const outcome = runNetworkCustomLayout({
        config: this.config,
        customLayout: this.config.customNetworkLayout,
        size,
        nodes: Array.from(this.nodes.values()),
        edges: Array.from(this.edges.values()),
        previousResult: this.lastCustomLayoutResult,
        revision: this.layoutVersion
      })
      if (outcome.kind === "failure") {
        this.lastCustomLayoutFailure = outcome.diagnostic
        if (!outcome.preservedLastGoodScene) {
          // A new custom layout must not leave a previously-built plugin scene
          // visible when it fails before ever emitting its own result.
          this.sceneNodes = []
          this.sceneEdges = []
          this.labels = []
          this.perspective.underlay = []
          clearNetworkCustomLayoutOutput(this)
          this._customRestyle = undefined
          this._customRestyleEdge = undefined
          this.hasCustomRestyle = false
          this._baseStyles = new WeakMap()
          this.sceneVersion++
        }
        return
      }
      const result = outcome.result
      this._customLayoutCache.commit()
      this._rawCustomResult = result
      this.commitCustomScene(result, size)
      this.customLayoutRevision++
      this.lastCustomLayoutFailure = null
      // Any successful sceneNodes rebuild invalidates the lazily-built node
      // quadtree. A recovered failure preserves the current quadtree.
      this.sceneVersion++
      // Stash per-frame restyle callbacks. Their presence opts the chart into
      // the cheap selection path: snapshot each mark's emitted (base) style, then
      // apply the restyle once for the current selection. `restyleScene()` later
      // re-applies onto these bases without re-running the layout.
      this._customRestyle = result.restyle
      this._customRestyleEdge = result.restyleEdge
      this.hasCustomRestyle = !!(result.restyle || result.restyleEdge)
      if (this.hasCustomRestyle) {
        this._baseStyles = snapshotNetworkCustomStyles(this.sceneNodes, this.sceneEdges)
        this.restyleScene(this.config.layoutSelection ?? null)
      }
      warnCustomLayoutDiagnostics({
        label: "customNetworkLayout",
        nodes: this.sceneNodes,
        overlays: this.customLayoutOverlays,
        warned: this._customLayoutDiagnosticsWarned
      })
      return
    }
    // Non-custom path: no restyle callbacks in effect.
    this._customLayoutCache.clear()
    this._rawCustomResult = null
    this._customRestyle = undefined
    this._customRestyleEdge = undefined
    this.hasCustomRestyle = false
    this._baseStyles = new WeakMap()

    // Built-in chart types: clear stale backgrounds / overlays / HTML marks from a prior
    // customLayout run.
    clearNetworkCustomLayoutOutput(this)
    this.lastCustomLayoutFailure = null

    const plugin = getLayoutPlugin(this.config.chartType)
    if (!plugin) {
      warnIfLayoutPluginMissing(this.config.chartType)
      this.sceneVersion++
      return
    }

    // Non-hierarchical plugins (force/sankey/chord) only read these arrays
    // (mutating node-object positions in place), so they share the per-frame
    // cache. Hierarchical plugins (orbit/hierarchy) use them as mutable scratch
    // (clear + rebuild), so they get fresh arrays.
    const nodesArr = plugin.hierarchical
      ? Array.from(this.nodes.values())
      : this.nodesArray
    const edgesArr = plugin.hierarchical
      ? Array.from(this.edges.values())
      : this.edgesArray

    const built = plugin.buildScene(
      nodesArr,
      edgesArr,
      this.config,
      size
    )
    // A fade or scale intro restyles each scene until its clock runs out.
    if (this._sceneIntro) {
      getNetworkIntroEngine()?.applyScene(built, this._sceneIntro, this.config.transition?.easing)
    }
    const projected = this.perspective.project(this.config, size, built)

    this.sceneNodes = projected?.sceneNodes ?? built.sceneNodes
    this.sceneEdges = projected?.sceneEdges ?? built.sceneEdges
    this.labels = projected?.labels ?? built.labels
    this.sceneVersion++
  }

  /** Assign one custom-layout result, projected when a perspective is active. */
  private commitCustomScene(result: NetworkLayoutResult, size: [number, number]): void {
    const projected = this.perspective.project(this.config, size, {
      sceneNodes: result.sceneNodes ?? [],
      sceneEdges: result.sceneEdges ?? [],
      labels: result.labels ?? [],
      htmlMarks: result.htmlMarks,
      bounds: result.perspectiveBounds
    })
    if (projected) this.perspective.warnFlatDecorations(result)
    const committed: NetworkLayoutResult = projected
      ? {
          ...result,
          sceneNodes: projected.sceneNodes,
          sceneEdges: projected.sceneEdges,
          labels: projected.labels,
          htmlMarks: result.htmlMarks ? projected.htmlMarks : undefined
        }
      : result
    this.sceneNodes = committed.sceneNodes ?? []
    this.sceneEdges = committed.sceneEdges ?? []
    this.labels = committed.labels ?? []
    // Host readback (zoom fit, getCustomLayout) sees the projected geometry.
    applyNetworkCustomLayoutOutput(this, committed)
  }

  /** Advance a perspective tween; true while it needs another scene build. */
  advancePerspectiveTransition(now: number, instant = false): boolean {
    return this.perspective.advance(now, instant)
  }

  /** Lazily (re)build the circle-node spatial index (see networkNodeIndex.ts). */
  private rebuildNodeQuadtree(): void {
    const index = buildNetworkNodeIndex(this.sceneNodes)
    this._nodeQuadtree = index.quadtree
    this._maxNodeRadius = index.maxRadius
  }

  /**
   * Circle-node spatial index for hit testing, or null when the scene is small
   * or not circle-based. Rebuilt on demand only after the scene changed, so a
   * settled graph indexes once and animation frames without a hover pay nothing.
   */
  get nodeQuadtree(): Quadtree<NetworkCircleNode> | null {
    if (this._nodeQuadtreeRevision !== this.sceneVersion) {
      this.rebuildNodeQuadtree()
      this._nodeQuadtreeRevision = this.sceneVersion
    }
    return this._nodeQuadtree
  }

  /** Largest circle-node radius in the current scene (widens the hit query). */
  get maxNodeRadius(): number {
    // Touch the getter so _maxNodeRadius reflects the current scene.
    void this.nodeQuadtree
    return this._maxNodeRadius
  }

  /**
   * Per-frame-stable node/edge arrays (see field docs). Rebuilt after a layout
   * revision or ingest invalidation, never merely for an animation tick.
   */
  private _ensureArrays(): void {
    if (
      this._arrCacheVersion === this.layoutVersion &&
      this._nodesArrCache &&
      this._edgesArrCache
    ) {
      return
    }
    this._nodesArrCache = Array.from(this.nodes.values())
    this._edgesArrCache = Array.from(this.edges.values())
    this._arrCacheVersion = this.layoutVersion
  }

  /** Cached node array — safe only for read / position-mutate consumers. */
  get nodesArray(): RealtimeNode[] {
    this._ensureArrays()
    return this._nodesArrCache ?? []
  }

  /** Cached edge array — safe only for read / position-mutate consumers. */
  get edgesArray(): RealtimeEdge[] {
    this._ensureArrays()
    return this._edgesArrCache ?? []
  }

  // ── Animation tick (orbit etc.) ──────────────────────────────────────

  /** Whether the current layout plugin drives continuous animation (respects orbitAnimated config) */
  get isAnimating(): boolean {
    const plugin = getLayoutPlugin(this.config.chartType)
    if (!plugin?.supportsAnimation) return false
    // Respect the orbitAnimated config — if explicitly false, don't animate
    if (this.config.orbitAnimated === false) return false
    return true
  }

  /**
   * Advance the layout animation by one frame (e.g. orbit rotation).
   * Returns true if the scene should be rebuilt.
   */
  tickAnimation(size: [number, number], deltaTime: number): boolean {
    const plugin = getLayoutPlugin(this.config.chartType)
    if (!plugin?.tick) return false

    // Non-hierarchical layouts (force) share the per-frame array cache; the
    // hierarchical orbit layout uses them as scratch, so it gets fresh arrays.
    const nodesArr = plugin.hierarchical
      ? Array.from(this.nodes.values())
      : this.nodesArray
    const edgesArr = plugin.hierarchical
      ? Array.from(this.edges.values())
      : this.edgesArray
    return plugin.tick(nodesArr, edgesArr, this.config, size, deltaTime)
  }

  // ── Transition animation ──────────────────────────────────────────────

  /**
   * Cancel any pending intro animation that the most recent layout
   * pass set up. After this, the next paint shows nodes/edges in
   * their final positions directly — no transition from the intro's
   * starting state, and the next scene build is not faded or scaled.
   *
   * Stream Frames call this when they detect SSR hydration. The
   * server already painted the chart in its final state via the SVG
   * branch, so re-animating from blank when the canvas takes over is
   * a visual regression.
   *
   * Idempotent — a second call is a no-op.
   */
  cancelIntroAnimation(): void {
    if (this.transition && !this._sceneIntro?.still) this.snapToTargets()
    this.transition = null
    this._sceneIntro = null
    // Wipe per-node and per-edge intro state so the canvas paint
    // pipeline reads the live positions instead of interpolating from
    // center-origin / zero-width values.
    for (const node of this.nodes.values()) {
      node._prevX0 = undefined
      node._prevX1 = undefined
      node._prevY0 = undefined
      node._prevY1 = undefined
    }
    for (const edge of this.edges.values()) {
      edge._prevY0 = undefined
      edge._prevY1 = undefined
      edge._prevSankeyWidth = undefined
      edge._prevCircularPathData = undefined
      edge._introFromZero = false
    }
  }

  /**
   * Arm the intro on the settled layout and return its timing, or `null` when
   * none runs. The engine loads on demand: until it arrives there is no intro,
   * and StreamNetworkFrame replays it once it does. A custom layout emits its
   * own scene and has no intro.
   */
  private armIntro(size: [number, number], keepMotion = false): ResolvedIntro | null {
    const setting = this.config.introAnimation
    const engine = setting && !this.config.customNetworkLayout ? getNetworkIntroEngine() : null
    if (!engine || !setting) return null
    const intro = setting === true ? DEFAULT_INTRO : setting
    if ((intro.duration ?? this.config.transition?.duration ?? this.tensionConfig.transitionDuration) <= 0) return null
    this._sceneIntro = engine.arm(this.nodes.values(), this.edges.values(), intro, this.config, size)
    // A fade or scale moves nothing, unless a relayout is also under way.
    if (this._sceneIntro && !keepMotion) this._sceneIntro.still = true
    return intro
  }

  /** Start animating from the previous (or an intro's synthesized) positions. */
  private beginTransition(duration: number, intro: ResolvedIntro | null = null): void {
    if (!this._sceneIntro?.still) this.restorePreviousPositions()
    const startTime = this.currentTime()
    this.transition = intro
      ? { startTime: startTime + intro.delay, duration: intro.duration ?? duration, intro: true }
      : { startTime, duration }
  }

  /**
   * Play the intro again from the settled layout, with the data kept and no
   * relayout (a force graph would otherwise re-simulate). Before the first
   * layout it re-arms the intro that layout plays.
   */
  replayIntro(): void {
    if (!this.config.introAnimation) return
    this.cancelIntroAnimation()
    const duration = this.config.transition?.duration ?? this.tensionConfig.transitionDuration
    if (!this._layoutSize || this.nodes.size === 0) {
      this._hasRenderedOnce = false
      return
    }
    this.saveTargetPositions()
    const intro = this.armIntro(this._layoutSize)
    if (intro) this.beginTransition(duration, intro)
  }

  /**
   * Advance the transition animation. Returns true if still animating.
   */
  advanceTransition(now: number): boolean {
    if (!this.transition) return false

    const rawT = computeRawProgress(now, this.transition)
    const t = computeEasing(rawT, this.config.transition?.easing)
    if (this._sceneIntro) this._sceneIntro.progress = rawT
    // A fade or scale with no relayout under way restyles the scene and moves
    // nothing: positions stay exactly as the layout left them.
    const still = this._sceneIntro?.still

    for (const node of still ? [] : this.nodes.values()) {
      if (
        node._targetX0 !== undefined &&
        node._prevX0 !== undefined &&
        (node._prevX0 !== 0 || node._prevX1 !== 0)
      ) {
        node.x0 = lerp(node._prevX0, node._targetX0, t)
        node.x1 = lerp(node._prevX1!, node._targetX1!, t)
        node.y0 = lerp(node._prevY0!, node._targetY0!, t)
        node.y1 = lerp(node._prevY1!, node._targetY1!, t)
      }
    }

    for (const edge of still ? [] : this.edges.values()) {
      interpolateEdgePosition(edge, t)
    }

    // Rebuild beziers for new interpolated positions
    if (!still) this.rebuildAllBeziers()

    if (rawT >= 1) {
      // Snap to final target positions
      if (!still) this.snapToTargets()
      this.transition = null
      this._sceneIntro = null
      return false
    }

    return true
  }

  // ── Topology helpers (ported from TopologyStore) ──────────────────────

  private prepareForRelayout(): void {
    const snapshot = this._boundedPrevSnapshot
    for (const node of this.nodes.values()) {
      // For bounded re-ingestion, nodes were recreated with zeroed positions.
      // Use the snapshot (captured before clear) as the "previous" positions.
      const prev = snapshot?.get(node.id)
      if (
        prev &&
        node.x0 === 0 &&
        node.x1 === 0 &&
        node.y0 === 0 &&
        node.y1 === 0
      ) {
        node._prevX0 = prev.x0
        node._prevX1 = prev.x1
        node._prevY0 = prev.y0
        node._prevY1 = prev.y1
      } else {
        node._prevX0 = node.x0
        node._prevX1 = node.x1
        node._prevY0 = node.y0
        node._prevY1 = node.y1
      }
    }
    savePreviousEdgePositions(this.edges.values(), this._boundedEdgeSnapshot)
    // Only clear snapshots when nodes were present to process.
    // For hierarchical layouts, nodes are empty at this point — the snapshot
    // is consumed later in the post-plugin sync block inside runLayout.
    if (this.nodes.size > 0) {
      this._boundedPrevSnapshot = null
      this._boundedEdgeSnapshot = null
    }
  }

  private finalizeLayout(): void {
    const direction = this.config.orientation === "vertical" ? "down" : "right"

    for (const node of this.nodes.values()) {
      // Sankey/treemap/partition set x0/x1/y0/y1 — derive x/y from those.
      // Force/chord set x/y directly — derive x0/x1 from x/y.
      const hasBox =
        this.config.chartType === "treemap" || this.config.chartType === "partition" ||
        node.x0 !== 0 || node.x1 !== 0 || node.y0 !== 0 || node.y1 !== 0
      if (hasBox) {
        node.width = node.x1 - node.x0
        node.height = node.y1 - node.y0
        node.x = node.x0 + node.width / 2
        node.y = node.y0 + node.height / 2
      } else {
        // x/y already set by layout (force, chord) — synthesize a bounding box
        const r = 5
        node.x0 = node.x - r
        node.x1 = node.x + r
        node.y0 = node.y - r
        node.y1 = node.y + r
        node.width = r * 2
        node.height = r * 2
      }
    }

    for (const edge of this.edges.values()) {
      edge.direction = direction
      this.updateEdgeBezier(edge)
    }

    this.tension = 0
  }

  private saveTargetPositions(): void {
    for (const node of this.nodes.values()) {
      node._targetX0 = node.x0
      node._targetX1 = node.x1
      node._targetY0 = node.y0
      node._targetY1 = node.y1
    }
    for (const edge of this.edges.values()) {
      saveTargetEdgePosition(edge)
    }
  }

  private restorePreviousPositions(): void {
    for (const node of this.nodes.values()) {
      if (
        node._prevX0 !== undefined &&
        (node._prevX0 !== 0 || node._prevX1 !== 0)
      ) {
        node.x0 = node._prevX0
        node.x1 = node._prevX1!
        node.y0 = node._prevY0!
        node.y1 = node._prevY1!
      }
    }
    for (const edge of this.edges.values()) {
      interpolateEdgePosition(edge, 0)
    }
    this.rebuildAllBeziers()
  }

  private snapToTargets(): void {
    for (const node of this.nodes.values()) {
      if (node._targetX0 !== undefined) {
        node.x0 = node._targetX0
        node.x1 = node._targetX1!
        node.y0 = node._targetY0!
        node.y1 = node._targetY1!
      }
    }
    for (const edge of this.edges.values()) {
      restoreTargetEdgePosition(edge)
    }
    this.rebuildAllBeziers()
  }

  // ── Bezier caching (see networkBezier.ts) ────────────────────────────

  private updateEdgeBezier(edge: RealtimeEdge): void {
    updateEdgeBezierPure(edge, this.nodes, NETWORK_EDGE_CURVATURE)
  }

  rebuildAllBeziers(): void {
    for (const node of this.nodes.values()) {
      node.width = node.x1 - node.x0
      node.height = node.y1 - node.y0
      node.x = node.x0 + node.width / 2
      node.y = node.y0 + node.height / 2
    }
    for (const edge of this.edges.values()) {
      this.updateEdgeBezier(edge)
    }
  }

  // ── Realtime encoding (see networkRealtimeEncoding.ts) ───────────────

  applyPulse(now: number): void {
    applyNetworkPulse({
      sceneNodes: this.sceneNodes,
      sceneEdges: this.sceneEdges,
      nodeTimestamps: this.nodeTimestamps,
      edgeTimestamps: this.edgeTimestamps,
      pulse: this.config.pulse,
      now
    })
  }

  applyDecay(): void {
    if (!this._networkDecayCache) {
      this._networkDecayCache = { sortedNodes: null, ageMap: null }
    }
    if (!this._decaySortedNodes) {
      this._networkDecayCache.sortedNodes = null
      this._networkDecayCache.ageMap = null
    }
    applyNetworkDecay({
      sceneNodes: this.sceneNodes,
      nodeTimestamps: this.nodeTimestamps,
      decay: this.config.decay,
      cache: this._networkDecayCache
    })
    this._decaySortedNodes = this._networkDecayCache.sortedNodes
    this._decayAgeMap = this._networkDecayCache.ageMap
  }

  applyTopologyDiff(now: number): void {
    applyNetworkTopologyDiff({
      sceneNodes: this.sceneNodes,
      addedNodes: this.pulsedNodes,
      lastTopologyChangeTime: this.lastTopologyChangeTime,
      now
    })
  }

  get hasActiveTopologyDiff(): boolean {
    return hasActiveNetworkTopologyDiff(
      this.pulsedNodes,
      this.lastTopologyChangeTime
    )
  }

  applyThresholds(now: number): void {
    applyNetworkThresholds({
      sceneNodes: this.sceneNodes,
      nodes: this.nodes,
      thresholds: this.config.thresholds,
      now
    })
  }

  get hasActiveThresholds(): boolean {
    return hasActiveNetworkThresholds(
      this.nodes.values(),
      this.config.thresholds
    )
  }

  get hasActivePulses(): boolean {
    return hasActiveNetworkPulses({
      pulse: this.config.pulse,
      lastIngestTime: this.lastIngestTime
    })
  }


  // ── Public accessors ──────────────────────────────────────────────────

  getLayoutData(): { nodes: RealtimeNode[]; edges: RealtimeEdge[] } {
    return {
      nodes: Array.from(this.nodes.values()),
      edges: Array.from(this.edges.values())
    }
  }

  /**
   * Update a node's data by ID. Returns the previous data, or null if not found.
   */
  updateNode(id: string, updater: (data: Datum) => Datum): Datum | null {
    const node = this.nodes.get(id)
    if (!node) {
      this.updateResults.recordNoop("update")
      return null
    }
    const previous = node.data ? { ...node.data } : {}
    node.data = updater(node.data ?? {})
    this.layoutVersion++
    this.activity.touch()
    this.lastIngestTime = this.currentTime()
    this.updateResults.recordData("update", 1)
    return previous
  }

  /**
   * Update all edges between source and target. Handles parallel edges.
   * Retain accumulated values unless the updater changes the value accessor result.
   * Returns array of previous data values (one per updated edge), or empty array.
   */
  updateEdge(
    sourceId: string,
    targetId: string,
    updater: (data: Datum) => Datum
  ): Datum[] {
    return this.replaceEdgeData([...this.edges.values()].filter((edge) => {
      const src = typeof edge.source === "string" ? edge.source : edge.source.id
      const tgt = typeof edge.target === "string" ? edge.target : edge.target.id
      return src === sourceId && tgt === targetId
    }), updater)
  }

  private replaceEdgeData(edges: RealtimeEdge[], updater: (data: Datum) => Datum): Datum[] {
    const results: Datum[] = []
    const replacements: Array<{ edge: RealtimeEdge; data: Datum }> = []
    for (const edge of edges) {
      const data = updater({ ...edge.data })
      validateNetworkEdgeUpdate(edge, data, this.config)
      replacements.push({ edge, data })
    }
    for (const { edge, data } of replacements) {
      const previousValue = readNetworkAccessor(edge.data ?? {}, this.config.valueAccessor, "value")
      results.push({ ...edge.data })
      edge.data = data
      const nextValue = readNetworkAccessor(data, this.config.valueAccessor, "value")
      if (!Object.is(previousValue, nextValue)) edge.value = normalizeNetworkValue(nextValue)
    }
    if (results.length > 0) {
      this.layoutVersion++
      this.activity.touch()
      this.lastIngestTime = this.currentTime()
      this.updateResults.recordData("update", results.length)
    } else {
      this.updateResults.recordNoop("update")
    }
    return results
  }

  /** Update exactly one edge without changing its identity or owners. */
  updateEdgeById(id: string, updater: (data: Datum) => Datum): Datum | null {
    if (this.config.edgeIdentity !== "id") throw new Error("updateEdgeById requires edgeIdentity=id.")
    const edge = this.edges.get(JSON.stringify(["id", id]))
    return this.replaceEdgeData(edge ? [edge] : [], updater)[0] ?? null
  }

  /** Remove a node and its incident edges. */
  removeNode(id: string): boolean {
    if (!this.nodes.has(id)) {
      this.updateResults.recordNoop("remove")
      return false
    }
    this.nodes.delete(id)
    this.nodeTimestamps.delete(id)
    for (const key of this.edgeIncidence().get(id) ?? []) this.deleteIndexedEdge(key)
    this.incidentEdges?.delete(id)
    this.layoutVersion++
    this.activity.touch()
    this.lastIngestTime = this.currentTime()
    this.updateResults.recordData("remove", 1)
    return true
  }

  /**
   * Remove all edges between source and target node IDs.
   * Handles parallel edges (multiple edges between the same pair).
   * Returns true if at least one edge was removed.
   */
  /**
   * Remove edges by source+target IDs, or by edge ID when edgeIdAccessor is configured.
   *
   * - `removeEdge(sourceId, targetId)` — removes all parallel edges between endpoints
   * - `removeEdge(edgeId)` — removes the edge matching edgeIdAccessor (requires config.edgeIdAccessor)
   */
  removeEdge(sourceIdOrEdgeId: string, targetId?: string): boolean {
    const toDelete: string[] = []

    if (targetId === undefined) {
      // Single-ID mode: use edgeIdAccessor
      const accessor = this.config.edgeIdAccessor ?? (this.config.edgeIdentity === "id" ? "id" : undefined)
      if (!accessor) {
        throw new Error(
          "removeEdge(edgeId) requires edgeIdAccessor to be configured. Use removeEdge(sourceId, targetId) instead."
        )
      }
      const getEdgeId =
        typeof accessor === "function" ? accessor : (d: Datum) => d?.[accessor]
      for (const [edgeKey, edge] of this.edges) {
        if (edge.data && getEdgeId(edge.data) === sourceIdOrEdgeId) {
          toDelete.push(edgeKey)
        }
      }
    } else {
      // Two-ID mode: match source + target
      for (const [edgeKey, edge] of this.edges) {
        const src =
          typeof edge.source === "string" ? edge.source : edge.source.id
        const tgt =
          typeof edge.target === "string" ? edge.target : edge.target.id
        if (src === sourceIdOrEdgeId && tgt === targetId) {
          toDelete.push(edgeKey)
        }
      }
    }

    for (const key of toDelete) {
      this.deleteIndexedEdge(key)
    }
    if (toDelete.length > 0) {
      this.layoutVersion++
      this.activity.touch()
      this.lastIngestTime = this.currentTime()
      this.updateResults.recordData("remove", toDelete.length)
    } else {
      this.updateResults.recordNoop("remove")
    }
    return toDelete.length > 0
  }

  clear(): void {
    this._customLayoutCache.clear()
    this._rawCustomResult = null
    this.perspective.underlay = []
    this.nodes.clear()
    this.incidentEdges = null
    this.edges.clear()
    this._decaySortedNodes = null; this._networkDecayCache = null
    this._decayAgeMap = null
    // Invalidate the lazily-built node spatial index AND the materialized
    // node/edge array caches. These hold references to the actual node/edge
    // objects, so nulling them lets clear() promptly release a (possibly large)
    // pre-clear graph instead of retaining it until the next render rebuilds
    // the caches.
    this._nodeQuadtree = null
    this._nodesArrCache = null
    this._edgesArrCache = null
    this.sceneVersion++
    this.tension = 0
    // Monotonic — never reset to 0. A reset could collide with a consumer's
    // last-seen value and skip a render after clear()+reload.
    this.layoutVersion++
    this.sceneNodes = []
    this.sceneEdges = []
    this.labels = []
    clearNetworkCustomLayoutOutput(this)
    this.lastCustomLayoutFailure = null
    this._customRestyle = undefined
    this._customRestyleEdge = undefined
    this.hasCustomRestyle = false
    this._baseStyles = new WeakMap()
    this.transition = null
    this._sceneIntro = null
    this._layoutSize = null
    this._hasRenderedOnce = false
    this.activity.clear()
    this.lastIngestTime = 0
    this._lastPositionSnapshot = null
    this.nodeTimestamps.clear()
    this.edgeTimestamps.clear()
    // Topology-diff tracking must reset too. Otherwise recordTopologyDiff()
    // after a clear()+reload diffs the new graph against the pre-clear node/
    // edge sets and mis-classifies every reappearing node as unchanged —
    // breaking enter/exit highlighting and getTopologyDiff().
    this.previousNodeIds = new Set()
    this.previousEdgeKeys = new Set()
    this.addedNodes = new Set()
    this.pulsedNodes = new Set()
    this.removedNodes = new Set()
    this.addedEdges = new Set()
    this.removedEdges = new Set()
    this.lastTopologyChangeTime = 0
    this._boundedPrevSnapshot = null
    this._boundedEdgeSnapshot = null
    if (this.particlePool) {
      this.particlePool.clear()
    }
    this.updateResults.recordData("clear")
  }
}
