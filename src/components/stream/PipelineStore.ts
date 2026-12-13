import { clamp } from "../utils/clamp"
import { IngestActivity } from "./IngestActivity"
import { requestsSelectionProvenance } from "../store/selectionProvenance"
import type { Datum } from "../charts/shared/datumTypes"
/**
 * PipelineStore — stateful pipeline for XY/streaming chart data.
 *
 * Owns: data ingestion (RingBuffer), extent tracking, scale computation,
 * scene layout delegation (via xySceneBuilders/), transition animation,
 * decay/pulse/staleness encoding, and quadtree spatial indexing.
 *
 * Scene building was extracted to xySceneBuilders/ — this store constructs
 * an XYSceneContext and dispatches to the appropriate builder function.
 *
 * Key dependencies:
 *   xySceneBuilders/ — per-chartType scene layout (line, area, point, etc.)
 *   SceneGraph        — node constructors (buildLineNode, buildPointNode, etc.)
 *   RingBuffer         — sliding window data storage
 *   SlidingExtent      — amortized O(1) FIFO extrema; O(n) after arbitrary edits
 *
 * Consumed by: StreamXYFrame (sole consumer).
 */
import { barPlottedYValues, binsPlottedYValues } from "../realtime/BinAccumulator"
import { RingBuffer } from "../realtime/RingBuffer"
import { SlidingExtent } from "../realtime/SlidingExtent"
import type {
  Changeset,
  StreamScales,
  StreamLayout,
  SceneNode,
  Style
} from "./types"
import { resolveAccessor, resolveStringAccessor, resolveXYXAccessor, warnNonNumericXValue, accessorsEquivalent } from "./accessorUtils"
import { toIdSet } from "./pipelineIdentityOps"
import { STREAMING_PALETTE } from "../charts/shared/colorUtils"
import {
  DEFAULT_INTRO, computeEasing, computeRawProgress, introReplayKey, now as getTimestamp,
  type ActiveTransition, type ResolvedIntro
} from "./pipelineTransitionUtils"
import {
  computeDecayOpacity as computeDecayOpacityFn,
  applyDecay as applyDecayFn,
  buildDatumIndexMap
} from "./pipelineDecay"
import { applyPulse as applyPulseFn, hasActivePulses as hasActivePulsesFn } from "./pipelinePulse"
import type { PrevPosition, PrevPath, TransitionContext } from "./pipelineTransitions"
import { getXYTransitionEngine } from "./pipelineTransitionEngine"
import type { XYSceneContext } from "./xySceneBuilders/types"
import type { ResolvedRibbon } from "./xySceneBuilders/ribbonScene"
import { getXYSceneBuilder, unwrapXYScene, type XYScalePlan } from "./xyPlugins/registry"
import { warnIfXYPluginMissing } from "./xyPlugins/missingPlugin"
import type { LayoutContext, LayoutResult } from "./customLayout"
import type { CustomLayoutSelection } from "./customLayoutSelection"
import { warnCustomLayoutDiagnostics } from "./customLayoutDiagnostics"
import { runCustomLayoutAttempt } from "./customLayoutAttempt"
import type { CustomLayoutFailureDiagnostic } from "./customLayoutFailure"
import type { MarginType } from "../types/marginType"
import { resolveRibbons } from "./pipelineRibbons"
import {
  baseBinSize,
  buildPipelineScales,
  planXYScales,
  clampLogDomain,
  collectPlottedYChannels,
  collectPositiveSamples,
  expandYDomainWithRibbons,
  isFullySpecifiedExtent,
  mergePartialDomain,
  padYDomain,
  reapplyPartialYExtent,
  rescueDegenerateDomains,
  resolveBarBinYDomain,
  resolveCenteredBinXDomain,
  resolveStackedAreaYDomain,
  resolveWaterfallXDomain,
  resolveWaterfallYDomain,
  waterfallCumulativeEnds,
  type StackExtentCache
} from "./pipelineDomainResolution"
import { binBoundariesExtent, hasBins } from "./binBoundaries"
import {
  groupPipelineData,
  resolvePipelineColorMap,
  resolvePipelineGroupColor,
  resolvePipelineLineStyle,
  resolvePipelineAreaStyle,
  resolvePipelineBoundsStyle,
} from "./pipelineStyleResolvers"
import {
  type PipelineConfig,
  DEFAULT_GROWING_MAX_CAPACITY,
  GROWING_CAPACITY_WARN_THRESHOLD
} from "./pipelineConfig"
import {
  compactTimestampBufferForRemoval,
  createTimestampBufferForData,
  ensureRingBufferCapacity,
  pushWithTimestamp,
  resizeStreamingBuffer,
  validateStreamingWindow
} from "./pipelineBufferUtils"
import type { UpdateResult } from "./pipelineUpdateContract"
import { UpdateResultStoreBase } from "./pipelineUpdateStore"
import { PipelineStoreUpdateResults } from "./pipelineStoreUpdateResults"
import { LazyPointIndex, buildXYPointSpatialIndex } from "./pointSpatialIndex"
import { remapXYScene } from "./pipelineSceneResize"

export type { PipelineConfig } from "./pipelineConfig"
export type {
  ChangeSet,
  Invalidation,
  RevisionSet,
  UpdateResult,
} from "./pipelineUpdateContract"
export {
  DEFAULT_GROWING_MAX_CAPACITY,
  GROWING_CAPACITY_WARN_THRESHOLD
} from "./pipelineConfig"

// ── PipelineStore config ───────────────────────────────────────────────

// Module constant rather than a static class field: the es2020 build lowers
// static fields to a post-class assignment that bundlers must retain.
export const GROUP_COLOR_MAP_CAP = 1000

export class PipelineStore extends UpdateResultStoreBase {
  private buffer: RingBuffer<Datum>
  private xExtent = new SlidingExtent()
  private yExtent = new SlidingExtent()
  private waterfallCarry = 0
  private get waterfallBaseline(): number {
    return (Number.isFinite(this.config.initialValue) ? this.config.initialValue! : 0) + this.waterfallCarry
  }

  private carryWaterfall(d: Datum): void {
    if (this.config.chartType !== "waterfall") return
    const value = this.getY(d)
    if (Number.isFinite(value) && Number.isFinite(this.getX(d))) this.waterfallCarry += value
  }

  protected config: PipelineConfig
  private liveWindow = true
  private growingCapacityWarned = false

  private getX!: (d: Datum) => number
  private getY: (d: Datum) => number
  private getGroup: ((d: Datum) => string) | undefined
  private getCategory: ((d: Datum) => string) | undefined
  private getSize: ((d: Datum) => number) | undefined
  private getColor: ((d: Datum) => string) | undefined
  private getSymbol: ((d: Datum) => string) | undefined
  private getY0: ((d: Datum) => number) | undefined
  /** Unified ribbon list — `boundsAccessor` + `band` both compose into
   *  this single array (see `resolveRibbons`). Read by the scene
   *  builders, y-extent expansion, and tooltip enrichment (which
   *  filters on `kind === "band"`). Empty when neither prop is set. */
  resolvedRibbons: ResolvedRibbon[] = []
  private getOpen: ((d: Datum) => number) | undefined
  private getHigh: ((d: Datum) => number) | undefined
  private getLow: ((d: Datum) => number) | undefined
  private getClose: ((d: Datum) => number) | undefined
  private getPointId: ((d: Datum) => string) | undefined

  // ── Pulse tracking ──────────────────────────────────────────────────
  private timestampBuffer: RingBuffer<number> | null = null

  // ── Transition animation ────────────────────────────────────────────
  activeTransition: ActiveTransition | null = null
  private _hasRenderedOnce = false
  /** While a `"reveal"` intro runs: the share of the plot width shown, 0–1. */
  introReveal: number | null = null
  /** The plugin's scale plan for this scene, and the frame time it eases on. */
  private _scalePlan: XYScalePlan | null = null
  private _frameTime = 0
  /** True while a scale plan is easing: the frame rebuilds the scene each frame. */
  get scalePlanAnimating(): boolean { return this._scalePlan?.animating === true }
  private prevPositionMap = new Map<string, PrevPosition>()
  /** Previous line/area path arrays for path interpolation */
  private prevPathMap = new Map<string, PrevPath>()
  /** Exit nodes awaiting fade-out removal */
  exitNodes: SceneNode[] = []

