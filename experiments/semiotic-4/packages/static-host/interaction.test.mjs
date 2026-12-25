import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { test } from "node:test"
import { loadRowFeed } from "./dist/runtime.js"
import { pathDirection } from "./dist/path-direction.js"
import { annotateMark, composeMarks, loadContinuity, loadInteraction, loadStaticRenderer, partitionMarks } from "@semiotic-experiment/static-host"
import { createTransactionalFeed } from "../layout-feed/transaction.mjs"
import { trappingPort } from "../host-core/test/trapping-engine.mjs"

const root = new URL("../../", import.meta.url)
const network = await readFile(process.env.SEMIOTIC_NETWORK_WASM ?? new URL("target/wasm32-unknown-unknown/release/examples/network_author.wasm", root))
const engine = await WebAssembly.compile(await readFile(new URL("./dist/semiotic_static_wasm.wasm", import.meta.url)))
const bounds = await loadInteraction(engine)

test("uniform resizes reuse path clearance and agree with a fresh screen-space scan", async () => {
  const render = await loadStaticRenderer(engine)
  const rows = Array.from({ length: 20000 }, (_, i) => ({ id: "p" + i, x: i / 200, y: 60 + i % 39 }))
  rows.push({ id: "start", x: 100, y: 60 }, { id: "end", x: 500, y: 240 })
  const { scene } = render({ version: 4, chart: "line", direction: true, plot: { width: 540, height: 260 },
    rows, axes: { x: { extent: [0, 540] }, y: { extent: [0, 260] } } })
  const legacy = { ...scene, direction: undefined }
  const ink = { stroke: 2, lastStroke: 2, radius: () => 3 }
  let reads = 0
  const cached = { ...ink, radius() { reads++; return 3 } }
  for (let i = 0; i < 60; i++) {
    const scale = 0.25 + 0.75 * i / 59
    const actual = pathDirection(scene, [], cached, scale, scale, new Map())
    assert.equal(actual?.pointId, "end")
    assert.deepEqual(actual, pathDirection(legacy, [], ink, scale, scale, new Map()))
  }
  assert.equal(reads, 0)
  const stretched = pathDirection(scene, [], cached, 1, 0.5, new Map())
  assert.ok(reads > 0)
  assert.deepEqual(stretched, pathDirection(legacy, [], ink, 1, 0.5, new Map()))
})

test("every frame guards each fact against removal or substitution on the very same records", async () => {
  const cases = JSON.parse(await readFile(new URL("fixtures/frames/reading-identity.json", root)))
  const { frames } = JSON.parse(await readFile(new URL("contracts/frame-vocabulary.json", root)))
  assert.deepEqual(Object.keys(cases), frames.map(f => f.id))
  const reader = await loadContinuity("library", engine)
  const publish = (...bindings) => reader.publish({ generation: 1, sourceRevision: 1,
    marks: bindings.map((facts, i) => ({ id: i, members: i ? ["7", 7] : [7, "7"], bindings: facts })) })
  for (const { id, requires } of frames) {
    const { bindings, replace } = cases[id]
    assert.deepEqual(Object.keys(bindings).sort(), [...requires].sort())
    const frame = publish(bindings)
    const pin = JSON.parse(JSON.stringify(frame.pinReading(0, [id])))
    const result = publish({ ...bindings, ...replace }, bindings).traceReading(pin)
    assert.equal(result.records.single, null)
    assert.deepEqual(result.frames, [id])
    assert.equal(result.basis, "declared")
    assert.deepEqual(result.matches, [1])
    assert.equal(result.single, 1)
    assert.equal(result.motion, "follow")
    assert.deepEqual(result.candidates[0].changed, Object.keys(replace))
    for (const key of requires) {
      const { [key]: omitted, ...rest } = bindings
      const incomplete = publish(rest)
      assert.throws(() => incomplete.pinReading(0, [id]), /unsupportedSourceReading/)
      const partial = incomplete.traceReading(pin)
      assert.deepEqual(partial.candidates[0].missing, [key])
      assert.equal(partial.records.motion, "follow")
      assert.equal(partial.motion, "explain")
      assert.equal(partial.single, null)
      const changed = publish({ ...bindings, [key]: ["other"] }).traceReading(pin)
      assert.deepEqual(changed.candidates[0].changed, [key])
      assert.deepEqual(changed.matches, [])
    }
  }
})

test("no pooling a location and a transfer across marks, no first match bias or borrowed contributors", async () => {
  const r = await loadContinuity("routes", engine)
  const places = { geographicReference: "port" }
  const flows = { linkedItems: ["a,b", "c"], directedLinks: [7, "7"], transferAmounts: "kg" }
  const both = { ...places, ...flows }
  const publish = (...items) => r.publish({ generation: 0, sourceRevision: 2,
    marks: items.map(([bindings, members = ["ticket"]], id) => ({ id, members, bindings })) })
  const first = publish([both])
  const pin = first.pinReading(0, ["places", "flows", "connections"])
  assert.throws(() => first.pinReading(0, []))
  assert.throws(() => first.pinReading(0, ["places", "places"]))
  assert.throws(() => first.pinReading(0, ["bogus"]))
  assert.throws(() => publish([{ encodedValue: [] }]))
  assert.throws(() => publish([{ encodedValue: [null] }]))
  assert.ok(Object.isFrozen(pin.bindings.directedLinks))
  flows.directedLinks.reverse()
  assert.deepEqual(pin.bindings.directedLinks, [7, "7"])
  flows.directedLinks.reverse()
  const target = publish([places], [flows], [both, ["ticket", "other"]], [both, ["other"]])
  const answer = target.traceReading(pin)
  assert.equal(answer.records.exact, true)
  assert.deepEqual(answer.matches, [])
  assert.deepEqual(answer.candidates.map(c => c.missing), [
    ["linkedItems", "directedLinks", "transferAmounts"], ["geographicReference"]
  ])
  assert.throws(() => target.traceReading({ ...pin, observation: { ...pin.observation, generation: 2 } }))
  assert.equal(publish([both], [both]).traceReading(pin).single, null)
  assert.throws(() => target.traceReading(pin), /changed/)
  const changed = publish([{ ...both, linkedItems: ["a", "b,c"] }]).traceReading(pin)
  assert.deepEqual(changed.candidates[0].changed, ["linkedItems"])
  assert.equal(publish([both]).traceReading(pin).single, 0)
})

