/**
 * Scale planning for bar charts: a zoned x-axis, a bin size per zone (fixed
 * or picked from a ladder), explicit bin boundaries, and mean aggregation.
 *
 * The store asks the chart's plugin for a plan before it resolves the value
 * extent, because the extent depends on the bins. A chart that uses none of
 * these features gets no plan and keeps the fixed-grid path.
 */
import { equalConfig } from "../shallowEqual"
import type { ScaleLinear } from "d3-scale"
import { computeEasing } from "../pipelineTransitionUtils"
import { makePipelineScale } from "../pipelineDomainResolution"
import type { BinSizeSpec, ResolvedXBin, ResolvedXZone, XZone } from "../xZoneTypes"
import { boundarySpans, pickBinSize, planBins, type BinSpan, type PlannedBin } from "../xySceneBuilders/barBins"
import { resolveBinBoundaries } from "../binBoundaries"
import { createZonedScale } from "../xZones/zonedScale"
import { placeZones, visibleZoneSpans, zoneShares, zoneSignature } from "../xZones/zoneLayout"
import type { XYScalePlan, XYScalePlanInput } from "./registry"

const DEFAULT_MIN_BAR_WIDTH = 20
/** Zone widths ease over this long when the chart sets no transition duration. */
const DEFAULT_EASE_MS = 300

interface BinCache {
  inputs: Omit<Parameters<typeof planBins>[0], "data"> & {
    ingestVersion?: number
    accessorRevision?: number
  }
  bins: Map<number, PlannedBin>
  domain: [number, number]
  xBins: ResolvedXBin[]
}

interface PlanState {
  binCache?: BinCache
  /** What the target shares depend on besides the extent; see `zoneSignature`. */
  signature: string
  /** Shares on screen, by position in the `xZones` prop (0 for a zone out of view). */
  shares: number[]
  /** An ease in progress from one layout to the next. */
  tween: { from: number[]; start: number; duration: number } | null
  /** The bin size in use, by zone position (`0` when the axis is not zoned). */
  sizes: Array<number | undefined>
}

let warnedLogZones = false

function resolveSize(
  spec: BinSizeSpec | undefined,
  span: number,
  pixels: number,
  minWidth: number,
  current: number | undefined
): number | undefined {
  if (typeof spec === "number") return spec > 0 ? spec : undefined
  if (!spec || spec.length === 0) return undefined
  return pickBinSize(spec, span, pixels, minWidth, current)
}