  // ── Staleness tracking ──────────────────────────────────────────────
  lastIngestTime = 0
  readonly activity = new IngestActivity(() => this.config.activityClock?.() ?? this.currentTime())

  /** Keep pulse and transition timestamps on the logical animation clock. */
  private currentTime(): number {
    return this.config.clock?.() ?? getTimestamp()
  }

  // ── Color map caching ──────────────────────────────────────────────
  /** Unified color map cache keyed by sorted category set — shared across point, swarm, etc. */
  private _colorMapCache: { key: string; map: Map<string, string>; version: number } | null = null
  /** groupData() result cache. The line/area/stacked-area builders all re-bucket
   *  the same buffer by group on every scene build (twice per frame for stacked
   *  area); cache keyed on (_ingestVersion, group accessor, data ref) so a
   *  streaming push re-buckets once rather than per builder. Mirrors the
   *  resolveColorMap cache. Buckets are read-only downstream, so sharing is safe. */
  private _groupDataCache: { version: number; group: ((d: Datum) => string) | undefined; data: Datum[]; result: { key: string; data: Datum[] }[] } | null = null
  /** Separate group→color map for resolveGroupColor (insertion-order based, never invalidates _colorMapCache).
   *  FIFO-bounded to `GROUP_COLOR_MAP_CAP` entries — in long-running streams with unique group IDs (e.g. UUIDs
   *  as `lineBy` keys) this would otherwise grow unboundedly. Evicted groups that re-appear get a new palette
   *  slot; stable color assignment is only guaranteed for the most-recent `CAP` unique groups. */
  private _groupColorMap: Map<string, string> = new Map()
  /** Monotonic counter for group-color palette indexing. Decoupled from `_groupColorMap.size` so FIFO eviction
   *  doesn't cause new groups to collide with existing entries on a shrunk map. */
  private _groupColorCounter: number = 0
  private _barCategoryCache: { key: string; order: string[] } | null = null
  /** Sorted bin boundary values from the last bar scene build (for data-driven brush snapping) */
  private _binBoundaries: number[] = []

  // ── Stacked area extent caching ───────────────────────────────────
  /** Cache stacked area cumulative sums to skip recalculation when buffer hasn't changed */
  private _stackExtentCache: StackExtentCache | null = null
  /** Monotonic counter incremented on each ingest — used as part of cache keys */
  private _ingestVersion = 0
  /** Datum→index map for decay/pulse, cached by `_ingestVersion`. */
  private _datumIndexCache: { version: number; map: Map<Datum, number> } | null = null

  // ── Buffer array caching ────────────────────────────────────────────
  /** Cached materialized array from buffer.toArray() — only rebuilt when buffer changes */
  private _bufferArrayCache: Datum[] | null = null
  /** True when the buffer has been mutated since last toArray() call */
  private _bufferDirty = true

  // ── Resize optimization──────────────────────────────────────────────
  private needsFullRebuild = true
  private lastLayout: StreamLayout | null = null

  // Additive M1 reference state. Existing frame paths still use their current
  // dirty flags; new hosts can observe the same mutations as explicit results.
  protected updateResults = new PipelineStoreUpdateResults()

  scales: StreamScales | null = null
  scene: SceneNode[] = []
  version = 0
  /** Overlays returned from customLayout (consumed by StreamXYFrame for SVGOverlay). */
  customLayoutOverlays: import("react").ReactNode = null
  /** The most recent custom layout result, exposed for host readback via the
   *  frame handle's `getCustomLayout()` — so a page that needs the computed
   *  placement (stats, inspectors) doesn't re-run the layout. Null before the
   *  first layout or when no custom layout is set. A rerun failure preserves
   *  this last successful result when it is safe to do so. */
  lastCustomLayoutResult: LayoutResult | null = null
  /** Latest custom-layout failure for frame-handle readback. */
  lastCustomLayoutFailure: CustomLayoutFailureDiagnostic | null = null
  /** Set only while `buildSceneNodes` is recovering from a layout exception.
   * `computeScene` uses it to retain the previous scene/scales without applying
   * a new transition, pulse, or decay pass to that retained output. */
  private _customLayoutFailedThisBuild = false
  private _customLayoutDiagnosticsWarned = new Set<string>()
  /** Per-frame restyle callback from the custom layout result (see LayoutResult.restyle). */
  private _customRestyle: LayoutResult["restyle"] = undefined
  /** True when the active custom layout supplied a `restyle`. */
  hasCustomRestyle = false
  /** Base (as-emitted) style per node, so restyle passes don't compound. */
  private _baseStyles = new WeakMap<object, Style>()

  /** True when the effective x accessor returns Date objects or date strings. */
  xIsDate = false
  private xTypeDetected = false
  private _warnedNonNumericX = false
  private _warnedNonPositiveLogX = false
  private _warnedNonPositiveLogY = false

  // Quadtree for O(log n) point hit testing, built on first read (see LazyPointIndex).
  private spatialIndex = new LazyPointIndex(() => buildXYPointSpatialIndex(this.config.chartType, this.scene))

  constructor(config: PipelineConfig) {
    super()
    validateStreamingWindow(config)
    // Selection and updateConfig mutate store state, never React's memoized input.
    this.config = { ...config }
    this.buffer = new RingBuffer(config.windowSize)

    // Resolve accessors based on streaming vs bounded mode.
    // Streaming types use time/value defaults; bounded types use x/y defaults.
    const isStreamingType = ["bar", "swarm", "waterfall"].includes(config.chartType)
    const useStreamingDefaults = isStreamingType || config.runtimeMode === "streaming"

    this.resolveXAccessor()
    if (useStreamingDefaults) {
      this.getY = resolveAccessor(
        config.valueAccessor || config.yAccessor,
        "value"
      )
    } else {
      this.getY = resolveAccessor(config.yAccessor, "y")
    }

    this.getGroup = resolveStringAccessor(config.groupAccessor)
    this.getCategory = resolveStringAccessor(config.categoryAccessor)
    this.getSize = config.sizeAccessor
      ? resolveAccessor(config.sizeAccessor, "size")
      : undefined
    this.getColor = resolveStringAccessor(config.colorAccessor)
    this.getSymbol = resolveStringAccessor(config.symbolAccessor)
    this.getY0 = config.y0Accessor
      ? resolveAccessor(config.y0Accessor, "y0")
      : undefined

    this.resolvedRibbons = resolveRibbons(config)

    this.getPointId = resolveStringAccessor(config.pointIdAccessor)

    // Candlestick accessors
    if (config.chartType === "candlestick") {
      const hasOpen = config.openAccessor != null
      const hasClose = config.closeAccessor != null
      this.getOpen = hasOpen ? resolveAccessor(config.openAccessor, "open") : undefined
      this.getHigh = resolveAccessor(config.highAccessor, "high")
      this.getLow = resolveAccessor(config.lowAccessor, "low")
      this.getClose = hasClose ? resolveAccessor(config.closeAccessor, "close") : undefined
      // Range mode: both open AND close must be missing. If only one is provided, the scene builder returns [].
      this.config.candlestickRangeMode = !hasOpen && !hasClose
    }

    // Pulse: parallel timestamp buffer
    if (config.pulse) {
      this.timestampBuffer = new RingBuffer(config.windowSize)
    }
  }

  /** Resolve and detect with the same accessor in bounded, push, and reconfigured charts. */
  private resolveXAccessor(rows: Iterable<Datum> = this.buffer): void {
    const streaming = ["bar", "swarm", "waterfall"].includes(this.config.chartType) || this.config.runtimeMode === "streaming"
    const accessor = streaming ? this.config.timeAccessor || this.config.xAccessor : this.config.xAccessor
    const { getX, xIsDate, xTypeDetected, unparseableStringSample } = resolveXYXAccessor(rows, accessor, streaming ? "time" : "x")
    this.xIsDate = xIsDate
    this.xTypeDetected = xTypeDetected
    this.getX = getX
    if (xTypeDetected) this._warnedNonNumericX = false
    else if (unparseableStringSample !== undefined && !this._warnedNonNumericX) {
      this._warnedNonNumericX = true
      warnNonNumericXValue(this.config.chartType, accessor, unparseableStringSample)
    }
  }

