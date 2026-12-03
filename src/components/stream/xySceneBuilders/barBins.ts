/**
 * Bins for a bar chart whose bin size varies along the axis.
 *
 * `computeBins` covers the common case: one size on one grid. This plans the
 * rest: a size per zone, a size chosen from a ladder by pixel width, bins
 * between explicit boundaries, and bins whose value is the mean of their rows.
 */
import type { Datum } from "../../charts/shared/datumTypes"
import { histogramBinStart, type Bin, type BinAlign } from "../../realtime/BinAccumulator"

/** A stretch of the axis binned at one size. */
export interface BinSpan {
  from: number
  to: number
  size: number
  /** Reported on each bin's datum as `zone`. */
  zone?: string | number
  /** The span is one bin, from `from` to `to`, rather than a grid of `size` (`binBoundaries`). */
  whole?: boolean
}

/** One whole-span bin between each pair of consecutive boundaries (ascending, each once). */
export function boundarySpans(boundaries: readonly number[]): BinSpan[] {
  const spans: BinSpan[] = []
  for (let i = 1; i < boundaries.length; i++) {
    const from = boundaries[i - 1]
    const to = boundaries[i]
    spans.push({ from, to, size: to - from, whole: true })
  }
  return spans
}

/**
 * The span holding `t`, by binary search over spans in axis order. Spans are
 * half-open, except that the axis end belongs to the last one.
 */
function spanAt(spans: readonly BinSpan[], t: number): BinSpan | undefined {
  let lo = 0
  let hi = spans.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    const span = spans[mid]
    if (t < span.from) hi = mid - 1
    else if (t >= span.to) lo = mid + 1
    else return span
  }
  const last = spans[spans.length - 1]
  return t === last.to ? last : undefined
}

export interface PlannedBin extends Bin {
  /** The zone the bin belongs to, when the axis is zoned. */
  zone?: string | number
  /** Rows aggregated into the bin. */
  count: number
  /**
   * The bin's start on its own grid, before clipping to its span. A span edge
   * that slides (a boundary at "now") clips the bin differently each frame;
   * this stays put, so the bar keeps its identity. A bin that took in a
   * cut-off neighbour keeps its own grid start.
   */
  gridStart: number
  /** The bin size in use. */
  size: number
}

/** Keep a bar between these multiples of the wanted width before changing size. */
const KEEP_MIN = 0.78
const KEEP_MAX = 2.3

/**
 * Choose a bin size from a ladder: the smallest whose bins are at least
 * `minWidth` px wide. The size in use is kept while its bins stay within a
 * band around that width, so a slow zoom does not flip sizes back and forth.
 */
export function pickBinSize(
  ladder: readonly number[],
  span: number,
  pixels: number,
  minWidth: number,
  current?: number
): number {
  const sizes = ladder.filter((size) => Number.isFinite(size) && size > 0).sort((a, b) => a - b)
  if (sizes.length === 0) return span || 1
  const width = (size: number) => (span > 0 ? (size * pixels) / span : 0)
  if (
    current !== undefined &&
    sizes.includes(current) &&
    width(current) >= minWidth * KEEP_MIN &&
    width(current) <= minWidth * KEEP_MAX
  ) {
    return current
  }
  return sizes.find((size) => width(size) >= minWidth) ?? sizes[sizes.length - 1]
}

/** Where a span's grid is cut, and which cut-off ends join their neighbour. */
interface SpanGrid {
  /** Grid start of the span's first and last bins. */
  first: number
  last: number
  /** The first (last) bin is under half a bin wide and joins the next (previous). */
  mergeFirst: boolean
  mergeLast: boolean
}

/**
 * A span rarely starts or ends on the grid, so its end bins are cut short.
 * One cut to under half a bin joins the bin beside it: a sliver of a bar says
 * little, and the joined bin still covers exactly the rows it shows.
 */
