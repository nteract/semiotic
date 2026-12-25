import test from "node:test"
import assert from "node:assert/strict"
import { chartCapabilities, suggestChartViews } from "./index.mjs"
import { grid, studies } from "../../examples/insight-tables.mjs"

const skills = ["bars", "lines", "dots", "boxes", "trees", "treemaps", "networks", "maps", "scatterplots"]
const ask = (kind, fields, rows, visit = {}) => suggestChartViews({ rows, fields,
  insight: { kind, source: "test", visits: [{ weights: {}, skills, budget: 12, ...visit }] } })
const ids = result => result.claims.map(claim => claim.id)
const found = (result, id) => result.claims?.find(claim => claim.id === id)
const refused = result => {
  assert.deepEqual(result.suggestions, [])
  assert.equal(result.history, undefined)
  return result.diagnostics[0].code
}
const line = values => ask("trend", { id: "id", time: "t", value: "v" }, values.map((v, i) => ({ id: "r" + i, t: i, v })))

// Deterministic draws, so a failure can be replayed.
function draws(seed) {
  return limit => (seed = Math.imul(seed ^ seed >>> 15, 2246822519) + 0x9e3779b9 | 0, (seed >>> 0) % limit)
}

for (const { kind, finding, fields, rows, lookalikes } of studies) {
  test(`${kind}: ${finding} holds in its table and not in the look-alikes`, () => {
    const visit = { weights: { [finding]: 10 } }
    const result = ask(kind, fields, rows, visit)
    assert.deepEqual(result.diagnostics, [])
    const claim = found(result, finding)
    assert.ok(claim, "Expected " + finding + ", found " + ids(result))
    assert.ok(claim.strength > 0 && claim.strength <= 100)
    assert.ok(claim.ids.length && claim.ids.every(id => rows.some(row => row.id === id)))
    assert.equal(result.history[0].best.id, finding)
    // The recommended charts have to carry every fact the claim depends on.
    const shown = result.history[0].best.plan.views.flatMap(id => result.views.find(v => v.id === id).shows)
    assert.ok(claim.requires.every(fact => shown.includes(fact)))
    for (const [name, other] of Object.entries(lookalikes)) {
      const near = ask(kind, fields, other, visit)
      assert.deepEqual(near.diagnostics, [], name)
      assert.equal(found(near, finding), undefined, name + " should not count as " + finding)
      assert.equal(near.history[0].best, null, name)
      assert.ok(near.suggestions.every(s => s.id !== finding))
    }
  })

  test(`${kind}: ${finding} ignores row order and units, and reopens when the numbers change`, () => {
    const claim = found(ask(kind, fields, rows), finding)
    assert.equal(found(ask(kind, fields, [...rows].reverse()), finding).key, claim.key)
    const numeric = ["value", "before", "after", "count", "y"].filter(name => typeof rows.at(-1)[name] === "number")
    const scaled = rows.map(row => ({ ...row, ...Object.fromEntries(numeric.map(name =>
      [name, row[name] === null ? null : Number(row[name] + "e-3")])) }))
    const small = found(ask(kind, fields, scaled), finding)
    assert.equal(small.strength, claim.strength)
    const again = ask(kind, fields, rows, { weights: { [finding]: 10 }, known: [claim.key] })
    assert.equal(again.suggestions.find(s => s.id === finding).familiar, true)
    const moved = ask(kind, fields, scaled, { weights: { [finding]: 10 }, known: [claim.key] })
    // R², shares and separated routes don't depend on the unit. Other findings are new.
    assert.equal(moved.suggestions.find(s => s.id === finding).familiar, small.key === claim.key)
    const invariant = ["groups-reverse", "one-record-decides", "only-connector", "area-misleads", "one-leaf-carries"]
    assert.equal(small.key === claim.key, invariant.includes(finding))
  })
}

test("every recommended component is a real v4 chart", () => {
  const known = new Set(chartCapabilities({ includeFrames: true }).map(c => c.component))
  for (const { kind, fields, rows } of studies)
    for (const { component } of ask(kind, fields, rows).views) assert.ok(known.has(component), component)
})