  /**
   * Keep pulse timestamps structurally coupled to the datum ring when pulse
   * is changed after construction. A fresh timestamp ring must be seeded for
   * already-retained data; otherwise the next push would be timestamp index 0
   * while its datum is at the end of the data ring.
   */
  private syncPulseTimestampBuffer(): void {
    if (!this.config.pulse) {
      this.timestampBuffer = null
      return
    }

    const isAligned = this.timestampBuffer != null
      && this.timestampBuffer.capacity === this.buffer.capacity
      && this.timestampBuffer.size === this.buffer.size
    if (!isAligned) {
      this.timestampBuffer = createTimestampBufferForData(this.buffer, this.currentTime())
    }
  }

  private pushDatumYExtent(d: Datum): void {
    if (this.config.chartType === "candlestick" && this.getHigh && this.getLow) {
      this.yExtent.push(this.getHigh(d))
      this.yExtent.push(this.getLow(d))
      return
    }
    this.yExtent.push(this.getY(d))
    if (this.getY0) this.yExtent.push(this.getY0(d))
    for (const r of this.resolvedRibbons) {
      const top = r.getTop(d)
      const bottom = r.getBottom(d)
      if (Number.isFinite(top)) this.yExtent.push(top)
      if (Number.isFinite(bottom)) this.yExtent.push(bottom)
    }
  }

  /**
   * Remove every y-domain contribution made by {@link pushDatumYExtent}.
   * Keeping these paths paired is important: a ribbon/band can extend the
   * visible domain beyond the point itself, so removing or replacing that
   * datum must evict its envelope extrema too.
   */
  private evictDatumYExtent(d: Datum, oldest = false): void {
    const method = oldest ? "evictOldest" : "evict"
    if (this.config.chartType === "candlestick" && this.getHigh && this.getLow) {
      this.yExtent[method](this.getHigh(d))
      this.yExtent[method](this.getLow(d))
      return
    }
    this.yExtent[method](this.getY(d))
    if (this.getY0) this.yExtent[method](this.getY0(d))
    for (const r of this.resolvedRibbons) {
      const top = r.getTop(d)
      const bottom = r.getBottom(d)
      if (Number.isFinite(top)) this.yExtent[method](top)
      if (Number.isFinite(bottom)) this.yExtent[method](bottom)
    }
  }

  private rebuildYExtent(): void {
    this.yExtent.clear()
    for (const d of this.buffer) {
      this.pushDatumYExtent(d)
    }
  }

  private rebuildExtents(): void {
    this.xExtent.clear()
    this.yExtent.clear()
    for (const d of this.buffer) {
      this.xExtent.push(this.getX(d))
      this.pushDatumYExtent(d)
    }
  }

  // Last `inserts` array reference seen by a `bounded: true` ingest.
  // The render-time SSR branch in every Stream Frame calls
  // `store.ingest({ inserts: data, bounded: true })` from inside
  // render — necessary because there's no useEffect path on the
  // server pass, and the in-frame SVG branch needs the scene populated
  // before it can serialize. React StrictMode renders components
  // twice, so without an idempotency check we'd ingest the same array
  // twice per dev-mode mount. The fast-path comparison below makes
  // the second call a true no-op when the data reference is unchanged.
  private _lastBoundedInsertsRef: unknown[] | null = null

  /**
   * Process a changeset from DataSourceAdapter.
   * Returns true if the scene needs re-rendering.
   *
   * Bounded mode is idempotent on identical `inserts` references —
   * passing the same array a second time is a no-op (returns `false`,
   * indicating no re-render needed). This makes render-time calls
   * from the SSR branch safe under React StrictMode / concurrent
   * rendering, where render runs twice. Non-bounded (streaming)
   * ingests have no such guard because each new buffer entry is
   * meaningful — streaming consumers don't pass the same array twice.
   */
  ingest(changeset: Changeset): boolean {
    if (changeset.bounded && this._lastBoundedInsertsRef === changeset.inserts) {
      // Same data reference — already fully ingested in a prior call.
      // Skip the buffer-clear + re-extent work; the existing scene
      // state is exactly what this call would produce.
      this.updateResults.recordNoop("replace")
      return false
    }
    const now = this.currentTime()
    this.activity.touch()
    this.lastIngestTime = now
    this.needsFullRebuild = true
    this._bufferDirty = true
    this._ingestVersion++

    if (changeset.bounded) {
      this._lastBoundedInsertsRef = changeset.inserts
      this.liveWindow = false
      this.waterfallCarry = 0
      // Full replacement for bounded data
      this.buffer.clear()
      this.xExtent.clear()
      this.yExtent.clear()
      if (this.timestampBuffer) this.timestampBuffer.clear()

      this.resolveXAccessor(changeset.inserts)

      // Auto-resize buffer to fit all bounded data.
      // totalSize is set when data is progressively chunked — pre-allocate
      // for the full dataset so subsequent append chunks don't evict.
      const targetSize = changeset.totalSize || changeset.inserts.length
      ensureRingBufferCapacity(this.buffer, targetSize, this.timestampBuffer)

      for (const d of changeset.inserts) {
        pushWithTimestamp(this.buffer, d, this.timestampBuffer, now)
        this.xExtent.push(this.getX(d))
        this.pushDatumYExtent(d)
      }
    } else {
      // The first usable pushed value establishes the temporal x contract.
      if (!this.xTypeDetected) this.resolveXAccessor(changeset.inserts)
      if (!changeset.boundedAppend) {
        this.liveWindow = true
        this.resizeWindow()
      }
      for (const d of changeset.inserts) {
        if (!changeset.boundedAppend && this.config.windowMode === "growing" && this.buffer.full) {
          this.resizeWindow(true)
          if (process.env.NODE_ENV !== "production" && !this.growingCapacityWarned &&
            this.buffer.capacity >= GROWING_CAPACITY_WARN_THRESHOLD) {
            this.growingCapacityWarned = true
            console.warn(`[Semiotic] Growing window buffer reached ${this.buffer.capacity} points ` +
              `(cap ${this.config.maxCapacity ?? DEFAULT_GROWING_MAX_CAPACITY}). ` +
              `Prefer a sliding window, aggregation, or an explicit maxCapacity.`)
          }
        }

        const evicted = pushWithTimestamp(this.buffer, d, this.timestampBuffer, now)
        this.xExtent.push(this.getX(d))
        this.pushDatumYExtent(d)

        if (evicted != null) {
          this.carryWaterfall(evicted)
          this.xExtent.evictOldest(this.getX(evicted))
          this.evictDatumYExtent(evicted, true)
        }
      }
    }

    this.updateResults.recordData(changeset.bounded ? "replace" : "ingest", changeset.inserts.length)
    return true
  }

  /** Additive explicit-result form of {@link ingest}; `ingest()` remains unchanged. */
  ingestWithResult(changeset: Changeset): UpdateResult {
    this.ingest(changeset)
    return this.updateResults.last
  }

