/**
 * Shape-agnostic fill regions.
 *
 * A region answers one question for the cell layout: across a horizontal band
 * `[y0, y1]`, which x-intervals lie fully inside the shape? Answering it for
 * rects, circles, and polygons (with holes) is enough to lay whole cells into
 * any mark — every scene node reduces to one of the three.
 *
 * Pure geometry: no canvas, no React, so canvas and static SVG agree exactly.
 */
import { normalizeSvgPath } from "../svgPathTransform"

export interface RegionBounds {
  x: number
  y: number
  width: number
  height: number
}

/** How a region prefers its lattice placed when the pattern says `"auto"`. */
export interface RegionHints {
  /** Hard clip applied on top of the shape (area `clipRect`, intro reveals). */
  clip?: RegionBounds
  /** `"plot"` for marks that should share one lattice (areas, geo features). */
  lattice?: "mark" | "plot"
  /** A point that should sit on a lattice line, e.g. the center of a pie. */
  anchor?: [number, number]
  /** Bounds to center the lattice on instead of the current ones (transition targets). */
  anchorBounds?: RegionBounds
}

export interface RectRegion extends RegionHints {
  kind: "rect"
  x: number
  y: number
  width: number
  height: number
}

export interface CircleRegion extends RegionHints {
  kind: "circle"
  cx: number
  cy: number
  r: number
}

export interface PolygonRegion extends RegionHints {
  kind: "polygon"
  /** Closed rings as flat `[x0, y0, x1, y1, …]`. Holes are additional rings. */
  rings: number[][]
  /** @default "nonzero" */
  rule?: "nonzero" | "evenodd"
}

export type FillRegion = RectRegion | CircleRegion | PolygonRegion

/** Sorted, disjoint x-intervals as flat `[a0, b0, a1, b1, …]`. */
export type Spans = number[]

interface Edge {
  x0: number
  y0: number
  x1: number
  y1: number
  /** +1 when the edge runs toward larger y, −1 otherwise. */
  dir: number
}

interface PolygonIndex {
  /** Non-horizontal edges with `y0 < y1`, sorted by `y0`. */
  edges: Edge[]
  /** Sorted unique vertex y values. */
  ys: number[]
  bounds: RegionBounds
}

let polygonIndexes: WeakMap<PolygonRegion, PolygonIndex> | null = null

function indexPolygon(region: PolygonRegion): PolygonIndex {
  if (!polygonIndexes) polygonIndexes = new WeakMap()
  const cached = polygonIndexes.get(region)
  if (cached) return cached
  const edges: Edge[] = []
  const ySet = new Set<number>()
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const ring of region.rings) {
    const n = ring.length >> 1
    if (n < 3) continue
    for (let i = 0; i < n; i++) {
      const ax = ring[i * 2]
      const ay = ring[i * 2 + 1]
      const j = (i + 1) % n
      const bx = ring[j * 2]
      const by = ring[j * 2 + 1]
      if (!Number.isFinite(ax) || !Number.isFinite(ay)) continue
      if (ax < minX) minX = ax
      if (ax > maxX) maxX = ax
      if (ay < minY) minY = ay
      if (ay > maxY) maxY = ay
      ySet.add(ay)
      if (!Number.isFinite(bx) || !Number.isFinite(by) || ay === by) continue
      if (ay < by) edges.push({ x0: ax, y0: ay, x1: bx, y1: by, dir: 1 })
      else edges.push({ x0: bx, y0: by, x1: ax, y1: ay, dir: -1 })
    }
  }
  edges.sort((a, b) => a.y0 - b.y0)
  const index: PolygonIndex = {
    edges,
    ys: Array.from(ySet).sort((a, b) => a - b),
    bounds:
      minX <= maxX
        ? { x: minX, y: minY, width: maxX - minX, height: maxY - minY }
        : { x: 0, y: 0, width: 0, height: 0 }
  }
  polygonIndexes.set(region, index)
  return index
}

function intersectBounds(a: RegionBounds, b: RegionBounds | undefined): RegionBounds {
  if (!b) return a
  const x0 = Math.max(a.x, b.x)
  const y0 = Math.max(a.y, b.y)
  const x1 = Math.min(a.x + a.width, b.x + b.width)
  const y1 = Math.min(a.y + a.height, b.y + b.height)
  return { x: x0, y: y0, width: Math.max(0, x1 - x0), height: Math.max(0, y1 - y0) }
}