test("decimal ties stay ties and extreme ranges are refused", () => {
  const items = rows => ask("comparison", { id: "id", item: "item", before: "before", after: "after" }, rows)
  // 0.1 + 0.2 exceeds 0.3 in binary.
  const tied = items([{ id: "1", item: "A", before: 1, after: 0.1 }, { id: "2", item: "A", before: 0, after: 0.2 },
    { id: "3", item: "B", before: 2, after: 0.3 }])
  assert.equal(found(tied, "largest"), undefined)
  assert.equal(found(line([0.1, 0.3, 0.2, 0.1]), "change"), undefined)
  assert.equal(found(line([1e-7, 2e-7, 3e-7]), "change").facts.change, 2e-7)
  assert.equal(found(line([1e21, 2e21, 3e21]), "change").facts.change, 2e21)
  assert.equal(refused(line([1e-200, 1, 1e200])), "NUMBER_SPAN")
  assert.equal(found(line([-0, 0, 1]), "change").facts.from.value, 0)
  // One part in 10^15 is a difference in the table, and rounds down to no points.
  const close = found(line([1, 5, 1.000000000000001]), "change")
  assert.equal(close.strength, 0)
})

test("incomplete rows are listed, and refused where they could change a leader", () => {
  const gap = line([20, 21, null, 20, 41, 40, 42])
  assert.deepEqual(gap.omitted, ["r2"])
  assert.ok(found(gap, "step"))
  assert.equal(refused(ask("comparison", { id: "id", item: "i", before: "b", after: "a" },
    [{ id: "1", i: "A", b: 1, a: 2 }, { id: "2", i: "B", b: 1, a: null }])), "INVALID_AMOUNT")
  const links = [{ id: "1", s: "A", t: "B", v: 1 }, { id: "2", s: "B", t: "C", v: null }]
  const fields = { id: "id", source: "s", target: "t" }
  assert.equal(refused(ask("network", { ...fields, value: "v" }, links)), "INVALID_AMOUNT")
  assert.equal(found(ask("network", fields, links), "only-connector").facts.node, "B")
})

test("malformed tables return a diagnostic and no finding", () => {
  const tree = { id: "id", parent: "p", value: "v" }
  const nodes = rows => refused(ask("hierarchy", tree, rows.map(([id, p, v]) => ({ id, p, v }))))
  assert.equal(nodes([["a", "b", null], ["b", "a", null]]), "CYCLE")
  assert.equal(nodes([["r", null, null], ["x", "r", 1], ["a", "b", null], ["b", "a", null]]), "CYCLE")
  assert.equal(nodes([["r", null, null], ["a", "gone", 1]]), "MISSING_PARENT")
  assert.equal(nodes([["r", null, 9], ["a", "r", 1]]), "INVALID_AMOUNT")
  assert.equal(nodes([["r", null, null], ["a", "r", -1]]), "INVALID_AMOUNT")
  const time = { id: "id", time: "t", value: "v" }
  const row = (id, t, v) => ({ id, t, v })
  assert.equal(refused(ask("trend", time, [row("a", 1, 1), row("b", 1, 2), row("c", 2, 3)])), "REPEATED_TIME")
  assert.equal(refused(ask("trend", time, [row("a", 1, 1), row("a", 2, 2), row("c", 3, 3)])), "DUPLICATE_ID")
  assert.equal(refused(ask("trend", time, [row("a", 1, 1)])), "TOO_FEW_READINGS")
  assert.equal(refused(ask("trend", { id: "id", time: "t" }, [])), "MISSING_FIELD")
  assert.equal(refused(ask("trend", { ...time, value: "t" }, [])), "INVALID_BINDING")
  assert.equal(refused(ask("trend", { ...time, group: "g" }, [])), "UNSUPPORTED_FIELD")
  assert.equal(refused(ask("weather", time, [])), "UNKNOWN_INSIGHT")
  assert.equal(refused(ask("toString", time, [])), "UNKNOWN_INSIGHT")
  const region = { id: "id", region: "r", count: "c", base: "b" }
  assert.equal(refused(ask("map", region, [{ id: "1", r: "A", c: 1, b: 0 }, { id: "2", r: "B", c: 1, b: 1 }])), "INVALID_AMOUNT")
  assert.equal(refused(ask("map", region, [{ id: "1", r: "A", c: 1, b: 1 }, { id: "2", r: "A", c: 1, b: 1 }])), "REPEATED_REGION")
  assert.equal(refused(ask("trend", time, [1, 2, 3].map(t => row("r" + t, t, t)), { weights: { reversal: 2 } })), "UNSUPPORTED_FIELD")
})