  /**
   * Recompute scales and scene graph for the current buffer contents.
   */
  computeScene(layout: StreamLayout): void {
    const { config, buffer } = this
    const previousScales = this.scales
    const previousLastLayout = this.lastLayout

    // Hidden/collapsed plots have no usable coordinate space. Retain data and
    // the last valid scene, then rebuild when positive dimensions return.
    if (!(layout.width > 0 && layout.height > 0 &&
      Number.isFinite(layout.width) && Number.isFinite(layout.height))) {
      this.needsFullRebuild = true
      return
    }

    // Proportional remapping is safe only for settled, scale-driven geometry.
    // Transitions retain old pixel targets; custom layouts and bar/candlestick
    // builders also have overlays, fixed gaps, or size-dependent clamps.
    if (
      !this.needsFullRebuild &&
      !config.customLayout &&
      !this.activeTransition &&
      config.chartType !== "bar" &&
      config.chartType !== "waterfall" &&
      config.chartType !== "candlestick" &&
      this.lastLayout &&
      this.lastLayout.width > 0 && this.lastLayout.height > 0 &&
      this.scene.length > 0 &&
      this.scales &&
      (this.config.scalePadding ?? 0) <= 0 &&  // positive scalePadding requires full rebuild (proportional remap distorts constant pixel inset)
      (this.lastLayout.width !== layout.width || this.lastLayout.height !== layout.height)
    ) {
      this.scales = remapXYScene(this.scene, this.scales, this.lastLayout, layout)
      this.lastLayout = { width: layout.width, height: layout.height }
      this.spatialIndex.invalidate()
      this.version++
      return
    }

    // Recalculate dirty extents
    if (this.xExtent.dirty) {
      this.xExtent.recalculate(buffer, this.getX)
    }
    if (this.yExtent.dirty) {
      this.rebuildYExtent()
    }

    // Materialize buffer once for all downstream consumers (cached when unchanged)
    const bufferArray = this.getBufferArray()

    // Resolve domains — merge user-specified extents with data extents
    // (chart-type rules + scale construction live in pipelineDomainResolution.ts)
    const dataXDomain = this.xExtent.extent
    const dataYDomain = this.yExtent.extent
    let xDomain = config.chartType === "waterfall" && buffer.size > 0
      ? resolveWaterfallXDomain(
          bufferArray,
          this.getX,
          dataXDomain,
          config.xExtent,
          config.xScaleType
        )
      : mergePartialDomain(dataXDomain, config.xExtent)
    const boundaryExtent = config.chartType === "bar" ? binBoundariesExtent(config.binBoundaries) : null
    if (boundaryExtent) {
      // Bins between explicit boundaries span them, whatever rows have arrived.
      xDomain = mergePartialDomain(boundaryExtent, config.xExtent)
    } else if (config.chartType === "bar" && typeof config.binSize === "number" && config.binAlign === "center") {
      xDomain = resolveCenteredBinXDomain(dataXDomain, config.binSize, config.xExtent)
    }
    // A plugin may plan its own x scale and bins; the value extent follows them.
    const plan = this._scalePlan = planXYScales({
      ingestVersion: this._ingestVersion,
      config, data: buffer, getX: this.getX, getY: this.getY, getCategory: this.getCategory,
      xDomain, layout, xIsDate: this.xIsDate, now: this._frameTime || this.currentTime(),
      startTime: this.currentTime(), state: this._scalePlan?.state ?? null
    })
    let yDomain = mergePartialDomain(dataYDomain, config.yExtent)

    const yFullySpecified = isFullySpecifiedExtent(config.yExtent)
    const yAxisMode = config.yAxisExtent ?? config.axisExtent
    const exactMode = yAxisMode === "exact"

    if (config.chartType === "stackedarea" && !yFullySpecified && buffer.size > 0) {
      const stacked = resolveStackedAreaYDomain({
        config,
        groups: this.groupData(bufferArray),
        getX: this.getX,
        getY: this.getY,
        bufferSize: buffer.size,
        ingestVersion: this._ingestVersion,
        stackExtentCache: this._stackExtentCache
      })
      yDomain = stacked.yDomain
      this._stackExtentCache = stacked.stackExtentCache
    } else if (config.chartType === "bar" && hasBins(config) && !yFullySpecified && buffer.size > 0) {
      yDomain = resolveBarBinYDomain(
        buffer,
        this.getX,
        this.getY,
        config.binSize,
        this.getCategory,
        config.extentPadding,
        exactMode,
        config.binAlign,
        plan?.bins
      )
    } else if (config.chartType === "waterfall" && !yFullySpecified && buffer.size > 0) {
      yDomain = resolveWaterfallYDomain(
        buffer,
        this.getX,
        this.getY,
        config.extentPadding,
        exactMode,
        this.waterfallBaseline
      )
    } else if (!yFullySpecified && yDomain[0] !== Infinity) {
      yDomain = expandYDomainWithRibbons(
        yDomain,
        bufferArray,
        this.resolvedRibbons
      )
      yDomain = padYDomain(yDomain, {
        exactMode,
        roundedMode: yAxisMode === "rounded" && !config.yAxisTickValues,
        extentPadding: config.extentPadding,
        userMin: config.yExtent?.[0],
        userMax: config.yExtent?.[1],
        yScaleType: config.yScaleType,
        dataYDomain
      })
    }

    yDomain = reapplyPartialYExtent(yDomain, config.yExtent, !!yFullySpecified)
    ;({ xDomain, yDomain } = rescueDegenerateDomains(
      xDomain,
      yDomain,
      config.xScaleType,
      { x: config.xExtent, y: config.yExtent, yScaleType: config.yScaleType }
    ))

    const xScaleType = config.xScaleType ?? (this.xIsDate ? "utc" : undefined)
    if (xScaleType === "log") {
      const samples = this.positiveAxisSamples(this.getX)
      xDomain = clampLogDomain(xDomain, samples.positive, config.xExtent)
      this.warnDroppedLogSamples("x", samples.droppedNonPositive)
    }
    if (config.yScaleType === "log") {
      // Bars, stacks, and waterfalls plot aggregates. A raw row can be larger
      // than the mark, and using it pulls the positive bound off the bar.
      const aggregateY = this.plottedAggregateY(buffer, bufferArray)
      const samples = aggregateY
        ? collectPositiveSamples(aggregateY)
        : collectPositiveSamples(collectPlottedYChannels({
            chartType: config.chartType,
            data: buffer,
            getY: this.getY,
            getY0: this.getY0,
            getHigh: this.getHigh,
            getLow: this.getLow,
            getOpen: this.getOpen,
            getClose: this.getClose,
            ribbons: this.resolvedRibbons,
          }))
      yDomain = clampLogDomain(yDomain, samples.positive, config.yExtent)
      this.warnDroppedLogSamples("y", samples.droppedNonPositive)
    }

    this.scales = buildPipelineScales({
      config,
      layout,
      xDomain,
      yDomain,
      xIsDate: this.xIsDate,
      plan
    })

    // Build scene graph based on chart type
    this._customLayoutFailedThisBuild = false
    const nextScene = this.buildSceneNodes(layout, bufferArray)
    if (this._customLayoutFailedThisBuild) {
      const preservedLastGoodScene =
        this.lastCustomLayoutFailure?.preservedLastGoodScene === true
      if (preservedLastGoodScene) {
        // Keep the already-rendered custom scene, its old scales, and its
        // overlays aligned. Applying the new decay/pulse/transition state to
        // retained nodes would turn recovery into a subtly corrupted repaint.
        this.scales = previousScales
        this.lastLayout = previousLastLayout
      } else {
        // A custom layout newly added to a built-in chart may fail before it
        // ever produces output. Do not leave the built-in scene visible and
        // accidentally report it as a custom-layout recovery.
        this.scene = []
        this.spatialIndex.clear()
      }
      this.needsFullRebuild = true
      return
    }

    // Snapshot positions for transition animation only after a successful
    // layout attempt. A failed custom layout must leave the retained scene's
    // animation state untouched.
    // The engine loads on demand; StreamXYFrame holds scene updates until it
    // arrives, and a static render simply skips motion.
    const transitionEngine = this.config.transition ? getXYTransitionEngine() : null
    if (transitionEngine && this.scene.length > 0) {
      this.snapshotPositions()
    }
    this.scene = nextScene

    // Apply decay opacity to discrete nodes
    if (this.config.decay) {
      this.applyDecay(this.scene, bufferArray)
    }

    // Apply pulse glow to discrete nodes
    if (this.config.pulse) {
      this.applyPulse(this.scene, bufferArray, this.currentTime())
    }

    // Intro animation: the engine invents the state the first scene enters from.
    let intro: ResolvedIntro | null = null
    if (this.config.transition && !this._hasRenderedOnce && this.scene.length > 0) {
      const setting = this.config.introAnimation
      if (setting && transitionEngine && (setting === true || setting.duration !== 0)) {
        intro = setting === true ? DEFAULT_INTRO : setting
        const duration = transitionEngine.synthesizeIntro(
          this.transitionContext, this.scene, intro, this.scales?.y(0) ?? 0,
          this.prevPositionMap, this.prevPathMap,
          { width: layout.width, height: layout.height, transition: this.config.transition }
        )
        // A schedule or a travel scale sets how long the intro runs.
        if (duration !== undefined) intro = { ...intro, duration }
      }
      this._hasRenderedOnce = true
    }

    // Start transition animation from old to new positions
    if (transitionEngine && (intro || this.prevPositionMap.size > 0 || this.prevPathMap.size > 0)) {
      this.startTransition(intro)
    }

    // Point geometry changed; the next hit test rebuilds the spatial index.
    this.spatialIndex.invalidate()

    this.needsFullRebuild = false
    this.lastLayout = { width: layout.width, height: layout.height }
    this.version++
  }

