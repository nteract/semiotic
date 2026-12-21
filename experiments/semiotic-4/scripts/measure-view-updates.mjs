// Run with node scripts/measure-view-updates.mjs from experiments/semiotic-4.
// A reader sees fresh values in the same panels. Neither the edit history
// nor the choice of panels can serve as a hidden signal about the answer.
import assert from "node:assert/strict"
import { timetable } from "../examples/express-routes.mjs"
import { suggestChartViews } from "../packages/communication/interop.mjs"

const { stops, pairs, evidence } = timetable(4)
const { signals } = evidence
const cases = signals.edges.map((_, index) => index)
const neighbors = index => pairs.map((_, bit) => index ^ (1 << bit))
const recommend = (skills, caseIndex) => suggestChartViews({ evidence: { ...evidence, skills, caseIndex } }).best

// Adding B→C leaves the answer "no", yet now a different timetable with
// direct A→D service produces the very same two displayed readings.
function timetableIndex(...links) {
  return pairs.reduce((mask, [a, b], bit) => links.includes(stops[a] + stops[b]) ? mask | (1 << bit) : mask, 0)
}
const before = timetableIndex("AB", "AC", "BD")
const after = timetableIndex("AB", "AC", "BD", "BC")
const alternative = timetableIndex("AB", "AD", "BD", "BC")
assert.deepEqual(recommend(["skips"], before).signals, ["reachable", "links"])
assert.equal(signals.direct[before], signals.direct[after])
assert.notEqual(signals.direct[after], signals.direct[alternative])
assert.deepEqual(signals.reachable[after], signals.reachable[alternative])
assert.equal(signals.links[after], signals.links[alternative])
assert.notEqual(signals.skips[after], signals.skips[alternative])

function review(skills) {
  const views = evidence.views.filter(view => (view.skills ?? []).every(skill => skills.includes(skill)))
  // Independently try every readable subset. Ties use registration order.
  const candidates = Array.from({ length: 2 ** views.length }, (_, mask) => {
    const chosen = views.filter((_, i) => mask & (1 << i))
    const cost = chosen.reduce((total, view) => total + view.cost, 0)
    const keys = chosen.flatMap(view => view.shows)
    const reading = cases.map(i => JSON.stringify(keys.map(key => signals[key][i])))
    const sufficient = cases.map(i => cases.every(j =>
      reading[i] !== reading[j] || signals.direct[i] === signals.direct[j]
    ))
    return { views: chosen.map(view => view.id), cost, sufficient }
  }).sort((a, b) => a.cost - b.cost)
  const all = candidates.find(plan => plan.sufficient.every(Boolean))
  assert.ok(all)
  const plans = cases.map(i => {
    const now = candidates.find(plan => plan.sufficient[i])
    const best = recommend(skills, i)
    assert.deepEqual(best.views, now.views)
    assert.equal(best.cost, now.cost)
    const reusable = candidates.find(plan => plan.cost === now.cost && plan.views.length === now.views.length &&
      plan.sufficient.every(Boolean)) ?? now
    const stable = suggestChartViews({ evidence: { ...evidence, skills, caseIndex: i, preferReusable: true } }).best
    assert.deepEqual(stable.views, reusable.views)
    assert.equal(stable.cost, best.cost)
    const nextEdit = candidates.find(plan => plan.sufficient[i] && neighbors(i).every(j => plan.sufficient[j]))
    return { now, reusable, nextEdit, all }
  })

  // Charge each initial timetable once. Losses keep the panels fixed.
  // Switches measure what would change if we replanned instead.
  const summary = {}
  for (const key of ["now", "reusable", "nextEdit", "all"]) {
    let totalCost = 0, lost = 0, unchanged = 0, edits = 0, switches = 0
    for (const i of cases) {
      const plan = plans[i][key]
      totalCost += plan.cost
      for (const j of neighbors(i)) {
        edits++
        if (plan !== plans[j][key]) switches++
        if (plan.sufficient[j]) continue
        lost++
        if (signals.direct[i] === signals.direct[j]) unchanged++
      }
    }
    summary[key] = { totalCost, edits, lost, unchanged, switches }
  }
  console.log(skills.join(" + "))
  console.table(summary)
  return summary
}

function result(totalCost, lost, unchanged, switches) {
  return { totalCost, edits: 384, lost, unchanged, switches }
}
assert.deepEqual(review(["skips"]), {
  now: result(100, 90, 81, 164),
  reusable: result(100, 90, 81, 164),
  nextEdit: result(159, 0, 0, 164),
  all: result(192, 0, 0, 0)
})
assert.deepEqual(review(["skips", "arcs"]), {
  now: result(64, 56, 55, 112),
  reusable: result(64, 0, 0, 0),
  nextEdit: result(64, 0, 0, 32),
  all: result(64, 0, 0, 0)
})