test("the formula follows typed record IDs through promotion, reordering and corrections", async () => {
  const reader = await loadContinuity("prices", engine)
  const graph = value => composeMarks([
    { kind: "reading", label: "Before", id: "a", record: 7, value: 2 },
    { kind: "reading", label: "After", id: "b", record: "7", value },
    { kind: "change", label: "Gain", id: "gain", subjects: ["a", "b"] },
    { kind: "change", label: "Loss", id: "loss", subjects: ["b", "a"] },
    { kind: "reference", label: "Note", id: "note", subjects: ["gain"] },
    { kind: "sum", label: "Both", id: "total", subjects: ["b", "a"] }
  ])
  const bindings = { encodedValue: ["price", "USD"] }
  const publish = (sourceRevision, ...marks) => reader.publish({ generation: 0, sourceRevision,
    marks: marks.map(m => ({ ...m, bindings })) })
  const zero = graph(2)
  const pin = publish(1, zero.get("note")).pinReading("note", ["measurements"])
  // Both directions have value zero, identical records and the same unit.
  const reversed = publish(2, zero.get("loss")).traceReading(pin)
  assert.equal(reversed.basis, "linear")
  assert.equal(reversed.records.single, "loss")
  assert.equal(reversed.candidates[0].sameCalculation, false)
  assert.equal(reversed.single, null)
  assert.deepEqual(reversed.candidates[0].correction, { record: 7, before: -1, after: 1 })
  assert.match(reversed.text, /record 7.*by -1.*by 1/)
  const next = graph(4)
  const trace = publish(3, next.get("total"), next.get("gain"), { id: "unverified", members: [7, "7"] }).traceReading(pin)
  assert.deepEqual(trace.matches, ["gain"])
  assert.equal(trace.candidates[2].sameCalculation, false)
  const split = publish(4, next.get("a"), next.get("b")).traceReading(pin)
  assert.equal(split.records.motion, "regroup")
  assert.equal(split.motion, "explain")
  assert.deepEqual(split.candidates, [])
  assert.throws(() => publish(5, { id: "bad", members: [1], coefficients: [] }))
})

test("following one reading coalesces pushes and releases the subscription", async () => {
  const reader = await loadContinuity("visits", engine)
  const pin = reader.publish({ generation: 0, sourceRevision: 0,
    marks: [{ id: "visit", members: [1], bindings: { encodedValue: "minutes" } }] }).pinReading("visit", ["measurements"])
  const state = { generation: 0, sourceRevision: 1 }
  let update
  const owner = {
    state: () => state, subscribe(fn) { update = fn; return () => { update = null } },
    contributorFrame: () => ({ sourceRevision: state.sourceRevision, marks: [{ id: "row", members: [1] }] }),
    semanticScene: () => ({ ...state, evidence: {}, table: { offset: 0, nextOffset: null, totalRows: 1,
      rows: [{ id: "row", rowIndex: 0, shape: { kind: "point", radius: 1 } }] } })
  }
  const events = []
  const stop = reader.followReading(owner, pin, e => events.push(e),
    () => ({ bindings: { encodedValue: state.sourceRevision === 1 ? "minutes" : "hours" } }))
  await new Promise(setImmediate)
  state.sourceRevision++
  update()
  state.sourceRevision++
  update()
  await new Promise(setImmediate)
  assert.deepEqual(events.map(e => [e.reading.records.sourceRevision, e.reading.motion]), [[1, "follow"], [3, "explain"]])
  state.sourceRevision++
  update()
  stop()
  await new Promise(setImmediate)
  assert.equal(update, null)
  assert.equal(events.length, 2)
})

test("a pin follows a note into an arrow chart, its guide and the readings behind it", async () => {
  const marks = composeMarks([
    { id: "last", label: "Last week", kind: "reading", value: 13, record: "prior" },
    { id: "a", label: "Damson", kind: "reading", value: 10, record: "first" },
    { id: "b", label: "Mirabelle", kind: "reading", value: 9, record: "second" },
    { id: "plums", label: "Plums", kind: "sum", subjects: ["a", "b"] },
    { id: "delta", label: "Growth", kind: "change", subjects: ["last", "plums"] },
    { id: "guide", label: "Largest gain", kind: "reference", subjects: ["delta"] }
  ])
  const arrow = { kind: "arrow", x1: 5, y1: 30, x2: 35, y2: 30 }
  const note = annotateMark(marks.project("delta", arrow, "annotation"), "Six more")
  assert.deepEqual([note.x, note.y, note.shapes, note.description], [35, 30, [arrow], "Growth · 6"])
  const reader = await loadContinuity("market", engine)
  const frame = (sourceRevision, marks) => reader.publish({ generation: 0, sourceRevision, marks })
  const pin = frame(1, [note.evidence]).pin("delta")
  const main = marks.project("delta", { ...arrow, x2: 65 })
  assert.equal(frame(2, [main]).trace(pin).single, "delta")
  const guide = marks.project("guide", { kind: "line", x1: 65, y1: 30, x2: 65, y2: 10 }, "annotation")
  assert.equal(frame(3, [guide]).trace(pin).single, "guide")
  const children = partitionMarks(marks, "plums", { x: 0, y: 0, width: 190, height: 32 }).slice(1)
  const current = frame(4, children).trace(pin)
  assert.deepEqual(current.matches.map(m => m.id), ["a", "b"])
  assert.deepEqual(current.missing, ["prior"])
})