  /** Point-scene spatial index, built on demand. Null while a transition moves
   * the marks, so hit tests scan their current positions instead. */
  get quadtree() { return this.activeTransition ? null : this.spatialIndex.resolve().quadtree }

  /** Largest visual point radius in the indexed scene (pairs with `quadtree`). */
  get maxPointRadius(): number { return (this.activeTransition ? this.spatialIndex.last : this.spatialIndex.resolve()).maxRadius }

  private buildSceneNodes(layout: StreamLayout, data: Datum[]): SceneNode[] {
    const { config, scales } = this
    if (!scales) return []

    // customLayout escape hatch — short-circuit chart-type dispatch when
    // the user has supplied their own layout function. The layout runs
    // against fully-built scales so it can use them directly, and gets
    // the same theme/color resolution as built-in scene builders.
    if (config.customLayout) {
      const margin: MarginType = config.layoutMargin ?? { top: 0, right: 0, bottom: 0, left: 0 }
      const layoutCtx: LayoutContext = {
        data,
        scales,
        dimensions: {
          // All scene-node coordinates are plot-relative (the canvas/SVG
          // group already lives inside `margin.left`/`margin.top`), so
          // `dimensions.width`/`height` describe the plot rect, matching
          // `dimensions.plot.width`/`height`. Read `margin` if you need the
          // outer canvas size.
          width: layout.width,
          height: layout.height,
          margin,
          plot: { x: 0, y: 0, width: layout.width, height: layout.height }
        },
        theme: {
          semantic: config.themeSemantic ?? {},
          categorical: config.themeCategorical ?? STREAMING_PALETTE
        },
        resolveColor: (group, datum) => {
          const c = this.resolveGroupColor(group)
          if (c) return c
          // fall back to line style resolver for sample-aware color
          const s = this.resolveLineStyle(group, datum)
          if (s.stroke) return s.stroke
          // s.fill can be a CanvasPattern; only return string fills
          if (typeof s.fill === "string") return s.fill
          return config.themeSemantic?.primary ?? "#4e79a7"
        },
        // `layoutConfig` is typed as `object` at the frame boundary so any
        // user-defined config interface flows through without casts. The
        // narrowing back to `C` happens through the user's typed
        // `CustomLayout<C>` parameter — at this boundary, hand the value
        // through as the default `Record<string, unknown>`.
        config: (config.layoutConfig ?? {}) as Record<string, unknown>,
        selection: config.layoutSelection ?? null,
      }
      const outcome = runCustomLayoutAttempt({
        family: "xy",
        logLabel: "customLayout",
        revision: this.version,
        hasPreviousResult: this.lastCustomLayoutResult !== null,
        onLayoutError: config.onLayoutError,
        run: () => config.customLayout!(layoutCtx),
      })
      if (outcome.kind === "failure") {
        this.lastCustomLayoutFailure = outcome.diagnostic
        this._customLayoutFailedThisBuild = true
        if (!outcome.preservedLastGoodScene) {
          this.customLayoutOverlays = null
          this.lastCustomLayoutResult = null
          this._customRestyle = undefined
          this.hasCustomRestyle = false
          this._baseStyles = new WeakMap()
          return []
        }
        return this.scene
      }
      const result = outcome.result
      this.customLayoutOverlays = result.overlays ?? null
      this.lastCustomLayoutResult = result
      this.lastCustomLayoutFailure = null
      const nodes = result.nodes ?? []
      // Stash the per-frame restyle callback; its presence opts into the cheap
      // selection path. Snapshot base styles and apply once for the current
      // selection (these `nodes` become `this.scene`, so restyleScene mutates them).
      this._customRestyle = result.restyle
      this.hasCustomRestyle = !!result.restyle
      if (this.hasCustomRestyle) {
        this._baseStyles = new WeakMap()
        for (const n of nodes) if (n.style) this._baseStyles.set(n, n.style)
        this.applyCustomRestyle(nodes, config.layoutSelection ?? null)
      }
      warnCustomLayoutDiagnostics({
        label: "customLayout",
        nodes,
        overlays: this.customLayoutOverlays,
        warned: this._customLayoutDiagnosticsWarned,
      })
      return nodes
    }

    // Built-in chart types: ensure stale overlays from a prior customLayout
    // run don't bleed through after the user removes the prop.
    this.customLayoutOverlays = null
    this.lastCustomLayoutResult = null
    this.lastCustomLayoutFailure = null
    this._customRestyle = undefined
    this.hasCustomRestyle = false

    if (data.length === 0) return []

    const ctx: XYSceneContext = {
      waterfallBaseline: this.waterfallBaseline,
      scales,
      config,
      getX: this.getX,
      getY: this.getY,
      getY0: this.getY0,
      getSize: this.getSize,
      getColor: this.getColor,
      getSymbol: this.getSymbol,
      getGroup: this.getGroup,
      getCategory: this.getCategory,
      getPointId: this.getPointId,
      ribbons: this.resolvedRibbons,
      getOpen: this.getOpen,
      getHigh: this.getHigh,
      getLow: this.getLow,
      getClose: this.getClose,
      resolveLineStyle: (g, d) => this.resolveLineStyle(g, d),
      resolveAreaStyle: (g, d) => this.resolveAreaStyle(g, d),
      resolveBoundsStyle: (g, d) => this.resolveBoundsStyle(g, d),
      resolveColorMap: (d) => this.resolveColorMap(d),
      resolveGroupColor: (g) => this.resolveGroupColor(g),
      groupData: (d) => this.groupData(d),
      barCategoryCache: this._barCategoryCache,
      barBins: this._scalePlan?.bins,
    }

    const buildScene = getXYSceneBuilder(config.chartType)
    if (!buildScene) {
      warnIfXYPluginMissing(config.chartType)
      return []
    }
    const built = unwrapXYScene(buildScene(ctx, data, layout))
    if (config.chartType === "bar") {
      this._barCategoryCache = ctx.barCategoryCache ?? null
      this._binBoundaries = built.binBoundaries
    }
    return built.nodes
  }

  private resolveBoundsStyle(group: string, sampleDatum?: Datum): Style {
    return resolvePipelineBoundsStyle(
      this.config,
      group,
      sampleDatum,
      (g, d) => this.resolveLineStyle(g, d)
    )
  }

  // ── Decay (delegated to pipelineDecay.ts) ───────────────────────────

  computeDecayOpacity(bufferIndex: number, bufferSize: number): number {
    const decay = this.config.decay
    if (!decay || bufferSize <= 1) return 1
    return computeDecayOpacityFn(decay, bufferIndex, bufferSize)
  }

  private getDatumIndexMap(data: Datum[]): Map<Datum, number> {
    if (this._datumIndexCache && this._datumIndexCache.version === this._ingestVersion) {
      return this._datumIndexCache.map
    }
    const map = buildDatumIndexMap(data)
    this._datumIndexCache = { version: this._ingestVersion, map }
    return map
  }

  private applyDecay(nodes: SceneNode[], data: Datum[]): void {
    if (!this.config.decay) return
    applyDecayFn(this.config.decay, nodes, data, this.getDatumIndexMap(data))
  }

  // ── Pulse (delegated to pipelinePulse.ts) ──────────────────────────
  private applyPulse = (nodes: SceneNode[], data: Datum[], now?: number): boolean =>
    this.config.pulse && this.timestampBuffer
      ? applyPulseFn(this.config.pulse, nodes, data, this.timestampBuffer, this.getDatumIndexMap(data), now)
      : false

  /** Refresh pulse fields without rebuilding layout; retained custom scenes stay immutable. */
  refreshPulse(now: number): boolean {
    if (this.lastCustomLayoutFailure?.preservedLastGoodScene === true) return false
    return this.applyPulse(this.scene, this.getBufferArray(), now)
  }

  hasActivePulsesAt(now: number): boolean {
    return !!this.config.pulse && hasActivePulsesFn(this.config.pulse, this.timestampBuffer, now)
  }

  get hasActivePulses(): boolean { return this.hasActivePulsesAt(this.currentTime()) }

  // ── Transitions (delegated to pipelineTransitions.ts) ──────────────

