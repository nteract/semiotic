import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"
import { pages } from "../../../../docs/src/v4/catalog.js"
import { chartCapabilities, describeFrameReadings, frameCapabilities } from "./capabilities.mjs"

const vocabulary = JSON.parse(readFileSync(new URL("../../contracts/frame-vocabulary.json", import.meta.url)))
const activeRoutes = pages.filter(p => p.path.startsWith("/charts/") && p.support.status !== "planned").map(p => p.path)

test("every active handbook chart has exactly one communication contract", () => {
  const capabilities = chartCapabilities()
  assert.deepEqual(capabilities.map(c => c.route).sort(), activeRoutes.sort())
  assert.equal(new Set(capabilities.map(c => c.component)).size, capabilities.length)
  const owners = {
    render: ["render", "retained rows"], aggregate: ["aggregate", "occupied bins"],
    network: ["layout", "node anchors"], physics: ["layout", "body positions"]
  }
  for (const c of capabilities) {
    assert.deepEqual([c.basis, c.unit], owners[c.owner], c.component)
    assert.equal(c.relations, c.owner === "network")
    assert.deepEqual(c.questions, ["overview", "table", "lookup", "compare", "extreme"])
  }
})

function report(layers) {
  const matches = []
  for (const frame of vocabulary.frames) {
    const witnesses = layers.filter(layer => frame.requires.every(fact => layer.facts.includes(fact)))
    if (witnesses.length) matches.push({ frame: frame.id, layers: witnesses.map(layer => layer.id) })
  }
  return { version: 1, origin: "declared", layers, matches }
}

test("frame readings agree with the canonical vocabulary for every subset of layer facts", () => {
  const capabilities = frameCapabilities()
  assert.deepEqual(capabilities.map(({ id, question, requires }) => ({ id, question, requires })),
    vocabulary.frames.map(({ id, question, requires }) => ({ id, question, requires })))
  assert.equal(new Set(capabilities.map(c => c.intent)).size, capabilities.length)
  assert.ok(capabilities.every(c => c.intent.trim()))
  const facts = vocabulary.facts.map(f => f.id)
  // Complementary layers exercise positive, negative and cross-layer witnesses.
  for (let mask = 0; mask < 2 ** facts.length; mask++) {
    const left = facts.filter((_, i) => Math.floor(mask / 2 ** i) % 2 === 1)
    const input = report([{ id: "left", facts: left }, { id: "right", facts: facts.filter(f => !left.includes(f)) }])
    const result = describeFrameReadings(input)
    assert.equal(result.origin, "declared")
    assert.deepEqual(result.readings.map(({ frame, layers }) => ({ frame, layers })), input.matches)
  }
})

test("a fabricated match, missing witness, duplicate layer and unknown fact are rejected", () => {
  const split = report([{ id: "edges", facts: ["linkedItems", "directedLinks"] }, { id: "quantity", facts: ["transferAmounts"] }])
  assert.deepEqual(split.matches, [{ frame: "connections", layers: ["edges"] }])
  assert.throws(() => describeFrameReadings({ ...split, matches: [...split.matches, { frame: "flows", layers: ["edges"] }] }))
  assert.throws(() => describeFrameReadings({ ...split, matches: [] }))
  assert.throws(() => describeFrameReadings({ ...split, layers: [...split.layers, split.layers[0]] }))
  assert.throws(() => describeFrameReadings(report([{ id: "foo", facts: ["imaginedTopology"] }])))
})
