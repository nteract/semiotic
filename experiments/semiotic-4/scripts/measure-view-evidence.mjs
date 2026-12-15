// Run after building static-host. Each study is a finite universe of
// possible tables, with its own observation contracts and no learned costs.
import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { studies } from "../examples/metaphor-atlas.mjs"
import { partialViews } from "../examples/alternative-views.mjs"
import { suggestChartViews } from "../packages/communication/interop.mjs"
import { loadInteraction } from "../packages/static-host/dist/index.js"

const reader = await loadInteraction(await WebAssembly.compile(await readFile(
  new URL("../packages/static-host/dist/semiotic_static_wasm.wasm", import.meta.url))))

function compare(evidence) {
  const result = suggestChartViews({ evidence })
  assert.deepEqual(result.diagnostics, [])
  assert.deepEqual(result, suggestChartViews({ evidence }, reader))
  const { views, signals, caseIndex } = evidence
  function check({ question, cases: [a, b] }, ids) {
    if (caseIndex !== undefined) assert.equal(a, caseIndex)
    assert.notDeepEqual(signals[question][a], signals[question][b])
    for (const view of views) if (ids.includes(view.id)) {
      for (const key of view.shows) assert.deepEqual(signals[key][a], signals[key][b])
    }
  }
  if (result.best) {
    const { necessary, views: chosen } = result.best
    for (const pair of necessary) check(pair, chosen.filter(id => id !== pair.view))
  } else {
    assert.equal(result.reason, "indistinguishable")
    check(result.witness, views.map(v => v.id))
  }
  return result.best
}
const counts = { questions: 0, noPartialViews: 0, recovered: 0, impossible: 0, snapshots: 0,
  snapshotOnly: 0, fewerViews: 0, reusable: 0 }
for (const study of studies) for (const id of Object.keys(study.labels)) {
  counts.questions++
  const evidence = partialViews(study, id)
  if (!evidence) { counts.noPartialViews++; continue }
  const plan = compare(evidence)
  if (plan) {
    assert.ok(plan.cost >= 2)
    console.log(study.id, id, plan.views.join(" + "))
    counts.recovered++
  } else counts.impossible++
  for (const caseIndex of study.cases.keys()) {
    const snapshot = compare({ ...evidence, caseIndex })
    counts.snapshots++
    if (!plan && snapshot) counts.snapshotOnly++
    if (plan) {
      assert.ok(snapshot && snapshot.cost <= plan.cost)
      if (snapshot.cost < plan.cost) counts.fewerViews++
    }
    if (snapshot && !snapshot.reuseFailure) counts.reusable++
    if (snapshot && (!plan || snapshot.cost < plan.cost)) assert.ok(snapshot.reuseFailure)
  }
}
console.log(counts)