  private get transitionContext(): TransitionContext {
    return {
      runtimeMode: this.config.runtimeMode,
      getX: this.getX,
      getY: this.getY,
      getCategory: this.getCategory,
      getPointId: this.getPointId, snapX: this.scalePlanAnimating
    }
  }

  /** Whether the first scene has been computed (and any intro set up). */
  get hasRenderedOnce(): boolean {
    return this._hasRenderedOnce
  }

  private snapshotPositions(): void {
    getXYTransitionEngine()?.snapshotPositions(this.transitionContext, this.scene, this.prevPositionMap, this.prevPathMap)
  }

  private startTransition(intro: ResolvedIntro | null = null): void {
    const engine = getXYTransitionEngine()
    if (!this.config.transition || !engine) return
    engine.startTransition(
      this.transitionContext, this.config.transition,
      this,
      this.prevPositionMap, this.prevPathMap, this.currentTime(), intro ?? undefined
    )
    this.introReveal = intro?.kind === "reveal" ? 0 : null
  }

  advanceTransition(now: number): boolean {
    this._frameTime = now
    const engine = getXYTransitionEngine()
    if (!this.activeTransition || !this.config.transition || !engine) return false
    const animating = engine.advanceTransition(now, this.config.transition, this, this.prevPositionMap, this.prevPathMap)
    if (this.introReveal !== null) {
      this.introReveal = this.activeTransition
        ? clamp(computeEasing(computeRawProgress(now, this.activeTransition), this.config.transition.easing), 0, 1)
        : null
    }
    return animating
  }

  /**
   * Cancel any pending intro animation that the most recent
   * `computeScene` call set up. After this, the next paint shows the
   * scene in its final state directly — no transition from zero-state
   * positions, no clip-from-left animation on line/area marks.
   *
   * Stream Frames call this when they detect SSR hydration: the server
   * already painted the chart in its final state via the SVG branch,
   * so re-animating from blank when the canvas takes over is a visual
   * regression. Subsequent data-change transitions still animate
   * normally because they re-populate `prevPositionMap` from the
   * snapshot taken before the change.
   *
   * Per-node `_introClipFraction` MUST be cleared too — line and area
   * canvas renderers consume it directly (a `clipFrac < 1` produces a
   * left-clip that hides the rest of the path), and `synthesizeIntroPositions`
   * sets it to 0. Without the clear, line / area charts would paint
   * blank on the first canvas frame after hydration.
   *
   * Fill-based marks (point/glyph/rect/heatcell/candlestick) also snap
   * geometry + opacity targets so a mid-intro cancel cannot leave
   * `style.opacity` stuck at a partial lerp value (visible as faded
   * circles after tab-away / SSR swap).
   *
   * Idempotent — a second call is a no-op since the maps are already
   * empty and the per-node flags are already undefined.
   */
  cancelIntroAnimation(): void {
    this.prevPositionMap.clear()
    this.prevPathMap.clear()
    this.activeTransition = null
    this.introReveal = null
    getXYTransitionEngine()?.snapSceneTargets(this.scene)
    this.exitNodes = []
  }

  /** Re-arm the intro: the next scene build animates in again, with the data kept. */
  replayIntro(): void {
    this.cancelIntroAnimation()
    this._hasRenderedOnce = false
    this.needsFullRebuild = true
  }

  // ── Helpers ──────────────────────────────────────────────────────────

  private groupData(data: Datum[]): { key: string; data: Datum[] }[] {
    const { result, cache } = groupPipelineData(
      data,
      this.getGroup,
      this._ingestVersion,
      this._groupDataCache
    )
    this._groupDataCache = cache
    return result
  }

  /**
   * Resolve a category→color map from data using the colorAccessor.
   * Caches the result in _colorMapCache keyed by `_ingestVersion` (fast path)
   * and a sorted-category fingerprint (so palette/scheme changes still
   * invalidate). Multiple scene builders within one frame skip the data scan
   * entirely after the first call.
   */
  private resolveColorMap(data: Datum[]): Map<string, string> {
    const { map, cache } = resolvePipelineColorMap(
      data,
      this.getColor,
      this.config,
      this._ingestVersion,
      this._colorMapCache
    )
    this._colorMapCache = cache
    return map
  }

  private resolveLineStyle(group: string, sampleDatum?: Datum): Style {
    return resolvePipelineLineStyle(
      this.config,
      group,
      sampleDatum,
      (g) => this.resolveGroupColor(g)
    )
  }

  private resolveAreaStyle(group: string, sampleDatum?: Datum): Style {
    return resolvePipelineAreaStyle(
      this.config,
      group,
      sampleDatum,
      (g) => this.resolveGroupColor(g)
    )
  }

  private resolveGroupColor(group: string): string | null {
    const { color, groupColorCounter } = resolvePipelineGroupColor({
      group,
      colorMapCache: this._colorMapCache,
      groupColorMap: this._groupColorMap,
      groupColorCounter: this._groupColorCounter,
      groupColorMapCap: GROUP_COLOR_MAP_CAP,
      config: this.config
    })
    this._groupColorCounter = groupColorCounter
    return color
  }


  // ── Buffer array cache ──────────────────────────────────────────────

  /**
   * Return a cached materialized array of the buffer contents.
   * Only calls buffer.toArray() when the buffer has actually changed
   * (new push, resize, or clear), avoiding per-frame allocation on
   * transition ticks, hover redraws, and other non-data-changing renders.
   */
  private getBufferArray(): Datum[] {
    if (this._bufferDirty || !this._bufferArrayCache) {
      this._bufferArrayCache = this.buffer.toArray()
      this._bufferDirty = false
    }
    return this._bufferArrayCache
  }

  // ── Public accessors ─────────────────────────────────────────────────

  getData(): Datum[] {
    return this.getBufferArray().slice()
  }

  /**
   * Remove data points by ID. Requires pointIdAccessor to be configured.
   * Returns the removed items. Marks the store dirty for scene rebuild.
   */
  remove(id: string | string[]): Datum[] {
    if (!this.getPointId) {
      throw new Error("remove() requires pointIdAccessor to be configured")
    }
    // Snapshot positions before mutation so the transition system can animate exits
    if (this.config.transition && this.scene.length > 0 && getXYTransitionEngine()) {
      this.snapshotPositions()
    }
    const ids = toIdSet(id)
    const getPointId = this.getPointId
    const predicate = (item: Datum) => ids.has(getPointId(item))
    compactTimestampBufferForRemoval(this.buffer, this.timestampBuffer, predicate)

    const removed = this.buffer.remove(predicate)
    if (removed.length === 0) {
      this.updateResults.recordNoop("remove")
      return removed
    }

    // Evict removed values from extent tracking — mirror ingest() logic
    for (const d of removed) {
      this.xExtent.evict(this.getX(d))
      this.evictDatumYExtent(d)
    }

    this.needsFullRebuild = true
    this._bufferDirty = true
    this._ingestVersion++
    // A removal is data activity — refresh the staleness clock so a chart
    // mutated via remove() isn't flagged stale.
    this.activity.touch()
    this.lastIngestTime = this.currentTime()
    this.updateResults.recordData("remove", removed.length)
    return removed
  }

  /**
   * Update data points by ID. Requires pointIdAccessor.
   * The updater receives the current datum and returns the replacement.
   * Returns the previous values. Extents and scene are marked dirty.
   */
  update(id: string | string[], updater: (d: Datum) => Datum): Datum[] {
    if (!this.getPointId) {
      throw new Error("update() requires pointIdAccessor to be configured")
    }
    const ids = toIdSet(id)
    const getPointId = this.getPointId
    const previous = this.buffer.update(
      item => ids.has(getPointId(item)),
      updater
    )
    if (previous.length === 0) {
      this.updateResults.recordNoop("update")
      return previous
    }

    // Edits can insert a previously invalid value at any retained position.
    // Rebuild in buffer order before resuming FIFO extent tracking.
    this.rebuildExtents()

    this.needsFullRebuild = true
    this._bufferDirty = true
    this._ingestVersion++
    // An in-place update is data activity — refresh the staleness clock so a
    // chart streamed via update() isn't flagged stale between updates.
    this.activity.touch()
    this.lastIngestTime = this.currentTime()
    this.updateResults.recordData("update", previous.length)
    return previous
  }