test("an overlapping route counts distinct records and allows recovery without selection drift", async () => {
  const reader = await loadContinuity("tickets", engine)
  const first = reader.publish({ generation: 1, sourceRevision: 2, marks: [{ id: 0, members: ["a", 3, "3"] }] })
  const pin = first.pin(0)
  const snapshot = first.snapshot()
  assert.deepEqual(snapshot.marks, [{ id: 0, members: ["a",3,"3"] }])
  assert.equal(snapshot.sourceRevision, pin.sourceRevision)
  assert.ok(Object.isFrozen(snapshot.marks[0].members))
  assert.ok(Object.isFrozen(pin.members))
  const route = reader.publish({ generation: 1, sourceRevision: 3, marks: [
    { id: 0, members: ["a", 3] }, { id: "0", members: [3, "3"] }, { id: 1, members: [3, "d"] }
  ] })
  assert.throws(() => first.pin(0), /changed/)
  assert.throws(() => first.snapshot(), /changed/)
  const answer = route.trace(pin)
  assert.deepEqual(answer.matches.map(m => [m.id, m.shared, m.whole]), [[0, 2, true], ["0", 2, true], [1, 1, false]])
  assert.deepEqual([answer.motion, answer.single, answer.covered, answer.incidences], ["regroup", null, 3, 5])
  assert.throws(() => route.trace({ ...pin, scope: "elsewhere" }), /source/)
  assert.throws(() => route.trace({ ...pin, generation: 2 }), /generation/)
  for (const members of [[], ["a", "a"], [null], [NaN], [Number.MAX_SAFE_INTEGER + 1]]) {
    assert.throws(() => reader.publish({ generation: 1, sourceRevision: 4, marks: [{ id: 2, members }] }))
  }
  assert.deepEqual(route.trace(pin), answer, "rejected index leaves the published view intact")
  const mixed = reader.publish({ generation: 1, sourceRevision: 4, marks: [{ id: 0, members: ["a", "3", "d"] }] })
  const partial = mixed.trace(pin)
  assert.deepEqual([partial.blocked, partial.missing, partial.motion], [["a", "3"], [3], "explain"])
  const recovered = reader.publish({ generation: 1, sourceRevision: 5, marks: [{ id: 0, members: ["3", "a", 3] }] })
  assert.equal(recovered.trace(pin).single, 0)
  const ambiguous = reader.publish({ generation: 1, sourceRevision: 6, marks: [pin, { ...pin, id: 1 }] })
  assert.equal(ambiguous.trace(pin).single, null)
  const empty = reader.publish({ generation: 1, sourceRevision: 7, marks: [] })
  assert.deepEqual(empty.trace(pin).missing, pin.members)
})

test("two ambiguous views together can isolate a ticket and certify when that becomes impossible", async () => {
  const [left, right, foreign] = await Promise.all(["visits", "visits", "other"].map(scope => loadContinuity(scope, engine)))
  const view = (reader, members) => reader.publish({ generation: 0, sourceRevision: 1, marks: [{ id: 0, members }] })
  const pin = view(left, [7]).pin(0)
  const bar = view(left, [7, "7"])
  const cell = view(right, [7, "extra"])
  assert.equal(bar.trace(pin).exact, false)
  assert.equal(cell.trace(pin).exact, false)
  const plan = bar.filter(pin, cell)
  assert.equal(plan.exact, true)
  assert.deepEqual(plan.rescued, [7])
  assert.deepEqual(plan.clauses, [[{ view: 0, id: 0 }, { view: 1, id: 0 }]])
  assert.throws(() => bar.filter(pin, view(foreign, [7])), /source/)
  const next = view(right, ["7", 7, "extra"])
  assert.throws(() => bar.filter(pin, cell), /changed/)
  const impossible = bar.filter(pin, next)
  assert.deepEqual(impossible.inseparable, [{member: 7, outsider: "7"}])
  assert.deepEqual(impossible.clauses, [])
  assert.equal(impossible.covered, 0)
})

test("the reader keeps observed baseline bars but cannot pin fills or collapsed geometry", async () => {
  const reader = await loadContinuity("payments", engine)
  const state = { generation: 0, sourceRevision: 1 }
  const rows = [
    ["zero", 0, 5, 0, [["free", 0]]],
    ["net", 0, 0, 5, [["sale", 5], ["refund", -5]]],
    ["fill", 0, 5, 0, []],
    ["clipped", 5, 5, 0, [["clipped-sale", 5]]],
    ["collapsed", 0, 0, 0, [["other", 0]]]
  ].map(([id, value, width, height, inputs], rowIndex) => ({
    id, rowIndex, cells: [id, value], shape: { kind: "rect", x: 0, y: 0, width, height },
    details: { barTrace: { revision: 1, unit: "USD", aggregate: "sum",
      inputs: inputs.map(([sourceId, value]) => ({ sourceId, value })) } }
  }))
  const owner = {
    state: () => state,
    contributorFrame: () => ({ sourceRevision: 1, marks: rows.map(({ id, details }) => ({
      id, members: details.barTrace.inputs.map(input => input.sourceId)
    })) }),
    semanticScene: () => ({ ...state, evidence: {}, table: { offset: 0, nextOffset: null, totalRows: rows.length, rows } })
  }
  const frame = await reader.read(owner)
  assert.deepEqual(frame.pin("zero").members, ["free"])
  assert.deepEqual(frame.pin("net").members, ["sale", "refund"])
  for (const id of ["fill", "clipped", "collapsed"]) assert.throws(() => frame.pin(id))
})

