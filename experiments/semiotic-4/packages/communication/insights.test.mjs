import test from "node:test"
import assert from "node:assert/strict"
import { planInsightViews, rankInsightViews, suggestChartViews } from "./index.mjs"
import { long, wide, readers, itinerary, source } from "../../examples/ferries.mjs"

const initial = { weights: { reversal: 10 }, skills: ["bars", "shares"], budget: 3 }
const ask = (data = long, visits = [initial], scope = source) =>
  suggestChartViews({ ...data, insight: { source: scope, visits } })
const key = (result, id) => result.claims.find(c => c.id === id).key
const rows = () => structuredClone(long.rows)

test("wide and long forms preserve claims and decisions, with different row provenance", () => {
  const a = ask(), b = ask(wide)
  assert.deepEqual(a.claims, b.claims)
  assert.deepEqual(a.suggestions, b.suggestions)
  assert.deepEqual(a.groups.map(g => [g.success, g.total, g.exceptions]), [[67, 100, 33], [156, 200, 44]])
  assert.deepEqual(a.groups[0].cells[0].ids, ["G1/Open sea", "G2/Open sea"])
  assert.deepEqual(b.groups[0].cells[0].ids, ["G1", "G2"])
  assert.deepEqual(ask({ ...long, rows: rows().reverse() }).claims, a.claims)
  assert.equal(a.reversal, true)
  assert.deepEqual(a.history[0].best.plan, { views: ["overall-bars", "paired-bars", "share-stacks"], cost: 3 })
  assert.deepEqual(a.history[0].best.bridge, { view: "mix-lines", skills: ["mix-lines"], cost: 2, minimumPriority: 3 })
  assert.equal(ask(long, [{ ...initial, budget: 2 }]).history[0].best, null)
})

test("same evidence, three readers, learning and remembering vary independently", () => {
  const results = readers.map(r => ask(long, itinerary(r, ask().claims)).history)
  assert.deepEqual(results.map(h => h.map(t => t.best.id)), [
    ["overall", "reversal", "reversal", "within"],
    ["exceptions", "within", "reversal", "exceptions"],
    ["reversal", "exceptions", "overall", "within"]
  ])
  const reversal = t => t.suggestions.find(c => c.id === "reversal")
  assert.deepEqual(results[0].map(t => reversal(t).score), [10, 70, 80, 5])
  assert.deepEqual(results[0][2].best.plan.views, ["mix-lines"])
  assert.equal(reversal(results[1][1]).plan, null)
  const known = [key(ask(), "reversal")]
  const recall = { ...initial, known }
  assert.equal(ask(wide, [recall]).suggestions.find(s => s.id === "reversal").familiar, true)
  const changed = rows()
  changed[0].onTime++
  for (const result of [ask({ ...long, rows: changed }, [recall]), ask(long, [recall], "May")])
    assert.equal(result.history[0].best.familiar, false)
  assert.deepEqual(ask(long, [initial, initial]).history, [ask().history[0], ask().history[0]])
})

test("ties or conflicting directions cannot witness a strict reversal", () => {
  for (const onTime of [17, 15]) {
    const changed = rows()
    changed[0].onTime = onTime
    const result = ask({ ...long, rows: changed })
    assert.equal(result.reversal, false)
    assert.ok(!result.suggestions.some(s => s.id === "reversal"))
    assert.equal(result.history[0].best, null)
  }
})

test("cross products classify subpixel differences without offering them as visible wins", () => {
  const n = 2 ** 51
  const data = structuredClone(wide)
  data.rows = [
    { boat: "1", line: "Gull", seaOn: n, sea: 2*n-1, portOn: 1, port: 1 },
    { boat: "2", line: "Tern", seaOn: n+1, sea: 2*n+1, portOn: n-1, port: n }
  ]
  assert.equal(n/(2*n-1), (n+1)/(2*n+1))
  const result = ask(data)
  assert.equal(result.reversal, true)
  assert.equal(result.history[0].best, null)
})

test("minimum priority is the exact switch point across visits, including ties and unaffordable views", () => {
  for (const reader of readers) {
    for (const visit of itinerary(reader, ask().claims)) {
      for (const candidate of ask(long, [visit]).suggestions) {
        function first(extra = []) {
          const visits = Array.from({ length: 11 }, (_, priority) => ({ ...visit,
            skills: [...visit.skills, ...extra], weights: { ...visit.weights, [candidate.id]: priority } }))
          const wins = ask(long, visits).history.map(t => t.best?.id === candidate.id)
          const start = wins.indexOf(true)
          assert.ok(start < 0 || wins.slice(start).every(Boolean))
          return start < 0 ? null : start
        }
        assert.equal(candidate.minimumPriority, first())
        if (candidate.bridge) assert.equal(candidate.bridge.minimumPriority, first(candidate.bridge.skills))
      }
    }
  }
  const buyer = itinerary(readers[0], [])[1]
  const [now, after] = ask(long, [buyer, { ...buyer, skills: [...buyer.skills, "mix-lines"] }]).history
  assert.equal(now.best.minimumPriority, 8)
  assert.equal(after.best.minimumPriority, 7)
})

test("an acquired skill can open a cheaper rival that prevents the expected win", () => {
  const claims = ["a", "b"].map(id => ({ id, key: id, strength: 10, requires: [id] }))
  const views = [
    { id: "first", cost: 2, skills: ["expert"], shows: ["a"] },
    { id: "second", cost: 1, skills: ["expert"], shows: ["b"] }
  ]
  const [visit] = planInsightViews({ claims, views, visits: [{ weights: { a: 9, b: 10 }, skills: [], budget: 3 }] })
  assert.equal(visit.best, null)
  assert.equal(visit.suggestions[0].bridge.minimumPriority, null)
  assert.equal(visit.suggestions[1].bridge.minimumPriority, 8)
})

