import assert from "node:assert/strict"
import test from "node:test"
import { explainTotalChange, joinTraces, rankTrace, readTrace, traceRecords, traceWindows } from "./index.mjs"

const trips = [
  { id: "t1", from: "Mill", to: "Shop", tons: 4 },
  { id: "t2", from: "Mill", to: "Shop", tons: 0 },
  { id: "t3", from: "Mill", to: "Port", tons: 6 },
  { id: "t4", from: "Shop", to: "Port", tons: -1 },
  { id: "t5", from: "Shop", to: "Port", tons: null },
  { id: "t6", from: "Dock", to: "Mill", tons: 9 },
]
const lane = (from, to) => JSON.stringify([from, to])
const lanes = [lane("Mill", "Port"), lane("Mill", "Shop"), lane("Shop", "Port"), lane("Port", "Mill")]
const base = { by: ["from", "to"], value: "tons", unit: "tons", revision: 3 }

test("a ledger becomes rows that remember their records", () => {
  const trace = traceRecords(trips, { ...base, rows: lanes, includeIds: ["t1", "t2", "t4", "t5", "t6"] })
  assert.deepEqual(trace.groups.map(({ markId, keys, value, sourceIds }) => [markId, keys, value, sourceIds]), [
    [lane("Mill", "Shop"), ["Mill", "Shop"], 4, ["t1", "t2"]], [lane("Shop", "Port"), ["Shop", "Port"], -1, ["t4"]]])
  assert.deepEqual(trace.empty, [lane("Mill", "Port"), lane("Port", "Mill")])
  const { recordsOf, follow } = readTrace(JSON.parse(JSON.stringify(trace)))
  assert.deepEqual(recordsOf(lane("Mill", "Shop")), ["t1", "t2"])
  assert.deepEqual(recordsOf(lane("Port", "Mill")), [])
  assert.throws(() => recordsOf(lane("Dock", "Mill")), /revision 3 has no row/)
  assert.equal(follow("t2").status, "counted")
  assert.deepEqual([follow("t2").value, follow("t2").unit, follow("t2").group.value], [0, "tons", 4])
  assert.deepEqual(["t3", "t5", "t6", "t9"].map(id => follow(id).reason ?? follow(id).status), ["filtered", "missingValue", "unmatched", "unknown"])
  // A filter is the first reason, whatever else is wrong with the record.
  assert.equal(readTrace(traceRecords(trips, { ...base, rows: lanes, includeIds: [] })).follow("t6").reason, "filtered")
})

test("means, counts and shares keep what they are divided by", () => {
  const by = "from", unit = "tons", revision = 0
  const mean = traceRecords(trips, { by, value: "tons", unit, revision, aggregate: "mean" })
  assert.deepEqual(mean.groups.map(g => [g.markId, g.value, g.meanDivisor]), [["Mill", 10 / 3, 3], ["Shop", -1, 1], ["Dock", 9, 1]])
  const count = traceRecords(trips, { by, unit: "trips", revision, aggregate: "count" })
  assert.deepEqual(count.groups.map(g => g.value), [3, 2, 1])
  const share = traceRecords(trips, { by, value: "tons", unit, revision, share: true })
  assert.deepEqual(share.groups.map(g => [g.value, g.denominator]), [[10, 20], [-1, 20], [9, 20]])
  // A large sale and its refund leave the small one behind.
  const rows = [1e16, 1, -1e16].map((value, id) => ({ id, by: 7, value }))
  assert.deepEqual(traceRecords(rows, { by: "by", value: "value", unit, revision }).groups, [{ markId: 7, category: 7, sourceIds: [0, 1, 2], value: 1 }])
})