test("group limits are stated, and the longest names still fit a key", () => {
  const fields = { id: "id", x: "x", y: "y", group: "g" }
  // Each group falls and the whole rises, with quotes that double when encoded and amounts near the digit limit.
  const rows = count => Array.from({ length: count * 3 }, (_, i) => {
    const g = Math.floor(i / 3), step = i % 3
    return { id: "r" + i, g: '"'.repeat(118) + String(g).padStart(2, "0"), x: g * 1e14 + step * 0.1, y: g * 1e14 - step * 0.1 }
  })
  assert.ok(found(ask("relationship", fields, rows(12)), "groups-reverse").key.length <= 8192)
  assert.equal(refused(ask("relationship", fields, rows(13))), "TOO_MANY_GROUPS")
})

test("a box plot is never offered as the way to see two clusters", () => {
  const { fields, rows } = studies.find(s => s.finding === "clusters")
  const result = ask("distribution", fields, rows, { weights: { clusters: 10 }, skills: ["bars", "boxes"] })
  assert.equal(result.history[0].best, null)
  assert.equal(result.suggestions.find(s => s.id === "clusters").bridge.view, "swarm")
})

test("steps, turns and spikes agree with direct searches of short series", () => {
  const draw = draws(7)
  const seen = { step: 0, turn: 0, spike: 0 }
  const span = v => Math.max(...v) - Math.min(...v)
  for (let run = 0; run < 1500; run++) {
    const jump = draw(3) * 8
    const v = Array.from({ length: 6 + draw(4) }, (_, i) => draw(5) + (i > 3 ? jump : 0))
    if (!draw(3)) v[draw(v.length)] += 20
    // One series in four bends, with ripples that may or may not undo the bend.
    if (run % 4 === 0) {
      const top = 1 + draw(v.length - 3), height = 4 + draw(12), sign = draw(2) ? 1 : -1
      v.forEach((_, i) => { v[i] = sign * Math.max(0, height - 3 * Math.max(0, top - i, i - top - 1)) + draw(1 + draw(4)) })
    }
    const result = line(v)
    let step = null, turn = 0, spike = 0
    for (let i = 3; i <= v.length - 3; i++) {
      const a = v.slice(0, i), b = v.slice(i)
      const gap = Math.max(Math.min(...b) - Math.max(...a), Math.min(...a) - Math.max(...b))
      if (gap > Math.max(span(a), span(b))) {
        assert.equal(step, null, "Two splits can never both pass")
        step = { at: i, gap }
      }
    }
    // A turn is what its top stands above both sides, less every move against it.
    let clear = 0
    const against = (w, sign) => w.slice(1).reduce((sum, n, j) => sum + Math.max(0, sign * (w[j] - n)), 0)
    for (const w of [v, v.map(n => -n)]) for (let i = 1; i < w.length - 2; i++) {
      const size = Math.min(w[i], w[i + 1]) - Math.max(Math.min(...w.slice(0, i)), Math.min(...w.slice(i + 2)))
      const left = size - against(w.slice(0, i + 1), 1) - against(w.slice(i + 1), -1)
      if (left > clear) [clear, turn] = [left, size]
    }
    for (const [i, n] of v.entries()) {
      const rest = v.filter((_, j) => j !== i)
      const gap = Math.min(...rest.map(m => Math.abs(m - n)))
      if (gap > span(rest)) spike = gap
    }
    const facts = id => found(result, id)?.facts
    assert.deepEqual(facts("step") && { at: facts("step").at, gap: facts("step").gap }, step ?? undefined, v.join())
    assert.equal(facts("turn")?.size ?? 0, clear * 2 > span(v) ? turn : 0, v.join())
    assert.equal(facts("spike")?.gap ?? 0, spike, v.join())
    for (const id in seen) seen[id] += Boolean(facts(id))
  }
  assert.ok(Object.values(seen).every(n => n > 50 && n < 1450), JSON.stringify(seen))
})

