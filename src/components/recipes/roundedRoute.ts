import type { TransitDiagramPoint as Point } from "./transitDiagramGeometry"

export function roundedTurn(previous: Point, point: Point, next: Point, radius: number, epsilon = 0) {
  const incoming = Math.hypot(point.x - previous.x, point.y - previous.y)
  const outgoing = Math.hypot(next.x - point.x, next.y - point.y)
  const r = Math.min(radius, incoming / 2, outgoing / 2)
  if (r <= epsilon) return
  const toward = (end: Point, length: number): Point => ({
    x: point.x + (end.x - point.x) / length * r,
    y: point.y + (end.y - point.y) / length * r,
  })
  return [toward(previous, incoming), toward(next, outgoing)] as const
}

const coordinates = ({ x, y }: Point) => `${x},${y}`

/** Round each turn up to half the adjacent segment lengths. */
export function roundedRoute(points: readonly Point[], radius: number, options?: {
  coordinates?: (point: Point) => string
  compact?: boolean
  allowTurn?: (before: Point, corner: Point, after: Point) => boolean
}): string {
  if (!points.length) return ""
  const format = options?.coordinates ?? coordinates
  const gap = options?.compact ? "" : " "
  let path = "M" + format(points[0])
  for (let i = 1; i < points.length; i++) {
    const turn = i + 1 < points.length && roundedTurn(points[i - 1], points[i], points[i + 1], radius, options?.compact ? 0 : 0.001)
    path += gap + "L"
    if (turn && (!options?.allowTurn || options.allowTurn(turn[0], points[i], turn[1]))) {
      path += format(turn[0]) + gap + "Q" + format(points[i]) + " " + format(turn[1])
    } else {
      path += format(points[i])
    }
  }
  return path
}