test("a join leads from the outer total to the records and keeps every reason", () => {
  const inner = traceRecords(trips, { ...base, rows: lanes })
  const outer = traceRecords(inner.groups, { id: "markId", by: g => g.keys[0], value: "value", unit: "tons", revision: 3, includeIds: inner.groups.map(g => g.markId).filter(id => id !== lane("Mill", "Port")) })
  const joined = joinTraces(outer, inner)
  assert.deepEqual(joined.groups.map(g => [g.markId, g.value, g.rowIds, g.sourceIds]),
    [["Mill", 4, [lane("Mill", "Shop")], ["t1", "t2"]], ["Shop", -1, [lane("Shop", "Port")], ["t4"]]])
  assert.deepEqual(joined.through, ["sum"])
  const { follow, recordsOf } = readTrace(joined)
  assert.deepEqual(recordsOf("Mill"), ["t1", "t2"])
  assert.deepEqual(follow("t1").via, [lane("Mill", "Shop")])
  assert.deepEqual(["t3", "t5", "t6"].map(id => follow(id).reason), ["filtered", "missingValue", "unmatched"])
  // Joining in either order gives the same records at the top.
  const top = traceRecords(outer.groups, { id: "markId", by: () => "All", value: "value", unit: "tons", revision: 3 })
  const left = joinTraces(joinTraces(top, outer), inner), right = joinTraces(top, joined)
  assert.deepEqual(left, right)
  assert.deepEqual(right.through, ["sum", "sum"])
  assert.deepEqual(right.groups[0].rowIds, ["Mill", "Shop"])
  assert.deepEqual(readTrace(right).follow("t1").via, ["Mill", lane("Mill", "Shop")])
  // A row nobody grouped again leaves its records unmatched, and is not lost.
  const some = traceRecords(inner.groups.slice(0, 1), { id: "markId", by: g => g.keys[0], value: "value", unit: "tons", revision: 3 })
  assert.equal(readTrace(joinTraces(some, inner)).follow("t4").reason, "unmatched")
})

test("three levels join in either order, whatever the top one reads", () => {
  const inner = traceRecords(trips, base)
  const mid = traceRecords(inner.groups, { id: "markId", by: g => g.keys[0], value: "value", unit: "tons", revision: 3 })
  // A count of places is not in tons, and still joins to the tons below it.
  const count = traceRecords(mid.groups, { id: "markId", by: () => "All", value: "value", unit: "places", revision: 3, aggregate: "count" })
  const left = joinTraces(joinTraces(count, mid), inner), right = joinTraces(count, joinTraces(mid, inner))
  assert.deepEqual(left, right)
  assert.deepEqual([right.unit, right.rowUnit, right.through, right.groups[0].value], ["places", "tons", ["sum", "sum"], 3])
  assert.deepEqual(right.groups[0].sourceIds.toSorted(), ["t1", "t2", "t3", "t4", "t6"])
  // The unit a joined trace reads its rows in is still checked.
  assert.throws(() => joinTraces(joinTraces(count, mid), { ...inner, unit: "kg" }), /tons to kg/)
  // The largest depot, by the sum of its routes, by the median of each route's trips.
  const runs = [1, 5, 9, 2, 3].map((value, i) => ({ id: "r" + i, depot: i < 3 ? "North" : "South", route: i < 3 ? "a" : "b" + i, value }))
  const medians = traceRecords(runs, { by: ["depot", "route"], value: "value", unit: "tons", revision: 3, aggregate: "median" })
  const sums = traceRecords(medians.groups, { id: "markId", by: g => g.keys[0], value: "value", unit: "tons", revision: 3 })
  const most = traceRecords(sums.groups, { id: "markId", by: () => "All", value: "value", unit: "tons", revision: 3, aggregate: "max" })
  const one = joinTraces(joinTraces(most, sums), medians), other = joinTraces(most, joinTraces(sums, medians))
  assert.deepEqual(one, other)
  // Both depots sum to 5, so both decide the largest, and each passes on what decides its own routes.
  assert.deepEqual([other.groups[0].value, other.groups[0].witnessIds, other.groups[0].sourceIds.length], [5, ["r1", "r3", "r4"], 5])
})

test("the rows left out of a ranking still lead to their records", () => {
  const inner = traceRecords(trips, base)
  const top = new Set(inner.groups.toSorted((a, b) => b.value - a.value).slice(0, 2).map(row => row.markId))
  const outer = traceRecords(inner.groups, { id: "markId", by: row => top.has(row.markId) ? row.markId : "Other", value: "value", unit: "tons", revision: 3 })
  assert.deepEqual(joinTraces(outer, inner).groups.map(g => [g.markId, g.value, g.sourceIds]),
    [["Other", 3, ["t1", "t2", "t4"]], [lane("Mill", "Port"), 6, ["t3"]], [lane("Dock", "Mill"), 9, ["t6"]]])
})

