import assert from "node:assert/strict"
import { test } from "node:test"
import { composeMarks, arrowPath, partitionMarks, revisitPartition } from "../dist/core/index.js"

const source = (id, value, record = id) => ({ kind: "reading", id, label: id, value, record })
const sum = (id, ...subjects) => ({ id, kind: "sum", label: id, subjects })
const delta = { id: "delta", label: "Difference", kind: "change", subjects: ["a", "b"] }

test("promoting an annotation and referring to it retains the signed reading and both source IDs", () => {
  const marks = composeMarks([source("a", 10, 7), source("b", 8, "7"), delta,
    { id: "guide", kind: "reference", label: "Read this", subjects: ["delta"] }])
  const shape = { kind: "arrow", x1: 1, y1: 0, x2: 10, y2: 0 }
  const note = marks.project("delta", shape, "annotation")
  const main = marks.project("delta", shape)
  shape.x2 = 40
  assert.equal(note.value, -2)
  assert.equal(note.members, main.members)
  assert.equal(main.shape.x2, 10)
  assert.equal(main.role, "chart")
  assert.deepEqual(marks.get("guide").members, [7, "7"])
  assert.equal(marks.get("guide").value, -2)
  assert.throws(() => main.members.pop())
  assert.match(arrowPath(main.shape), /^M1 0L10 0/)
  assert.equal(arrowPath({ ...shape, x2: 1 }), "")
  assert.throws(() => marks.project("delta", { ...shape, y1: NaN }))
})

test("invalid references, overlapping totals and non-finite operations fail closed", () => {
  assert.throws(() => composeMarks([sum("x", "x")]), /forward/)
  assert.throws(() => composeMarks([source("a", 2), source("a", 3)]), /unique/)
  assert.throws(() => composeMarks([source("a", 2), sum("b", "a"), sum("r", "a", "b")]), /twice/)
  assert.throws(() => composeMarks([source("a", -1e308), source("b", 1e308), delta]), /finite/)
  assert.throws(() => composeMarks([source("a", 2), { ...delta, subjects: ["a"] }]))
})

const box = { x: 10, y: 40, width: 600, height: 400 }
const horizontal = { axis: "horizontal", strips: [["a", "b"], ["c", "d"]] }
const vertical = { ...horizontal, axis: "vertical" }
const tree = composeMarks([source("a", 26), source("b1", 11), source("b2", 21), sum("b", "b1", "b2"),
  source("c", 19), source("d", 24), sum("root", "a", "b", "c", "d")])
test("bars, stacks and either treemap axis keep every child's share at all depths", () => {
  for (const plans of [new Map(), new Map([["root", horizontal]]), new Map([["root", vertical]])]) {
    const view = partitionMarks(tree, "root", box, plans)
    const byId = new Map(view.map(m => [m.id, m]))
    for (const { value, subjects, shape: p } of view) {
      assert.ok(Math.abs(p.width * p.height / (box.width * box.height) - value / 101) < 1e-12)
      for (const child of subjects) {
        const c = byId.get(child).shape
        assert.ok(c.x >= p.x && c.y >= p.y && c.x + c.width <= p.x + p.width + 1e-10 &&
          c.y + c.height <= p.y + p.height + 1e-10)
      }
    }
    assert.deepEqual(byId.get("b").members, ["b1", "b2"])
  }
  assert.throws(() => partitionMarks(tree, "root", box, new Map([["root", { ...vertical, strips: [["d"]] }]])))
  assert.throws(() => partitionMarks(composeMarks([source("bad", 0)]), "bad", box))
})

test("an exact inclusive bound controls reuse, and reordered siblings invalidate the old cuts", () => {
  const choose = (allowance, previous = horizontal) => revisitPartition(tree, "root", 600, 400,
    vertical, previous, allowance)
  assert.equal(choose(233).reason, "shape-limit")
  assert.equal(choose(234).retained, true)
  assert.equal(choose(0, vertical).retained, true)
  assert.equal(choose(10000, { ...horizontal, strips: [["b", "a"], ["c", "d"]] }).reason, "siblings-changed")
  assert.throws(() => choose(0, { ...vertical, strips: [["a", ...Array(1), "b", "c", "d"]] }), /strip member/)
  assert.throws(() => choose(-1))
  assert.throws(() => choose(1.5))
})
