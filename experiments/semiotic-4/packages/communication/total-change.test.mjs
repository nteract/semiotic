import test from "node:test"
import assert from "node:assert/strict"
import { explainTotalChange } from "./index.mjs"

const row = (sourceId, category, value, omission) => ({
  sourceId, category, value, ...(omission ? { omission } : { markId: category })
})
function trace(inputs, revision = 1) {
  const totals = new Map()
  for (const { sourceId, category, value, omission } of inputs) {
    if (omission) continue
    if (!totals.has(category)) totals.set(category, { category, markId: category, sourceIds: [], value: 0 })
    const group = totals.get(category)
    group.sourceIds.push(sourceId)
    group.value += value
  }
  return { inputs, groups: [...totals.values()], aggregate: "sum", unit: "USD", revision }
}
const base = [row("a", "North", 155), row("b", "South", 154)]
const before = trace([...base, row("Refund", "North", -5)])
const after = trace([row("Refund", "South", -7), ...base.toReversed()], 2)
const request = { before, after, left: "North", right: "South" }

test("reconciles a reversal by ID, independent of rank or source order", () => {
  const answer = explainTotalChange(request)
  assert.equal(answer.status, "answered")
  assert.deepEqual(answer.before, { revision: 1, left: 150, right: 154, leader: "South", margin: -4 })
  assert.deepEqual(answer.after, { revision: 2, left: 155, right: 147, leader: "North", margin: 8 })
  assert.equal(answer.shift, 12)
  assert.equal(answer.residual, 0)
  assert.deepEqual(answer.changes, [{
    sourceId: "Refund", leftDelta: 5, rightDelta: -7, shift: 12,
    before: { category: "North", value: -5 }, after: { category: "South", value: -7 }
  }])
  const reversed = explainTotalChange({ ...request, right: "North", left: "South" })
  assert.equal(reversed.shift, -12)
  assert.equal(reversed.after.leader, "North")
  assert.equal(reversed.changes[0].shift, -12)
})

test("keeps offsetting changes, entered and exited records, absences and nulls distinct", () => {
  const answer = explainTotalChange({ ...request, before: trace([
    ...base, row("gone", "North", 6), row("late", "South", null, "missingValue"), row("in", "North", 3, "filtered")
  ]), after: trace([
    ...base, row("late", "South", 1), row("in", "North", 3), row("new", "North", 4)
  ]) })
  assert.equal(answer.shift, 0)
  assert.deepEqual(answer.changes.map(c => c.shift), [-6, -1, 3, 4])
  assert.equal(answer.changes[0].after, null)
  assert.equal(answer.changes[1].before.omission, "missingValue")
  assert.equal(answer.changes[2].before.omission, "filtered")
  assert.equal(answer.changes[3].before, null)
  assert.deepEqual(explainTotalChange({ ...request, after: before }).changes, [])
})

test("a tie with zeroes is evidence, a missing side cannot be ranked", () => {
  const zero = trace([row("a", "North", 0), row("b", "South", 0)])
  const tied = explainTotalChange({ ...request, after: zero })
  assert.equal(tied.status, "answered")
  assert.equal(tied.after.margin, 0)
  assert.equal(tied.after.leader, null)
  const empty = explainTotalChange({ ...request, before: trace([row("a", "North", 0)]) })
  assert.equal(empty.status, "unavailable")
  assert.equal(empty.before.left, 0)
  assert.equal(empty.before.right, null)
  assert.equal(empty.before.margin, null)
  assert.equal("shift" in empty, false)
})

test("a bar that no record reached is read as zero, and as nothing else", () => {
  // A joined trace can hold a bar whose rows were all declared and empty.
  const idle = (value, more, from = after) => ({ ...from, groups: [...from.groups, { category: "West", markId: "West", sourceIds: [], value, ...more }] })
  const read = explainTotalChange({ before: idle(0, {}, before), after: idle(0), left: "North", right: "West" })
  assert.deepEqual([read.status, read.before.right, read.after.right, read.after.margin, read.after.leader], ["answered", 0, 0, 155, "North"])
  assert.throws(() => explainTotalChange({ ...request, after: idle(5) }), /disagree with the input rows/)
  assert.throws(() => explainTotalChange({ ...request, after: idle(0, { sourceIds: ["ghost"] }) }), /disagree with the input rows/)
  // A bar with records still needs its total.
  assert.throws(() => explainTotalChange({ ...request, after: { ...after, groups: after.groups.slice(1) } }), /Missing bar total/)
})

test("keeps floating point residuals visible and refuses overflow", () => {
  const a = trace([row("a", "North", 1e16), row("b", "South", 1)])
  const b = trace([...a.inputs, row("extra", "North", 1)])
  const result = explainTotalChange({ ...request, before: a, after: b })
  assert.equal(result.shift, 0)
  assert.equal(result.residual, -1)
  const large = trace([row("a", "North", 1e308), row("b", "South", -1e308)])
  assert.throws(() => explainTotalChange({ ...request, after: large }), RangeError)
})

test("refuses incompatible units, reductions and inconsistent contributor evidence", () => {
  for (const update of [
    a => a.left = "South", a => a.after.unit = "kg", a => a.before.aggregate = "mean",
    a => a.after.revision = -1, a => a.before.inputs[0].series = "x", a => a.before.inputs[0].value = NaN,
    a => a.after.inputs[0].sourceId = "a", a => a.after.groups.pop(), a => a.before.groups[0].value++,
    a => a.before.groups[0].sourceIds.reverse().fill("Refund"), a => a.before.groups[0].sourceIds[0] = "b",
    a => a.before.inputs[0].omission = "missingValue", a => a.after.groups[0].denominator = 10
  ]) {
    const input = structuredClone(request)
    update(input)
    assert.throws(() => explainTotalChange(input), TypeError)
  }
})