test("a join refuses two ledgers that do not agree", () => {
  const inner = traceRecords(trips, base)
  const again = (rows, extra) => traceRecords(rows, { id: "markId", by: g => g.keys[0], value: "value", unit: "tons", revision: 3, ...extra })
  assert.throws(() => joinTraces(again(inner.groups, { revision: 4 }), inner), /revision 4 to revision 3/)
  assert.throws(() => joinTraces(again(inner.groups, { unit: "kg" }), inner), /kg to tons/)
  assert.throws(() => joinTraces(again(inner.groups.map((g, i) => i ? g : { ...g, value: 5 })), inner), /is 5 in one trace and 4 in the other/)
  assert.throws(() => joinTraces(again([...inner.groups, { markId: "x", keys: ["Mill"], value: 0 }]), inner), /no row x/)
  // A declared row with no trips may be drawn as zero. It may not be drawn as anything else.
  const declared = traceRecords(trips, { ...base, rows: lanes }), idle = { markId: lane("Port", "Mill"), keys: ["Port"], value: 0 }
  assert.deepEqual(joinTraces(again([...declared.groups, idle]), declared).groups.at(-1).sourceIds, [])
  assert.throws(() => joinTraces(again([...declared.groups, { ...idle, value: 2 }]), declared), /is 2 in one trace and null/)
  // Counting lanes reads no tons, so the unit may differ.
  const count = joinTraces(again(inner.groups, { aggregate: "count", unit: "lanes" }), inner)
  assert.deepEqual(count.groups.map(g => [g.markId, g.value, g.sourceIds.length]), [["Mill", 2, 3], ["Shop", 1, 1], ["Dock", 1, 1]])
  // The same holds when the count sits in the middle of three.
  const lanesOf = again(inner.groups, { aggregate: "count", unit: "lanes" })
  const all = again(lanesOf.groups, { by: () => "All", unit: "lanes" })
  assert.deepEqual(joinTraces(joinTraces(all, lanesOf), inner), joinTraces(all, joinTraces(lanesOf, inner)))
})

test("the same trace explains what changed", () => {
  const read = (data, revision) => traceRecords(data, { by: "from", value: "tons", unit: "tons", revision, rows: ["Mill", "Shop"] })
  const moved = trips.map(trip => trip.id === "t3" ? { ...trip, from: "Shop", tons: 7 } : trip)
  const answer = explainTotalChange({ before: read(trips, 1), after: read(moved, 2), left: "Mill", right: "Shop" })
  assert.deepEqual([answer.status, answer.shift, answer.residual], ["answered", -13, 0])
  assert.deepEqual(answer.changes.map(change => change.sourceId), ["t3"])
  // Through a join too: the lanes add up to the mills, and the trips to the lanes.
  const joined = (data, revision) => {
    const inner = traceRecords(data, { ...base, revision })
    return joinTraces(traceRecords(inner.groups, { id: "markId", by: g => g.keys[0], value: "value", unit: "tons", revision, rows: ["Mill", "Shop"] }), inner)
  }
  const through = explainTotalChange({ before: joined(trips, 1), after: joined(moved, 2), left: "Mill", right: "Shop" })
  assert.deepEqual([through.status, through.shift, through.residual, through.changes.map(change => change.sourceId)], ["answered", -13, 0, ["t3"]])
  // Decimal subtotals round once more on the way up. That is not a disagreement, and a real one still is.
  const cents = (data, revision) => {
    const o = { unit: "tons", revision }, inner = traceRecords(data, { ...o, by: ["from", "to"], value: "tons" })
    return joinTraces(traceRecords(inner.groups, { ...o, id: "markId", by: g => g.keys[0], value: "value" }), inner)
  }
  const small = [["A", 1, .1], ["A", 1, .2], ["A", 2, .3], ["B", 1, 1]].map(([from, to, tons], id) => ({ id, from, to, tons }))
  const rounded = cents(small, 0)
  assert.notEqual(rounded.groups[0].value, traceRecords(small, { by: "from", value: "tons", unit: "tons", revision: 0 }).groups[0].value)
  const change = explainTotalChange({ before: rounded, after: cents(small.with(3, { ...small[3], tons: 2 }), 1), left: "A", right: "B" })
  assert.deepEqual([change.shift, change.changes.map(row => row.sourceId)], [-1, [3]])
  rounded.groups[0].value += 1e-9
  assert.throws(() => explainTotalChange({ before: rounded, after: rounded, left: "A", right: "B" }), /disagree/)
  const means = { ...cents(small, 0), through: ["mean"] }
  assert.throws(() => explainTotalChange({ before: means, after: means, left: "A", right: "B" }), /sums of sums/)
})

