import assert from "node:assert/strict"
import test from "node:test"
import { suggestChartViews } from "./interop.mjs"

const a = [0, 0, 1, 1], b = [0, 1, 0, 1]
const signals = { a, b, either: [0, 1, 1, 1], both: [0, 0, 0, 1], pair: a.map((x, i) => [x, b[i]]) }
const views = [
  { id: "first", shows: ["a"], cost: 1 },
  { id: "second", shows: ["b"], cost: 1 },
  { id: "map", shows: ["pair"], skills: ["links"], cost: 1 }
]
const options = { signals, views, questions: [{ id: "either", required: true }] }
const run = tweaks => suggestChartViews({ evidence: { ...options, ...tweaks } })

test("the same question can require a pair, one reading, or a lesson", () => {
  const { best, lesson } = run()
  assert.deepEqual(best.views, ["first", "second"])
  assert.deepEqual(best.minimum, { signals: ["a", "b"], essential: ["a", "b"] })
  assert.deepEqual(best.catalogMinimum, { signals: ["pair"], essential: [] })
  assert.equal(best.cheaperRejected, 3)
  assert.deepEqual(best.necessary, [
    { view: "first", question: "either", cases: [0, 2], neededIn: [0, 2] },
    { view: "second", question: "either", cases: [0, 1], neededIn: [0, 1] }
  ])
  assert.deepEqual(lesson.skills, ["links"])
  assert.deepEqual(run({ skills: lesson.skills }).best.views, lesson.views)
  const one = run({ caseIndex: 2 }).best
  assert.deepEqual(one.views, ["first"])
  assert.deepEqual(one.necessary[0].neededIn, [2])
  assert.deepEqual(one.reuseFailure, { question: "either", cases: [0, 1] })
  assert.equal(run({ caseIndex: 0 }).best.reuseFailure, null)
  assert.deepEqual(run({ caseIndex: 3 }).best.catalogMinimum.essential, [])
})

test("reuse keeps current answers, budget, panel count and reader skills fixed", () => {
  const plain = { caseIndex: 2, views: [views[0], views[2]], skills: ["links"] }
  assert.deepEqual(run(plain).best.views, ["first"])
  assert.deepEqual(run(plain).best.reuseFailure, { question: "either", cases: [0, 1] })
  const current = { ...plain, preferReusable: true }
  assert.deepEqual(run(current).best.views, ["map"])
  assert.equal(run(current).best.reuseFailure, null)
  assert.deepEqual(run(current).suggestions[0].views, ["map"])
  assert.deepEqual(run({ ...current, skills: [] }).best.views, ["first"])
  const expensive = { ...views[2], cost: 2 }
  assert.deepEqual(run({ ...current, views: [views[0], expensive] }).best.views, ["first"])
  assert.deepEqual(run({ ...current, views: [views[0], { ...views[2], shows: ["b"] }],
    budget: 1, questions: [{ id: "either" }, { id: "b" }] }).best.covered, ["either"])
  assert.equal(run({ preferReusable: 1 }).diagnostics[0].path, "/evidence/preferReusable")
})

test("separates budget, missing literacy and information loss", () => {
  const low = run({ budget: 1 })
  assert.equal(low.best, null)
  assert.equal(low.reason, "budget")
  assert.equal(low.next.cost, 2)
  assert.equal(low.lesson.cost, 1)
  const missing = run({ views: [views[0], views[2]] })
  assert.equal(missing.reason, "skills")
  assert.deepEqual(missing.witness.cases, [0, 1])
  const blocked = run({ views: [views[0]], caseIndex: 1 })
  assert.equal(blocked.reason, "indistinguishable")
  assert.deepEqual(blocked.witness.cases, [1, 0])
  assert.equal(blocked.lesson, null)
})

test("joint effort pays once per view and credits a question once across all views", () => {
  const questions = [{ id: "a", weight: 3 }, { id: "b", weight: 4 }, { id: "both", weight: 10 }]
  const extra = [...views, { id: "repeat", shows: ["b"], cost: 1 }]
  const result = run({ questions, views: extra, budget: 1 })
  assert.deepEqual(result.best.views, ["second"])
  assert.equal(result.next.weight, 17)
  assert.deepEqual(result.next.views, ["first", "second"])
  assert.equal(run({ questions: [{ id: "a", required: true }, ...questions.slice(1)], budget: 1 }).best.weight, 1)
  const rich = run({ questions, views: [{ id: "full", shows: ["a", "pair", "b"], cost: 1 }] })
  assert.deepEqual(rich.best.minimum, { signals: ["pair"], essential: [] })
  assert.equal(rich.best.weight, 17)
})

