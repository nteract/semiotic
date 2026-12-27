import { strict as assert } from "node:assert"
import test from "node:test"
import { readFileSync } from "node:fs"
import { evaluate, studies } from "../examples/metaphor-atlas.mjs"
import { layers, opportunities, repairs, screen, survey } from "../examples/metaphor-census.mjs"

const load = (file: string) => JSON.parse(readFileSync(new URL("../" + file, import.meta.url), "utf8"))

test("screening never assembles facts across layers and counts implications once", () => {
  const { frames } = load("contracts/frame-vocabulary.json")
  const result = screen([
    { id: "a", layers: [["places", "measurements"]] },
    { id: "b", layers: [["places"],["measurements","connections","flows"]] },
    { id: "c", layers: [["places","measurements","connections","flows"]] }
  ], frames, [])
  const fromA = result.lessons.filter(l => l.source === "a")
  assert.deepEqual(fromA, [{ source: "a", target: "c", gains: ["flows"] }])
})

test("the benchmark and coverage claim remain reproducible", () => {
  const { frames } = load("contracts/frame-vocabulary.json")
  const { tasks } = load("contracts/intent-vocabulary.json")
  const { charts } = load("fixtures/frames/handbook.json")
  const fixtures = layers(Object.fromEntries(charts.map(c => [c.path, { matches:
    frames.map(f => ({ frame: f.id, layers: c.layers.filter(l => f.requires.every(k => l.facts.includes(k))).map(l => l.id) }))
  }])))
  const catalog = screen(load("contracts/chart-capabilities.json").charts.map(c => ({id:c.id,layers:[c.readings]})),frames,tasks)
  const handbook = screen(fixtures,frames,tasks)
  assert.deepEqual([catalog,handbook].map(x => [x.pairs,x.overlap,x.retention,x.lessons.length]),
    [[2256,2066,485,223],[3422,2844,792,374]])
  const gaps = opportunities(fixtures, frames)
  assert.deepEqual([gaps.observed, gaps.closed, gaps.edges.length, gaps.ranked.length], [27,575,37,130])
  assert.equal(gaps.ranked[0].shape, "distributions+groups+measurements+sequences")
  assert.equal(gaps.ranked[0].added,4)
  assert.equal(gaps.ranked[1].added,3)
  const weighted = gaps.ranked.sort((a,b) => b.weighted - a.weighted)
  assert.equal(weighted[0].shape, "sequences")
  assert.equal(weighted[0].weighted,14)
  assert.equal(weighted[1].shape, "connections+measurements")
  assert.equal(weighted[1].weighted,13)
})

test("the atlas includes asymmetric comparisons, complementary views and unnamed common readings", () => {
  const pairs = survey()
  assert.equal(studies.reduce((n,s) => n+s.cases.length,0),1471)
  assert.equal(pairs.length,158)
  assert.deepEqual(["extension","contraction","same answers","trade","no named anchor"]
    .map(k => pairs.filter(p => p.status === k).length), [57,57,16,8,20])
  assert.equal(pairs.filter(p => p.roles.joint).length,22)
  assert.equal(pairs.filter(p => !p.roles.shared && p.classes.common > 1).length,4)
  const flows = studies.find(s => s.id === "flows")
  const { classes } = evaluate(flows,0,5)
  assert.equal(new Set(classes.common).size,2)
  for (const [i,rep] of classes.common.entries()) assert.equal(flows.signals.gross[i]%2,flows.signals.gross[rep]%2)
  assert.deepEqual(repairs().find(a => a.id === "window").working, ["start","peak"])
})

test("one pair of disjoint profile tables survives all three pairwise projections", () => {
  const s = studies.find(s => s.id === "profiles")
  const result = evaluate(s,0,1)
  assert.equal(new Set(result.classes.source).size,255)
  const [a,b] = result.answers.find(q => q.id === "all").from
  for (const k of ["ab","bc","ac"]) assert.deepEqual(s.signals[k][a],s.signals[k][b])
  assert.ok(s.cases[a].every((n,i) => n !== s.cases[b][i]))
  assert.equal(new Set(evaluate(s,4,1).classes.source).size,256)
})
