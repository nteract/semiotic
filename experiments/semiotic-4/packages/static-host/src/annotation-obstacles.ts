import type { StaticScene } from "./types.js"
import { stepX } from "@semiotic-experiment/host-core/svg-marks.js"

export interface AnnotationRect { x: number; y: number; width: number; height: number }

// Capture the renderer's resolved rules before Canvas consumes the SVG.
// Ordinary unstyled paths need no DOM scan.
export function pathInk(svg: SVGSVGElement, scene: StaticScene) {
  const radius = scene.sizes?.pointRadius ?? scene.theme?.marks.line.pointRadius ?? 3
  let stroke = scene.sizes?.lineWidth ?? scene.theme?.marks.line.width ?? 2
  let lastStroke = stroke
  const radii = new Map<string, number>()
  if (scene.lineRuns || scene.dataStates) {
    for (const mark of svg.querySelectorAll("circle[data-source-id]")) {
      const outline = mark.hasAttribute("stroke") && mark.getAttribute("stroke") !== "none"
        ? Number(mark.getAttribute("stroke-width") ?? 1) / 2 : 0
      radii.set(mark.getAttribute("data-source-id")!, Number(mark.getAttribute("r")) + outline)
    }
    for (const path of svg.querySelectorAll('[data-layer="line"]')) {
      lastStroke = path.getAttribute("stroke") === "none" || Number(path.getAttribute("opacity") ?? 1) === 0 ||
        Number(path.getAttribute("stroke-opacity") ?? 1) === 0 ? 0 : Number(path.getAttribute("stroke-width"))
      stroke = Math.max(stroke, lastStroke)
    }
  }
  return { radius: (id: string) => radii.get(id) ?? radius, stroke, lastStroke }
}

export type PathInk = ReturnType<typeof pathInk>

/** Conservative coverage of the projected stroke and source points, including disconnected runs. */
export function annotationObstacles(scene: StaticScene, ink?: PathInk): AnnotationRect[] {
  const { width, height } = scene.plotRect
  if (scene.chart === "bar") return scene.bars.map(b => {
    if (scene.orientation === "horizontal") {
      const w = b.value === 0 ? Math.min(width, 1) : b.width
      const x = b.value === 0 ? Math.max(0, Math.min(b.x - w / 2, width - w)) : b.x
      return { x, y: b.y, width: w, height: b.height }
    }
    const h = b.value === 0 ? Math.min(height, 1) : b.height
    const y = b.value === 0 ? Math.max(0, Math.min(b.y - h / 2, height - h)) : b.y
    return { x: b.x, y, width: b.width, height: h }
  })

  const cell = Math.max(3, Math.ceil(width / 256), Math.ceil(height / 256))
  const cols = Math.ceil(width / cell), rows = Math.ceil(height / cell)
  const stride = cols + 1
  const ranges = new Int32Array(rows * stride)
  function cover(row: number, left: number, right: number) {
    const start = Math.max(0, Math.floor(left / cell))
    const end = Math.min(cols, Math.ceil(right / cell))
    if (start >= end) return
    ranges[row * stride + start]++
    ranges[row * stride + end]--
  }
  const pad = Math.max(1, (ink?.stroke ?? 2) / 2)
  function coverLeg(x0: number, y0: number, x1: number, y1: number) {
    const first = Math.max(0, Math.floor((Math.min(y0, y1) - pad) / cell))
    const last = Math.min(rows, Math.ceil((Math.max(y0, y1) + pad) / cell))
    for (let row = first; row < last; row++) cover(row, Math.min(x0, x1) - pad, Math.max(x0, x1) + pad)
  }
  for (const segment of scene.segments) {
    for (let i = 0; i < segment.length; i++) {
      const p = segment[i]
      const radius = Math.max(ink?.radius(p.id) ?? 3, i > 0 && i < segment.length - 1 ? 4 : 3)
      const top = Math.max(0, Math.floor((p.y - radius) / cell))
      const bottom = Math.min(rows, Math.ceil((p.y + radius) / cell))
      for (let row = top; row < bottom; row++) cover(row, p.x - radius, p.x + radius)
      if (!i) continue
      const q = segment[i - 1]
      if (q.spline && p.spline) {
        const [, , ax, ay, bx, by] = q.spline
        const [cx, cy, dx, dy] = p.spline
        // A cubic lies in its control hull. Include the two short basis end legs.
        coverLeg(Math.min(ax, bx, cx, dx, q.x, p.x), Math.min(ay, by, cy, dy, q.y, p.y),
          Math.max(ax, bx, cx, dx, q.x, p.x), Math.max(ay, by, cy, dy, q.y, p.y))
        continue
      }
      const x = stepX(scene.curve, q.x, p.x)
      if (x !== undefined) {
        coverLeg(q.x, q.y, x, q.y)
        coverLeg(x, q.y, x, p.y)
        coverLeg(x, p.y, p.x, p.y)
        continue
      }
      const a = p.y < q.y ? p : q
      const b = a === p ? q : p
      const first = Math.max(0, Math.floor((a.y - pad) / cell))
      const last = Math.min(rows, Math.ceil((b.y + pad) / cell))
      for (let row = first; row < last; row++) {
        if (a.y === b.y) {
          cover(row, Math.min(a.x, b.x) - pad, Math.max(a.x, b.x) + pad)
        } else {
          const t0 = (Math.max(a.y, row * cell - pad) - a.y) / (b.y - a.y)
          const t1 = (Math.min(b.y, (row + 1) * cell + pad) - a.y) / (b.y - a.y)
          const left = a.x + t0 * (b.x - a.x)
          const right = a.x + t1 * (b.x - a.x)
          cover(row, Math.min(left, right) - pad, Math.max(left, right) + pad)
        }
      }
    }
  }
  const obstacles: AnnotationRect[] = []
  let previous = new Map<number, AnnotationRect>()
  for (let row = 0; row < rows; row++) {
    const runs = new Map<number, AnnotationRect>()
    let start = 0, count = 0
    for (let col = 0; col <= cols; col++) {
      const next = count + ranges[row * stride + col]
      if (count === 0 && next > 0) start = col
      if (count > 0 && next === 0) {
        const key = start * stride + col
        const rect = previous.get(key)
        const end = Math.min(height, (row + 1) * cell)
        if (rect) {
          rect.height = end - rect.y
          runs.set(key, rect)
        } else {
          const r = { x: start * cell, y: row * cell, width: Math.min(width, col * cell) - start * cell, height: end - row * cell }
          obstacles.push(r)
          runs.set(key, r)
        }
      }
      count = next
    }
    previous = runs
  }
  return obstacles
}
