import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"
import { decodeCommand, initialize, MAX_U32, step } from "./retention.mts"
import type { Outcome, RetainedState } from "./retention.mts"

interface Trace {
  name: string
  initialCapacity: number
  steps: { command: unknown; outcome: Outcome; state: RetainedState }[]
}

const fixturePath = new URL("../../fixtures/retention-v1.json", import.meta.url)
const { version, traces }: { version: number; traces: Trace[] } = JSON.parse(readFileSync(fixturePath, "utf8"))
assert.equal(version, 1)
assert.ok(traces.length > 0)

for (const trace of traces) {
  test(trace.name, () => {
    let state = initialize(trace.initialCapacity)
    assert.ok(trace.steps.length > 0)
    for (const [index, expected] of trace.steps.entries()) {
      const location = `step ${index + 1}`
      const before = structuredClone(state)
      const result = step(state, decodeCommand(expected.command))
      assert.deepEqual(state, before, `${location} mutated a prior snapshot`)
      assert.equal(result.outcome, expected.outcome, location)
      assert.deepEqual(result.state, expected.state, location)
      if (result.outcome === "accepted") {
        assert.equal(result.state.revision, before.revision + 1, location)
        assert.ok(result.state.ids.length <= result.state.capacity, location)
        assert.equal(new Set(result.state.ids).size, result.state.ids.length, location)
        assert.ok(result.state.selected === null || result.state.ids.includes(result.state.selected), location)
      } else {
        assert.deepEqual(result.state, before, location)
      }
      state = result.state
    }
  })
}

test("last representable commit succeeds and overflow preserves the exhausted state", () => {
  const before = { ...initialize(1), revision: MAX_U32 - 1 }
  const { outcome, state } = step(before, { op: "append", id: 0, expectedRevision: MAX_U32 - 1 })
  assert.equal(outcome, "accepted")
  const exhausted = { revision: MAX_U32, capacity: 1, ids: [0], selected: null }
  assert.deepEqual(state, exhausted)
  const expectedRevision = MAX_U32
  assert.deepEqual(step(state, { op: "append", id: 1, expectedRevision }), { state: exhausted, outcome: "revisionOverflow" })
  assert.deepEqual(step(state, { op: "select", id: 0, expectedRevision }), { state: exhausted, outcome: "revisionOverflow" })
  assert.deepEqual(step(state, { op: "append", id: 0, expectedRevision }), { state: exhausted, outcome: "duplicateId" })
  assert.deepEqual(step(state, { op: "resize", capacity: 0, expectedRevision }), { state: exhausted, outcome: "invalidCapacity" })
  assert.deepEqual(step(state, { op: "select", id: 2, expectedRevision }), { state: exhausted, outcome: "missingId" })
  assert.deepEqual(step(state, { op: "resize", capacity: 0, expectedRevision: 0 }), { state: exhausted, outcome: "staleRevision" })
  assert.deepEqual(state, exhausted)
})

test("the control admits only commands with the fields and integer ranges of this profile", () => {
  for (const id of [NaN, Infinity, -1, 1.25, MAX_U32 + 1, "1", true, undefined]) {
    assert.throws(() => decodeCommand({ op: "append", id, expectedRevision: 0 }), TypeError)
    assert.throws(() => decodeCommand({ op: "select", id, expectedRevision: 0 }), TypeError)
    assert.throws(() => decodeCommand({ op: "resize", capacity: id, expectedRevision: 0 }), TypeError)
    assert.throws(() => decodeCommand({ op: "select", id: null, expectedRevision: id }), TypeError)
  }
  for (const value of [
    null, [], true, { op: "clear", expectedRevision: 0 },
    { op: "append", id: null, expectedRevision: 0 },
    { op: "append", id: 1 }, { op: "select", expectedRevision: 0 },
    { op: "resize", capacity: 2, id: 1, expectedRevision: 0 }
  ]) {
    assert.throws(() => decodeCommand(value), TypeError)
  }
  assert.throws(() => initialize(0), RangeError)
  assert.throws(() => initialize(0.5), TypeError)
})
