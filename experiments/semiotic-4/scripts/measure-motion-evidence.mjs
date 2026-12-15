// Run after building packages/static-host. This evaluates drawing constraints,
// not human accuracy. All pairs have the same observation interval and window.
import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { loadInteraction } from "../packages/static-host/dist/index.js"

const engine = await WebAssembly.compile(await readFile(
  new URL("../packages/static-host/dist/semiotic_static_wasm.wasm", import.meta.url)))
const reader = await loadInteraction(engine)
const axes = [[1,0],[1,1],[0,1],[-1,1],[-1,0],[-1,-1],[0,-1],[1,-1]]
function along([x,y], length) {
  const k = length / Math.hypot(x,y)
  return [x*k, y*k]
}
function observation(id, x, y, axis, speed) {
  const [dx, dy] = along(axis, speed)
  return { id, kind: "velocity", radius: 5, samples: [
    { x: x-dx, y: y-dy, atMs: 0 }, { x, y, atMs: 1000 }
  ] }
}
// Coverage is disjoint by construction. Subtract the footprint of the
// unchanged source marks, so thick or diagonal strokes have independent cost.
const area = plan => plan.obstacles.reduce((sum, r) => sum + r.width*r.height, 0)
const results = []
for (const pixelsPerUnit of [0.5, 1, 1.5]) {
  const row = { pixelsPerUnit, pairs: 0, full: 0, adaptive: 0, restored: 0, withheld: 0,
    fullInk: 0, commonInk: 0, fullArea: 0, commonArea: 0, inkRegressions: 0, footprintRegressions: 0 }
  for (const distance of [24, 36, 60, 96]) for (const axis of axes) {
    const [dx, dy] = along(axis, distance)
    for (const u of axes) for (const v of axes) {
      const items = [observation("A", 120, 120, u, 32), observation("B", 120+dx, 120+dy, v, 48)]
      const draw = (kind, minimize) => reader.motionAnnotations({ width: 240, height: 240, items, pixelsPerUnit, minimize,
        limit: 2, questions: [{ kind, id: "pair", subjects: ["A", "B"] }] })
      const baseline = draw("original"), plan = draw("separation")
      const [answer] = plan.evidence.answers
      row.pairs++
      assert.equal(plan.visible.length, answer.covered ? 2 : 0)
      if (answer.covered) row.adaptive++
      else row.withheld++
      if (baseline.visible.length) {
        assert.equal(baseline.visible.length, 2)
        assert.ok(answer.covered, "a feasible full pair must remain feasible")
        const shortest = draw("separation", "ink")
        assert.ok(shortest.selection.used <= baseline.selection.used)
        row.full++
        row.fullInk += baseline.selection.used
        row.commonInk += plan.selection.used
        const marks = area(reader.motionAnnotations({ width: 240, height: 240, items, pixelsPerUnit, limit: 0 }))
        row.fullArea += area(baseline) - marks
        row.commonArea += area(plan) - marks
        assert.equal(plan.selection.addedCells * plan.selection.cellSize**2, area(plan) - marks)
        if (area(shortest) > area(baseline)) row.inkRegressions++
        if (area(plan) > area(baseline)) row.footprintRegressions++
        assert.ok(area(plan) <= area(shortest) && area(plan) <= area(baseline))
      } else if (answer.covered) row.restored++
      if (plan.readings.some(r => r.glyph === "heading")) assert.equal(answer.requires, "heading")
    }
  }
  results.push(row)
}
console.table(results)