test("reader refuses stale, incomplete and held scenes and excludes zero-area marks", async () => {
  const reader = await loadContinuity("tickets", engine)
  const state = { generation: 0, sourceRevision: 3 }
  const rows = [
    { id: "a", rowIndex: 0, shape: { kind: "point", radius: 3 } },
    { id: "b", rowIndex: 1, shape: { kind: "rect", width: 7, height: 0 } },
    { id: "c", rowIndex: 2, shape: null }
  ]
  const scene = { sourceRevision: 3, evidence: {}, table: { rows, totalRows: 3, offset: 0, nextOffset: null } }
  const owner = { state: () => state, semanticScene: async () => scene }
  const alone = row => [row.id]
  await assert.rejects(reader.read(owner), /explicit/)
  const frame = await reader.read(owner, alone)
  const pin = frame.pin("a")
  assert.throws(() => frame.pin("b"))
  assert.throws(() => frame.pin("c"))
  scene.table.totalRows++
  await assert.rejects(reader.read(owner, alone), /changed/)
  scene.table.totalRows--
  scene.evidence.presentation = { presentedRevision: 2 }
  await assert.rejects(reader.read(owner, alone), /changed/)
  scene.evidence.presentation.presentedRevision++
  const delayed = reader.read(owner, alone)
  const newer = reader.publish({ ...state, marks: [pin] })
  await assert.rejects(delayed, /changed/)
  assert.equal(newer.trace(pin).single, "a")
  const live = await reader.read(owner, alone)
  state.sourceRevision++
  assert.throws(() => live.trace(pin), /changed/)
})
for (const fixture of ["dag-optimal", "treemap-optimal"]) {
  test("measures authored-to-optimized movement for the real " + fixture + " scene", async () => {
    const graph = JSON.parse(await readFile(new URL("fixtures/network/" + fixture + ".json", root)))
    const feed = await createTransactionalFeed({ ...graph, includeScene: true }, { source: network })
    const { authoredScene, scene } = feed.snapshot()
    const stability = bounds.networkStability(authoredScene, scene)
    assert.equal(stability.matched, scene.nodes.length)
    assert.equal(stability.entered + stability.exited, 0)
    const sum = scene.nodes.reduce((distance, node) => {
      const prior = authoredScene.nodes.find(other => other.id === node.id)
      return distance + Math.hypot(node.x - prior.x, node.y - prior.y)
    }, 0)
    assert.ok(Math.abs(sum - stability.totalDisplacement) <= 1e-8)
    assert.equal(bounds.networkStability(scene, scene).totalAreaChange, 0)
    feed.dispose()
  })
}

test("two live scatter charts share authored identity across different local handles", async () => {
  const { loadScatterRuntime } = await import("../browser/dist/runtime.js")
  const { createLinkedSelection } = await import("../stream-primitives/linked.mjs")
  const module = await WebAssembly.compile(await readFile(new URL("../browser/dist/semiotic_scatter_wasm.wasm", import.meta.url)))
  const runtime = await loadScatterRuntime(module)
  function chart(ids) {
    return runtime.createOwner({ version: 3, idType: "string", capacity: ids.length, plot: { width: 100, height: 100 },
      commands: [{ op: "appendBatch", expectedRevision: 0, rows: ids.map((id, x) => ({ id, x, y: x })) }] })
  }
  const left = chart(["ORD", "BUF"]), right = chart(["SFO", "SEA", "ORD"])
  const group = createLinkedSelection("airports")
  const detach = [left, right].map(owner => group.subscribe(value => {
    const { sceneRevision } = owner.scene()
    assert.ok("revision" in owner.dispatch({ op: "select", id: value?.id ?? null, expectedRevision: sceneRevision }))
  }))
  try {
    group.select({ scope: "airports", id: "ORD" })
    const a = left.scene(), b = right.scene()
    assert.notEqual(a.selected, b.selected)
    assert.equal(new Map(a.sourceMap).get(a.selected), "ORD")
    assert.equal(new Map(b.sourceMap).get(b.selected), "ORD")
    group.select(null)
    assert.equal(left.scene().selected, null)
    assert.equal(right.scene().selected, null)
  } finally {
    detach.forEach(unsubscribe => unsubscribe())
    left.dispose()
    right.dispose()
  }
})

function layoutFixture() {
  const state = { generation: 0, sourceRevision: 2 }
  const plot = { x: 0, y: 0, width: 100, height: 80 }
  return {
    state: () => state,
    rows: [],
    plot,
    semanticScene(offset, limit) {
      const rows = this.rows.slice(offset, offset + limit)
      const end = offset + rows.length
      return { sourceRevision: state.sourceRevision, evidence: { component: "Test", plot },
        table: { offset, rows, totalRows: this.rows.length, nextOffset: end < this.rows.length ? end : null } }
    }
  }
}

test("layout capture separates churn, movement, resize and reset across bounded WASM batches", async () => {
  const owner = layoutFixture()
  const point = (id, x, y) => ({ id, shape: { kind: "point", radius: 2, x, y } })
  const run = (x, y) => Array.from({ length: 513 }, (_, i) => point(i + 2 ** 32, x + i, y))
  owner.rows = [...run(0, 1), point(7, 1, 1), point("7", 1, 1), { id: "hidden", shape: null }]
  const first = await bounds.captureLayout(owner)
  assert.equal(first.omitted, 1)
  assert.equal(first.coincident, 2)
  assert.deepEqual(first.firstCoincidence, [2 ** 32 + 1, 7])
  owner.state().sourceRevision++
  owner.plot.width++
  owner.rows = [point("new", 4, 2), point(7, 1, 1), ...run(3, 5).reverse()]
  const second = await bounds.captureLayout(owner, { pageSize: 7 })
  assert.deepEqual(bounds.layoutStability(first, second), { matched: 514, unchanged: 1, entered: 1, exited: 1,
    reset: false, plotChanged: true, totalDisplacement: 2565, maxDisplacement: 5, totalAreaChange: 0 })
  owner.rows = [{ id: 7, shape: { kind: "rect", x: -2, y: -2, width: 6, height: 6 } }]
  const resized = await bounds.captureLayout(owner)
  assert.deepEqual(bounds.layoutStability(second, resized), { matched: 1, unchanged: 0, entered: 0, exited: 514,
    reset: false, plotChanged: false, totalDisplacement: 0, maxDisplacement: 0, totalAreaChange: 20 })
  owner.state().generation++
  const reset = await bounds.captureLayout(owner)
  assert.deepEqual(bounds.layoutStability(resized, reset), { matched: 0, unchanged: 0, entered: 1, exited: 1,
    reset: true, plotChanged: false, totalDisplacement: 0, maxDisplacement: 0, totalAreaChange: 0 })
  const other = await bounds.captureLayout(layoutFixture())
  assert.throws(() => bounds.layoutStability(first, other), /same chart/)
  assert.throws(() => bounds.layoutStability({ ...first }, second), /same chart/)
})