/** The shape's bounding box, before any clip. */
export function shapeBounds(region: FillRegion): RegionBounds {
  if (region.kind === "rect") {
    return { x: region.x, y: region.y, width: region.width, height: region.height }
  }
  if (region.kind === "circle") {
    return {
      x: region.cx - region.r,
      y: region.cy - region.r,
      width: region.r * 2,
      height: region.r * 2
    }
  }
  return indexPolygon(region).bounds
}

/** The region's bounding box, after its clip. */
export function regionBounds(region: FillRegion): RegionBounds {
  return intersectBounds(shapeBounds(region), region.clip)
}

/** Index of the first value in sorted `values` that is greater than `target`. */
function upperBound(values: number[], target: number): number {
  let lo = 0
  let hi = values.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (values[mid] <= target) lo = mid + 1
    else hi = mid
  }
  return lo
}

function intersectSpans(a: Spans, b: Spans): Spans {
  const out: Spans = []
  let i = 0
  let j = 0
  while (i < a.length && j < b.length) {
    const lo = Math.max(a[i], b[j])
    const hi = Math.min(a[i + 1], b[j + 1])
    if (hi > lo) out.push(lo, hi)
    if (a[i + 1] < b[j + 1]) i += 2
    else j += 2
  }
  return out
}

const EPSILON = 1e-9

interface Crossing {
  xa: number
  xb: number
  xm: number
  dir: number
}

/**
 * Intervals inside the polygon across the slab `[ya, yb]`, which holds no
 * vertex strictly inside it. Edges cannot start, end, or cross within such a
 * slab, so each inside-interval is a trapezoid and its common x-range is the
 * overlap of its two ends.
 */
function slabSpans(
  candidates: Edge[],
  ya: number,
  yb: number,
  evenOdd: boolean,
  scratch: Crossing[]
): Spans {
  const ym = (ya + yb) / 2
  let count = 0
  for (const edge of candidates) {
    if (!(edge.y0 <= ym && edge.y1 > ym)) continue
    const slope = (edge.x1 - edge.x0) / (edge.y1 - edge.y0)
    const crossing = scratch[count] ?? (scratch[count] = { xa: 0, xb: 0, xm: 0, dir: 0 })
    crossing.xa = edge.x0 + (Math.max(ya, edge.y0) - edge.y0) * slope
    crossing.xb = edge.x0 + (Math.min(yb, edge.y1) - edge.y0) * slope
    crossing.xm = edge.x0 + (ym - edge.y0) * slope
    crossing.dir = edge.dir
    count++
  }
  if (count < 2) return []
  const active = scratch.slice(0, count).sort((p, q) => p.xm - q.xm)
  const out: Spans = []
  let winding = 0
  for (let i = 0; i < active.length - 1; i++) {
    winding += evenOdd ? 1 : active[i].dir
    const inside = evenOdd ? (winding & 1) === 1 : winding !== 0
    if (!inside) continue
    const lo = Math.max(active[i].xa, active[i].xb)
    const hi = Math.min(active[i + 1].xa, active[i + 1].xb)
    if (hi > lo) {
      // Adjacent inside-intervals that touch are one interval.
      if (out.length && lo <= out[out.length - 1] + EPSILON) out[out.length - 1] = hi
      else out.push(lo, hi)
    }
  }
  return out
}

function polygonSpans(region: PolygonRegion, y0: number, y1: number): Spans {
  const { edges, ys } = indexPolygon(region)
  const evenOdd = region.rule === "evenodd"
  const candidates: Edge[] = []
  for (const edge of edges) {
    if (edge.y0 > y1) break
    if (edge.y1 >= y0) candidates.push(edge)
  }
  if (candidates.length < 2) return []
  const scratch: Crossing[] = []
  if (y1 - y0 <= EPSILON) {
    // A single scanline (the `"center"` fit): nudge off any vertex it lands on.
    return slabSpans(candidates, y0 - EPSILON, y0 + EPSILON, evenOdd, scratch)
  }
  let result: Spans | null = null
  let lower = y0
  for (let i = upperBound(ys, y0); i <= ys.length; i++) {
    const upper = i < ys.length && ys[i] < y1 ? ys[i] : y1
    if (upper - lower > EPSILON) {
      const spans = slabSpans(candidates, lower, upper, evenOdd, scratch)
      result = result ? intersectSpans(result, spans) : spans
      if (result.length === 0) return result
    }
    if (upper >= y1) break
    lower = upper
  }
  return result ?? []
}

