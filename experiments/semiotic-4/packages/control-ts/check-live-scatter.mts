import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"
import { AuthoredLiveScatter, MAX_SOURCE_HANDLES } from "./authored-live.mts"
import type { AuthoredReceipt, AuthoredSnapshot } from "./authored-live.mts"
import { LiveScatter, transitionLive } from "./live-scatter.mts"
import type { LiveCommand } from "./live-scatter.mts"
import { MAX_U32 } from "./retention.mts"
import type { ScatterPlot } from "./scatter.mts"

type View = Omit<AuthoredSnapshot, "sourceRevision" | "capacity" | "selected" | "sourceMap"> &
  Partial<Pick<AuthoredSnapshot, "sourceMap">>

interface Trace {
  name: string
  idType?: "u32" | "string"
  capacity: number
  plot: ScatterPlot
  views: Record<string, View>
  steps: {
    command: unknown
    result: AuthoredReceipt
    revision: number
    capacity: number
    selected: number | null
    view: string
  }[]
}

const corpus = JSON.parse(readFileSync(new URL("../../fixtures/live-scatter-v1.json", import.meta.url), "utf8")) as {
  version: number
  traces: Trace[]
}
assert.equal(corpus.version, 1)
assert.ok(corpus.traces.length > 0)

for (const trace of corpus.traces) {
  test(trace.name, () => {
    const engine = new AuthoredLiveScatter(trace.capacity, trace.plot, trace.idType)
    assert.ok(trace.steps.length > 0)
    for (const [index, { command, result, revision, capacity, selected, view }] of trace.steps.entries()) {
      const where = `step ${index + 1}`
      const old = engine.snapshot()
      assert.deepEqual(engine.apply(command), result, where)
      const expected = trace.views[view]
      assert.ok(expected, `unknown view: ${view}`)
      const actual = engine.snapshot()
      assert.deepEqual(actual, {
        ...expected, sourceRevision: revision, capacity, selected,
        sourceMap: expected.sourceMap ?? expected.rows.map(({ id }) => [id, id])
      }, where)
      if ("revision" in result) {
        assert.equal(revision, old.sourceRevision + 1, where)
        assert.ok(actual.rows.length <= capacity)
        assert.equal(new Set(actual.rows.map(r => r.id)).size, actual.rows.length)
        assert.ok(selected === null || actual.rows.some(r => r.id === selected))
      } else {
        assert.deepEqual(actual, old, `rejected ${where} changed the snapshot`)
      }
    }
  })
}

test("inputs and returned snapshots are detached from the retained state", () => {
  const plot = { width: 8, height: 8 }
  const engine = new LiveScatter(2, Object.create(plot) as ScatterPlot)
  assert.deepEqual(engine.snapshot().plot, plot)
  const rows = [{ id: 0, x: -0, y: 2 }]
  assert.deepEqual(engine.apply({ op: "appendBatch", rows, expectedRevision: 0 }), { revision: 1 })
  plot.width = 0
  rows[0].id = 99
  rows[0].x = NaN
  const nextPlot = { width: 6, height: 12 }
  assert.deepEqual(engine.apply({ op: "resizeViewport", plot: nextPlot, expectedRevision: 1 }), { revision: 2 })
  nextPlot.height = -2
  const copy = engine.snapshot()
  copy.plot = { width: 100, height: 0 }
  copy.rows[0].x = 200
  copy.marks.pop()
  assert.deepEqual(engine.snapshot(), {
    plot: { width: 6, height: 12 }, sourceRevision: 2, xDomain: [0, 0], yDomain: [2, 2],
    marks: [[0, 3, 6]], omissions: [], rows: [{ id: 0, x: 0, y: 2 }], capacity: 2, selected: null
  })
})

test("every admitted command rejects at revision exhaustion after its semantic checks", () => {
  const engine = new LiveScatter(1, { width: 2, height: 2 })
  const result = transitionLive({ ...engine.snapshot(), sourceRevision: MAX_U32 - 1 }, {
    op: "append", row: { id: 7, x: 1 }, expectedRevision: MAX_U32 - 1
  })
  assert.ok(!("error" in result))
  const expectedRevision = MAX_U32
  assert.equal(result.sourceRevision, expectedRevision)
  const before = structuredClone(result)
  const valid: LiveCommand[] = [
    { op: "append", row: { id: 3 }, expectedRevision },
    { op: "appendBatch", rows: [], expectedRevision },
    { op: "replace", rows: [], expectedRevision },
    { op: "update", row: { id: 7 }, expectedRevision },
    { op: "remove", id: 7, expectedRevision },
    { op: "clear", expectedRevision },
    { op: "retainSelected", expectedRevision },
    { op: "setCapacity", capacity: 4, expectedRevision },
    { op: "select", id: 7, expectedRevision },
    { op: "resizeViewport", plot: { width: 1, height: 1 }, expectedRevision }
  ]
  for (const command of valid) assert.deepEqual(transitionLive(result, command), { error: "revisionOverflow" })
  assert.deepEqual(transitionLive(result, { op: "replace", rows: [{ id: 3, x: NaN }], expectedRevision }),
    { error: "invalidCoordinate", id: 3, field: "x" })
  assert.deepEqual(transitionLive(result, { op: "setCapacity", capacity: 0, expectedRevision: 1 }), { error: "staleRevision" })
  assert.deepEqual(result, before)
})