test("a malformed ledger or trace is refused", () => {
  const refused = (data, options, reason) => assert.throws(() => traceRecords(data, options), reason)
  refused([...trips, trips[0]], base, /Duplicate record t1/)
  refused([{ id: "a", from: "x", to: "y", tons: "4" }], base, /finite number/)
  refused([{ id: "a", from: "x", tons: 4 }], base, /Missing to in row 0/)
  refused([{ id: "a", from: null, to: "y", tons: 4 }], base, /by in row 0/)
  refused([{ id: "a", from: ["x", "z"], tons: 4 }], { ...base, by: "from" }, /by in row 0/)
  refused(trips, { ...base, includeIds: ["t1", "nobody"] }, /Unknown record in includeIds: nobody/)
  refused(trips, { ...base, rows: [lanes[0], lanes[0]] }, /distinct rows/)
  refused(trips, { ...base, unit: " " }, /unit/)
  refused(trips, { ...base, revision: -1 }, /revision/)
  refused(trips, { ...base, filter: [] }, /Unknown trace option filter/)
  const trace = traceRecords(trips, base)
  for (const spoil of [t => t.groups[0].sourceIds.push("t9"), t => t.groups[0].sourceIds.pop(), t => { t.groups[0].sourceIds[0] = "t3" },
    t => t.groups.pop(), t => { t.inputs[0].omission = "filtered" }, t => t.inputs.push(t.inputs[0])]) {
    const copy = structuredClone(trace)
    spoil(copy)
    assert.throws(() => readTrace(copy), TypeError)
  }
})

test("a median and an extreme name every record that decides them", () => {
  const rows = [5, 1, 3, 3, 9, 7, null].map((value, i) => ({ id: "r" + i, by: i < 4 ? "even" : "odd", value }))
  const read = aggregate => traceRecords(rows, { by: "by", value: "value", unit: "ms", revision: 0, aggregate }).groups.map(g => [g.value, g.witnessIds])
  assert.deepEqual(read("median"), [[3, ["r2", "r3"]], [8, ["r4", "r5"]]])
  assert.deepEqual(read("min"), [[1, ["r1"]], [7, ["r5"]]])
  assert.deepEqual(read("max"), [[5, ["r0"]], [9, ["r4"]]])
  // The slowest route's records come from the trips that decide its own median.
  const routes = traceRecords(rows, { by: "by", value: "value", unit: "ms", revision: 0, aggregate: "median" })
  const slowest = joinTraces(traceRecords(routes.groups, { id: "markId", by: () => "All", value: "value", unit: "ms", revision: 0, aggregate: "max" }), routes)
  assert.deepEqual([slowest.groups[0].value, slowest.groups[0].witnessIds, slowest.groups[0].sourceIds.length], [8, ["r4", "r5"], 6])
  assert.throws(() => traceRecords(rows, { by: "by", value: "value", unit: "ms", revision: 0, aggregate: "p95" }), /median/)
})