  /** Returns sorted bin boundary values from the last bar scene build. Persists until clear() or the next bar scene build. */
  getBinBoundaries(): number[] {
    return this._binBoundaries
  }

  getExtents(): { x: [number, number]; y: [number, number] } | null {
    // Evicting a min or max only marks the extent dirty. Readers that never
    // call computeScene still need the extent of the points that remain.
    if (this.xExtent.dirty) {
      this.xExtent.recalculate(this.buffer, this.getX)
    }
    if (this.yExtent.dirty) {
      this.rebuildYExtent()
    }
    if (this.xExtent.min === Infinity) return null
    return {
      x: this.xExtent.extent,
      y: this.yExtent.extent
    }
  }

  private positiveAxisSamples(read: (d: Datum) => number) {
    const values: number[] = []
    for (const datum of this.buffer) values.push(read(datum))
    return collectPositiveSamples(values)
  }

  /** Y values the scene actually passes to the scale, when those are not raw rows. */
  private plottedAggregateY(
    buffer: RingBuffer<Datum>,
    bufferArray: Datum[]
  ): number[] | null {
    const config = this.config
    if (config.chartType === "bar" && hasBins(config)) {
      const colorKeys = config.barColors ? Object.keys(config.barColors) : []
      return this._scalePlan?.bins
        ? binsPlottedYValues(this._scalePlan.bins, !!this.getCategory, colorKeys)
        : barPlottedYValues(
            buffer, this.getX, this.getY, baseBinSize(config.binSize) ?? 1,
            this.getCategory, config.binAlign, colorKeys
          )
    }
    if (config.chartType === "stackedarea" && buffer.size > 0) {
      const stacked = resolveStackedAreaYDomain({
        config,
        groups: this.groupData(bufferArray),
        getX: this.getX,
        getY: this.getY,
        bufferSize: buffer.size,
        ingestVersion: this._ingestVersion,
        stackExtentCache: this._stackExtentCache
      })
      this._stackExtentCache = stacked.stackExtentCache
      return stacked.stackExtentCache.plottedY ?? null
    }
    if (config.chartType === "waterfall" && buffer.size > 0) {
      return [this.waterfallBaseline, ...waterfallCumulativeEnds(buffer, this.getX, this.getY, this.waterfallBaseline)]
    }
    return null
  }

  private warnDroppedLogSamples(axis: "x" | "y", droppedNonPositive: boolean): void {
    if (!droppedNonPositive) return
    if (axis === "x") {
      if (this._warnedNonPositiveLogX) return
      this._warnedNonPositiveLogX = true
    } else {
      if (this._warnedNonPositiveLogY) return
      this._warnedNonPositiveLogY = true
    }
    console.warn(
      `Semiotic log ${axis} scale clamped non-positive values to the positive domain edge.`
    )
  }

  clear(): void {
    this.waterfallCarry = 0
    this.buffer.clear()
    this.liveWindow = true
    this.resolveXAccessor()
    this.xExtent.clear()
    this.yExtent.clear()
    this._hasRenderedOnce = false
    this._scalePlan = null
    if (this.timestampBuffer) this.timestampBuffer.clear()
    this.prevPositionMap.clear()
    this.prevPathMap.clear()
    this.exitNodes = []
    this.activeTransition = null
    this.activity.clear()
    this.lastIngestTime = 0
    // Forget the last bounded ingest reference so a subsequent
    // ingest with the same array re-runs the buffer fill (the
    // buffer was just cleared above).
    this._lastBoundedInsertsRef = null

    this.needsFullRebuild = true
    this._bufferDirty = true
    this._bufferArrayCache = null
    this._datumIndexCache = null
    this.lastLayout = null
    this.scales = null
    this.scene = []
    this.customLayoutOverlays = null
    this.lastCustomLayoutResult = null
    this.lastCustomLayoutFailure = null
    this._customRestyle = undefined
    this.hasCustomRestyle = false
    this._baseStyles = new WeakMap()
    this.spatialIndex.clear()
    this._colorMapCache = null
    this._groupDataCache = null
    this._groupColorMap = new Map()
    this._groupColorCounter = 0
    this._barCategoryCache = null
    this._binBoundaries = []
    this._stackExtentCache = null
    this.version++
    this.updateResults.recordData("clear")
  }

  get size(): number {
    return this.buffer.size
  }

  getBuffer(): RingBuffer<Datum> {
    return this.buffer
  }

  getXAccessor(): (d: Datum) => number {
    return this.getX
  }

  getYAccessor(): (d: Datum) => number {
    return this.getY
  }

  getCategoryAccessor(): ((d: Datum) => string) | undefined {
    return this.getCategory
  }

  private applyCustomRestyle(nodes: SceneNode[], selection: CustomLayoutSelection | null): void {
    const fn = this._customRestyle
    if (!fn) return
    for (const node of nodes) {
      const base = this._baseStyles.get(node) ?? node.style ?? ({} as Style)
      const patch = fn(node, selection)
      node.style = patch ? { ...base, ...patch } : base
    }
  }

  /**
   * Re-apply the custom layout's `restyle` to the existing scene for
   * `selection`, off each node's base style — no relayout, no quadtree rebuild
   * (positions are unchanged). No-op when the layout supplied no `restyle`.
   * Flags a style-only repaint so the render loop redraws the mutated styles.
   */
  restyleScene(selection: CustomLayoutSelection | null): void {
    if (!this._customRestyle) {
      this.updateResults.recordRestyle(false)
      return
    }
    this.applyCustomRestyle(this.scene, selection)
    this.markStylePaintPending()
    this.updateResults.recordRestyle(true)
  }

  private resizeWindow(grow = false): void {
    const evicted = resizeStreamingBuffer(this.buffer, this.timestampBuffer, this.config, grow)
    if (evicted.length === 0) return
    for (const d of evicted) this.carryWaterfall(d)
    this.rebuildExtents()
    this._bufferDirty = true
    this._ingestVersion++
    this.needsFullRebuild = true
  }

