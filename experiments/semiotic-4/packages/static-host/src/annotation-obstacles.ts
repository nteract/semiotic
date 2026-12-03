import type { StaticScene } from "./types.js"

export interface AnnotationRect { x: number; y: number; width: number; height: number }

/** Conservative coverage of the projected stroke and source points, including disconnected runs. */
export function annotationObstacles(scene: StaticScene): AnnotationRect[] {
  const { width, height } = scene.plotRect
  if (scene.chart === "bar") return scene.bars.map(b => {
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
  for (const segment of scene.segments) {
    for (let i = 0; i < segment.length; i++) {
      const p = segment[i]
      const radius = i > 0 && i < segment.length - 1 ? 4 : 3
      const top = Math.max(0, Math.floor((p.y - radius) / cell))
      const bottom = Math.min(rows, Math.ceil((p.y + radius) / cell))
      for (let row = top; row < bottom; row++) cover(row, p.x - radius, p.x + radius)
      if (!i) continue
      const q = segment[i - 1]
      const a = p.y < q.y ? p : q
      const b = a === p ? q : p
      const first = Math.max(0, Math.floor((a.y - 1) / cell))
      const last = Math.min(rows, Math.ceil((b.y + 1) / cell))
      for (let row = first; row < last; row++) {
        if (a.y === b.y) {
          cover(row, Math.min(a.x, b.x) - 1, Math.max(a.x, b.x) + 1)
        } else {
          const t0 = (Math.max(a.y, row * cell - 1) - a.y) / (b.y - a.y)
          const t1 = (Math.min(b.y, (row + 1) * cell + 1) - a.y) / (b.y - a.y)
          const left = a.x + t0 * (b.x - a.x)
          const right = a.x + t1 * (b.x - a.x)
          cover(row, Math.min(left, right) - 1, Math.max(left, right) + 1)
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
