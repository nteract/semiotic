// Clip straight edges to [left, top, right, bottom].
export function clipSegment([x, y], [r, b], [left, top, right, bottom]) {
  const dx = r - x, dy = b - y
  let low = 0, high = 1
  for (const [d, n] of [[-dx, x - left], [dx, right - x], [-dy, y - top], [dy, bottom - y]]) {
    if (!d && n < 0) return null
    if (d < 0) low = Math.max(low, n / d)
    if (d > 0) high = Math.min(high, n / d)
  }
  return low < high && (dx || dy)
    ? [[x + low * dx, y + low * dy], [x + high * dx, y + high * dy]] : null
}

export function clipRing(ring, [left, top, right, bottom]) {
  for (const [axis, edge, side] of [[0, left, 1], [1, top, 1], [0, right, -1], [1, bottom, -1]]) {
    const clipped = []
    let a = ring.at(-1)
    for (const b of ring) {
      const inside = p => (p[axis] - edge) * side >= 0
      if (inside(a) !== inside(b)) {
        const t = (edge - a[axis]) / (b[axis] - a[axis])
        clipped.push(a.map((v, i) => i === axis ? edge : v + (b[i] - v) * t))
      }
      if (inside(b)) clipped.push(b)
      a = b
    }
    ring = clipped
  }
  return ring
}

export function ringArea(points) {
  let sum = 0, a = points.at(-1)
  for (const b of points) {
    sum += a[0] * b[1] - a[1] * b[0]
    a = b
  }
  return Math.abs(sum) / 2
}