test("cycles agree with a direct search, with drift and missing readings", () => {
  const draw = draws(31), seen = { found: 0, drifting: 0, gaps: 0 }
  for (let run = 0; run < 1200; run++) {
    const period = 2 + draw(4), shape = Array.from({ length: period }, () => draw(9)), slope = draw(3) - 1, noise = 1 + draw(5)
    const rows = Array.from({ length: 6 + draw(15) }, (_, i) => ({ id: "r" + i, t: 100 + 7 * i, v: shape[i % period] + slope * i + draw(noise) }))
    if (!draw(4)) rows[1 + draw(rows.length - 2)].v = null
    const read = rows.map((row, i) => ({ ...row, i })).filter(row => row.v !== null)
    let expected
    for (let p = 2; p * 3 <= read.length && !expected; p++) {
      const pairs = read.flatMap(a => read.filter(b => b.i === a.i + p).map(b => b.v - a.v))
      const drift = pairs.reduce((a, b) => a + b, 0), scale = pairs.length * p
      const parts = Array.from({ length: p }, (_, k) => read.filter(row => row.i % p === k).map(row => row.v * scale - row.i * drift))
      if (parts.some(part => part.length < 3)) continue
      const gap = Math.max(...parts.map(part => Math.min(...part))) - Math.min(...parts.map(part => Math.max(...part)))
      const varies = Math.max(...parts.map(part => Math.max(...part) - Math.min(...part)))
      if (gap > varies) expected = { every: 7 * p, gap: gap / scale, varies: varies / scale, drift: drift / pairs.length }
    }
    const facts = found(ask("trend", { id: "id", time: "t", value: "v" }, rows), "repeats")?.facts
    assert.equal(facts?.every, expected?.every, rows.map(row => row.v).join())
    if (!facts) continue
    for (const name of ["gap", "varies", "drift"]) assert.ok(Math.abs(facts[name] - expected[name]) < 1e-9, name)
    seen.found++
    seen.drifting += slope !== 0
    seen.gaps += read.length < rows.length
  }
  assert.ok(seen.found > 200 && seen.found < 1100 && seen.drifting > 60 && seen.gaps > 30, JSON.stringify(seen))
})

test("a cycle needs an even beat, and is read at the times it falls on", () => {
  const at = (times, values) => found(ask("trend", { id: "id", time: "t", value: "v" }, values.map((v, i) => ({ id: "r" + i, t: times[i], v }))), "repeats")
  const week = [5, 6, 5, 6, 7, 30, 31], values = [0, 1, 2, 3].flatMap(k => week.map(v => v + k * 2))
  const { facts, ids } = at(values.map((_, i) => 0.5 * i), values)
  assert.deepEqual([facts.every, facts.cycles, facts.peak, facts.drift, facts.varies], [3.5, 4, 3, 2, 0])
  assert.equal(ids.length, 8)
  // Months have different lengths, so their timestamps share only a one-day beat.
  const months = values.map((_, i) => Date.UTC(2024, i) / 864e5)
  assert.equal(at(months, values), undefined)
  assert.ok(at(values.map((_, i) => i), values))
})