test("capture checks geometry at each page and on completion independently of hover", async () => {
  const owner = layoutFixture()
  owner.geometryRevision = 0
  owner.rows = [{ id: 1, shape: null }, { id: 2, shape: null }]
  const read = owner.semanticScene.bind(owner)
  const capture = () => bounds.captureLayout(owner, { pageSize: 1 })
  owner.semanticScene = (offset, limit) => {
    owner.state().presentationRevision = offset + 1
    return read(offset, limit)
  }
  assert.equal((await capture()).omitted, 2)
  let calls = 0
  owner.semanticScene = (offset, limit) => {
    calls++
    owner.geometryRevision++
    return read(offset, limit)
  }
  await assert.rejects(capture(), /changed during layout capture/)
  assert.equal(calls, 1)
  owner.semanticScene = (offset, limit) => {
    const page = read(offset, limit)
    if (offset) Object.defineProperty(page.table.rows[0], "shape", {
      get() { owner.geometryRevision++; return null }
    })
    return page
  }
  await assert.rejects(capture(), /changed during layout capture/)
})

test("layout capture refuses stale, partial and ambiguous readings", async () => {
  const owner = layoutFixture()
  const capture = () => bounds.captureLayout(owner, { pageSize: 1 })
  const scene = owner.semanticScene.bind(owner)
  owner.rows = [{ id: 0, shape: null }, { id: 0, shape: null }]
  await assert.rejects(capture(), /distinct/)
  owner.rows[1].id = 1
  owner.semanticScene = (offset, limit) => {
    const page = scene(offset, limit)
    if (offset) owner.state().sourceRevision++
    return page
  }
  await assert.rejects(capture(), /changed/)
  owner.semanticScene = () => ({ ...scene(0, 1), table: { ...scene(0, 1).table, nextOffset: null } })
  await assert.rejects(capture(), /Inconsistent/)
  owner.semanticScene = () => ({ ...scene(0, 1), evidence: { ...scene(0, 1).evidence, presentation: { presentedRevision: 0 } } })
  await assert.rejects(capture(), /presented/)
  owner.semanticScene = scene
  owner.rows[0].shape = { kind: "point", x: 2, y: 3, radius: -1 }
  await assert.rejects(capture(), /footprint/)
  await assert.rejects(bounds.captureLayout(owner, { signal: AbortSignal.abort() }), { name: "AbortError" })
})

const arrow = (id, x, y, right, bottom, priority = 1) =>
  ({ id, priority, kind: "arrow", from: { x, y }, to: { x: right, y: bottom } })
const plan = (items, options) => bounds.motionAnnotations({ width: 400, height: 250, items, ...options })

test("one arrow can cost two readings, and prior visibility breaks a tie without overriding intent", async () => {
  const across = arrow("A", 30, 100, 250, 100, 5)
  const left = arrow("B", 80, 20, 80, 180, 3)
  const right = arrow("C", 160, 20, 160, 180, 3)
  const selected = plan([across, left, right], { retained: ["A"] })
  assert.deepEqual(selected.visible, ["B", "C"])
  assert.equal(selected.selection.utility, 6)
  const covered = (x, y) => selected.obstacles.some(r =>
    r.x <= x && x <= r.x + r.width && r.y <= y && y <= r.y + r.height)
  assert.equal(covered(80, 90), true) // selected shaft protects its length from ordinary labels
  assert.equal(covered(120, 100), false) // withheld shaft is free space
  assert.equal(selected.readings[0].status, "collision")
  assert.deepEqual(selected.readings[0].conflictsWith, ["B", "C"])
  assert.deepEqual(plan([right, left, across]).visible, selected.visible)
  assert.deepEqual(plan([right, left, across], { limit: 1 }).visible, ["A"])
  assert.deepEqual(plan([left, right], { limit: 1, retained: ["C"] }).visible, ["C"])
  assert.deepEqual(plan([left, right], { ink: 180 }).visible, ["B"])
  assert.deepEqual(plan([left, right], { ink: 0 }).visible, [])
  assert.equal(plan([left], { limit: 0 }).readings[0].status, "limit")
  assert.equal(plan([left], { obstacles: [{ x: 78, y: 130, width: 1, height: 8 }] }).readings[0].status, "obstacle")
  assert.equal(plan([arrow("D", 20, 20, 200, 200)], {
    obstacles: [{ x: 20, y: 180, width: 10, height: 10 }]
  }).readings[0].status, "shown")
  assert.equal(plan([left, arrow("stop", 80, 70, 80, 70)]).readings[0].status, "obstacle")
  assert.equal(plan([arrow("off", -1, 30, 25, 20)]).readings[0].status, "outside")
  assert.equal(plan([arrow("edge", 5, 2, 55, 2)]).readings[0].status, "outside")
  assert.equal(plan([left], { pixelsPerUnit: 0.04 }).readings[0].status, "too-small")
  assert.equal(plan([left, { ...arrow("dot", 91, 70, 91, 70), radius: 12 }]).readings[0].status, "obstacle")
  const dense = plan(Array.from({ length: 20 }, (_, i) => arrow(i, 20, i * 25 + 12, 45, i * 25 + 12)), { height: 520 })
  assert.equal(dense.selection.considered, 16)
  assert.equal(dense.selection.shortlistedOut, 4)
  assert.equal(dense.visible.length, 6)
  assert.equal(dense.readings.length, 20)
  assert.throws(() => plan([left, left]), /Duplicate/)
  assert.throws(() => plan([left], { limit: 17 }), /budget/)
})

