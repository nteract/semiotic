import test from "node:test"
import assert from "node:assert/strict"
import { assessMetaphor } from "./interop.mjs"

test("enumerate every nonconstant binary question on every pair of four-case partitions", () => {
  const four = [0, 1, 2, 3]
  const splits = []
  function extend(part) {
    if (part.length === 4) splits.push(part)
    else for (let n = 0; n <= 1 + Math.max(-1, ...part); n++) extend([...part, n])
  }
  extend([])
  assert.equal(splits.length, 15)
  const determines = (v, q) => four.every(i => four.every(j => v[i] !== v[j] || q[i] === q[j]))
  const questions = Object.fromEntries(Array.from({ length: 14 }, (_, n) =>
    ["q" + n, four.map(i => (n + 1) >> i & 1)]))
  for (const a of splits) for (const b of splits) {
    const { answers, classes } = assessMetaphor({ signals: { a, b, ...questions },
      source: ["a"], target: ["b"], questions: Object.keys(questions).map(id => ({ id })) })
    assert.ok(determines(a, classes.common) && determines(b, classes.common))
    for (const answer of answers) {
      const q = questions[answer.id]
      const from = determines(a, q), to = determines(b, q)
      const together = determines(four.map(i => a[i] * 4 + b[i]), q)
      assert.equal(determines(classes.common, q), from && to)
      assert.equal(determines(classes.together, q), together)
      assert.equal(answer.role, from ? to ? "shared" : "lost" : to ? "gained" : together ? "joint" : "missing")
      for (const [v, pair] of [[a, answer.from], [b, answer.to], [classes.together, answer.together]]) {
        assert.equal(!pair, determines(v, q))
        if (pair) {
          assert.equal(v[pair[0]], v[pair[1]])
          assert.notEqual(q[pair[0]], q[pair[1]])
        }
      }
    }
  }
})

test("direction, hard requirements and typed identity survive weighting", () => {
  const result = assessMetaphor({ signals: { a: [1, "1", [1]], b: [true, false, false], c: [2, 3, 3] },
    source: ["a"], target: ["b"], questions: [{ id: "a", weight: 0, required: true }, { id: "c", weight: 7 }] })
  assert.deepEqual(result.blocked, ["a"])
  assert.equal(result.weightByRole.shared, 7)
  assert.equal(result.answers[1].directTo, false)
  assert.deepEqual(result.classes.common, [0, 1, 1])
})

test("invalid comparisons cannot manufacture a transferable question", () => {
  const input = { signals: { a: [0, 1] }, source: ["a"], target: [], questions: [{ id: "a" }] }
  const sparse = Object.assign(Array(3), { 0: 1, 2: 2 })
  for (const values of [[0, 0], [NaN, 2], [1, null], sparse, [1, {}], [sparse, 2], [1, [[2]]], Array(4097).fill(3)])
    assert.throws(() => assessMetaphor({ ...input, signals: { a: values } }))
  for (const extra of [{ target: ["a","a"] }, { questions: [] }, { source: ["toString"] },
    { questions: [{ id: "a", weight: -1 }] }, { signals: { a: [1,2], b: [1] }, target: ["b"] }])
    assert.throws(() => assessMetaphor({ ...input, ...extra }))
})