test("series are compared only at the times they share", () => {
  const fields = { id: "id", series: "s", time: "t", value: "v" }
  const rows = (named, start = 0) => Object.entries(named).flatMap(([s, values]) => values.map((v, i) => ({ id: s + i, s, t: i + start, v })))
  const table = rows({ A: [9, 9, 8, 3, 2, 2], B: [1, 2, 2, 6, 7, 8] })
  // B leads once at a time when A has no reading.
  const extra = [...table, { id: "alone", s: "B", t: 1.5, v: 50 }, { id: "blank", s: "A", t: 1.5, v: null }]
  const result = ask("series", fields, extra)
  assert.deepEqual([...result.omitted].sort(), ["alone", "blank"])
  assert.deepEqual(found(result, "trade-places").facts, { was: "A", is: "B", from: 3, before: 8, after: 6 })
  // Level readings between the two sides belong to neither.
  const level = found(ask("series", fields, rows({ A: [9, 9, 8, 5, 3, 2, 2], B: [1, 2, 2, 5, 6, 7, 8] })), "trade-places")
  assert.equal(level.facts.from, 4)
  assert.equal(refused(ask("series", fields, [...table, { ...table[0], id: "again" }])), "REPEATED_TIME")
  assert.equal(refused(ask("series", fields, rows({ A: [1, 2, 3] }))), "TOO_FEW_SERIES")
  assert.equal(refused(ask("series", fields, [...rows({ A: [1, 2, 3] }), ...rows({ B: [1, 2, 3] }, 10)])), "TOO_FEW_READINGS")
  const many = count => rows(Object.fromEntries(Array.from({ length: count }, (_, i) =>
    ['"'.repeat(118) + String(i).padStart(2, "0"), i ? [1, 2, 3, 14, 15, 16.1] : [16, 15, 14, 3, 2, 1.1]])))
  const widest = ask("series", fields, many(12))
  assert.equal(found(widest, "against-the-rest").facts.others.length, 11)
  assert.ok(widest.claims.every(claim => claim.key.length <= 8192))
  assert.equal(refused(ask("series", fields, many(13))), "TOO_MANY_GROUPS")
})

test("findings across series agree with direct comparisons", () => {
  const draw = draws(43), seen = {}
  for (let run = 0; run < 1500; run++) {
    const count = 2 + draw(3), length = 6 + draw(3)
    const lines = Array.from({ length: count }, () => {
      const start = draw(20), slope = draw(7) - 3, step = draw(3) ? 0 : draw(2) ? 15 : -15
      return Array.from({ length }, (_, i) => start + slope * i + draw(3) + (i > 2 ? step : 0))
    })
    const result = ask("series", { id: "id", series: "s", time: "t", value: "v" },
      lines.flatMap((values, s) => values.map((v, t) => ({ id: s + "-" + t, s: "s" + s, t, v }))))
    const half = length >> 1, later = v => Math.min(...v.slice(-half)) > Math.max(...v.slice(0, half))
    const heading = v => later(v) ? 1 : later(v.map(n => -n)) ? -1 : 0
    const traded = lines.some((a, i) => lines.some((b, j) => i !== j && a.some((_, m) => a.some((_, n) => m > 2 && n >= m && length - n > 2 &&
      a.every((v, k) => k < m ? v > b[k] : k < n ? v === b[k] : v < b[k])))))
    const gaps = lines[0].map((_, i) => Math.max(...lines.map(v => v[i])) - Math.min(...lines.map(v => v[i])))
    const [first, last] = [gaps[0], gaps.at(-1)], ways = lines.map(heading)
    const expected = { "trade-places": traded,
      "gap-changes": heading(gaps) !== 0 && Math.max(first, last) >= 2 * Math.min(first, last),
      "against-the-rest": count > 2 && !ways.includes(0) && Math.abs(ways.reduce((a, b) => a + b)) === count - 2 && count !== 2,
      "step-together": lines[0].some((_, at) => at > 2 && length - at > 2 && lines.every(v => {
        const [a, b] = [v.slice(0, at), v.slice(at)], span = w => Math.max(...w) - Math.min(...w)
        return Math.max(Math.min(...b) - Math.max(...a), Math.min(...a) - Math.max(...b)) > Math.max(span(a), span(b))
      })) }
    for (const [id, holds] of Object.entries(expected)) {
      assert.equal(Boolean(found(result, id)), holds, id + " " + JSON.stringify(lines))
      seen[id] = (seen[id] ?? 0) + holds
    }
  }
  assert.ok(Object.values(seen).every(n => n > 20 && n < 1400), JSON.stringify(seen))
})