function spanGrid(span: BinSpan, binAlign: BinAlign): SpanGrid | null {
  if (span.whole || !Number.isFinite(span.from) || !Number.isFinite(span.to)) return null
  const first = histogramBinStart(span.from, span.size, binAlign)
  let last = histogramBinStart(span.to, span.size, binAlign)
  if (last >= span.to) last -= span.size
  if (last <= first) return null
  const mergeFirst = first + span.size - span.from < span.size / 2
  const mergeLast = span.to - last < span.size / 2 &&
    // Two bins, both cut short, are already one once the first has joined.
    !(mergeFirst && last === first + span.size)
  return mergeFirst || mergeLast ? { first, last, mergeFirst, mergeLast } : null
}

/**
 * Bin rows into the given spans. A bin never crosses a span edge: it is
 * clipped there, and rows outside every span are left out. Spans must be in
 * axis order and not overlap.
 */
export function planBins(options: {
  data: Iterable<Datum>
  getTime: (d: Datum) => number
  getValue: (d: Datum) => number
  getCategory?: (d: Datum) => string
  spans: readonly BinSpan[]
  aggregation: "sum" | "mean"
  trackRows: boolean
  binAlign?: BinAlign
}): Map<number, PlannedBin> {
  const { data, getTime, getValue, getCategory, spans, aggregation, trackRows, binAlign = "start" } = options
  const bins = new Map<number, PlannedBin>()
  const categoryCounts = aggregation === "mean" && getCategory
    ? new Map<PlannedBin, Map<string, number>>()
    : null
  if (spans.length === 0) return bins
  const last = spans[spans.length - 1]
  const grids = new Map(spans.map((candidate) => [candidate, spanGrid(candidate, binAlign)]))

  for (const d of data) {
    const t = getTime(d)
    const v = getValue(d)
    if (t == null || v == null || Number.isNaN(t) || Number.isNaN(v)) continue
    const span = spanAt(spans, t)
    if (!span) continue

    const grid = grids.get(span)
    let gridStart = span.whole ? span.from : histogramBinStart(t, span.size, binAlign)
    // A sample on the final grid edge closes the preceding bin.
    if (t === last.to && gridStart === t) gridStart -= span.size
    if (grid?.mergeFirst && gridStart === grid.first) gridStart += span.size
    else if (grid?.mergeLast && gridStart === grid.last) gridStart -= span.size
    const start = grid?.mergeFirst && gridStart === grid.first + span.size
      ? span.from
      : Math.max(gridStart, span.from)
    let bin = bins.get(start)
    if (!bin) {
      bin = {
        start,
        end: span.whole || (grid?.mergeLast && gridStart === grid.last - span.size)
          ? span.to
          : Math.min(gridStart + span.size, span.to),
        total: 0,
        count: 0,
        gridStart,
        size: span.size,
        categories: new Map(),
        ...(span.zone !== undefined && { zone: span.zone }),
        ...(trackRows ? { rows: [], categoryRows: new Map() } : {})
      }
      bins.set(start, bin)
    }
    bin.total += v
    bin.count += 1
    bin.rows?.push(d)

    if (getCategory) {
      const category = getCategory(d)
      bin.categories.set(category, (bin.categories.get(category) || 0) + v)
      if (categoryCounts) {
        let counts = categoryCounts.get(bin)
        if (!counts) categoryCounts.set(bin, (counts = new Map()))
        counts.set(category, (counts.get(category) || 0) + 1)
      }
      if (bin.categoryRows) {
        let rows = bin.categoryRows.get(category)
        if (!rows) bin.categoryRows.set(category, (rows = []))
        rows.push(d)
      }
    }
  }

  if (aggregation === "mean") {
    for (const bin of bins.values()) {
      const counts = categoryCounts?.get(bin)
      if (counts && bin.categories.size > 0) {
        // Each stacked segment is its category's mean; the stack is their sum.
        let total = 0
        for (const [category, sum] of bin.categories) {
          const mean = sum / (counts.get(category) || 1)
          bin.categories.set(category, mean)
          total += mean
        }
        bin.total = total
      } else if (bin.count > 0) {
        bin.total /= bin.count
      }
    }
  }
  return bins
}