test("a lesson answers more or costs less, and never trades away an answer", () => {
  const questions = [{ id: "a", weight: 3 }, { id: "b", weight: 4 }, { id: "both", weight: 10 }]
  const unfamiliar = [views[0], { ...views[1], skills: ["new"] }]
  // The reader can answer one question today. Learning the second view answers all three.
  const more = run({ questions, views: unfamiliar })
  assert.deepEqual(more.best.views, ["first"])
  assert.deepEqual(more.lesson, { views: ["first", "second"], signals: ["a", "b"], cost: 2, weight: 17,
    covered: ["a", "b", "both"], skills: ["new"] })
  assert.deepEqual(run({ questions, views: unfamiliar, skills: ["new"] }).best.views, more.lesson.views)
  // Past the budget it is no lesson, and the cheaper view alone would lose the answer already held.
  assert.equal(run({ questions, views: unfamiliar, budget: 1 }).lesson, null)
  // A lesson that answers more is offered ahead of one that only saves effort.
  const both = run({ budget: 2, questions: questions.slice(0, 2), views: [
    views[0], { ...views[1], cost: 2 }, { ...views[2], cost: 2 },
    { id: "quick", shows: ["b"], skills: ["glance"], cost: 1 }
  ] })
  assert.deepEqual(both.best.views, ["second"])
  assert.deepEqual(both.lesson.views, ["map"])
  assert.deepEqual(both.lesson.skills, ["links"])
  assert.equal(both.lesson.weight, 7)
  // The same answers at the same effort teach nothing worth the lesson.
  assert.equal(run({ questions: [{ id: "a" }], views: [views[0], { id: "alt", shows: ["a"], skills: ["x"], cost: 1 }] }).lesson, null)
})

test("typed observations, invalid case universes and ambiguous requests", () => {
  const distinct = [1, "1", [1], true]
  assert.equal(run({ signals: { ...signals, a: distinct } }).best.cost, 1)
  const broken = new Array(4)
  for (const tweak of [
    { views: [] }, { views: [views[0], views[0]] }, { views: [{ ...views[0], cost: 0 }] },
    { budget: -1 }, { skills: ["a","a"] }, { caseIndex: 4 }, { caseIndex: null },
    { signals: { ...signals, a: [1, 2] } }, { signals: { ...signals, a: broken } },
    { signals: { ...signals, either: [1, 1, 1, 1] } }, { signals: { ...signals, a: [0, 1, null, 3] } },
    { questions: [{ id: "a", required: 1 }] }, { questions: [{ id: "absent" }] },
    { questions: [{ id: "a", weight: 0 }] }, { questions: [{ id: "a" }, { id: "a" }] }
  ]) {
    const r = run(tweak)
    assert.equal(r.diagnostics.length, 1)
    assert.deepEqual(r.suggestions, [])
    assert.ok(!("best" in r))
  }
  assert.equal(suggestChartViews({ evidence: options, insight: {} }).diagnostics[0].code, "UNSUPPORTED_FIELD")
})

test("all four-case Boolean questions agree with direct pair enumeration and independent panel search", () => {
  for (let q = 1; q < 15; q++) {
    const either = a.map((_, i) => (q >> i) & 1)
    const data = { ...signals, either }
    for (const caseIndex of [undefined, 0, 1, 2, 3]) for (const skilled of [false, true]) {
      const valid = []
      for (let mask = 1; mask < 8; mask++) {
        const subset = views.filter((_, i) => mask & (1 << i))
        if (!skilled && subset.includes(views[2])) continue
        const key = i => JSON.stringify(subset.flatMap(v => v.shows.map(k => data[k][i])))
        const ambiguous = either.some((x, i) => (caseIndex === undefined || i === caseIndex) &&
          either.some((y, j) => x !== y && key(i) === key(j)))
        if (!ambiguous) valid.push(subset.map(v => v.id))
      }
      valid.sort((x, y) => x.length - y.length)
      for (const budget of [0, 1, 2, 3]) {
        const r = run({ signals: data, caseIndex, skills: skilled ? ["links"] : [], budget })
        assert.deepEqual(r.diagnostics, [])
        assert.deepEqual(r.best?.views, valid.find(v => v.length <= budget))
      }
    }
  }
})

test("one extra count is needed in exactly ten four-stop timetables, conditional on both other views", async () => {
  const { timetable } = await import("../../examples/express-routes.mjs")
  const { evidence } = timetable(4)
  const solve = settings => suggestChartViews({ evidence: { ...evidence, ...settings } })
  const { signals } = evidence
  const plan = solve({ skills: ["skips"] }).best
  assert.equal(plan.cost, 3)
  const { neededIn } = plan.necessary.find(v => v.view === "Skip one stop")
  assert.equal(neededIn.length, 10)
  // Directly decode each case without consulting the hidden count unless
  // a conflict remains. Equal baseline readings must get the same treatment.
  const displayed = new Map()
  for (const [i, reach] of signals.reachable.entries()) {
    const neighbors = Number(reach[0]) + Number(reach[3]) + Number(reach[5])
    assert.equal(signals.links[i] - neighbors - signals.skips[i], Number(signals.direct[i]))
    const key = JSON.stringify([reach, signals.links[i]])
    const show = neededIn.includes(i)
    if (displayed.has(key)) assert.equal(show, displayed.get(key))
    displayed.set(key, show)
    assert.equal(solve({ caseIndex: i }).best === null, show)
    const other = signals.direct.findIndex((d, j) => d !== signals.direct[i] &&
      JSON.stringify([signals.reachable[j], signals.links[j]]) === key)
    assert.equal(show, other !== -1)
  }
  assert.deepEqual(solve({ skills: ["arcs"] }).best.views, ["Route diagram"])
})