test("findings across borders agree with a direct search", () => {
  const draw = draws(59), seen = { "one-block": 0, "unlike-neighbors": 0, "sharpest-border": 0 }
  const fields = { id: "id", region: "r", count: "c", base: "b", neighbors: "n" }
  for (let run = 0; run < 1500; run++) {
    const [tall, wide] = [2 + draw(3), 3 + draw(2)], odd = draw(2), block = !odd && draw(3)
    const rates = Array.from({ length: tall }, (_, i) => Array.from({ length: wide }, (_, j) => 10 + (odd ? 9 : 3) * (i + j) + draw(4) + (block && i + j < 2 ? 40 : 0)))
    if (odd) rates[1][1] += 24
    const rows = grid(rates).map(([r, c, b, n]) => ({ id: r, r, c, b, n }))
    const result = ask("map", fields, rows), rate = new Map(rows.map(row => [row.r, row.c / 10]))
    const sorted = [...rate].sort((a, b) => a[1] - b[1]), values = sorted.map(([, v]) => v)
    const spaces = values.slice(1).map((v, i) => v - values[i]), widest = Math.max(...spaces)
    const joined = names => {
      const reached = new Set([names[0]])
      for (const at of reached) for (const next of rows.find(row => row.r === at).n) if (names.includes(next)) reached.add(next)
      return reached.size === names.length
    }
    let blocks = false
    if (spaces.filter(v => v === widest).length === 1) {
      const at = spaces.indexOf(widest) + 1, names = sorted.map(([r]) => r)
      blocks = [[names.slice(at), at], [names.slice(0, at), names.length - at]].some(([side, rest]) => side.length > 2 && side.length <= rest && joined(side))
    }
    const borders = rows.flatMap(row => row.n.filter(n => row.r < n).map(n => ({ pair: [row.r, n], gap: Math.abs(rate.get(row.r) - rate.get(n)) })))
    const odds = rows.filter(row => {
      const own = rate.get(row.r), around = row.n.map(n => rate.get(n))
      return row.n.length > 2 && own !== values[0] && own !== values.at(-1) && (around.every(v => v < own) || around.every(v => v > own)) &&
        borders.filter(b => b.pair.includes(row.r)).every(a => borders.every(b => b.pair.includes(row.r) || a.gap > b.gap))
    })
    const sharp = borders.filter(b => b.gap === Math.max(...borders.map(b => b.gap)))
    assert.equal(Boolean(found(result, "one-block")), blocks, JSON.stringify(rates))
    assert.equal(found(result, "unlike-neighbors")?.facts.region.region, odds[0]?.r, JSON.stringify(rates))
    assert.deepEqual(found(result, "sharpest-border")?.ids.toSorted(), sharp.length === 1 && sharp[0].gap ? sharp[0].pair.toSorted() : undefined)
    for (const id in seen) seen[id] += Boolean(found(result, id))
  }
  assert.ok(Object.values(seen).every(n => n > 50 && n < 1450), JSON.stringify(seen))
})

test("a border has to be listed on both sides", () => {
  const fields = { id: "id", region: "r", count: "c", base: "b", neighbors: "n" }
  const map = lists => ask("map", fields, Object.entries(lists).map(([r, n], i) => ({ id: r, r, c: i, b: 1, n })))
  assert.equal(refused(map({ A: ["B"], B: [] })), "ONE_WAY_BORDER")
  assert.equal(refused(map({ A: ["C"], B: [] })), "MISSING_REGION")
  assert.equal(refused(map({ A: ["A"], B: [] })), "SELF_BORDER")
  assert.equal(refused(map({ A: "B", B: [] })), "INVALID_NAMES")
  // Islands border nothing, so nothing is said about borders.
  assert.deepEqual(ids(map({ A: [], B: [], C: [] })), ["most", "highest-rate"])
})

