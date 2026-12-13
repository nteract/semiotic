import assert from "node:assert/strict"
import test from "node:test"
import { suggestChartViews } from "./interop.mjs"

const base = {
  signals: { x: [0,0,1,1], y: [0,1,0,1], cross: [0,1,1,0] },
  source: ["x"], questions: [{ id: "x", weight: 2 }, { id: "y", weight: 7 }, { id: "cross", weight: 3 }],
  candidates: [{ id: "new", signals: ["y"], cost: 1, pairCost: 4 }]
}
const plan = changes => suggestChartViews({ metaphor: { ...base, ...changes } })

test("credit a joint question once and show the solo counterexample when recommending two views", () => {
  const { suggestions } = plan()
  assert.deepEqual(suggestions.map(r => [r.mode, r.score]), [["pair", 5], ["replace", 4], ["stay", 0]])
  assert.deepEqual(suggestions[0].solo.answers.map(a => a.role), ["lost", "gained", "joint"])
  assert.deepEqual(suggestions[0].solo.answers[2].to, [0, 2])
  assert.equal(suggestions[0].assessment.answers[2].to, null)
  assert.deepEqual(plan({ budget: 1 }).suggestions.map(r => r.mode), ["replace", "stay"])
})

test("the break-even cost equals lost priority plus joint answers plus lost direct readings", () => {
  for (let extra = 0; extra <= 10; extra++) {
    const { suggestions } = plan({
      questions: [{ ...base.questions[0], directWeight: 2 }, ...base.questions.slice(1)],
      candidates: [{ ...base.candidates[0], pairCost: extra }]
    })
    assert.equal(suggestions[0].mode, extra < 7 ? "pair" : "replace")
  }
})

test("hard questions, budget and unavailable skills can rule out every option even at zero priority", () => {
  const { suggestions, rejected } = plan({ budget: 1, questions: [{ id: "cross", required: true, weight: 0 }] })
  assert.equal(suggestions.length, 0)
  assert.deepEqual(rejected.map(c => c.assessment.blocked), [["cross"], ["cross"], []])
  assert.equal(rejected.at(-1).overBudget, true)
  const candidate = { ...base.candidates[0], requires: ["paths"] }
  assert.deepEqual(plan({ candidates: [candidate] }).suggestions.map(r => r.mode), ["stay"])
  assert.equal(plan({ candidates: [candidate], literacy: ["paths"] }).suggestions[0].mode, "pair")
})

test("fail closed on fabricated anchors, malformed costs, unknown fields, and mixed suggestion modes", () => {
  for (const change of [{ cost: -1 }, { signals: ["z"] }, { lesson: { anchor: "x", teaches: [] } }, { costs: 4 }]) {
    const result = plan({ candidates: [{ ...base.candidates[0], ...change }] })
    assert.equal(result.diagnostics.length, 1)
    assert.deepEqual(result.suggestions, [])
  }
  assert.equal(suggestChartViews({ metaphor: base, insight: {} }).diagnostics[0].code, "UNSUPPORTED_FIELD")
})
