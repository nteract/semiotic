import { getMinMax } from "../charts/shared/minMax"
import type { NetworkLabel, NetworkSceneNode } from "./networkTypes"
import type { NetworkPerspectiveFrame } from "./networkPerspective"
import { normalizeSvgPath } from "./svgPathTransform"
import { hasVisibleFace } from "./colorShade"
import { samplePolygon } from "./networkPerspectiveSolid"

type Point = [number, number]
type Span = [number, number]

/** Estimated text extents [left, right, top, bottom] around a label point. */
export function textExtents(label: NetworkLabel): [number, number, number, number] {
  const size = label.fontSize ?? 11
  const w = String(label.text ?? "").length * size * 0.56
  const left = label.anchor === "end" ? w : label.anchor === "start" ? 0 : w / 2
  return [left, w - left, size * 0.7, size * 0.7]
}

/** Clip each edge to a text-height band, including vertices inside it.
 * A zero-height band gives the exact span at a single baseline. */
function spanAt(points: Point[], top: number, bottom = top): Span {
  let left = Infinity
  let right = -Infinity
  let [x0, y0] = points[points.length - 1]
  for (const [x1, y1] of points) {
    if (Math.min(y0, y1) <= bottom && Math.max(y0, y1) >= top) {
      const slope = y1 === y0 ? 0 : (x1 - x0) / (y1 - y0)
      const a = x0 + (Math.max(top, Math.min(bottom, y0)) - y0) * slope
      const b = x1 + (Math.max(top, Math.min(bottom, y1)) - y1) * slope
      left = Math.min(left, a, b)
      right = Math.max(right, a, b)
    }
    x0 = x1
    y0 = y1
  }
  return [left, right]
}

/** Closest position outside the open intervals occupied by other marks or labels. */
export function nearestFree(x: number, lo: number, hi: number, blocked: Span[]): number | undefined {
  let best: number | undefined
  for (const [start, end] of blocked.sort((p, q) => p[0] - q[0])) {
    if (end <= lo) continue
    if (start > hi) break
    if (start >= lo) {
      if (start >= x) break
      best = start
    }
    lo = end
  }
  if (lo > hi) return best
  const last = Math.max(lo, Math.min(hi, x))
  return best == null || Math.abs(last - x) < x - best ? last : best
}

/**
 * Fit labels on the same projected faces that canvas and SVG paint. Work along
 * the text axis so a thin blocker between two letters cannot be missed by a
 * handful of samples. Keep the original output order after resolving priority.
 */
export function placeLabelsOnPieces(
  labels: NetworkLabel[],
  owners: Array<NetworkSceneNode | undefined>,
  nodes: NetworkSceneNode[],
  frame: NetworkPerspectiveFrame
): NetworkLabel[] {
  const [a, b, c, d] = frame.matrix
  if (Math.abs(a * d - b * c) < 1e-9) return labels

  const order = new Map(nodes.map((node, i) => [node, i]))
  const corners: Point[][] = []
  let kept: Array<[number, number, number, number]> = []
  const result: Array<NetworkLabel | null> = labels.slice()
  const visible = nodes.map(node => hasVisibleFace(node.style))
  const faces = nodes.map(node => {
    if (!("pathD" in node) || !node.pathD) return []
    return [node.pathD, ...(node.faces ?? []).map(f => f.pathD)].map(path =>
      samplePolygon(normalizeSvgPath(path))
    ).filter(points => points.length >= 3)
  })
  const priority = (node: NetworkSceneNode) =>
    ("depth" in node ? node.depth ?? 0 : 0) * 1e9 - (node.type === "rect" ? node.w * node.h : node.type === "circle" ? node.r ** 2 : 0)
  const pending = owners.flatMap((owner, i) => owner ? [{ i, owner }] : [])
  pending.sort((p, q) => priority(p.owner) - priority(q.owner))

  // Ground-mode labels share one rotation. Reuse transformed outlines until
  // a custom layout requests a different text direction.
  let angle: number | undefined
  let rotated: Array<Array<{ points: Point[]; range: Span }>> = []
  for (const { i, owner } of pending) {
    const label = labels[i]
    const theta = label.rotate ?? 0
    const cos = Math.cos(theta)
    const sin = Math.sin(theta)
    const local = ([x, y]: Point): Point => [x * cos + y * sin, y * cos - x * sin]
    const screen = (x: number, y: number): Point => [x * cos - y * sin, y * cos + x * sin]
    const bounds = (points: Point[]): [number, number, number, number] =>
      [...getMinMax(points, p => p[0]), ...getMinMax(points, p => p[1])]
    if (theta !== angle) {
      kept = corners.map(box => bounds(box.map(local)))
      angle = theta
      rotated = faces.map(parts => parts.map(part => {
        const points = part.map(local)
        return { points, range: getMinMax(points, p => p[1]) }
      }))
    }
    const rank = order.get(owner)!
    const top = rotated[rank][0]
    if (!top) continue
    const [x, y] = local([label.x, label.y])
    const [l, r, t, bottom] = textExtents(label)
    // A centered glyph run needs its em box on the face. Keep the larger
    // line-height clearance for other labels and occluding walls below.
    const halfEm = label.baseline === "middle" ? (label.fontSize ?? 11) / 2 : undefined
    const high = spanAt(top.points, y - (halfEm ?? t))
    const low = spanAt(top.points, y + (halfEm ?? bottom))
    const lo = Math.max(high[0], low[0]) + l
    const hi = Math.min(high[1], low[1]) - r
    const blocked: Span[] = []
    if (lo <= hi) {
      for (let j = rank + 1; j < nodes.length; j++) {
        if (!visible[j]) continue
        for (const { points, range } of rotated[j]) {
          if (y + bottom <= range[0] || y - t >= range[1]) continue
          const [start, end] = spanAt(points, y - t, y + bottom)
          if (start < end) blocked.push([start - r, end + l])
        }
      }
      for (const [start, end, min, max] of kept) {
        if (y + bottom > min && y - t < max) blocked.push([start - r, end + l])
      }
    }
    const u = nearestFree(x, lo, hi, blocked)
    if (u == null) {
      result[i] = null
      continue
    }
    const [px, py] = screen(u, y)
    if (u !== x) result[i] = { ...label, x: px, y: py }
    const x0 = u - l - 2, x1 = u + r + 2, y0 = y - t - 2, y1 = y + bottom + 2
    kept.push([x0, x1, y0, y1])
    corners.push([screen(x0, y0), screen(x1, y0), screen(x1, y1), screen(x0, y1)])
  }
  return result.filter(label => label != null)
}