export function planBarScales(input: XYScalePlanInput): XYScalePlan | null {
  const { config, xDomain, xRange } = input
  const declared: readonly XZone[] = config.xZones ?? []
  const mean = config.binAggregation === "mean"
  const ladder = Array.isArray(config.binSize)
  const boundaries = resolveBinBoundaries(config.binBoundaries)
  if (declared.length === 0 && !mean && !ladder && !boundaries) return null

  const previous = (input.state as PlanState | null) ?? null
  const minWidth = config.minBarWidth && config.minBarWidth > 0 ? config.minBarWidth : DEFAULT_MIN_BAR_WIDTH
  const plotPixels = Math.abs(xRange[1] - xRange[0])

  let spans = declared.length > 0 ? visibleZoneSpans(declared, xDomain) : []
  if (spans.length > 0 && input.xScaleType === "log") {
    if (process.env.NODE_ENV !== "production" && !warnedLogZones) {
      warnedLogZones = true
      console.warn("[Semiotic] xZones are ignored on a log x-axis.")
    }
    spans = []
  }

  const state: PlanState = {
    signature: "",
    shares: declared.map(() => 0),
    tween: null,
    sizes: previous?.sizes.slice() ?? []
  }
  let zones: ResolvedXZone[] = []
  let xScale: ScaleLinear<number, number> | undefined
  let animating = false
  // Explicit boundaries replace every grid, the zones' own sizes included.
  const binSpans: BinSpan[] = boundaries ? boundarySpans(boundaries) : []

  if (spans.length > 0) {
    const target = declared.map(() => 0)
    zoneShares(spans).forEach((share, i) => { target[spans[i].index] = share })
    state.signature = zoneSignature(spans)
    state.shares = target

    // Ease when the layout itself changes (focus, weights, a zone coming into
    // view); follow at once when only the extent drifts.
    const duration = config.transition ? config.transition.duration ?? DEFAULT_EASE_MS : 0
    let tween = previous?.tween ?? null
    if (previous && duration > 0 && previous.signature !== state.signature) {
      tween = { from: previous.shares, start: input.startTime, duration }
    }
    if (tween) {
      const raw = Math.min(1, Math.max(0, (input.now - tween.start) / tween.duration))
      if (raw < 1) {
        const eased = computeEasing(raw, config.transition?.easing)
        state.shares = target.map((share, i) => (tween!.from[i] ?? 0) + (share - (tween!.from[i] ?? 0)) * eased)
        state.tween = tween
        animating = true
      }
    }

    const placed = placeZones(spans, spans.map((span) => state.shares[span.index]), xRange)
    zones = placed.zones
    if (boundaries) {
      // A bin keeps the zone of its start even when only its end is in view.
      // Walk both ordered sets once across the full extent of the explicit bins.
      let bin = 0
      for (const { index, zone, to } of visibleZoneSpans(declared, [boundaries[0], boundaries[boundaries.length - 1]])) {
        while (bin < binSpans.length && binSpans[bin].from < to) {
          binSpans[bin].zone = zone.label ?? index
          bin++
        }
      }
    } else {
      zones.forEach((zone, i) => {
        const span = spans[i]
        const size = resolveSize(
          span.zone.binSize ?? config.binSize,
          span.to - span.from,
          zone.width,
          minWidth,
          previous?.sizes[span.index]
        )
        state.sizes[span.index] = size
        zone.binSize = size
        if (size) binSpans.push({ from: span.from, to: span.to, size, zone: span.zone.label ?? span.index })
      })
    }
    const inner = makePipelineScale(
      input.xScaleType === "log" ? undefined : input.xScaleType,
      xDomain,
      xRange
    ).domain(placed.stops).range(placed.pixels)
    xScale = createZonedScale(inner, zones, {
      separators: spans.map((span) => span.zone.separator),
      labels: spans.map((span) => span.zone.showLabel !== false)
    })
  } else if (!boundaries) {
    const size = resolveSize(config.binSize, xDomain[1] - xDomain[0], plotPixels, minWidth, previous?.sizes[0])
    state.sizes[0] = size
    // Rows outside the extent still bin, as they do on the fixed grid; the
    // scene clips them.
    if (size) binSpans.push({ from: -Infinity, to: Infinity, size })
  }

  // Pixel widths may change every frame while every row belongs to the same bin.
  const inputs: BinCache["inputs"] = {
    ingestVersion: input.ingestVersion,
    accessorRevision: config.accessorRevision,
    getTime: input.getX,
    getValue: input.getY,
    getCategory: input.getCategory,
    spans: binSpans,
    aggregation: mean ? "mean" : "sum",
    trackRows: input.trackRows,
    binAlign: config.binAlign
  }
  const prior = previous?.binCache
  const bins = prior && inputs.ingestVersion !== undefined && equalConfig(prior.inputs, inputs, Infinity)
    ? prior.bins
    : planBins({ ...inputs, data: input.data })
  state.binCache = prior?.bins === bins && equalConfig(prior.domain, xDomain)
    ? prior
    : { inputs, bins, domain: [...xDomain], xBins: binsInView(bins, xDomain) }
  return { xScale, xZones: zones.length > 0 ? zones : undefined, bins, xBins: state.binCache.xBins, state, animating }
}

/** The bins overlapping the visible domain, left to right. */
function binsInView(bins: ReadonlyMap<number, PlannedBin>, domain: readonly [number, number]): ResolvedXBin[] {
  const lo = Math.min(domain[0], domain[1])
  const hi = Math.max(domain[0], domain[1])
  const out: ResolvedXBin[] = []
  for (const bin of bins.values()) {
    if (bin.end <= lo || bin.start >= hi) continue
    out.push({
      start: bin.start,
      end: bin.end,
      value: bin.total,
      count: bin.count,
      ...(bin.zone !== undefined && { zone: bin.zone }),
      ...(bin.categories.size > 0 && { categories: Object.fromEntries(bin.categories) })
    })
  }
  return out.sort((a, b) => a.start - b.start)
}
