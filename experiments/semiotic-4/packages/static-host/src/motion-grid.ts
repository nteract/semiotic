import type { AnnotationRect } from "./annotation-obstacles.js"
import { arrowHead, type MarkShape } from "@semiotic-experiment/host-core/core/marks.js"

// A conservative raster of the *stroke*, including the open arrowhead.
// A long diagonal should not reserve its entire bounding rectangle. Mark
// occupancy uses a difference array so a large bar costs four writes.
export function motionGrid(width: number, height: number, obstacles: readonly AnnotationRect[], pixelsPerUnit: number) {
  const cell = Math.max(4, Math.min(16384, 4 / pixelsPerUnit), Math.ceil(Math.max(width, height) / 256))
  const col = (x: number) => Math.floor(x / cell)
  const stride = col(width) + 2
  const counts = new Int32Array(stride * (col(height) + 2))
  function bounds(r: AnnotationRect) {
    if (![r.x, r.y, r.width, r.height, r.x + r.width, r.y + r.height].every(Number.isFinite) ||
        r.width < 0 || r.height < 0) throw RangeError("Invalid motion obstacle")
    return { left: col(Math.max(0, r.x)), top: col(Math.max(0, r.y)),
      right: col(Math.min(width, r.x + r.width)), bottom: col(Math.min(height, r.y + r.height)) }
  }
  for (const r of obstacles) {
    const { left, top, right, bottom } = bounds(r)
    if (left > right || top > bottom) continue
    counts[top * stride + left]++
    counts[top * stride + right + 1]--
    counts[(bottom + 1) * stride + left]--
    counts[(bottom + 1) * stride + right + 1]++
  }
  for (let i = 0; i < counts.length; i++) {
    if (i % stride) counts[i] += counts[i - 1]
    if (i >= stride) counts[i] += counts[i - stride] - (i % stride ? counts[i - stride - 1] : 0)
  }
  function cover(shapes: MarkShape[], subjects: AnnotationRect[] = []) {
    const own = subjects.map(bounds)
    const cells = new Set<number>()
    let ink = 0
    function stamp(x: number, y: number, pad: number) {
      const l = col(Math.max(0, x - pad)), r = col(Math.min(width, x + pad))
      const t = col(Math.max(0, y - pad)), b = col(Math.min(height, y + pad))
      for (let row = t; row <= b; row++) for (let c = l; c <= r; c++) {
        const index = row * stride + c
        if (counts[index]) {
          let others = counts[index]
          for (const box of own)
            if (c >= box.left && c <= box.right && row >= box.top && row <= box.bottom) others--
          if (others > 0) return false
        }
        cells.add(index)
      }
      return true
    }
    function segment(x1: number, y1: number, x2: number, y2: number) {
      if (Math.min(x1, x2, y1, y2) < 0 || Math.max(x1, x2) > width || Math.max(y1, y2) > height)
        return "outside"
      const dist = Math.hypot(x2 - x1, y2 - y1)
      ink += dist
      // Up to half a cell between samples, with clearance for the stroke
      // and the maximum error between a sample and a point on the line.
      const steps = Math.max(1, Math.ceil(dist * 2 / cell))
      for (let i = 0; i <= steps; i++) {
        const f = i / steps
        if (!stamp(x1 + f * (x2 - x1), y1 + f * (y2 - y1), Math.max(2, 2 / pixelsPerUnit) + cell / 4)) return "obstacle"
      }
    }
    for (const s of shapes) {
      if (s.kind !== "line" && s.kind !== "arrow") throw TypeError("Expected a motion stroke")
      const blocked = segment(s.x1, s.y1, s.x2, s.y2)
      if (blocked) return blocked
      if (s.kind === "arrow") for (const wing of arrowHead(s) ?? []) {
        const clipped = segment(wing.x, wing.y, s.x2, s.y2)
        if (clipped) return clipped
      }
    }
    let added = 0
    for (const i of cells) if (!counts[i] && (i % stride) * cell < width && Math.floor(i / stride) * cell < height)
      added++
    return { cells, added, cost: Math.ceil(ink) }
  }

  // Hand the same occupied cells to the annotation solver as horizontal
  // runs. Even a checkerboard fits under the solver's 65,536-rectangle cap.
  function reserved(occupants: Map<number, number>, selected: number) {
    const boxes: AnnotationRect[] = []
    const taken = (i: number) => counts[i] || ((occupants.get(i) ?? 0) & selected)
    for (let row = 0; row * cell < height; row++) {
      const y = row * cell
      for (let c = 0; c * cell < width;) {
        const start = c++
        if (!taken(row * stride + start)) continue
        while (c * cell < width && taken(row * stride + c)) c++
        const x = start * cell
        boxes.push({ x, y, width: Math.min(c * cell, width) - x, height: Math.min(cell, height - y) })
      }
    }
    return boxes
  }
  return { cover, reserved, cell }
}