test("velocity, mean path speed, trajectory and physical torque answer different questions", async () => {
  const { motionPaths } = await import("@semiotic-experiment/static-host")
  const samples = [{ x: 20, y: 100, atMs: 0 }, { x: 80, y: 100, atMs: 1000 }, { x: 80, y: 60, atMs: 3000 }]
  const cue = { kind: "velocity", id: 1, samples }
  const scene = plan([cue])
  const [r] = scene.readings
  assert.deepEqual(r.velocity, { x: 0, y: -20 })
  assert.equal(r.speed, 20)
  assert.equal(r.meanSpeed, 100 / 3)
  assert.equal(r.turn, 90)
  const stopped = plan([{ ...cue, kind: "trajectory", samples: [...samples, { x: 80, y: 60, atMs: 4000 }] }])
  assert.equal(stopped.readings[0].speed, 0)
  assert.match(stopped.readings[0].description, /\(80, 60\) at \+3000 ms, \(80, 60\) at \+4000 ms/)
  assert.equal(stopped.readings[0].status, "shown")
  assert.equal(plan([{ ...cue, samples: [...samples, { x: 80, y: 100, atMs: 4000 }] }]).readings[0].turn, undefined)
  assert.equal(r.torqueNm, undefined)
  assert.deepEqual(scene.annotations[0].shapes, [{ kind: "arrow", x1: 80, y1: 80, x2: 80, y2: 60 }])
  assert.match(motionPaths(scene)[0].d, /^M80 80L80 60/)
  assert.equal(plan([cue], { horizonMs: 2000 }).annotations[0].shapes[0].y1, 100)
  assert.equal(plan([{ ...cue, kind: "trajectory" }]).annotations[0].shapes.length, 2)
  assert.equal(plan([{ ...cue, kind: "speed" }]).annotations[0].shapes.every(s => s.kind === "line"), true)
  assert.equal(plan([cue], { horizonMs: 50 }).readings[0].status, "too-small")
  for (const y of [3, -3, 0]) {
    const moment = plan([{ kind: "torque", id: "gate", at: { x: 200, y: 90 },
      armMetres: { x: 2, y: 0 }, forceNewtons: { x: 42, y } }])
    assert.equal(moment.readings[0].torqueNm, 2 * y)
    assert.equal(moment.annotations.length, Number(y !== 0))
    if (y) assert.equal(Math.sign(90 - moment.annotations[0].shapes[0].y2), Math.sign(y))
  }
  assert.throws(() => plan([{ ...cue, samples: [...samples].reverse() }]), /increasing/)
  assert.throws(() => plan([{ ...cue, samples: [samples[1], samples[1]] }]), /increasing/)
  assert.throws(() => plan([{ ...cue, samples: [samples[1], { ...samples[2], x: Infinity }] }]), /finite/)
  samples[0].x = 800
  assert.equal(r.samples[0].x, 20)
})

test("layout motion never bridges an identity gap, dataset reset, restyle or domain change", async () => {
  const owner = layoutFixture()
  owner.geometryRevision = 0
  const marks = x => [7, "7"].map((id, i) => ({ id, shape: { kind: "point", x, y: 20 + i * 40, radius: 2 } }))
  const record = async (atMs, rows) => {
    owner.state().sourceRevision++
    owner.rows = rows
    return { atMs, layout: await bounds.captureLayout(owner, { pageSize: 1 }) }
  }
  const a = await record(0, marks(10)), b = await record(2000, marks(50))
  const result = bounds.layoutMotion([a, b])
  assert.deepEqual(result.visible, [7, "7"])
  assert.equal(result.readings[0].speed, 20)
  assert.equal(result.basis, "layout")
  assert.deepEqual(result.revisions, [3, 4])
  const headings = bounds.layoutMotion([a, b], { questions: [
    { id: "turn", kind: "direction", subjects: [7, "7"] }
  ], minimize: "ink" })
  assert.deepEqual(headings.readings.map(r => r.glyph), ["heading", "heading"])
  assert.match(headings.summary, /covers 1 of 1 questions/)
  assert.throws(() => bounds.layoutMotion([b, a]), /ordered/)
  const gap = await record(3000, marks(60).slice(1)), c = await record(4000, marks(70))
  assert.deepEqual(bounds.layoutMotion([b, gap, c]).missing, [7])
  const denied = async () => {
    const d = await record(5000, marks(80))
    assert.throws(() => bounds.layoutMotion([c, d]), /requires one owner/)
  }
  owner.geometryRevision++
  await denied()
  owner.geometryRevision--
  owner.state().generation++
  await denied()
  owner.state().generation--
  owner.plot.width++
  await denied()
  owner.plot.width--
  const read = owner.semanticScene.bind(owner)
  owner.semanticScene = (...args) => {
    const page = read(...args)
    page.evidence.xDomain = [0, 3]
    return page
  }
  await denied()
})

test("a single snapshot can retrace ordered records without erasing another series or jumping a gap", async () => {
  const owner = layoutFixture()
  const point = (id, x) => ({ id, shape: { kind: "point", radius: 2, x, y: 40 } })
  owner.rows = [point(7, 50), point("7", 10), point("end", 80)]
  const observations = [{ id: "7", atMs: 0 }, { id: 7, atMs: 500 }, { id: "end", atMs: 2000 }]
  const track = { id: "train", observations, label: "Local" }
  const plot = await bounds.captureLayout(owner)
  const result = bounds.seriesMotion(plot, [track])
  assert.deepEqual(result.series, [{ id: "train", ids: ["7", 7, "end"] }])
  assert.equal(result.readings[0].speed, 20)
  assert.equal(result.readings[0].meanSpeed, 35)
  assert.deepEqual(result.visible, ["train"])
  assert.throws(() => bounds.seriesMotion(plot, [track, { ...track, id: "other" }]), /Duplicate motion subject/)
  assert.throws(() => bounds.seriesMotion(plot, [{ ...track, observations: [...observations].reverse() }]), /times/)
  owner.rows.push(point("bus", 65))
  const crossing = bounds.seriesMotion(await bounds.captureLayout(owner), [track])
  assert.equal(crossing.readings[0].status, "obstacle")
  owner.rows[0].shape = null
  const gap = bounds.seriesMotion(await bounds.captureLayout(owner), [track])
  assert.deepEqual(gap.missing, ["train"])
  assert.deepEqual(gap.visible, [])
})

const moving = (id, x, dx, y = 80, dy = 0) => ({
  kind: "velocity", id, samples: [{ x: x - dx, y: y - dy, atMs: 0 }, { x, y, atMs: 1000 }]
})
const gapQuestion = { id: "gap", kind: "separation", subjects: ["A", "B"], weight: 2 }
const bothQuestions = [gapQuestion, { id: "rates", kind: "speed", subjects: ["A", "B"] }]