test("a ranking keeps ties, its cut and the records of the rest", () => {
  const rows = [["a", 4], ["b", -9], ["c", 4], ["d", 1], ["e", 2], ["d", 1], ["e", null]].map(([by, value], id) => ({ id, by, value }))
  const trace = (aggregate = "sum", extra) => traceRecords(rows, { by: "by", value: "value", unit: "tons", revision: 2, aggregate, ...extra })
  const order = (sort, limit, rest) => rankTrace(trace(), { sort, limit, rest }).groups.map(g => [g.markId, g.rank, g.value])
  assert.deepEqual(order(), [["a", 1, 4], ["c", 1, 4], ["d", 3, 2], ["e", 3, 2], ["b", 5, -9]])
  assert.deepEqual(order("magnitude-desc", 2), [["b", 1, -9], ["a", 2, 4]])
  assert.deepEqual(order("value-asc", 2, "Other"), [["b", 1, -9], ["d", 2, 2], ["Other", undefined, 10]])
  assert.deepEqual(order("magnitude-asc", 5, "Other").length, 5)
  const top = rankTrace(trace(), { limit: 2 }), rest = rankTrace(trace(), { limit: 2, rest: "Other" })
  assert.deepEqual([readTrace(top).follow(3).reason, readTrace(top).follow(6).reason], ["belowCut", "missingValue"])
  assert.throws(() => readTrace(top).recordsOf("d"), /no row d/)
  const found = readTrace(rest).follow(3)
  assert.deepEqual([found.group.markId, found.via, found.group.rowIds, found.group.sourceIds], ["Other", ["d"], ["d", "e", "b"], [3, 5, 4, 1]])
  assert.equal(readTrace(rest).follow(0).group.of, 5)
  // The rest of a mean or a median is worked out again from its records.
  const value = aggregate => rankTrace(trace(aggregate), { limit: 2, rest: "Other" }).groups.at(-1)
  assert.deepEqual([value("mean").value, value("mean").meanDivisor], [-5 / 4, 4])
  assert.deepEqual([value("median").value, value("median").witnessIds], [1, [3, 5]])
  assert.equal(rankTrace(trace("count"), { limit: 1, rest: "Other" }).groups.at(-1).value, 5)
  // A share of the rest is still read against the whole.
  assert.deepEqual(rankTrace(trace("sum", { share: true }), { limit: 2, rest: "Other" }).groups.map(g => g.denominator), [21, 21, 21])
  // Ranking after a join, and joining after a ranking, lead to the same records.
  const again = { id: "markId", by: "markId", value: "value", unit: "tons", revision: 2 }
  const copy = traceRecords(trace().groups, again)
  const late = rankTrace(joinTraces(copy, trace()), { limit: 2, rest: "Other" }), early = joinTraces(rankTrace(copy, { limit: 2, rest: "Other" }), trace())
  assert.deepEqual(late.groups.map(g => [g.markId, g.rank, g.value, g.sourceIds]), early.groups.map(g => [g.markId, g.rank, g.value, g.sourceIds]))
  assert.deepEqual(late.inputs, early.inputs)
  assert.equal(readTrace(joinTraces(rankTrace(copy, { limit: 2 }), trace())).follow(4).reason, "belowCut")
  assert.throws(() => rankTrace(joinTraces(traceRecords(trace("mean").groups, { ...again, aggregate: "mean" }), trace("mean")), { limit: 1, rest: "Other" }), /cannot be read/)
  for (const [options, reason] of [[{ rest: "Other" }, /limit/], [{ limit: 0 }, /positive/], [{ sort: "desc" }, /value-asc/], [{ limit: 1, rest: "a" }, /already/], [{ top: 1 }, /Unknown/]])
    assert.throws(() => rankTrace(trace(), options), reason)
})

// A second, slower account of a windowed line. It remembers why each record went where it did.
function line(arrivals, { size, hop = size, lateness, policy = "drop", retain = Infinity, stat = "sum", flush = false, batch = 1 }) {
  let latest = null, released = null, lateCount = 0
  const held = [], windows = new Map(), dropped = new Set(), gone = new Set()
  const count = row => {
    if (row.x === null || row.y === null) return
    for (let k = Math.floor(row.x / hop); k * hop + size > row.x; k--) {
      if (!windows.has(k)) windows.set(k, [])
      windows.get(k).push(row)
      if (windows.size > retain) {
        const oldest = Math.min(...windows.keys())
        windows.delete(oldest)
        gone.add(oldest)
      }
    }
  }
  const drain = through => {
    held.sort((a, b) => a.x - b.x)
    while (held.length && held[0].x <= through) {
      released = held[0].x
      count(held.shift())
    }
  }
  for (const row of arrivals) {
    if (lateness === undefined || row.x === null) { count(row); continue }
    if ((latest !== null && row.x < latest - lateness) || (released !== null && row.x < released)) {
      lateCount++
      if (policy === "keep") count(row)
      else dropped.add(row.id)
      continue
    }
    latest = Math.max(latest ?? row.x, row.x)
    held.push(row)
    drain(latest - lateness)
  }
  if (flush) drain(Infinity)
  const newest = Math.max(...arrivals.filter(row => row.y !== null && row.x !== null && !dropped.has(row.id) && !held.includes(row)).map(row => row.x))
  const total = rows => stat === "count" ? rows.length : stat === "max" ? Math.max(...rows.map(r => r.y)) :
    rows.reduce((sum, r) => sum + r.y, 0) / (stat === "mean" ? rows.length : 1)
  return { held: new Set(held.map(row => row.id)), dropped, windows, scene: { chart: "line",
    rows: [...windows].sort(([a], [b]) => a - b).map(([k, rows]) => ({ id: "window:" + k * hop, x: k * hop, y: total(rows),
      window: { start: k * hop, end: k * hop + size, count: rows.length, partial: newest < k * hop + size, sourceIds: rows.map(r => r.id) } })),
    ...(lateness !== undefined && { ingestion: { latestEventTime: latest, releasedThrough: released, held: held.length, lateCount } }) } }
}