/**
 * The x-intervals that lie inside the region for every y in `[y0, y1]`. A
 * rectangle `[a, b] × [y0, y1]` is inside the region exactly when `[a, b]`
 * fits in one returned interval.
 */
export function regionSpans(region: FillRegion, y0: number, y1: number): Spans {
  const clip = region.clip
  if (clip && (y0 < clip.y - EPSILON || y1 > clip.y + clip.height + EPSILON)) return []
  let spans: Spans
  if (region.kind === "rect") {
    spans =
      y0 >= region.y - EPSILON && y1 <= region.y + region.height + EPSILON
        ? [region.x, region.x + region.width]
        : []
  } else if (region.kind === "circle") {
    const reach = Math.max(Math.abs(y0 - region.cy), Math.abs(y1 - region.cy))
    if (reach >= region.r) spans = []
    else {
      const half = Math.sqrt(region.r * region.r - reach * reach)
      spans = [region.cx - half, region.cx + half]
    }
  } else {
    spans = polygonSpans(region, y0, y1)
  }
  if (!clip || spans.length === 0) return spans
  return intersectSpans(spans, [clip.x, clip.x + clip.width])
}

/** Is the point inside the region (and its clip)? */
export function regionContains(region: FillRegion, x: number, y: number): boolean {
  const spans = regionSpans(region, y, y)
  for (let i = 0; i < spans.length; i += 2) {
    if (x >= spans[i] && x <= spans[i + 1]) return true
  }
  return false
}

/** A cheap content signature, for caching a layout against a node's geometry. */
export function regionSignature(region: FillRegion): string {
  const clip = region.clip
  const tail = clip ? `|c${clip.x},${clip.y},${clip.width},${clip.height}` : ""
  const anchor = region.anchorBounds
  const anchorTail = anchor ? `|a${anchor.x},${anchor.y},${anchor.width},${anchor.height}` : ""
  if (region.kind === "rect") {
    return `r${region.x},${region.y},${region.width},${region.height}${tail}${anchorTail}`
  }
  if (region.kind === "circle") {
    return `c${region.cx},${region.cy},${region.r}${tail}${anchorTail}`
  }
  // A position-weighted sum separates rings that differ only by vertex order.
  let hash = 0
  let count = 0
  for (const ring of region.rings) {
    for (let i = 0; i < ring.length; i++) {
      hash = (hash * 31 + ring[i] * (i + 1)) % 1e15
    }
    count += ring.length
  }
  return `p${count},${hash},${region.rule ?? ""}${tail}${anchorTail}`
}

// ── Building polygon rings ──────────────────────────────────────────────

/** Maps a point of a path into the mark's coordinate space. */
export type PointMap = (x: number, y: number) => [number, number]

const CURVE_STEP_PX = 3
const MAX_CURVE_STEPS = 32

function curveSteps(points: number[]): number {
  // Control-polygon length bounds the curve's length.
  let length = 0
  for (let i = 2; i < points.length; i += 2) {
    length += Math.hypot(points[i] - points[i - 2], points[i + 1] - points[i - 1])
  }
  return Math.min(MAX_CURVE_STEPS, Math.max(2, Math.ceil(length / CURVE_STEP_PX)))
}

/**
 * Flatten an SVG path string into closed rings. Every subpath becomes one
 * ring; open subpaths are closed, as a fill would close them.
 */
export function flattenPathToRings(d: string, map?: PointMap): number[][] {
  const rings: number[][] = []
  let ring: number[] = []
  let x = 0
  let y = 0
  const push = (px: number, py: number) => {
    if (map) {
      const mapped = map(px, py)
      ring.push(mapped[0], mapped[1])
    } else {
      ring.push(px, py)
    }
  }
  const close = () => {
    if (ring.length >= 6) rings.push(ring)
    ring = []
  }
  for (const segment of normalizeSvgPath(d)) {
    const p = segment.p
    if (segment.c === "M") {
      close()
      x = p[0]
      y = p[1]
      push(x, y)
    } else if (segment.c === "L") {
      x = p[0]
      y = p[1]
      push(x, y)
    } else if (segment.c === "Q") {
      const steps = curveSteps([x, y, ...p])
      for (let i = 1; i <= steps; i++) {
        const t = i / steps
        const s = 1 - t
        push(
          s * s * x + 2 * s * t * p[0] + t * t * p[2],
          s * s * y + 2 * s * t * p[1] + t * t * p[3]
        )
      }
      x = p[2]
      y = p[3]
    } else if (segment.c === "C") {
      const steps = curveSteps([x, y, ...p])
      for (let i = 1; i <= steps; i++) {
        const t = i / steps
        const s = 1 - t
        push(
          s * s * s * x + 3 * s * s * t * p[0] + 3 * s * t * t * p[2] + t * t * t * p[4],
          s * s * s * y + 3 * s * s * t * p[1] + 3 * s * t * t * p[3] + t * t * t * p[5]
        )
      }
      x = p[4]
      y = p[5]
    } else {
      close()
    }
  }
  close()
  return rings
}

