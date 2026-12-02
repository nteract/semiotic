import { normalizeSvgPath } from "../stream/svgPathTransform"

type Point = [number, number]
// Control points in drawing order. Lines have two, cubics four.
type Bezier = Point[]

function split(points: Bezier, t: number): [Bezier, Bezier] {
  const left = [points[0]]
  const right = [points[points.length - 1]]
  let row = points
  while (row.length > 1) {
    row = row
      .slice(1)
      .map(([x, y], i): Point => [
        row[i][0] + t * (x - row[i][0]),
        row[i][1] + t * (y - row[i][1])
      ])
    left.push(row[0])
    right.push(row[row.length - 1])
  }
  return [left, right.reverse()]
}

function distance(a: Point, b: Point): number {
  return Math.hypot(b[0] - a[0], b[1] - a[1])
}

// The chord and control polygon bound the arc length.
function arcLength(points: Bezier, tolerance = 0.001, depth = 0): number {
  const chord = distance(points[0], points[points.length - 1])
  const polygon = points
    .slice(1)
    .reduce((sum, p, i) => sum + distance(points[i], p), 0)
  if (polygon - chord <= tolerance || depth === 20) return (polygon + chord) / 2
  const [left, right] = split(points, 0.5)
  return (
    arcLength(left, tolerance / 2, depth + 1) +
    arcLength(right, tolerance / 2, depth + 1)
  )
}

// Roots of the cubic's derivative. A cardinal or natural curve can cross
// a boundary more than once between successive data points.
function extrema(points: Bezier): number[] {
  if (points.length !== 4) return []
  const [p, q, r, s] = points.map((point) => point[0])
  const a = -p + 3 * q - 3 * r + s
  const b = 2 * (p - 2 * q + r)
  const c = q - p
  const disc = b * b - 4 * a * c
  const roots =
    Math.abs(a) < 1e-12
      ? [-c / b]
      : disc > 0
        ? [(-b - Math.sqrt(disc)) / (2 * a), (-b + Math.sqrt(disc)) / (2 * a)]
        : []
  return roots.filter((t) => t > 0 && t < 1).sort((u, v) => u - v)
}

function parameterAt(points: Bezier, cut: number): number {
  const start = points[0][0]
  const end = points[points.length - 1][0]
  if (points.length === 2) return (cut - start) / (end - start)
  let low = 0
  let high = 1
  for (let i = 0; i < 44; i++) {
    const t = (low + high) / 2
    const [left] = split(points, t)
    if (left[left.length - 1][0] < cut === start < end) low = t
    else high = t
  }
  return (low + high) / 2
}

function portions(points: Bezier, from: number, to: number): Bezier[] {
  const cuts = extrema(points)
  const result: Bezier[] = []
  let previous = 0
  let rest = points
  for (const t of [...cuts, 1]) {
    const [piece, tail] =
      t === 1 ? [rest, []] : split(rest, (t - previous) / (1 - previous))
    const a = piece[0][0]
    const b = piece[piece.length - 1][0]
    const bounds = a < b ? [from, to] : [to, from]
    let remaining = piece
    for (const cut of bounds) {
      if (cut <= Math.min(a, b) || cut >= Math.max(a, b)) continue
      const [before, after] = split(remaining, parameterAt(remaining, cut))
      // Both halves share this endpoint. Snap it to the exact clip boundary.
      before[before.length - 1][0] = cut
      after[0][0] = cut
      result.push(before)
      remaining = after
    }
    result.push(remaining)
    rest = tail
    previous = t
  }
  return result
}

function readSeries(d: string) {
  const segments: Bezier[] = []
  const verticalSteps = new Set<number>()
  let start: Point = [0, 0]
  let last = start
  let closed = false
  for (const { c, p } of normalizeSvgPath(d)) {
    if (c === "M") {
      start = last = [p[0], p[1]]
    } else if (c === "Z") {
      if (last[0] !== start[0] || last[1] !== start[1])
        segments.push([last, start])
      closed = true
    } else {
      if (c === "L" && last[0] === p[0] && last[1] !== p[1]) verticalSteps.add(p[0])
      const points = [last]
      for (let i = 0; i < p.length; i += 2) points.push([p[i], p[i + 1]])
      segments.push(points)
      last = points[points.length - 1]
    }
  }
  return {
    closed,
    verticalSteps,
    segments: segments.map((points) => ({
      points,
      min: Math.min(...points.map((p) => p[0])),
      max: Math.max(...points.map((p) => p[0])),
      length: undefined as number | undefined
    }))
  }
}

const command = ["", "M", "L", "Q", "C"]
const xy = (p: Point) => p.join(",")

/** Cut the exact serialized geometry, including d3's reversed area baseline.
 * Each export caches its own parsed series. Only dashed strokes need lengths. */
export function createSeriesPathCutter() {
  const cache = new Map<string, ReturnType<typeof readSeries>>()
  return (d: string, from: number, to: number, measure: boolean, strokeRadius = 0) => {
    let series = cache.get(d)
    if (!series) {
      series = readSeries(d)
      cache.set(d, series)
    }
    // A step exactly on a cut needs its adjoining segment to form the corner
    // join. The interval viewport clips the stroke at the original cut.
    if (strokeRadius > 0 && !series.closed) {
      if (series.verticalSteps.has(from)) from -= strokeRadius
      if (series.verticalSteps.has(to)) to += strokeRadius
    }
    let output = ""
    let startLength = 0
    let connected = false
    for (const segment of series.segments) {
      const { points, min, max } = segment
      if (max < from || min > to) {
        if (measure && !output)
          startLength += segment.length ??= arcLength(points)
        connected = false
        continue
      }
      const pieces =
        min >= from && max <= to ? [points] : portions(points, from, to)
      for (const piece of pieces) {
        const last = piece[piece.length - 1]
        const middle = (piece[0][0] + last[0]) / 2
        if (middle < from || middle > to) {
          if (measure && !output) startLength += arcLength(piece)
          connected = false
          continue
        }
        if (!connected)
          output += (series.closed && output ? "L" : "M") + xy(piece[0])
        output += command[piece.length] + piece.slice(1).map(xy).join(",")
        connected = true
      }
    }
    if (series.closed && output) output += "Z"
    return {
      d: output,
      dashOffset: measure && startLength ? startLength : undefined
    }
  }
}
