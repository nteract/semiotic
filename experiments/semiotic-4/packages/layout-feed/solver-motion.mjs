import { routeTrails } from "./route-trails.mjs"
import { keyedMotion } from "./keyed-motion.mjs"
import { solverGeometry } from "./solver-geometry.mjs"
import { strokeBox } from "./readings.mjs"

// The controller animates rectangles and points. A sector has two joined
// endpoints in angle/radius space. Path vertices keep their correspondence
// only while the observation sequence and boundary topology agree.
function projection(item, rows) {
  const m = item.mark
  if (m.shape === "path") {
    const anchors = new Map()
    for (let i = item.first; i < item.end; i++) {
      const row = rows[i]
      if (row.point) anchors.set(row.point, i)
    }
    const indices = new Map()
    const vertices = m.points.map((point, index) => {
      const row = anchors.get(point)
      if (row !== undefined) indices.set(row, index)
      return { x: point[0], y: point[1] }
    })
    const order = [...indices].map(([row, i]) => [rows[row].id, i])
    return { vertices, indices, shape: JSON.stringify([m.closed, vertices.length, order]) }
  }
  if (m.shape === "sector") return { vertices: [
    { x: m.start, y: m.end, width: m.inner, height: m.outer },
    { x: m.center[0], y: m.center[1] }
  ], shape: m.shape }
  if (m.shape === "point") return {
    // Use the fitted radius at each endpoint, including an authored outlier
    // size changing back to the chart default.
    vertices: [{ x: m.x, y: m.y, width: item.radius, height: item.radius }], shape: m.shape
  }
  const { left: x, top: y, width, height } = item.box
  const rect = { kind: "rect", x, y, width, height }
  if (m.shape === "text") {
    // The layout box can stay the same size while the weight of a word changes.
    const ink = Math.min(height, item.textMetrics.height)
    return { vertices: [rect, { x: ink, y: 0 }], shape: JSON.stringify([m.shape, m.text]) }
  }
  return { vertices: [rect], shape: m.shape }
}

function geometry(mark, at) {
  const { x, y, width, height } = at(0)
  switch (mark.shape) {
    case "point": return { ...mark, x, y, radius: width }
    case "rect": return { ...mark, x, y, width, height }
    case "text": return { ...mark, center: [x + width / 2, y + height / 2], width, height }
    case "sector": return { ...mark, center: [at(1).x, at(1).y], start: x, end: Math.max(x, y), inner: width, outer: height }
    case "path": return { ...mark, points: mark.points.map((_, i) => {
      const point = at(i)
      return [point.x, point.y]
    }) }
  }
}

export function solverMotion(container, spec, source, sizes, draw, resume, flows = false) {
  const Path = container.ownerDocument.defaultView.Path2D
  function project(item, next, previous) {
    const m = item.mark
    // A clipped route or ring has no reliable vertex correspondence across
    // map seams. Fade intact pieces, retaining every hole and world copy.
    if (m.shape === "polygon" || (next.geographic && m.shape === "path")) {
      return { vertices: [{ x: 0, y: 0 }], fixed: true,
        shape: JSON.stringify([m.shape, m.rings ?? m.points, item.color, m.stroke]) }
    }
    const track = projection(item, next.rows)
    if (next.geographic && m.shape === "point" && previous?.mark.shape === "point" &&
        Math.abs(m.x - previous.mark.x) > next.scene.width / 2) track.split = true
    return track
  }
  function render(target, tracks, exits, atTime) {
    const rows = target.rows.slice(), items = []
    for (const track of tracks.values()) {
      const item = atTime(track)
      items.push(item)
      if (track.item === item) continue
      for (let i = item.first; i < item.end; i++) {
        const point = rows[i].point && item.mark.points[track.indices.get(i)]
        const r = sizes.point * 2 / 3
        const box = point ? { left: point[0] - r, top: point[1] - r, width: 2 * r, height: 2 * r } : item.visible
        rows[i] = { ...rows[i], point, box, item }
      }
    }
    draw({ ...target, look: undefined, items, rows, exits })
  }
  function interpolate(item, at, target, track) {
    if (track.fixed) return item
    const mark = geometry(item.mark, at)
    const shape = solverGeometry(Path, mark, mark.shape === "point" ? undefined : sizes, target.scene.gauge?.cornerRadius)
    if (mark.shape === "text") shape.inkHeight = at(1).x
    const visible = mark.shape === "path" && !shape.fill ? strokeBox(shape.box, sizes.stroke, target.scene) : shape.box
    return { ...item, ...shape, visible }
  }
  return keyedMotion(container, spec, source, draw, resume, { project, render, interpolate,
    routes: flows && spec.flow !== undefined ? routeTrails(spec) : undefined,
    key: item => [item.mark.role, item.mark.key] })
}
