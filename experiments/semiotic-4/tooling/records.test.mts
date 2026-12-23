import assert from "node:assert/strict"
import test from "node:test"
import { createRecordFrame, tripleWeightRange } from "../packages/layout-feed/record-frame.mjs"
import { advise, auditOverlap, enrollment, studio } from "../examples/record-lessons.mjs"
import { valueKey } from "../packages/host-core/src/request-key.ts"

test("a request compares live frames by identity and the rest of the request by value", () => {
  const frame = createRecordFrame(studio)
  const key = valueKey({ frame, title: "Open studio" })
  frame.push(enrollment())
  assert.equal(valueKey({ title: "Open studio", frame }), key)
  assert.notEqual(valueKey({ title: "Open studio", frame: createRecordFrame({ ...studio, data: enrollment() }) }), key)
  assert.notEqual(valueKey({ frame, title: "Other studio" }), key)
  assert.notEqual(valueKey({ frame, title: "Open studio", showIds: false }), key)
  assert.equal(valueKey({ frame: { x: 1 } }), valueKey({ frame: { x: 1 } }))
  const invalid = { frame, title: () => "not a text value" }
  assert.equal(valueKey(invalid), invalid)
})

test("authored views retain callback identity independently of request field order", () => {
  const mark = () => ({ shape: "point" })
  const request = { nodeMark: mark, id: "key" }
  assert.equal(valueKey(request), valueKey({ id: "key", nodeMark: mark }))
  assert.notEqual(valueKey(request), valueKey({ ...request, nodeMark: () => mark() }))
})

test("all memberships partition records, unordered edges repeat weight only across distinct pairs", () => {
  const frame = createRecordFrame({ sets: ["A", "B", "C", "D"], data: [
    { id: 1, sets: ["C", "A", "B"], weight: 7 }, { id: "1", sets: ["B", "A"] }, { id: 0, sets: [] }
  ] })
  const exclusive = frame.marks("intersections")
  assert.deepEqual(exclusive.map(m => m.members), [[1], ["1"], [0]])
  assert.deepEqual(exclusive.map(m => m.value), [1, 1, 1])
  const links = frame.marks("weighted-network")
  assert.equal(frame.marks("weighted-matrix"), links)
  assert.deepEqual(links.map(m => [m.key, m.value]), [[["A", "B"], 8], [["A", "C"], 7], [["B", "C"], 7]])
  assert.deepEqual(links[0].members, [1, "1"])
  assert.ok(Object.isFrozen(links[0].members))
  assert.ok(Object.isFrozen(frame.rows()[0].sets))
})

test("invalid batches are atomic and source IDs outlive a split, merger and FIFO eviction until reset", () => {
  const data = enrollment()
  const frame = createRecordFrame({ ...studio, capacity: 8, data })
  const original = frame.marks("intersections")
  frame.select("intersections", original[0].id)
  const before = frame.state()
  let calls = 0
  const stop = frame.subscribe(() => calls++)
  for (const bad of [{ sets: ["Clay", "Clay"] }, { sets: ["Noise"] }, { weight: 0 },
    { weight: Number.MAX_SAFE_INTEGER }, { values: [3, NaN, 6] }, { path: ["Make"] }, { id: 0.1 }, { id: "Ada" }]) {
    assert.throws(() => frame.push([enrollment(true)[0], { ...data[1], ...bad }]))
    assert.deepEqual(frame.state(), before)
    assert.equal(frame.marks("intersections"), original)
  }
  assert.equal(calls, 0)
  frame.push(enrollment(true))
  assert.equal(calls, 1)
  assert.deepEqual(frame.marks("intersections")[0].members, ["Eli"])
  assert.deepEqual(frame.state().selection?.members, ["Ada", "Eli"])
  frame.push({ ...data[0], id: "Inez" })
  assert.equal(frame.rows()[0].id, "Bea")
  assert.deepEqual(frame.state().selection?.members, ["Ada", "Eli"])
  stop()
  frame.reset(data)
  assert.deepEqual(frame.state(), { generation: 1, size: 8, sourceRevision: 4, selection: null })
  assert.equal(calls, 2)
})

test("equal pair summaries can hide a different three-way intersection", () => {
  const frame = createRecordFrame({ ...studio, data: enrollment() })
  const paths = frame.marks("trajectories")
  assert.deepEqual(paths[0].members, ["Ada", "Eli"])
  assert.equal(frame.marks("parallel-coordinates").length, 8)
  assert.deepEqual(auditOverlap(frame), { weights: [4,3,2], actual: 2, low: 1, high: 2 })
  frame.push(enrollment(true))
  assert.deepEqual(auditOverlap(frame), { weights: [4,3,2], actual: 1, low: 1, high: 2 })
  assert.deepEqual(frame.marks("trajectories"), paths)
})

test("every feasible value, and only those values, for every triple up to total weight eight", () => {
  for (let n = 0; n <= 8; n++) {
    const seen = new Map<string, Set<number>>()
    for (let t = 0; t <= n; t++) for (let x = 0; x <= n-t; x++)
      for (let y = 0; y <= n-t-x; y++) for (let z = 0; z <= n-t-x-y; z++) {
        const key = [x+t, y+t, z+t].join()
        if (!seen.has(key)) seen.set(key, new Set())
        seen.get(key)!.add(t)
      }
    for (let a = 0; a <= n; a++) for (let b = 0; b <= n; b++) for (let c = 0; c <= n; c++) {
      const possible = seen.get([a,b,c].join())
      if (!possible) assert.throws(() => tripleWeightRange(n, a, b, c))
      else {
        const { low, high } = tripleWeightRange(n, a, b, c)
        assert.deepEqual(Array.from({ length: high-low+1 }, (_, i) => low+i), [...possible])
      }
    }
  }
  const m = Number.MAX_SAFE_INTEGER
  assert.deepEqual(tripleWeightRange(m, m, m, m), { low: m, high: m })
  assert.throws(() => tripleWeightRange(3, -1, 0, 0))
})

test("a reader can leave the matrix behind, unless the old question still matters", () => {
  for (const [goal, kind] of [["all", "intersections"], ["paths", "trajectories"],
    ["measures", "parallel-coordinates"], ["isolated", "weighted-network"]]) {
    const lesson = advise(goal, false, false).suggestions[0]
    assert.equal(lesson.mode, "pair")
    assert.equal(lesson.id, kind)
    const direct = advise(goal, true, false).suggestions[0]
    assert.equal(direct.mode, "replace")
    assert.equal(direct.id, kind)
  }
  assert.equal(advise("paths", true, true).suggestions[0].mode, "pair")
  assert.equal(advise("pairs", true, true).suggestions[0].mode, "stay")
})