test("a heading has its own minimum size even when the velocity arrow is too short", () => {
  const slow = moving("A", 100, 1)
  const heading = { id: "way", kind: "direction", subjects: ["A"] }
  const speed = { id: "rate", kind: "speed", subjects: ["A"] }
  const ask = options => plan([slow], { questions: [heading, speed], ...options })
  for (const pixelsPerUnit of [0.5, 1, 2]) {
    const scene = ask({ pixelsPerUnit })
    assert.equal(scene.readings[0].glyph, "heading")
    assert.deepEqual(scene.evidence.answers.map(q => q.covered), [true, false])
    const [wing] = scene.annotations[0].shapes
    assert.ok((wing.x2 - wing.x1) * pixelsPerUnit >= 8)
    assert.deepEqual(scene.annotations, ask({ pixelsPerUnit, horizonMs: 50 }).annotations)
  }
  assert.equal(plan([slow]).readings[0].status, "too-small")
  assert.equal(plan([slow], { questions: [speed] }).readings[0].status, "too-small")
  assert.equal(ask({ obstacles: [{ x: 92, y: 75, width: 2, height: 10 }] }).readings[0].status, "obstacle")
  assert.equal(ask({ ink: 0 }).readings[0].status, "ink")
  assert.deepEqual(plan([moving("A", 100, 0)], { questions: [heading] }).visible, [])
  const pair = plan([slow, moving("B", 220, -1)], { questions: bothQuestions })
  assert.deepEqual(pair.readings.map(r => r.glyph), ["heading", "heading"])
  assert.deepEqual(pair.evidence.answers.map(q => q.covered), [true, false])
})

test("one chart buys complete answers at the minimum stroke cost for each budget", () => {
  const items = [moving("A", 146, 32), moving("B", 241, -32)]
  const run = (ink, limit = 5) => plan(items, { questions: bothQuestions, ink, limit, horizonMs: 1500 })
  const light = run(40)
  assert.deepEqual(light.evidence.frontier, [
    { ink: 0, utility: 0, cues: 0 }, { ink: 40, utility: 2, cues: 2 }, { ink: 132, utility: 3, cues: 2 }
  ])
  assert.equal(light.evidence.answers[0].separation, "closing")
  assert.deepEqual(light.evidence.answers.map(a => a.covered), [true, false])
  assert.deepEqual(light.readings.map(r => r.glyph), ["heading", "heading"])
  assert.ok(light.annotations.every(a => a.shapes.length === 2 && a.shapes.every(s => s.kind === "line")))
  assert.deepEqual(run(39).visible, [])
  assert.deepEqual(run(132, 1).visible, [])
  assert.deepEqual(run(132).readings.map(r => r.glyph), ["velocity", "velocity"])
  assert.deepEqual(run(132).evidence.answers.map(a => a.covered), [true, true])
  assert.deepEqual(run(131).evidence.frontier, light.evidence.frontier)
  assert.deepEqual(plan([...items].reverse(), { questions: bothQuestions, ink: 40, horizonMs: 1500 }).visible, light.visible)
  const after = [moving("A", 210, 32), moving("B", 177, -32)]
  assert.deepEqual(plan(after, { horizonMs: 1500 }).visible, [])
  const opened = plan(after, { horizonMs: 1500, questions: bothQuestions })
  assert.equal(opened.evidence.answers[0].separation, "opening")
  assert.deepEqual(opened.evidence.answers.map(a => a.covered), [true, false])
  assert.deepEqual(opened.visible, ["A", "B"])
  assert.equal(opened.readings[0].speed, 32)
})

test("a chase with identical headings can have opposite answers and requires both velocities", () => {
  for (const [speed, answer] of [[16, "closing"], [32, "level"], [48, "opening"]]) {
    const pair = [moving("A", 146, 32), moving("B", 241, speed)]
    const narrow = plan(pair, { questions: [gapQuestion], ink: 40 })
    assert.equal(narrow.evidence.answers[0].requires, "original")
    assert.equal(narrow.evidence.answers[0].separation, answer)
    assert.deepEqual(narrow.visible, [])
    assert.deepEqual(plan(pair, { questions: [gapQuestion] }).readings.map(r => r.glyph), ["velocity", "velocity"])
    const direction = plan(pair, { minimize: "ink", questions: [{ ...gapQuestion, kind: "direction" }] })
    assert.deepEqual(direction.readings.map(r => r.glyph), ["heading", "heading"])
  }
})

test("sector certificates survive changes in speed, reflection and axis order, including exact boundaries", () => {
  for (const x of [-1, 1]) for (const y of [-1, 1]) for (const vertical of [false, true]) {
    for (const [u, v] of [[20, 10], [20, 11], [17, 20], [10, 20], [0, 20]]) {
      const dx = x * (vertical ? v : u), dy = y * (vertical ? u : v)
      for (const sign of [-1, 1]) {
        const pair = [moving("A", 170, sign*dx, 125, sign*dy),
          moving("B", 170+3*dx, -2*sign*dx, 125+3*dy, -2*sign*dy)]
        const [answer] = plan(pair, { questions: [gapQuestion] }).evidence.answers
        assert.equal(answer.separation, sign === 1 ? "closing" : "opening")
        assert.equal(answer.requires, "heading")
      }
    }
  }
  // The edge of an east-facing sector is perpendicular to this baseline.
  const tangent = [moving("A", 100, 30), moving("B", 140, -30, 160)]
  assert.equal(plan(tangent, { questions: [gapQuestion] }).evidence.answers[0].requires, "original")
  for (const sign of [-1, 1]) {
    const oneTangent = [moving("A", 100, 30 * sign), moving("B", 140, -30 * sign, 160, -30 * sign)]
    const [a] = plan(oneTangent, { questions: [gapQuestion] }).evidence.answers
    assert.equal(a.requires, "heading")
    assert.equal(a.separation, sign === 1 ? "closing" : "opening")
    const reversed = plan(oneTangent.map(r => ({ ...r, id: r.id === "A" ? "B" : "A" })), { questions: [gapQuestion] })
    assert.deepEqual(reversed.evidence.answers, [a])
    oneTangent[1] = moving("B", 140 - 2 ** -45, -30 * sign, 160, -30 * sign)
    assert.equal(plan(oneTangent, { questions: [gapQuestion] }).evidence.answers[0].requires, "original")
  }
  tangent[1] = moving("B", 140 + 2 ** -45, -30, 160)
  assert.equal(plan(tangent, { questions: [gapQuestion] }).evidence.answers[0].requires, "heading")
})

