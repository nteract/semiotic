import assert from "node:assert/strict"
import { annotationObstacles } from "../packages/static-host/dist/annotation-obstacles.js"

function footprint(segments, width = 320, height = 160) {
  return annotationObstacles({ chart: "line", plotRect: { width, height }, segments })
}

const contains = (r, x, y) => r.x <= x && x <= r.x + r.width && r.y <= y && y <= r.y + r.height
const styled = annotationObstacles({ chart: "line", plotRect: { width: 320, height: 160 }, segments: [
  [{ id: "first", x: 20, y: 80 }, { id: "last", x: 300, y: 80 }]
] }, { radius: id => id === "first" ? 24 : 3, stroke: 16 })
assert.ok(styled.some(r => contains(r, 20, 58)), "The enlarged first point reserves its full radius")
assert.ok(styled.some(r => contains(r, 140, 87)), "A wide path protects both sides of the stroke")
assert.ok(!styled.some(r => contains(r, 300, 58)), "The other endpoint keeps its own radius")
const a = { x: 0, y: 160 }, b = { x: 320, y: 0 }
const diagonal = footprint([[a, b]])
const occupied = diagonal.reduce((area, r) => area + r.width * r.height, 0)
assert.ok(occupied < 320 * 160 / 10, "A diagonal should leave its empty corners available to labels")
assert.ok(diagonal.some(r => contains(r, 160, 80)))
assert.ok(!footprint([[a], [b]]).some(r => contains(r, 160, 80)), "A missing observation breaks the connecting stroke")

for (const [curve, turn] of [["stepBefore", 20], ["step", 160], ["stepAfter", 300]]) {
  const boxes = annotationObstacles({ chart: "line", curve, plotRect: { width: 320, height: 160 },
    segments: [[{ x: 20, y: 140 }, { x: 300, y: 20 }]] })
  const covered = (x, y) => boxes.some(rect => contains(rect, x, y))
  assert.ok(covered(turn, 80), curve + " protects the vertical stroke")
  assert.ok(covered((20 + turn) / 2, 140) && covered((turn + 300) / 2, 20))
  assert.ok(!covered(90, 110), curve + " leaves the unused diagonal available")
}

let state = 123
function random() {
  state = (Math.imul(1664525, state) + 1013904223) >>> 0
  return state / 2 ** 32
}
let checked = 0
for (const [width, height] of [[320, 160], [1777, 811]]) {
  for (let i = 0; i < 500; i++) {
    const x = random() * width, y = random() * height
    const end = { x: random() * width, y: random() * height }
    const dx = end.x - x, dy = end.y - y, length = Math.hypot(dx, dy)
    const obstacles = footprint([[{ x, y }, end]], width, height)
    for (let j = 0; j < 31; j++) {
      const t = random(), normal = 2 * random() - 1
      const px = x + dx * t - dy / length * normal
      const py = y + dy * t + dx / length * normal
      if (px < 0 || px > width || py < 0 || py > height) continue
      assert.ok(obstacles.some(rect => contains(rect, px, py)), "Projected line ink must fall inside the occupancy cover")
      checked++
    }
  }
}
assert.deepEqual(annotationObstacles({
  chart: "bar", plotRect: { width: 30, height: 20 },
  bars: [{ x: 1, y: 20, width: 9, height: 0, value: 0 }, { x: 11, y: 4, width: 9, height: 10, value: -2 }]
}), [{ x: 1, y: 19, width: 9, height: 1 }, { x: 11, y: 4, width: 9, height: 10 }])
assert.deepEqual(annotationObstacles({
  chart: "bar", orientation: "horizontal", plotRect: { width: 30, height: 20 },
  bars: [{ x: 30, y: 0, width: 0, height: 9, value: 0 }, { x: 1, y: 10, width: 20, height: 9, value: -2 }]
}), [{ x: 29, y: 0, width: 1, height: 9 }, { x: 1, y: 10, width: 20, height: 9 }])
console.log(`${checked} sampled stroke locations covered; 320×160 diagonal covers ${occupied} square units. Gaps and zero-bar ink passed.`)
