import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { test } from "node:test"
import { annotateMark, composeMarks, loadContinuity, loadInteraction, partitionMarks } from "@semiotic-experiment/static-host"
import { createTransactionalFeed } from "../layout-feed/transaction.mjs"

const root = new URL("../../", import.meta.url)
const network = await readFile(process.env.SEMIOTIC_NETWORK_WASM ?? new URL("target/wasm32-unknown-unknown/release/examples/network_author.wasm", root))
const engine = await WebAssembly.compile(await readFile(new URL("./dist/semiotic_static_wasm.wasm", import.meta.url)))
const bounds = await loadInteraction(engine)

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
    return runtime.createOwner({ version: 2, idType: "string", capacity: ids.length, plot: { width: 100, height: 100 },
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
