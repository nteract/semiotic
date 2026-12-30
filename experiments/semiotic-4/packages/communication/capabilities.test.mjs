import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"
import { pages } from "../../../../docs/src/v4/catalog.js"
import { chartCapabilities, describeFrameReadings, frameCapabilities, intentCapabilities } from "./capabilities.mjs"
import { suggestChartViews } from "./interop.mjs"

const vocabulary = JSON.parse(readFileSync(new URL("../../contracts/frame-vocabulary.json", import.meta.url)))
// A BigNumber is one number that valueView prepares for the custom plot. It is read through the plot and has no contract of its own.
const prepared = new Set(["/charts/big-number"])
const activeRoutes = pages.filter(p => p.path.startsWith("/charts/") && p.support.status !== "planned" && !prepared.has(p.path)).map(p => p.path)

test("every active handbook chart has exactly one communication contract", () => {
  const capabilities = chartCapabilities()
  assert.deepEqual(capabilities.map(c => c.route).sort(), activeRoutes.sort())
  assert.equal(new Set(capabilities.map(c => c.component)).size, capabilities.length)
  const owners = {
    render: ["render", "retained rows"], solver: ["render", "submitted rows"], aggregate: ["aggregate", "occupied bins"],
    network: ["layout", "node anchors"], physics: ["layout", "body positions"]
  }
  for (const c of capabilities) {
    const sharedSolver = c.owner === "solver" && !["radar", "bubble", "quadrant", "candlestick", "scatterplot-matrix"].includes(c.profile)
    const expected = sharedSolver ? ["render", "solver mark readings"] : c.profile === "scatterplot-matrix" ? ["render", "observations per panel"] : owners[c.owner]
    assert.deepEqual([c.basis, c.unit], expected, c.component)
    assert.equal(c.relations, c.owner === "network")
    const questions = ["difference", "flow-map"].includes(c.profile) ? ["overview", "table", "lookup"] : ["overview", "table", "lookup", "compare", "extreme"]
    if (c.component === "LineChart") questions.push("window-threshold")
    assert.deepEqual(c.questions, questions)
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

test("the intent words are those of the two vocabularies", () => {
  const published = JSON.parse(readFileSync(new URL("../../contracts/intent-vocabulary.json", import.meta.url)))
  const intent = intentCapabilities()
  assert.equal(intent.version, published.version)
  assert.deepEqual(intent.aims.map(aim => aim.id), [...vocabulary.frames.map(f => f.id), ...published.conditions.map(c => c.id)])
  assert.deepEqual(intent.aims.filter(aim => aim.kind === "reading").map(aim => aim.id), frameCapabilities().map(f => f.id))
  assert.deepEqual(intent.tasks.map(({ id, act, readings }) => ({ id, act, readings })),
    published.tasks.map(({ id, act, readings }) => ({ id, act, readings })))
  const acts = intent.acts.map(act => act.id), readings = vocabulary.frames.map(f => f.id)
  for (const task of intent.tasks) {
    assert.ok(acts.includes(task.act), task.id)
    assert.ok(task.readings.length && task.readings.every(id => readings.includes(id)), task.id)
  }
  // A caller cannot change the vocabulary through what it was handed.
  intent.tasks[0].readings.push("places")
  assert.deepEqual(intentCapabilities().tasks[0].readings, published.tasks[0].readings)
})

test("every intent a view suggestion accepts is a task in the vocabulary", () => {
  const tasks = intentCapabilities().tasks.map(task => task.id)
  const rows = [{ id: "a", x: 1, y: 2 }, { id: "b", x: 2, y: 3 }]
  const refused = intent => suggestChartViews({ rows, fields: { id: "id", x: "x", y: "y" }, intent })
    .diagnostics.some(d => d.code === "UNSUPPORTED_INTENT")
  assert.equal(refused("explain"), true)
  assert.deepEqual(tasks.filter(intent => !refused(intent)), [
    "trend", "compare-categories", "part-to-whole", "distribution", "correlation", "flow", "hierarchy", "change-detection", "lookup"
  ])
  // The audiences it accepts are reception modalities.
  const modalities = intentCapabilities().modalities
  for (const audience of ["visual", "screen-reader", "agent"]) assert.ok(modalities.includes(audience), audience)
})
