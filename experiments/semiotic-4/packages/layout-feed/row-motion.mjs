import { keyedMotion } from "./keyed-motion.mjs"

// The body travels by its sorted sides. Reversing open and close cannot
// fold the rectangle, and the wick and body use exactly the same clock.
function project(row) {
  if (row.points) return { shape: JSON.stringify(row.seriesNames), vertices: row.points.map(([x, y]) => ({ x, y })) }
  if (row.wickY0 !== undefined) {
    const { left: x, top: y, width, height } = row.box
    return { shape: row.role === "range" ? "range" : "candle", vertices: [
      { kind: "rect", x, y, width, height }, { x: row.mid, y: row.wickY0 }, { x: row.mid, y: row.wickY1 }
    ] }
  }
  return { shape: "point", vertices: [{ x: row.x, y: row.y, width: row.radius }] }
}

function interpolate(row, at) {
  const { x, y, width, height } = at(0)
  if (row.points) {
    const points = row.points.map((_, i) => [at(i).x, at(i).y])
    const xs = points.map(p => p[0]), ys = points.map(p => p[1])
    const left = Math.min(...xs), top = Math.min(...ys)
    return { ...row, points, box: { left, top, width: Math.max(...xs) - left, height: Math.max(...ys) - top } }
  }
  if (row.wickY0 !== undefined) {
    const wickY0 = at(1).y, wickY1 = at(2).y
    return { ...row, box: { left: x, top: y, width, height }, mid: at(1).x, wickY0, wickY1,
      y: Math.min(wickY0, wickY1), height: Math.abs(wickY1 - wickY0) }
  }
  return { ...row, x, y, radius: width, r: width }
}

export async function rowMotion(container, spec, source, draw, resume) {
  const motion = keyedMotion(container, spec, source, draw, resume, {
    key: row => row.id, project, interpolate,
    render(target, tracks, exits, atTime) {
      draw({ items: Array.from(tracks.values(), atTime), exits })
    }
  })
  try {
    await motion.controller.ready
    return motion
  } catch (error) {
    motion.dispose()
    throw error
  }
}