test("structural admission precedes stale checks and does not reserve string handles", () => {
  const engine = new AuthoredLiveScatter(1, { width: 1, height: 1 }, "string")
  const expectedRevision = 7
  const malformed: unknown[] = [
    null, [], {}, { op: "unknown", expectedRevision },
    { op: "clear", expectedRevision, extra: 0 },
    { op: "retainSelected", expectedRevision, id: "A" },
    { op: "update", expectedRevision, row: { id: 0 } },
    { op: "append", expectedRevision, row: { id: "A", z: 3 } },
    { op: "appendBatch", expectedRevision, rows: [{ id: "A" }, null] },
    { op: "resizeViewport", expectedRevision, plot: { width: 2 } },
    { op: "select", expectedRevision },
    { op: "remove", expectedRevision, id: null },
    { op: "select", expectedRevision: "0", id: "A" },
    { op: "setCapacity", expectedRevision, capacity: 1.5 }
  ]
  for (const id of ["", "\u0000", "a\u001f", "\ud800", "\uffff", "\ufffe", "é".repeat(129)]) {
    malformed.push({ op: "append", expectedRevision, row: { id } })
  }
  const initial = engine.snapshot()
  for (const raw of malformed) assert.deepEqual(engine.apply(raw), { error: "invalidInput" })
  assert.deepEqual(engine.apply({ op: "resizeViewport", expectedRevision, plot: { width: false, height: "a" } }),
    { error: "staleRevision" })
  assert.deepEqual(engine.apply({ op: "resizeViewport", expectedRevision: 0, plot: { width: false, height: 1 } }),
    { error: "invalidPlot" })
  assert.deepEqual(engine.snapshot(), initial)
  const maxId = "🦀".repeat(64)
  assert.deepEqual(engine.apply({ op: "append", expectedRevision: 0, row: { id: maxId } }), { revision: 1 })
  assert.deepEqual(engine.snapshot().sourceMap, [[0, maxId]])
  const later = engine.snapshot()
  later.sourceMap[0][1] = "overwritten"
  assert.deepEqual(engine.snapshot().sourceMap, [[0, maxId]])
})

test("a string name is held only while its record is in the window", () => {
  const engine = new AuthoredLiveScatter(1, { width: 1, height: 1 }, "string")
  // Fifty thousand names over the life of an owner was once the ceiling.
  const rows = Array.from({ length: 50_000 }, (_, i) => ({ id: String(i) }))
  assert.deepEqual(engine.apply({ op: "appendBatch", expectedRevision: 0, rows: [...rows, { id: "extra" }] }), { revision: 1 })
  const full = engine.snapshot()
  assert.deepEqual(full.sourceMap, [[50_000, "extra"]])
  assert.equal(engine.heldNames, 1)
  assert.deepEqual(engine.apply({ op: "appendBatch", expectedRevision: 0, rows: [{ id: "new" }, { id: 12 }] }),
    { error: "invalidInput" })
  assert.deepEqual(engine.apply({ op: "remove", expectedRevision: 0, id: "new" }), { error: "staleRevision" })
  // An evicted name is no longer a record. A refusal that names one reserves nothing.
  assert.deepEqual(engine.apply({ op: "remove", expectedRevision: 1, id: "0" }), { error: "missingId", id: "0" })
  assert.deepEqual(engine.apply({ op: "select", expectedRevision: 1, id: "new" }), { error: "missingId", id: "new" })
  assert.deepEqual(engine.snapshot(), full)
  // A name that returns is a new record, with the next handle.
  assert.deepEqual(engine.apply({ op: "append", expectedRevision: 1, row: { id: "0" } }), { revision: 2 })
  assert.deepEqual(engine.snapshot().sourceMap, [[50_001, "0"]])
  assert.deepEqual(engine.apply({ op: "clear", expectedRevision: 2 }), { revision: 3 })
  assert.equal(engine.heldNames, 0)
  assert.deepEqual(engine.apply({ op: "append", expectedRevision: 3, row: { id: "extra" } }), { revision: 4 })
  assert.deepEqual(engine.snapshot().sourceMap, [[50_002, "extra"]])
})

test("the last handle is assigned and the next name is refused", () => {
  const engine = AuthoredLiveScatter.startingAt(MAX_SOURCE_HANDLES - 1, 2, { width: 1, height: 1 })
  assert.deepEqual(engine.apply({ op: "append", expectedRevision: 0, row: { id: "last" } }), { revision: 1 })
  const full = engine.snapshot()
  assert.deepEqual(full.sourceMap, [[4_294_967_295, "last"]])
  // Shape is checked first, then identity, then revision.
  assert.deepEqual(engine.apply({ op: "appendBatch", expectedRevision: 0, rows: [{ id: "new" }, { id: 12 }] }),
    { error: "invalidInput" })
  assert.deepEqual(engine.apply({ op: "remove", expectedRevision: 0, id: "new" }), { error: "identityLimit" })
  assert.deepEqual(engine.apply({ op: "append", expectedRevision: 1, row: { id: "new" } }), { error: "identityLimit" })
  assert.deepEqual(engine.snapshot(), full)
  // The names it holds stay usable.
  assert.deepEqual(engine.apply({ op: "select", expectedRevision: 1, id: "last" }), { revision: 2 })
  assert.deepEqual(engine.apply({ op: "update", expectedRevision: 2, row: { id: "last", x: 1, y: 1 } }), { revision: 3 })
})
