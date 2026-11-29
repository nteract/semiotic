/**
 * Scene node → fill region.
 *
 * One switch over the node types every pipeline emits (XY, ordinal, network,
 * geo). A fill pattern reaches a new mark type by adding one case here; no
 * mark renderer knows patterns exist.
 */
import { sampleCurvePath } from "../sampleCurvePath"
import { symbolPathString } from "../symbolPath"
import type { CurveType } from "../types"
import {
  flattenPathToRings,
  placedPointMap,
  roundedRectRegion,
  sectorRegion,
  type FillRegion,
  type RegionBounds
} from "./region"
import type { FillPatternCurveResolver } from "./runtime"

/** The fields a region reads, across every pipeline's node shapes. */
interface LooseNode {
  type?: string
  [field: string]: unknown
}

type Point = [number, number]

const finite = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value)

const isPath = (value: unknown): value is string => typeof value === "string" && value !== ""

const hasFaces = (node: LooseNode): boolean =>
  Array.isArray(node.faces) && node.faces.length > 0

function isPointList(value: unknown): value is Point[] {
  return Array.isArray(value) && value.length > 0 && Array.isArray(value[0])
}

// A node's region is rebuilt only when the geometry it derives from changes.
let nodeRegions: WeakMap<object, { source: string; region: FillRegion | null }> | null = null

function cachedRegion(
  node: LooseNode,
  source: string,
  build: () => FillRegion | null
): FillRegion | null {
  if (!nodeRegions) nodeRegions = new WeakMap()
  const cached = nodeRegions.get(node)
  if (cached && cached.source === source) return cached.region
  const region = build()
  nodeRegions.set(node, { source, region })
  return region
}

/** A closed path string, in the node's own coordinates, as a polygon region. */
function pathRegion(
  node: LooseNode,
  d: string,
  hints: Partial<FillRegion> = {}
): FillRegion | null {
  return cachedRegion(node, d, () => {
    const rings = flattenPathToRings(d)
    return rings.length ? ({ kind: "polygon", rings, ...hints } as FillRegion) : null
  })
}

/** Normalize a rect that may carry a negative extent. */
function rectBounds(x: number, y: number, w: number, h: number): RegionBounds {
  return {
    x: w < 0 ? x + w : x,
    y: h < 0 ? y + h : y,
    width: Math.abs(w),
    height: Math.abs(h)
  }
}

function rectRegion(node: LooseNode): FillRegion | null {
  if (isPath(node.pathD)) {
    // A perspective piece with side walls keeps the built-in shaded painter.
    if (hasFaces(node)) return null
    return pathRegion(node, node.pathD)
  }
  const { x, y, w, h } = node
  if (!finite(x) || !finite(y) || !finite(w) || !finite(h)) return null
  const bounds = rectBounds(x, y, w, h)
  let radii: { tl?: number; tr?: number; br?: number; bl?: number } | undefined
  const cornerRadii = node.cornerRadii as typeof radii
  if (cornerRadii && typeof cornerRadii === "object") {
    radii = cornerRadii
  } else if (finite(node.roundedTop) && node.roundedTop > 0) {
    const r = node.roundedTop
    switch (node.roundedEdge) {
      case "right": radii = { tr: r, br: r }; break
      case "left": radii = { tl: r, bl: r }; break
      case "bottom": radii = { br: r, bl: r }; break
      default: radii = { tl: r, tr: r }
    }
  }
  const region = radii
    ? roundedRectRegion(bounds.x, bounds.y, bounds.width, bounds.height, radii)
    : ({ kind: "rect", ...bounds } as FillRegion)
  // Mid-transition, center the lattice on where the rect is going, so cells
  // hold still while the rect grows over them.
  const { _targetX, _targetY, _targetW, _targetH } = node
  if (finite(_targetX) && finite(_targetY) && finite(_targetW) && finite(_targetH)) {
    region.anchorBounds = rectBounds(_targetX, _targetY, _targetW, _targetH)
  }
  return region
}

function symbolRegion(node: LooseNode): FillRegion | null {
  if (hasFaces(node)) return null
  const x = finite(node.x) ? node.x : node.cx
  const y = finite(node.y) ? node.y : node.cy
  if (!finite(x) || !finite(y) || !finite(node.size)) return null
  const customPath = isPath(node.path) ? node.path : undefined
  const symbolType = typeof node.symbolType === "string" ? node.symbolType : "circle"
  if (!customPath && symbolType === "circle") {
    return { kind: "circle", cx: x, cy: y, r: Math.sqrt(Math.max(0, node.size) / Math.PI) }
  }
  const rotation = finite(node.rotation) ? node.rotation : 0
  const size = node.size
  return cachedRegion(
    node,
    `${customPath ?? symbolType}|${size}|${x}|${y}|${rotation}`,
    () => {
      const rings = flattenPathToRings(
        symbolPathString(symbolType, size, customPath),
        placedPointMap(x, y, rotation)
      )
      return rings.length ? { kind: "polygon", rings, anchor: [x, y] } : null
    }
  )
}

let warnedMissingCurves = false

/** A curved area laid out along straight segments would let cells cross its outline. */
function warnMissingCurveResolver(): void {
  if (process.env.NODE_ENV === "production" || warnedMissingCurves) return
  warnedMissingCurves = true
  console.warn(
    "[Semiotic] A fillPattern on a curved area was painted without a curve " +
    "resolver; its cells follow straight segments. Pass `resolveCurve` to the " +
    "render backend from this paint path."
  )
}

