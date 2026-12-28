import type { AnnotationRect, PathInk } from "./annotation-obstacles.js"
import type { ProjectedAnnotation } from "./annotation-spec.js"
import type { StaticScene } from "./types.js"
import { headingLines } from "./motion-questions.js"

// A single arrow answers "which way did the latest step go?" Reversing
// that step would otherwise leave the same two dots and undirected stroke.
// All clearance checks are in CSS pixels, including after a resize.
export function pathDirection(scene: StaticScene, notes: readonly ProjectedAnnotation[], ink: PathInk,
    sx: number, sy: number, labels: Map<string, AnnotationRect>): ProjectedAnnotation | undefined {
  const run = scene.segments.at(-1)
  if (!run || run.length < 2) return
  const from = run[run.length - 2], to = run[run.length - 1]
  if (to.id !== scene.rows.at(-1)?.id) return
  // WebKit can round an intrinsic 246px SVG down to 245.984375px. Treat
  // one layout unit on the viewport as rounding, never round a data gap.
  if (sx === sy && Math.abs(1 - sx) * Math.min(scene.viewport.width, scene.viewport.height) <= 0.016) {
    sx = sy = 1
  }
  const scale = Math.max(sx, sy)
  // The Rust scene measures mark clearance once. A nonuniform transform
  // can change the nearest edge, so measure that case in screen space.
  const plan = sx === sy ? scene.direction : undefined
  const stroke = (plan?.stroke ?? ink.lastStroke) * scale
  const dx = (to.x - from.x) * sx, dy = (to.y - from.y) * sy
  const length = Math.hypot(dx, dy)
  // An 8px deep chevron with 5.2px wings, centered along the edge, fits
  // inside a 9px disk including the stroke. Leave a gutter around dots.
  const margin = 9
  const filled = scene.direction?.filled
  if (!length || (filled ? stroke < 2 : stroke > 6 || stroke <= 0)) return

  function blocked(x: number, y: number) {
    if (x < margin || y < margin || x + margin > scene.plotRect.width * sx || y + margin > scene.plotRect.height * sy) return true
    function nearEdge(x1: number, y1: number, x2: number, y2: number, padding: number) {
      const u = x2 - x1, v = y2 - y1
      const t = Math.max(0, Math.min(1, ((x - x1) * u + (y - y1) * v) / (u * u + v * v || 1)))
      return Math.hypot(x - x1 - t * u, y - y1 - t * v) < margin + padding
    }
    function nearBox(left: number, top: number, width: number, height: number, extra = 0) {
      const pad = margin + extra
      return x + pad > left && x - pad < left + width && y + pad > top && y - pad < top + height
    }
    for (const note of notes) {
      const rect = labels.get(note.id)
      if (rect) {
        if (nearBox(rect.x, rect.y, rect.width, rect.height)) return true
        if (note.connector !== false) {
          const ax = note.x * sx, ay = note.y * sy
          const bx = Math.max(rect.x, Math.min(rect.x + rect.width, ax))
          const by = Math.max(rect.y, Math.min(rect.y + rect.height, ay))
          if (nearEdge(ax, ay, bx, by, note.leader?.type === "curve" ? 12 : 6)) return true
        }
      }
      for (const shape of note.shapes ?? []) {
        const pad = (shape.strokeWidth ?? 1.5) * scale / 2
        if (shape.kind === "path") {
          // Known trend strokes can share the plot. Withhold for an
          // arbitrary path or filled ribbon whose extent is unknown.
          if (!shape.polyline) return true
          for (let i = 1; i < shape.polyline.length; i++) {
            const a = shape.polyline[i - 1], b = shape.polyline[i]
            if (nearEdge(a.x * sx, a.y * sy, b.x * sx, b.y * sy, pad)) return true
          }
        } else if (shape.kind === "rect") {
          if (nearBox(shape.x * sx, shape.y * sy, shape.width * sx, shape.height * sy, pad)) return true
        } else if (shape.kind === "circle") {
          if (Math.hypot(x - shape.cx * sx, y - shape.cy * sy) < margin + shape.r * scale + pad) return true
        } else if (nearEdge(shape.x1 * sx, shape.y1 * sy, shape.x2 * sx, shape.y2 * sy, pad + (shape.kind === "arrow" ? 8 : 0))) return true
      }
    }
    if (plan) return false
    for (const segment of scene.segments) {
      for (let i = 0; i < segment.length; i++) {
        const p = segment[i]
        if (Math.hypot(x - p.x * sx, y - p.y * sy) < margin + ink.radius(p.id) * scale) return true
        if (!i || p === to) continue
        const q = segment[i - 1]
        if (nearEdge(p.x * sx, p.y * sy, q.x * sx, q.y * sy, ink.stroke * scale / 2)) return true
      }
    }
    return false
  }

  const sites = plan?.sites ?? [0.5, 2 / 3, 1 / 3].map(t => ({
    x: from.x + t * (to.x - from.x), y: from.y + t * (to.y - from.y), clearance: Infinity
  }))
  for (const site of sites) {
    if (site.clearance * scale < margin) continue
    const x = site.x * sx, y = site.y * sy
    if (blocked(x, y)) continue
    const tip = { x: x + 4 * dx / length, y: y + 4 * dy / length }
    const half = Math.min(3.5, stroke * 0.4)
    const point = (along: number, across: number) =>
      (x + (dx * along - dy * across) / length) / sx + "," + (y + (dy * along + dx * across) / length) / sy
    const shapes = filled ? [{
      kind: "path" as const, stroke: "#334155", strokeWidth: 0.5 / scale, fill: "#ffffff",
      d: "M" + [point(8, 0), point(-1, 5), point(-1, half), point(-7, half),
        point(-7, -half), point(-1, -half), point(-1, -5)].join(" L") + " Z"
    }] : headingLines(tip, { x: dx, y: dy }, 8).map(line => ({
      kind: line.kind, x1: line.x1 / sx, y1: line.y1 / sy, x2: line.x2 / sx, y2: line.y2 / sy,
      strokeWidth: 2.5 / scale
    }))
    const used = new Set(notes.map(a => a.id))
    let id = "path-direction"
    for (let i = 1; used.has(id); i++) id = "path-direction-" + i
    const describe = (id: string) => {
      const state = scene.dataStates && Object.hasOwn(scene.dataStates, id) && scene.dataStates[id]
      return state ? id + " (" + state + ")" : id
    }
    return { id, kind: "direction", origin: "motion", pointId: to.id, x: x / sx, y: y / sy,
      text: "", description: plan?.description ?? "Latest step from " + describe(from.id) + " to " + describe(to.id), shapes,
      color: scene.theme?.colors.annotation ?? "#182c42" }
  }
}