test("a live window leads to its records, and each other record has its own reason", () => {
  let seed = 7
  const random = n => (seed = seed * 48271 % 2147483647) % n
  const reasons = new Set()
  for (let round = 0; round < 400; round++) {
    const arrivals = Array.from({ length: 24 }, (_, i) => ({ id: "s" + i, x: random(25) ? Math.max(0, i * 3 - random(24)) : null, y: random(8) ? random(9) - 3 : null }))
    const setup = { size: 12, hop: [12, 6, 4][random(3)], lateness: random(5) ? random(15) : undefined, retain: [Infinity, 3][random(2)],
      policy: ["drop", "keep"][random(2)], stat: ["sum", "mean", "count", "max"][random(4)], flush: random(3) === 0 }
    const { scene, held, dropped, windows } = line(arrivals, setup)
    const trace = traceWindows(arrivals, { scene, time: "x", value: "y", aggregate: setup.stat, unit: "tons", revision: 1, ...(setup.lateness !== undefined && { lateness: setup.lateness }) })
    const { follow, recordsOf } = readTrace(JSON.parse(JSON.stringify(trace)))
    for (const row of scene.rows) assert.deepEqual(recordsOf(row.id), row.window.sourceIds)
    for (const { id, x, y } of arrivals) {
      const found = follow(id), own = scene.rows.filter(row => row.window.sourceIds.includes(id)).map(row => row.id)
      const drawn = x !== null && [...windows.keys()].some(k => k * setup.hop <= x && x < k * setup.hop + setup.size)
      const reason = y === null ? "missingValue" : x === null ? "missingTime" : held.has(id) ? "held" : own.length ? undefined : drawn ? "late" : "noWindow"
      assert.equal(found.reason, reason, JSON.stringify({ round, setup, id }))
      if (reason === "late") assert.ok(dropped.has(id))
      reasons.add(reason)
      if (!reason) assert.deepEqual([found.groups.map(g => g.markId), found.group?.markId], [own, own.length === 1 ? own[0] : undefined])
    }
  }
  assert.equal(reasons.size, 6)
})

test("a ledger that is not the one on screen is refused", () => {
  const data = [["a", 1, 4], ["b", 5, 2], ["c", 13, 8], ["d", 2, 3], ["e", 26, 1], ["f", 24, 5]].map(([id, x, y]) => ({ id, x, y }))
  const { scene } = line(data, { size: 10, lateness: 6 }), options = { scene, time: "x", value: "y", aggregate: "sum", unit: "tons", revision: 0, lateness: 6 }
  const read = (rows, extra) => traceWindows(rows, { ...options, ...extra }), swap = (id, change) => data.map(row => row.id === id ? { ...row, ...change } : row)
  const { follow } = readTrace(read(data))
  assert.deepEqual(["a", "d", "e", "f"].map(id => follow(id).reason ?? follow(id).group.window), [{ start: 0, end: 10, partial: false }, "late", "held", "held"])
  assert.deepEqual(read(data.map(row => ({ ...row, x: new Date(row.x) }))), read(data))
  assert.throws(() => read(data.slice(1)), /has no record a/)
  assert.throws(() => read(swap("a", { y: 5 })), /the sum of window:0 is 7, not 6/)
  assert.throws(() => read(swap("a", { x: 11 })), /counted a in window:0/)
  assert.throws(() => read(swap("a", { y: null })), /counted a in window:0/)
  assert.throws(() => read(data.slice(0, 4)), /last record is at 13, not 26/)
  assert.throws(() => read(data.filter(row => row.id !== "f")), /1 of its records would still be held, not 2/)
  assert.throws(() => read([...data, { id: "g", x: 3, y: 1 }]), /2 of its records are missing from a drawn window, and 1 came late/)
  assert.throws(() => read(data, { aggregate: "mean" }), /the mean of window:0/)
  assert.throws(() => read(data, { lateness: undefined }), /Give the lateness/)
  assert.throws(() => read(data, { stat: "sum" }), /Unknown window trace option stat/)
  assert.throws(() => read(swap("a", { x: "1" })), /finite number for time/)
  assert.throws(() => traceWindows(data, { ...options, scene: { ...scene, rows: [{ id: "window:0", y: 6, window: { start: 0, end: 10, count: 2, partial: false } }] } }), /aggregate.contributors/)
})

