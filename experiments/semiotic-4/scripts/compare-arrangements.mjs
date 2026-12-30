// Synthetic sessions independent of the handbook and planner test catalogs.
// Generate the complete stream once so the actions of a policy cannot influence it.
import assert from "node:assert/strict"
import { rankInsightViews } from "../packages/communication/index.mjs"

function session(seed) {
  function draw(n) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return Math.floor(n * seed / 2 ** 32)
  }
  const atoms = ["amount", "day", "district", "channel", "status"]
  const sample = () => [...new Set([atoms[draw(5)], atoms[draw(5)]])]
  const catalog = Array.from({ length: 7 }, (_, i) => ({
    id: "panel" + i, shows: sample(), cost: 1 + draw(3), skills: [i < 3 ? "bars" : "matrix"]
  }))
  const questions = Array.from({ length: 5 }, (_, i) => ({ id: "q" + i, requires: sample() }))
  let known = [], revision = 0
  return Array.from({ length: 8 }, (_, step) => {
    if (draw(3) === 0) revision++
    const claims = questions.map(q => ({ ...q, strength: 1 + draw(12), key: q.id + "/" + revision }))
    const views = catalog.filter((_, i) => i === 0 || draw(6) !== 0)
    const weights = Object.fromEntries(claims.map(c => [c.id, draw(11)]))
    const visit = { weights, known, budget: 2 + draw(6), skills: step < 3 ? ["bars"] : ["bars", "matrix"] }
    known = claims.filter(() => draw(3) === 0).map(c => c.key)
    return { claims, views, visit, required: draw(4) === 0 ? [claims[draw(5)].id] : [] }
  })
}

const sessions = Array.from({ length: 128 }, (_, i) => session(0x532da3 + i))
for (const policy of ["effort-tie", 0, 1, 5, 10, 20]) {
  let answerLoss = 0, changes = 0, sacrificed = 0, infeasible = 0, effort = 0
  for (const series of sessions) {
    let previous = []
    for (const input of series) {
      const { ranked } = rankInsightViews({ ...input, previous, switchCost: Number(policy) || 0 })
      if (!ranked.length) {
        infeasible++
        changes += previous.length
        previous = []
        continue
      }
      if (policy === "effort-tie") ranked.sort((a, b) => a.answerLoss - b.answerLoss || a.effort - b.effort ||
        a.views.length - b.views.length)
      const [next] = ranked
      assert(input.required.every(id => next.supported.includes(id)) && next.effort <= input.visit.budget)
      answerLoss += next.answerLoss
      effort += next.effort
      changes += next.changes
      if (ranked.some(item => item.answerLoss < next.answerLoss)) sacrificed++
      previous = next.views
    }
  }
  console.log(JSON.stringify({ policy, answerLoss, changes, effort, sacrificed, infeasible }))
}
