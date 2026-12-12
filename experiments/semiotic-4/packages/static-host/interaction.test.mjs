import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { test } from "node:test"
import { loadContinuity, loadInteraction } from "@semiotic-experiment/static-host"
import { createTransactionalFeed } from "../layout-feed/transaction.mjs"

const root = new URL("../../", import.meta.url)
const network = await readFile(process.env.SEMIOTIC_NETWORK_WASM ?? new URL("target/wasm32-unknown-unknown/release/examples/network_author.wasm", root))
const engine = await WebAssembly.compile(await readFile(new URL("./dist/semiotic_static_wasm.wasm", import.meta.url)))
const bounds = await loadInteraction(engine)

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