test("the only connector agrees with removing every node in turn", () => {
  const draw = draws(11), fields = { id: "id", source: "s", target: "t" }
  let held = 0
  for (let run = 0; run < 600; run++) {
    const size = 3 + draw(6)
    const rows = Array.from({ length: 2 + draw(size + 2) }, (_, i) => ({ id: "l" + i, s: "n" + draw(size), t: "n" + draw(size) }))
    const names = [...new Set(rows.flatMap(row => [row.s, row.t]))].sort()
    const pairs = without => {
      const groups = new Map(names.filter(n => n !== without).map(n => [n, n]))
      const top = n => groups.get(n) === n ? n : top(groups.get(n))
      for (const { s, t } of rows) if (s !== without && t !== without) groups.set(top(s), top(t))
      return (a, b) => top(a) === top(b)
    }
    const whole = pairs(null)
    let best = { lost: 0 }
    for (const node of names) {
      const joined = pairs(node), others = names.filter(n => n !== node)
      let lost = 0
      for (const [i, a] of others.entries()) for (const b of others.slice(i + 1)) lost += whole(a, b) && !joined(a, b)
      if (lost > best.lost) best = { lost, node }
    }
    const claim = found(ask("network", fields, rows), "only-connector")
    assert.equal(claim?.facts.pairsLost ?? 0, best.lost)
    assert.equal(claim?.facts.node, best.node)
    held += Boolean(claim)
  }
  assert.ok(held > 60 && held < 540, String(held))
})

test("associations agree with a floating-point correlation away from zero", () => {
  const draw = draws(23), fields = { id: "id", x: "x", y: "y" }
  const r = rows => {
    const mean = k => rows.reduce((sum, row) => sum + row[k], 0) / rows.length, mx = mean("x"), my = mean("y")
    const sum = f => rows.reduce((total, row) => total + f(row.x - mx, row.y - my), 0)
    return sum((a, b) => a * b) / Math.sqrt(sum(a => a * a) * sum((_, b) => b * b))
  }
  for (let run = 0; run < 400; run++) {
    const rows = Array.from({ length: 4 + draw(8) }, (_, i) => ({ id: "p" + i, x: draw(40) / 10, y: draw(40) - 20 }))
    const expected = r(rows), claim = found(ask("relationship", fields, rows), "association")
    if (!(Math.abs(expected) > 1e-9)) { assert.equal(claim, undefined); continue }
    assert.equal(claim.facts.direction, expected > 0 ? "positive" : "negative")
    assert.ok(Math.abs(claim.facts.rSquared - expected ** 2) < 1e-9)
    assert.ok(Math.abs(claim.strength - 100 * Math.abs(expected)) < 1.000001)
    const flips = rows.some(row => r(rows.filter(other => other !== row)) * expected < -1e-9)
    if (flips) assert.ok(found(ask("relationship", fields, rows), "one-record-decides"))
  }
})

test("the largest supported table finishes", () => {
  const rows = Array.from({ length: 50_000 }, (_, i) => ({ id: "n" + i, s: "n" + i, t: "n" + (i + 1), v: i % 97,
    p: i ? "n" + (i - 1) : null, leaf: i === 49_999 ? 1 : null }))
  assert.ok(found(ask("network", { id: "id", source: "s", target: "t" }, rows), "only-connector"))
  assert.deepEqual(ask("hierarchy", { id: "id", parent: "p", value: "leaf" }, rows).claims, [])
  assert.deepEqual(ask("trend", { id: "id", time: "n", value: "v" }, rows.map((row, n) => ({ ...row, n }))).diagnostics, [])
  assert.deepEqual(ask("relationship", { id: "id", x: "n", y: "v" }, rows.map((row, n) => ({ ...row, n }))).diagnostics, [])
})