function areaRegion(
  node: LooseNode,
  resolveCurve: FillPatternCurveResolver | undefined
): FillRegion | null {
  const top = node.topPath
  const bottom = node.bottomPath
  if (!isPointList(top) || !isPointList(bottom) || top.length < 2 || bottom.length < 2) {
    return null
  }
  const curveType = node.curve as CurveType | undefined
  if (!resolveCurve && curveType && curveType !== "linear") warnMissingCurveResolver()
  const curve = resolveCurve ? resolveCurve(curveType) : null
  let upper: Point[] = top
  let lower: Point[] = bottom
  if (curve) {
    // The renderer draws the baseline through the top path's x positions.
    upper = sampleCurvePath(top, curve)
    lower = sampleCurvePath(
      top.map((point, i): Point => [point[0], bottom[Math.min(i, bottom.length - 1)][1]]),
      curve
    )
  }
  const ring: number[] = []
  let minX = Infinity
  let maxX = -Infinity
  for (const [x, y] of upper) {
    ring.push(x, y)
    if (x < minX) minX = x
    if (x > maxX) maxX = x
  }
  for (let i = lower.length - 1; i >= 0; i--) ring.push(lower[i][0], lower[i][1])

  let clip = node.clipRect as RegionBounds | undefined
  const reveal = node._introClipFraction
  if (finite(reveal) && reveal < 1) {
    const revealed: RegionBounds = {
      x: -1e6,
      y: -1e6,
      width: minX + (maxX - minX) * Math.max(0, reveal) + 1e6,
      height: 2e6
    }
    clip = clip ? intersect(clip, revealed) : revealed
  }
  return { kind: "polygon", rings: [ring], lattice: "plot", ...(clip && { clip }) }
}

function intersect(a: RegionBounds, b: RegionBounds): RegionBounds {
  const x = Math.max(a.x, b.x)
  const y = Math.max(a.y, b.y)
  return {
    x,
    y,
    width: Math.max(0, Math.min(a.x + a.width, b.x + b.width) - x),
    height: Math.max(0, Math.min(a.y + a.height, b.y + b.height) - y)
  }
}

/**
 * The fillable region of a scene node, or `null` when the node has no
 * interior a pattern can tile (see `isFillableNodeType`) or its
 * geometry is degenerate.
 */
export function fillRegionForSceneNode(
  input: unknown,
  resolveCurve?: FillPatternCurveResolver
): FillRegion | null {
  if (!input || typeof input !== "object") return null
  const node = input as LooseNode
  switch (node.type) {
    case "rect":
      return rectRegion(node)
    case "point":
      return finite(node.x) && finite(node.y) && finite(node.r) && node.r > 0
        ? { kind: "circle", cx: node.x, cy: node.y, r: node.r }
        : null
    case "circle":
      if (isPath(node.pathD)) {
        return hasFaces(node) ? null : pathRegion(node, node.pathD)
      }
      return finite(node.cx) && finite(node.cy) && finite(node.r) && node.r > 0
        ? { kind: "circle", cx: node.cx, cy: node.cy, r: node.r }
        : null
    case "symbol":
      return symbolRegion(node)
    case "wedge":
      return finite(node.cx) && finite(node.cy) && finite(node.outerRadius) &&
        finite(node.startAngle) && finite(node.endAngle)
        ? sectorRegion(
            node.cx,
            node.cy,
            finite(node.innerRadius) ? node.innerRadius : 0,
            node.outerRadius,
            node.startAngle,
            node.endAngle
          )
        : null
    case "arc":
      if (isPath(node.pathD)) {
        return hasFaces(node) ? null : pathRegion(node, node.pathD)
      }
      return finite(node.cx) && finite(node.cy) && finite(node.outerR) &&
        finite(node.startAngle) && finite(node.endAngle)
        ? sectorRegion(
            node.cx,
            node.cy,
            finite(node.innerR) ? node.innerR : 0,
            node.outerR,
            node.startAngle,
            node.endAngle
          )
        : null
    case "area":
      return areaRegion(node, resolveCurve)
    case "geoarea":
      return isPath(node.pathData)
        ? pathRegion(node, node.pathData, { rule: "evenodd", lattice: "plot" })
        : null
    case "bezier":
    case "ribbon":
    case "curved":
      return isPath(node.pathD) ? pathRegion(node, node.pathD, { lattice: "plot" }) : null
    case "violin": {
      const d = node.pathString
      if (!isPath(d)) return null
      const tx = finite(node.translateX) ? node.translateX : 0
      const ty = finite(node.translateY) ? node.translateY : 0
      return cachedRegion(node, `${d}|${tx}|${ty}`, () => {
        const rings = flattenPathToRings(d, placedPointMap(tx, ty))
        return rings.length ? { kind: "polygon", rings } : null
      })
    }
    case "boxplot": {
      const { x, y, columnWidth, q1Pos, q3Pos } = node
      if (!finite(x) || !finite(y) || !finite(columnWidth) || !finite(q1Pos) || !finite(q3Pos)) {
        return null
      }
      const start = Math.min(q1Pos, q3Pos)
      const extent = Math.abs(q3Pos - q1Pos)
      return node.projection === "horizontal"
        ? { kind: "rect", x: start, y: y - columnWidth / 2, width: extent, height: columnWidth }
        : { kind: "rect", x: x - columnWidth / 2, y: start, width: columnWidth, height: extent }
    }
    case "trapezoid": {
      if (!isPointList(node.points) || node.points.length < 3) return null
      const ring: number[] = []
      for (const [px, py] of node.points) ring.push(px, py)
      return { kind: "polygon", rings: [ring] }
    }
    default:
      return null
  }
}