  updateConfig(config: Partial<PipelineConfig>): void {
    const prev = { ...this.config }
    const changedConfigKeys = Object.keys(config).filter(
      key => (config as Record<string, unknown>)[key] !== (prev as Record<string, unknown>)[key],
    )

    validateStreamingWindow({ ...prev, ...config })

    // Invalidate color map caches when any color-relevant config changes.
    // resolveColorMap short-circuits on _ingestVersion, so we must explicitly
    // null the cache for changes that don't bump that counter (theme palette
    // swaps, accessor swaps, scheme overrides). Use `in config` rather than
    // `!== undefined` so a caller explicitly clearing a field (e.g. theme
    // switch sets themeCategorical to undefined) still invalidates.
    if (
      "colorScheme" in config
      || "themeCategorical" in config
      || "colorAccessor" in config
    ) {
      this._colorMapCache = null
      this._groupColorMap = new Map()
      this._groupColorCounter = 0
    }
    if ("barColors" in config || "colorScheme" in config) {
      this._barCategoryCache = null
    }
    // Invalidate stacked area extent cache on any config change that affects
    // the stacked y-domain. `_stackExtentCache` is keyed by buffer size +
    // _ingestVersion, so config-only changes (accessor swaps, mode changes)
    // must be explicitly invalidated since they don't bump those counters.
    if ("normalize" in config || "extentPadding" in config
      || "xAccessor" in config || "yAccessor" in config
      || "timeAccessor" in config || "valueAccessor" in config
      || "boundsAccessor" in config || "band" in config || "y0Accessor" in config
      || "openAccessor" in config || "highAccessor" in config
      || "lowAccessor" in config || "closeAccessor" in config
      || "groupAccessor" in config || "categoryAccessor" in config
      || "chartType" in config || "runtimeMode" in config) {
      this._stackExtentCache = null
    }

    // Track whether any accessor actually changed (not just new function identity)
    let accessorChanged = false
    let extentAccessorChanged = false

    Object.assign(this.config, config)
    if (this._hasRenderedOnce && introReplayKey(config.introAnimation) !== introReplayKey(prev.introAnimation)) {
      this.replayIntro()
    }
    if (this.liveWindow && changedConfigKeys.some(key =>
      key === "windowSize" || key === "windowMode" || key === "maxCapacity")) this.resizeWindow()

    // `pulse` owns a constructor-created parallel timestamp resource. React
    // can add, remove, or replace it after mount, so synchronize that resource
    // immediately rather than leaving the new configuration inert until a
    // remount. Existing pulse timestamps deliberately survive color/duration
    // tweaks; only activation (or a detected mismatch) reseeds them.
    if ("pulse" in config) {
      this.syncPulseTimestampBuffer()
    }

    // Re-resolve accessors only when their effective specs changed. Function
    // accessors compare by identity; identical source can close over different
    // values. Read the merged config below rather than the partial patch so a
    // y-only update never accidentally treats x as cleared to its fallback.
    // Re-resolve getX/getY when accessor props change, OR when chartType/runtimeMode
    // changes (which changes which fallback defaults apply: x/y vs time/value).
    const modeChanged = ("chartType" in config && config.chartType !== prev.chartType)
      || ("runtimeMode" in config && config.runtimeMode !== prev.runtimeMode)
    // Use `in config` rather than `!== undefined` so a caller explicitly
    // clearing an accessor (`{xAccessor: undefined}` — valid React pattern
    // when a prop is conditionally rendered) still enters the block. The
    // inner `accessorsEquivalent` check handles the defined→undefined case.
    if (modeChanged
      || "xAccessor" in config || "yAccessor" in config
      || "timeAccessor" in config || "valueAccessor" in config) {
      const isStreamingType = ["bar", "swarm", "waterfall"].includes(this.config.chartType)
      const useStreamingDefaults = isStreamingType || this.config.runtimeMode === "streaming"
      const nextXAccessor = useStreamingDefaults
        ? this.config.timeAccessor || this.config.xAccessor
        : this.config.xAccessor
      const prevXAccessor = useStreamingDefaults
        ? prev.timeAccessor || prev.xAccessor
        : prev.xAccessor
      const nextYAccessor = useStreamingDefaults
        ? this.config.valueAccessor || this.config.yAccessor
        : this.config.yAccessor
      const prevYAccessor = useStreamingDefaults
        ? prev.valueAccessor || prev.yAccessor
        : prev.yAccessor
      const xChanged = modeChanged || !accessorsEquivalent(nextXAccessor, prevXAccessor)
      const yChanged = modeChanged || !accessorsEquivalent(nextYAccessor, prevYAccessor)
      if (xChanged || yChanged) {
        if (xChanged) {
          this._warnedNonNumericX = false
          this.resolveXAccessor()
        }
        if (useStreamingDefaults) {
          this.getY = resolveAccessor(this.config.valueAccessor || this.config.yAccessor, "value")
        } else {
          this.getY = resolveAccessor(this.config.yAccessor, "y")
        }
        // The bounds ribbon (when present) captures `getY` in its closure
        // because `y ± offset` reads through this.getY. A yAccessor swap
        // would otherwise leave the ribbon referencing the previous accessor.
        if (yChanged && this.resolvedRibbons.some(r => r.kind === "bounds")) {
          this.resolvedRibbons = resolveRibbons(this.config)
        }
        accessorChanged = true
        extentAccessorChanged = true
      }
    }
    if ("groupAccessor" in config && !accessorsEquivalent(config.groupAccessor, prev.groupAccessor)) {
      this.getGroup = this.config.groupAccessor != null ? resolveStringAccessor(this.config.groupAccessor) : undefined
      accessorChanged = true
    }
    if ("categoryAccessor" in config && !accessorsEquivalent(config.categoryAccessor, prev.categoryAccessor)) {
      this.getCategory = this.config.categoryAccessor != null ? resolveStringAccessor(this.config.categoryAccessor) : undefined
      accessorChanged = true
    }
    if ("sizeAccessor" in config && !accessorsEquivalent(config.sizeAccessor, prev.sizeAccessor)) {
      this.getSize = this.config.sizeAccessor
        ? resolveAccessor(this.config.sizeAccessor, "size")
        : undefined
      accessorChanged = true
    }
    if ("symbolAccessor" in config && !accessorsEquivalent(config.symbolAccessor, prev.symbolAccessor)) {
      this.getSymbol = this.config.symbolAccessor != null ? resolveStringAccessor(this.config.symbolAccessor) : undefined
      accessorChanged = true
    }
    if ("colorAccessor" in config && !accessorsEquivalent(config.colorAccessor, prev.colorAccessor)) {
      this.getColor = this.config.colorAccessor != null ? resolveStringAccessor(this.config.colorAccessor) : undefined
      accessorChanged = true
    }
    if ("y0Accessor" in config && !accessorsEquivalent(config.y0Accessor, prev.y0Accessor)) {
      this.getY0 = this.config.y0Accessor
        ? resolveAccessor(this.config.y0Accessor, "y0")
        : undefined
      accessorChanged = true
      extentAccessorChanged = true
    }
    if (
      ("boundsAccessor" in config && !accessorsEquivalent(config.boundsAccessor, prev.boundsAccessor)) ||
      ("band" in config && config.band !== prev.band) ||
      ("boundsStyle" in config && config.boundsStyle !== prev.boundsStyle)
    ) {
      this.resolvedRibbons = resolveRibbons(this.config)
      accessorChanged = true
      extentAccessorChanged = true
    }
    if ("pointIdAccessor" in config && !accessorsEquivalent(config.pointIdAccessor, prev.pointIdAccessor)) {
      this.getPointId = this.config.pointIdAccessor != null ? resolveStringAccessor(this.config.pointIdAccessor) : undefined
      accessorChanged = true
    }
    // Recompute candlestick OHLC accessors + range mode when they change
    if (this.config.chartType === "candlestick" && (
      modeChanged ||
      ("openAccessor" in config && !accessorsEquivalent(config.openAccessor, prev.openAccessor)) ||
      ("closeAccessor" in config && !accessorsEquivalent(config.closeAccessor, prev.closeAccessor)) ||
      ("highAccessor" in config && !accessorsEquivalent(config.highAccessor, prev.highAccessor)) ||
      ("lowAccessor" in config && !accessorsEquivalent(config.lowAccessor, prev.lowAccessor))
    )) {
      const hasOpen = this.config.openAccessor != null
      const hasClose = this.config.closeAccessor != null
      this.getOpen = hasOpen ? resolveAccessor(this.config.openAccessor, "open") : undefined
      this.getHigh = resolveAccessor(this.config.highAccessor, "high")
      this.getLow = resolveAccessor(this.config.lowAccessor, "low")
      this.getClose = hasClose ? resolveAccessor(this.config.closeAccessor, "close") : undefined
      this.config.candlestickRangeMode = !hasOpen && !hasClose
      accessorChanged = true
      extentAccessorChanged = true
    }

    // Escape hatch: an explicit `accessorRevision` bump forces re-derivation
    // even when every accessor reference is unchanged. This covers a stable
    // function accessor whose captured semantics changed without its identity
    // changing. Resolved accessors already call the live function, so we only
    // need to recompute derived extents and rebuild the scene.
    if ("accessorRevision" in config && config.accessorRevision !== prev.accessorRevision) {
      this.resolveXAccessor()
      accessorChanged = true
      extentAccessorChanged = true
    }

    // Only mark full rebuild needed if non-accessor config actually changed or accessors changed.
    // Compare values (not just key presence) because updateConfig receives the full config object
    // on every React render, so all keys are always present.
    if (!accessorChanged) {
      const nonAccessorKeys = Object.keys(config).filter(k => !k.endsWith("Accessor") && k !== "timeAccessor" && k !== "valueAccessor")
      for (const k of nonAccessorKeys) {
        if ((config as Record<string, unknown>)[k] !== (prev as Record<string, unknown>)[k]) {
          accessorChanged = true
          break
        }
      }
    }
    if (accessorChanged) {
      if (extentAccessorChanged) this.rebuildExtents()
      this.needsFullRebuild = true
    }
    // A selection-aware area style changes the aggregate datum, not only its paint.
    this.updateResults.recordConfig(changedConfigKeys,
      (this.config.chartType === "bar" || this.config.chartType === "heatmap") && !this.config.trackHoverRows &&
      requestsSelectionProvenance(prev.areaStyle) !== requestsSelectionProvenance(this.config.areaStyle)
    )
  }

  /** Additive explicit-result form of {@link updateConfig}. */
  updateConfigWithResult(config: Partial<PipelineConfig>): UpdateResult {
    this.updateConfig(config)
    return this.updateResults.last
  }
}