test("unavailable evidence cannot earn credit, and filters never remove unrelated obstacles", () => {
  const a = moving("A", 100, 30), b = moving("B", 240, -30)
  const later = moving("B", 240, -30)
  later.samples[1].atMs++
  for (const items of [[a], [a, later], [a, moving("B", 100, 10)], [a, moving("B", 240, 0)]]) {
    const s = plan(items, { questions: [gapQuestion] })
    assert.equal(s.evidence.answers[0].requires, "unavailable")
    assert.equal(s.selection.utility, 0)
    assert.deepEqual(s.visible, [])
  }
  const hidden = plan([a,b,moving(1,95,10)], { questions: [gapQuestion] })
  assert.deepEqual(hidden.visible, [])
  assert.equal(hidden.readings[2].status, "unasked")
  for (const questions of [[], [gapQuestion, gapQuestion], [{ ...gapQuestion, subjects: ["A","A"] }],
    [{ ...gapQuestion, weight: 256 }], [{ ...gapQuestion, kind: "made-up" }]]) {
    assert.throws(() => plan([a,b], { questions }), /question/)
  }
})

test("less ink can occupy more space, and the ink limit still binds under footprint minimization", () => {
  const pair = [moving("A", 146, 32), moving("B", 241, 16)]
  const questions = [{ ...gapQuestion, kind: "direction" }]
  const shortest = plan(pair, { questions, minimize: "ink" })
  const smallest = plan(pair, { questions })
  assert.deepEqual([shortest.selection.used, shortest.selection.addedCells], [40, 46])
  assert.deepEqual([smallest.selection.used, smallest.selection.addedCells], [54, 44])
  assert.equal(shortest.selection.utility, smallest.selection.utility)
  assert.deepEqual(smallest.readings.map(r => r.glyph), ["heading", "velocity"])
  const capped = plan(pair, { questions, ink: 53 })
  assert.equal(capped.selection.used, 40)
  assert.equal(capped.selection.addedCells, 46)
  assert.throws(() => plan(pair, { questions, minimize: "unknown" }), /ink or footprint/)
})

test("a stopped static engine is reported, and no later call enters it", async () => {
  const source = await WebAssembly.compile(trappingPort("static", { traps: ["static_render"],
    constants: { static_abi_version: 2, static_interaction: 0 } }))
  const render = await loadStaticRenderer(source)
  // Every loader of a module shares one instance. This one keeps nothing in it.
  const before = await loadInteraction(source)
  assert.deepEqual(before.stability([], []), {})
  const request = { version: 4, chart: "line", plot: { width: 320, height: 120 }, rows: [{ id: "a", x: 0, y: 1 }] }
  let fault
  assert.throws(() => render(request), error => {
    fault = error
    return error.name === "HostError" && error.code === "engineFault" &&
      error.message.startsWith("The static chart engine stopped and cannot continue: ")
  })
  assert.throws(() => render(request), error => error === fault)
  // A loader that keeps nothing in the engine carries on in a fresh instance, whether it loaded before the stop or after.
  assert.deepEqual(before.stability([], []), {})
  const other = await loadInteraction(source)
  assert.deepEqual(other.stability([], []), {})
})

test("a trap while reading a row feed also stops cached pushes, other readers and the charts that shared the engine", async () => {
  const source = await WebAssembly.compile(trappingPort("static", { traps: ["static_semantics"],
    constants: { static_abi_version: 2, static_render: 0, static_push: 0, static_close: 0, static_index_members: 0,
      static_trace_members: 0, static_plan_filter: 0, static_index_close: 0 } }))
  const feed = await loadRowFeed(source)
  const beside = await loadRowFeed(source)
  const render = await loadStaticRenderer(source)
  const request = { version: 4, chart: "line", rows: [] }
  feed.open(request)
  beside.open(request)
  assert.throws(() => feed.semanticScene(), { code: "engineFault" })
  assert.throws(() => feed.push([]), { code: "engineFault" })
  assert.throws(() => feed.open(request), { code: "engineFault" })
  assert.throws(() => feed.semanticFrames(), { code: "engineFault" })
  // The chart beside it kept its rows in the instance that stopped, so it is mounted again.
  const shared = { code: "engineFault", message: /another chart stopped the engine they shared/ }
  assert.throws(() => beside.push([]), shared)
  assert.throws(() => beside.open(request), shared)
  // A renderer keeps nothing there. Neither does a feed opened afterwards.
  assert.deepEqual(render(request), {})
  const after = await loadRowFeed(source)
  assert.deepEqual(after.open(request), {})
  // Letting go of a chart is safe in any of these states, and a disposed feed says so.
  for (const each of [feed, beside, after]) each.dispose()
  assert.throws(() => after.open(request), { name: "InvalidStateError" })
  assert.throws(() => feed.open(request), { code: "engineFault" })
})

test("a module that keeps a single chart is refused where a chart would keep rows in it", async () => {
  const single = await WebAssembly.compile(trappingPort("static", {
    constants: { static_abi_version: 2, static_render: 0, static_push: 0, static_index_members: 0, static_trace_members: 0, static_plan_filter: 0 } }))
  const refused = { code: "incompatibleWasm", message: "Incompatible static chart WASM" }
  await assert.rejects(loadRowFeed(single), refused)
  await assert.rejects(loadContinuity("single", single), refused)
  // A renderer keeps nothing, so the same module still draws.
  assert.deepEqual((await loadStaticRenderer(single))({ version: 4, chart: "line", rows: [] }), {})
  // The module from before charts shared an instance says so by its version.
  const earlier = await WebAssembly.compile(trappingPort("static", { version: "static_abi_version", constants: { static_render: 0 } }))
  await assert.rejects(loadStaticRenderer(earlier), refused)
})