/** A translate-then-rotate map, for origin-centered paths placed at a point. */
export function placedPointMap(tx: number, ty: number, rotation = 0): PointMap {
  if (!rotation) return (x, y) => [x + tx, y + ty]
  const cos = Math.cos(rotation)
  const sin = Math.sin(rotation)
  return (x, y) => [tx + x * cos - y * sin, ty + x * sin + y * cos]
}

const ARC_TOLERANCE_PX = 0.15

/** Append an arc of `radius` from `start` to `end` (radians) as line segments. */
function pushArc(
  ring: number[],
  cx: number,
  cy: number,
  radius: number,
  start: number,
  end: number
): void {
  const sweep = end - start
  // Step so each chord stays within the tolerance of the true arc.
  const step = radius > ARC_TOLERANCE_PX
    ? 2 * Math.acos(1 - ARC_TOLERANCE_PX / radius)
    : Math.PI / 2
  const count = Math.min(720, Math.max(2, Math.ceil(Math.abs(sweep) / step)))
  for (let i = 0; i <= count; i++) {
    const angle = start + (sweep * i) / count
    ring.push(cx + radius * Math.cos(angle), cy + radius * Math.sin(angle))
  }
}

/**
 * An annular sector (pie or donut wedge, chord arc) as a region. Angles are
 * in radians, canvas convention. A full turn becomes a circle or a ring with
 * a hole.
 */
export function sectorRegion(
  cx: number,
  cy: number,
  innerRadius: number,
  outerRadius: number,
  startAngle: number,
  endAngle: number
): FillRegion | null {
  const outer = Math.max(0, outerRadius)
  const inner = Math.max(0, Math.min(innerRadius, outer))
  const sweep = endAngle - startAngle
  if (!(outer > 0) || !Number.isFinite(sweep) || sweep === 0) return null
  const anchor: [number, number] = [cx, cy]
  if (Math.abs(sweep) >= Math.PI * 2 - 1e-6) {
    if (inner <= 0) return { kind: "circle", cx, cy, r: outer, anchor }
    const outerRing: number[] = []
    const innerRing: number[] = []
    pushArc(outerRing, cx, cy, outer, 0, Math.PI * 2)
    pushArc(innerRing, cx, cy, inner, 0, Math.PI * 2)
    return { kind: "polygon", rings: [outerRing, innerRing], rule: "evenodd", anchor }
  }
  const ring: number[] = []
  pushArc(ring, cx, cy, outer, startAngle, endAngle)
  if (inner > 0) pushArc(ring, cx, cy, inner, endAngle, startAngle)
  else ring.push(cx, cy)
  return { kind: "polygon", rings: [ring], anchor }
}

/** A rect with per-corner radii as a region; a plain rect when all are zero. */
export function roundedRectRegion(
  x: number,
  y: number,
  width: number,
  height: number,
  radii: { tl?: number; tr?: number; br?: number; bl?: number }
): FillRegion {
  const limit = Math.min(width, height) / 2
  const clamp = (r: number | undefined) => Math.max(0, Math.min(r ?? 0, limit))
  const tl = clamp(radii.tl)
  const tr = clamp(radii.tr)
  const br = clamp(radii.br)
  const bl = clamp(radii.bl)
  if (!(tl || tr || br || bl)) return { kind: "rect", x, y, width, height }
  const ring: number[] = []
  const corner = (cx: number, cy: number, r: number, start: number) => {
    if (r > 0) pushArc(ring, cx, cy, r, start, start + Math.PI / 2)
    else ring.push(cx, cy)
  }
  corner(x + width - tr, y + tr, tr, -Math.PI / 2)
  corner(x + width - br, y + height - br, br, 0)
  corner(x + bl, y + height - bl, bl, Math.PI / 2)
  corner(x + tl, y + tl, tl, Math.PI)
  return { kind: "polygon", rings: [ring] }
}
