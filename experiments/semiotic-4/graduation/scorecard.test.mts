import test from "node:test"
import assert from "node:assert/strict"
import { affected } from "./affected.mts"
import { frame } from "./fixtures.mts"
import { inspect } from "./metrics.mts"
import { decide, selectFamilies, type Score } from "./scorecard.mts"

const base = (): Score => ({
  gaps: [3, 2],
  hardViolations: [],
  displacement: 10,
  p99Ns: [220, 230],
  samples: [320, 320]
})

test("graduation needs hard validity, a strict gain, and p99 parity simultaneously", () => {
  const original = base()
  assert.deepEqual(decide(original, { ...base(), gaps: [3, 1] }), [])
  assert.deepEqual(decide(original, { ...base(), displacement: 9 }), [])
  for (const bad of [
    base(),
    { ...base(), p99Ns: [200, 200] },
    { ...base(), gaps: [2, 1], hardViolations: ["clipped"] },
    { ...base(), gaps: [2, 1], p99Ns: [221, 200] },
    { ...base(), p99Ns: [0, 0] },
    { ...base(), gaps: [1, NaN] },
    { ...base(), samples: [320] },
    { ...base(), gaps: [1, 1], displacement: Infinity }
  ])
    assert.notEqual(decide(original, bad).length, 0)
})

test("the axis scorecard checks marks independently of solver claims", () => {
  const input = frame("axis-labels", true)
  const fake = { plan: 0, selected: [1, 2, 2], count: 7, score: 9999 }
  const result = inspect("axis-labels", input, fake)
  assert.ok(result.hardViolations.includes("required tick omitted"))
  assert.ok(result.hardViolations.includes("overlapping tick labels"))
  assert.ok(result.hardViolations.some((v) => v.includes("duplicate")))
})

test("an annotation that hides a data point fails even with a reported zero score", () => {
  const input = {
    bounds: { x: 0, y: 0, width: 100, height: 100 },
    gap: 4,
    obstacles: [{ x: 25, y: 25, width: 3, height: 3 }],
    labels: [{ id: "station", x: 21, y: 40, width: 20, height: 12 }]
  }
  const result = inspect("annotations", input, {
    placements: [
      {
        id: "station",
        rect: { x: 25, y: 24, width: 20, height: 12 },
        dataOverlap: 0,
        score: [0, 0, 0, 0, 0]
      }
    ]
  })
  assert.ok(
    result.hardViolations.includes("label occludes data or reserved text")
  )
})

test("derive families from trusted base policy and reject uncovered solver surfaces", () => {
  const path = (s: string) => "experiments/semiotic-4/crates/" + s
  assert.deepEqual(affected([path("network/src/dag_optimal.rs")]), [
    "layered-dag",
    "sankey"
  ])
  assert.deepEqual(affected([path("physics/src/placement.rs")]), ["physics"])
  assert.deepEqual(affected([path("network/tests/dag.rs"), "README.md"]), [])
  assert.throws(
    () => affected([path("network/src/new_solver.rs")]),
    /unclassified/
  )
  assert.throws(() => affected([path("new-chart/src/lib.rs")]), /unclassified/)
  assert.throws(() => affected([path("physics/src/galton.rs")]), /unclassified/)
  assert.throws(() => selectFamilies("process,typo"))
  assert.throws(() => selectFamilies("process,process"))
})
