interface HullPoint {
  x: number
  y: number
}

function cross(origin: HullPoint, a: HullPoint, b: HullPoint): number {
  return (
    (a.x - origin.x) * (b.y - origin.y) - (a.y - origin.y) * (b.x - origin.x)
  )
}

/** Andrew's monotone chain with a stable lower-left start. */
export function convexHull(points: HullPoint[]): HullPoint[] {
  const sorted = points
    .slice()
    .sort((a, b) => a.x - b.x || a.y - b.y)
    .filter(
      (point, index, all) =>
        index === 0 ||
        point.x !== all[index - 1].x ||
        point.y !== all[index - 1].y
    )
  if (sorted.length <= 2) return sorted

  function halfHull(ordered: HullPoint[]): HullPoint[] {
    const half: HullPoint[] = []
    for (const point of ordered) {
      while (half.length >= 2 && cross(half[half.length - 2], half[half.length - 1], point) <= 0) {
        half.pop()
      }
      half.push(point)
    }
    half.pop() // The adjoining half starts at this endpoint.
    return half
  }
  const lower = halfHull(sorted)
  const upper = halfHull(sorted.reverse())
  return lower.concat(upper)
}

/** Offset each edge of a convex polygon outwards and intersect adjacent offsets. */
export function expandConvexHull(
  points: HullPoint[],
  padding: number
): HullPoint[] {
  if (padding === 0 || points.length < 3) return points
  const areaTwice = points.reduce((sum, point, index) => {
    const next = points[(index + 1) % points.length]
    return sum + point.x * next.y - next.x * point.y
  }, 0)
  const orientation = areaTwice >= 0 ? 1 : -1
  const normal = (a: HullPoint, b: HullPoint) => {
    const dx = b.x - a.x
    const dy = b.y - a.y
    const length = (Math.hypot(dx, dy) || 1) * orientation
    return { x: dy / length, y: -dx / length }
  }

  return points.map((point, index) => {
    const previous = points[(index - 1 + points.length) % points.length]
    const next = points[(index + 1) % points.length]
    const previousNormal = normal(previous, point)
    const nextNormal = normal(point, next)
    const bisector = {
      x: previousNormal.x + nextNormal.x,
      y: previousNormal.y + nextNormal.y
    }
    const bisectorLength = Math.hypot(bisector.x, bisector.y)
    if (bisectorLength < 1e-9) {
      return {
        x: point.x + nextNormal.x * padding,
        y: point.y + nextNormal.y * padding
      }
    }
    const unit = {
      x: bisector.x / bisectorLength,
      y: bisector.y / bisectorLength
    }
    const projection = Math.max(
      1e-6,
      unit.x * nextNormal.x + unit.y * nextNormal.y
    )
    const distance = padding / projection
    return { x: point.x + unit.x * distance, y: point.y + unit.y * distance }
  })
}

function pathNumber(value: number): string {
  return String(Math.abs(value) < 1e-12 ? 0 : value)
}

function coordinates(point: HullPoint): string {
  return `${pathNumber(point.x)},${pathNumber(point.y)}`
}

export function roundedHullPath(points: HullPoint[], radius: number): string {
  if (points.length === 0) return ""
  if (points.length < 3 || radius === 0) {
    return `${points
      .map(
        (point, index) =>
          `${index === 0 ? "M" : "L"}${coordinates(point)}`
      )
      .join(" ")} Z`
  }

  const corners = points.map((point, index) => {
    const previous = points[(index - 1 + points.length) % points.length]
    const next = points[(index + 1) % points.length]
    const previousLength =
      Math.hypot(previous.x - point.x, previous.y - point.y) || 1
    const nextLength = Math.hypot(next.x - point.x, next.y - point.y) || 1
    const cornerRadius = Math.min(radius, previousLength / 2, nextLength / 2)
    return {
      point,
      incoming: {
        x: point.x + ((previous.x - point.x) / previousLength) * cornerRadius,
        y: point.y + ((previous.y - point.y) / previousLength) * cornerRadius
      },
      outgoing: {
        x: point.x + ((next.x - point.x) / nextLength) * cornerRadius,
        y: point.y + ((next.y - point.y) / nextLength) * cornerRadius
      }
    }
  })

  let path = `M${coordinates(corners[0].outgoing)}`
  for (let index = 1; index <= corners.length; index++) {
    const corner = corners[index % corners.length]
    path += ` L${coordinates(corner.incoming)} Q${coordinates(corner.point)} ${coordinates(corner.outgoing)}`
  }
  return path + " Z"
}