test("windows can be compared, ranked and followed after a correction", () => {
  const data = [["a", 1, 4], ["b", 5, 2], ["c", 13, 8], ["d", 2, 3], ["e", 26, 1], ["f", 24, 5]].map(([id, x, y]) => ({ id, x, y }))
  const setup = { size: 10, lateness: 6 }
  const read = (rows, revision, extra) => traceWindows(rows, { scene: line(rows, { ...setup, ...extra }).scene, time: "x", value: "y", aggregate: "sum", unit: "tons", revision, lateness: 6 })
  // The late record is corrected to its true time, and the held ones are let go.
  const fixed = [data[0], data[3], ...data.slice(1, 3), ...data.slice(4)]
  const change = explainTotalChange({ before: read(data, 0), after: read(fixed, 1, { flush: true }), left: "window:0", right: "window:10" })
  assert.deepEqual([change.shift, change.residual, change.changes.map(row => [row.sourceId, row.before.omission, row.after.category])], [3, 0, [["d", "late", "window:0"]]])
  assert.deepEqual(rankTrace(read(fixed, 1, { flush: true })).groups.map(g => [g.markId, g.rank, g.sourceIds]),
    [["window:0", 1, ["a", "d", "b"]], ["window:10", 2, ["c"]], ["window:20", 3, ["f", "e"]]])
  // A record in two windows is never added twice, and keeps the window that is drawn.
  const twice = read(fixed, 1, { hop: 5, flush: true })
  const again = traceRecords(twice.groups, { id: "markId", by: () => "All", value: "value", unit: "tons", revision: 1 })
  assert.throws(() => joinTraces(again, twice), /twice/)
  assert.throws(() => rankTrace(twice, { limit: 1, rest: "Other" }), /twice/)
  assert.throws(() => explainTotalChange({ before: twice, after: twice, left: "window:0", right: "window:5" }), TypeError)
  const first = readTrace(rankTrace(twice, { limit: 1 }))
  assert.deepEqual(first.follow("b").group.markId, "window:5")
  assert.deepEqual(first.follow("b").category, "window:5")
  assert.equal(first.follow("e").reason, "belowCut")
})

test("a linked zero has members, a missing or filtered measurement does not, even across reductions", () => {
  const data = [{ id: 0, group: "A", v: 0 }, { id: "0", group: "A", v: null },
    { id: "credit", group: "B", v: 0 }, { id: "ignored", group: "B", v: 0 }]
  for (const aggregate of ["mean", "min", "max", "median", "sum", "count"]) {
    const trace = traceRecords(data, { aggregate, unit: "kg", revision: 5, by: "group", value: "v",
      includeIds: [0, "0", "credit"], rows: ["A", "B", "C"] })
    const reader = readTrace(trace)
    const expected = aggregate === "count" ? [0, "0"] : [0]
    assert.deepEqual(reader.recordsOf("A"), expected)
    assert.deepEqual(reader.recordsOf("B"), ["credit"])
    assert.deepEqual(reader.recordsOf("C"), [])
    assert.equal(reader.follow(0).value, aggregate === "count" ? 1 : 0)
    assert.equal(reader.follow("0").status, aggregate === "count" ? "counted" : "omitted")
    assert.equal(reader.follow("ignored").reason, "filtered")
    assert.throws(() => reader.recordsOf(0), /no row/)
    assert.throws(() => readTrace({ ...trace, empty: ["B"] }), /Ambiguous/)
    const outer = traceRecords(trace.groups, { id: "markId", value: "value", unit: "kg", revision: 5, by: () => "total" })
    assert.deepEqual(readTrace(joinTraces(outer, trace)).recordsOf("total"), [...expected, "credit"])
    trace.groups[0].sourceIds.push("ignored")
    assert.deepEqual(reader.recordsOf("A"), expected, "an existing reader keeps its publication")
    assert.throws(() => readTrace(trace), /disagree/)
  }
})
