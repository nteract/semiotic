import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { orchard } from "../../experiments/semiotic-4/examples/orchard.mjs"

export async function buildOrchard(experiment, authorReport) {
  const input = JSON.parse(readFileSync(resolve(experiment, "fixtures/frames/orchard.json"), "utf8"))
  const { composeMarks, partitionMarks, revisitPartition, loadInteraction, loadContinuity } =
    await import(pathToFileURL(resolve(experiment, "packages/static-host/dist/index.js")))
  const wasm = await WebAssembly.compile(readFileSync(resolve(experiment, "packages/static-host/dist/semiotic_static_wasm.wasm")))
  const engine = await loadInteraction(wasm)
  const { width, height } = input
  const box = { x: 0, y: 0, width, height }
  function solve(delivered) {
    const { request, definitions } = orchard(input, delivered)
    const { axis, strips, scene } = authorReport(request)
    const marks = composeMarks(definitions)
    const plan = { axis, strips }
    const layout = partitionMarks(marks, "market", box, new Map([["market", plan]]))
    assert.deepEqual(scene.nodes.map(n => n.id), marks.get("market").subjects)
    for (const n of scene.nodes) {
      const { value, shape } = layout.find(m => m.id === n.id)
      assert.equal(value, n.value)
      for (const [key, want] of Object.entries({ x: n.left, y: n.top, width: n.width, height: n.height }))
        assert(Math.abs(shape[key] - want) < 1e-9, "Native strip projection drifted")
    }
    return { marks, plan, layout }
  }
  const before = solve(false)
  const after = solve(true)
  assert.deepEqual([before.plan.axis, after.plan.axis], ["horizontal", "vertical"])
  const compare = bps => revisitPartition(after.marks, "market", width, height, after.plan, before.plan, bps)
  assert.equal(compare(233).retained, false)
  assert.equal(compare(234).retained, true)
  const kept = partitionMarks(after.marks, "market", box, new Map([["market", before.plan]]))
  // The cuts move, and the figures need recomputing. The questions stay tied to their evidence.
  const reader = await loadContinuity("market", wasm)
  const view = (sourceRevision, ...marks) => reader.publish({ generation: 0, sourceRevision, marks })
  const changes = view(0, before.marks.get("change-plums"))
  const growth = changes.pinReading("change-plums", ["measurements", "sequences"])
  assert.equal(view(0, before.marks.get("line-plums")).traceReading(growth).single, "line-plums")
  const monday = view(0, ...before.layout)
  const bosc = monday.pinReading("bosc", ["hierarchies", "groups", "parts"])
  const later = view(1, after.marks.get("line-plums")).traceReading(growth)
  assert.equal(later.single, null)
  assert.deepEqual(later.candidates[0].changed, ["orderedObservations"])
  const friday = view(1, ...kept)
  assert.equal(friday.traceReading(bosc).single, "bosc")
  const pear = friday.pinReading("bosc", ["parts"])
  const variety = after.marks.get("bosc")
  const market = view(1, { ...variety, bindings: { ...variety.bindings, commonWhole: "market" } })
  const switched = market.traceReading(pear)
  assert.equal(switched.records.single, "bosc")
  assert.equal(switched.single, null)
  assert.deepEqual(switched.candidates[0].changed, ["commonWhole"])
  const leaves = layout => layout.filter(m => m.kind === "reading").map(({ id, shape }) => ({
    id, x: shape.x, y: shape.y, width: shape.width, height: shape.height
  }))
  const measure = layout => engine.stability(leaves(before.layout), leaves(layout))
  const moved = { fresh: measure(after.layout), kept: measure(kept) }
  assert.equal(moved.fresh.matched, 9)
  assert.equal(moved.kept.matched, 9)
  assert(moved.kept.maxDisplacement < moved.fresh.maxDisplacement)
  return { input, before: before.plan, after: after.plan, moved }
}