test("invalid source grids and reader settings fail closed", () => {
  const change = patch => ({ ...long, rows: [{ ...long.rows[0], ...patch }, ...rows().slice(1)] })
  const code = result => {
    assert.deepEqual(result.suggestions, [])
    return result.diagnostics[0].code
  }
  for (const bad of [null, 41, -1, 2.2, "4", NaN]) assert.equal(code(ask(change({ onTime: bad }))), "INVALID_COUNT")
  assert.equal(code(ask(change({ trips: Number.MAX_SAFE_INTEGER }))), "COUNT_OVERFLOW")
  assert.equal(code(ask(change({ tripSet: long.rows[1].tripSet }))), "DUPLICATE_ID")
  assert.equal(code(ask({ ...long, rows: rows().slice(0, 5) })), "EMPTY_CELL")
  assert.equal(code(ask({ ...long, fields: { ...long.fields, total: "onTime" } })), "INVALID_BINDING")
  assert.equal(code(ask(long, [{ ...initial, weights: { reversal: 11 } }])), "INVALID_VALUE")
  assert.equal(code(ask(long, [])), "INVALID_HISTORY")
  assert.equal(code(ask(long, [{ ...initial, weights: { fiction: 3 } }])), "UNSUPPORTED_FIELD")
})

test("generic planner agrees with independent recursive cover search at every budget and skill set", () => {
  const views = [
    { id: "dots", shows: ["rank"], cost: 1, skills: [] },
    { id: "repeat", shows: ["rank"], cost: 1, skills: [] },
    { id: "net", shows: ["ties"], cost: 2, skills: ["links"] },
    { id: "matrix", shows: ["rank", "ties"], cost: 2, skills: ["cells"] }
  ]
  const claims = [{ id: "bridge", key: "net/1", requires: ["rank", "ties"], strength: 10 }]
  const visits = [[], ["links"], ["cells"], ["cells", "links"]].flatMap(skills =>
    Array.from({ length: 6 }, (_, budget) => ({ weights: { bridge: 10 }, skills, budget })))
  const plans = planInsightViews({ claims, views, visits })
  for (const [i, { skills, budget }] of visits.entries()) {
    function minimum(needs, left) {
      if (!needs.length) return 0
      return Math.min(...views.filter(v => left >= v.cost && v.skills.every(s => skills.includes(s)) &&
        v.shows.includes(needs[0])).map(v => v.cost + minimum(needs.filter(n => !v.shows.includes(n)), left - v.cost)))
    }
    assert.equal(plans[i].best?.plan.cost ?? Infinity, minimum(["rank", "ties"], budget))
  }
  assert.deepEqual(plans[9].best.plan.views, ["dots", "net"])
  assert.throws(() => planInsightViews({ claims, visits, views: Array(13).fill(views[0]) }))
})

test("every feasible arrangement matches an independent search across visits", () => {
  const claims = [
    { id: "gap", key: "now", requires: ["a", "b"], strength: 7 },
    { id: "total", key: "volume", requires: ["c"], strength: 3 }
  ]
  const views = [
    { id: "one", shows: ["a"], skills: [], cost: 1 },
    { id: "two", shows: ["b"], skills: [], cost: 1 },
    { id: "all", shows: ["a", "b", "c"], skills: ["matrix"], cost: 3 },
    { id: "sum", shows: ["c"], skills: [], cost: 2 }
  ]
  const subsets = views.reduce((xs, v) => xs.concat(xs.map(s => [...s, v])), [[]])
  for (const budget of [0, 2, 3, 6]) for (const known of [["now"], ["then"]])
    for (const skills of [[], ["matrix"]]) for (const required of [[], ["total"], ["gap", "total"]])
      for (const switchCost of [0, 4, 20]) {
        const previous = ["retired", "sum"]
        const visit = { skills, known, budget, weights: { gap: 5, total: 4 } }
        const { ranked, best } = rankInsightViews({ claims, views, visit, previous, required, switchCost })
        const expected = []
        for (const set of subsets) {
          const effort = set.reduce((n, item) => n + item.cost, 0)
          if (effort > budget || (!skills.length && set.includes(views[2]))) continue
          const facts = new Set(set.flatMap(v => v.shows))
          const gap = facts.has("a") && facts.has("b"), total = facts.has("c")
          if (required.includes("gap") && !gap || required.includes("total") && !total) continue
          const loss = (gap ? 0 : known[0] === "now" ? 8 : 35) + (total ? 0 : 12)
          const changes = set.length + 2 - (set.includes(views[3]) ? 2 : 0)
          expected.push([loss + changes * switchCost, loss, changes, effort, set.length, set.map(v => v.id)])
        }
        expected.sort((a, b) => a[0]-b[0] || a[1]-b[1] || a[2]-b[2] || a[3]-b[3] || a[4]-b[4])
        assert.deepEqual(ranked.map(a => [a.loss, a.answerLoss, a.changes, a.effort, a.views.length, a.views]), expected)
        assert.equal(best, ranked[0] ?? null)
        if (best) assert(best.removed.includes("retired"))
      }
  const args = { claims, views, visit: { weights: {}, budget: 3, skills: [] } }
  assert.deepEqual(rankInsightViews(args).best.views, [])
  for (const bad of [{ switchCost: -1 }, { switchCost: 0.5 }, { previous: ["one", "one"] }, { required: ["unknown"] }])
    assert.throws(() => rankInsightViews({ ...args, ...bad }))
})
