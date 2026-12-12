// Intent across its surfaces: the schema, the two vocabularies, the native
// network solver, the same solver in WebAssembly, the chart registry and the
// recommender that reads it.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { readFileSync, readdirSync } from "node:fs"
import { createRequire } from "node:module"
import { resolve } from "node:path"
import { aims as reviewAims } from "../examples/network-author/aims.mjs"
import { initSolver } from "../examples/network-author/solver.mjs"
import { corpus as chartSolverCorpus } from "../graduation/chart-solvers/corpus.mjs"
import { chartCapabilities } from "../packages/communication/capabilities.mjs"
import { suggestChartViews } from "../packages/communication/interop.mjs"

const [native, wasm, recommender] = process.argv.slice(2)
if (!native || !wasm || !recommender)
  throw Error("Usage: node scripts/check-intent.mjs NATIVE_NETWORK NETWORK_WASM NATIVE_INTENT")
const require = createRequire(import.meta.url)
const read = (path) => JSON.parse(readFileSync(path, "utf8"))
const schema = read("contracts/intent.schema.json")
const vocabulary = read("contracts/intent-vocabulary.json")
const frames = read("contracts/" + vocabulary.readings)
const fixture = read("fixtures/intent-v1.json")

// The schema spells out the closed lists. They are those of the vocabularies.
const intent = schema.$defs.intent.properties
const purpose = intent.purpose.properties
const purposeIntent = purpose.intents.items.properties
const aims = [
  ...frames.frames.map((frame) => frame.id),
  ...vocabulary.conditions.map((condition) => condition.id)
]
const [named, described] = intent.priorities.items.oneOf
assert.deepEqual(named.enum, aims, "priorities name the readings, then the conditions")
assert.deepEqual(described.properties.aim.enum, aims)
assert.equal(intent.priorities.maxItems, aims.length)
assert.deepEqual(purposeIntent.strength.enum, vocabulary.strengths)
assert.deepEqual(purposeIntent.source.enum, vocabulary.sources)
assert.deepEqual(purpose.stakes.enum, vocabulary.stakes)
assert.deepEqual(intent.audience.properties.receptionModality.enum, vocabulary.modalities)
const acts = vocabulary.acts.map((act) => act.id)
for (const task of vocabulary.tasks) {
  assert.ok(acts.includes(task.act), task.id + " names a known act")
  assert.ok(task.readings.length, task.id + " leans on at least one reading")
  for (const reading of task.readings)
    assert.ok(frames.frames.some((frame) => frame.id === reading), task.id + " " + reading)
}

// The review page words each aim with the vocabulary's own question.
assert.deepEqual(
  Object.entries(reviewAims).map(([id, [, question]]) => [id, question]),
  [...frames.frames, ...vocabulary.conditions].map(({ id, question }) => [id, question]),
  "examples/network-author/aims.mjs lists the vocabulary's aims and questions"
)

// Every request schema that accepts an intent carries the same definition.
const authorSchema = read("contracts/network-author.schema.json")
assert.deepEqual(
  authorSchema.$defs.intent,
  schema.$defs.intent,
  "network-author.schema.json carries a copy of the intent definition"
)

const Ajv2020 = require("ajv/dist/2020")
const validIntent = new Ajv2020({ strict: true, allErrors: true }).compile(schema)
const validRequest = new (require("ajv"))({ strict: false, allErrors: true }).compile(authorSchema)

const solve = await initSolver(readFileSync(wasm))
const nativeSolve = (input) =>
  JSON.parse(
    execFileSync(resolve(native), ["author"], {
      input: JSON.stringify(input),
      encoding: "utf8",
      maxBuffer: 16 * 1024 * 1024,
      stdio: ["pipe", "pipe", "pipe"]
    })
  )
const refusal = (run) => {
  try {
    run()
  } catch (error) {
    return String(error.stderr || error.message)
  }
  return undefined
}
const folder = "fixtures/network-author/"
const examples = readdirSync(folder)
  .filter((name) => name.endsWith(".json"))
  .flatMap((name) => read(folder + name))
const example = (id) => {
  const found = examples.find((entry) => entry.id === id)
  assert.ok(found, "no network example named " + id)
  return found.input
}
const drawing = (result) => {
  const { intent: _receipt, ...rest } = result
  return rest
}

for (const { name, example: id, intent, goals, weights, selected, receipt } of fixture.network) {
  const input = { ...example(id), intent, ...(goals ? { goals } : {}) }
  assert.ok(validIntent(intent), name + " " + JSON.stringify(validIntent.errors))
  assert.ok(validRequest(input), name + " " + JSON.stringify(validRequest.errors))
  const rust = nativeSolve(input)
  const browser = solve(input)
  assert.deepEqual(rust.intent, receipt, name + ": native receipt")
  assert.deepEqual(browser.intent, receipt, name + ": WebAssembly receipt")
  assert.deepEqual(rust.ranking.weights, weights, name + ": weights")
  assert.equal(rust.ranking.selected, selected, name + ": drawing chosen")
  assert.deepEqual(browser.ranking, rust.ranking, name + ": native and WebAssembly rank alike")
  // The weights in the receipt are ordinary goals: stating them by hand
  // gives the same drawing, with or without the intent beside them.
  const byHand = solve({ ...example(id), goals: rust.ranking.weights })
  assert.deepEqual(drawing(browser), byHand, name + ": the weights reproduce the drawing")
  for (const entry of receipt.aims) {
    for (const lever of entry.levers ?? []) {
      const [owner, goal] = lever.setting.split(".")
      assert.equal(owner, "goals")
      assert.equal(lever.value, weights[goal], name + ": " + lever.setting)
    }
    for (const measure of entry.measures ?? []) {
      const chosen = rust.candidates[selected].metrics[measure.measure]
      assert.equal(measure.value, chosen, name + ": " + measure.measure)
      const [best, worst] = rust.ranking.ranges[measure.measure]
      assert.deepEqual([measure.best, measure.worst], [best, worst])
    }
  }
}

// Without an intent a chart is what it was: no member is added, and an intent
// that names nothing this chart can trade leaves every other member alone.
let unchanged = 0
for (const { id, input } of examples) {
  if (!validRequest({ ...input, intent: {} })) continue
  const plain = solve(input)
  assert.equal("intent" in plain, false, id + " reports no intent it was not given")
  for (const intent of [{}, { priorities: ["places", "dynamics"] }]) {
    const stated = solve({ ...input, intent })
    assert.equal(stated.intent.version, 1)
    assert.deepEqual(drawing(stated), plain, id + " " + JSON.stringify(intent))
    assert.deepEqual(stated, nativeSolve({ ...input, intent }), id + " native")
    unchanged++
  }
}
assert.ok(unchanged, "at least one network example accepts an intent")

const force = example("force")
for (const intent of fixture.accepted) {
  assert.ok(validIntent(intent), JSON.stringify(intent) + " " + JSON.stringify(validIntent.errors))
  assert.ok(validRequest({ ...force, intent }), JSON.stringify(validRequest.errors))
  assert.deepEqual(solve({ ...force, intent }), nativeSolve({ ...force, intent }))
}
for (const { intent, error, schemaRefuses } of fixture.refused) {
  const text = JSON.stringify(intent)
  assert.equal(validIntent(intent), !schemaRefuses, text + " against the schema")
  assert.equal(validRequest({ ...force, intent }), !schemaRefuses, text + " in a request")
  for (const run of [() => solve({ ...force, intent }), () => nativeSolve({ ...force, intent })]) {
    const message = refusal(run)
    assert.ok(message?.includes(error), `${text}: expected "${error}", got "${message}"`)
  }
}

// An exact profile proves its result for the prices in its request. Intent
// chooses none of them: the result is the one the request gets without it,
// and the receipt shows each aim the prices in force and their measures.
const networkFixture = (name) => read("fixtures/network/" + name + ".json")
for (const { name, fixture: file, omit = [], intent, receipt } of fixture.exact) {
  const request = Object.fromEntries(
    Object.entries(networkFixture(file)).filter(([member]) => !omit.includes(member))
  )
  const input = { ...request, intent }
  assert.ok(validRequest(input), name + " " + JSON.stringify(validRequest.errors))
  const rust = nativeSolve(input)
  assert.deepEqual(rust.intent, receipt, name + ": native receipt")
  assert.deepEqual(solve(input), rust, name + ": native and WebAssembly agree")
  assert.deepEqual(drawing(rust), nativeSolve(request), name + ": intent changes nothing it proves")
  assert.deepEqual(
    receipt.objective,
    { value: rust.upperBound, bound: rust.lowerBound, proved: rust.optimal },
    name + ": the objective is the profile's own"
  )
  for (const entry of receipt.aims) {
    assert.notEqual(entry.status, "set", name + ": intent sets no price")
    for (const lever of entry.levers ?? []) {
      const [owner, price] = lever.setting.split(".")
      assert.equal(owner, "costs")
      assert.equal(lever.value, rust.costs[price], name + ": " + lever.setting)
    }
    for (const measure of entry.measures ?? []) {
      assert.equal(measure.value, rust.metrics[measure.measure], name + ": " + measure.measure)
      if (measure.best !== undefined) assert.ok(measure.proved && measure.best <= measure.value, name)
    }
  }
}

// A version 1 layout orders its measures by one priority. The first aim that
// has one chooses it when the request states none.
const layoutSolve = (input) =>
  JSON.parse(
    execFileSync(resolve(native), [], {
      input: JSON.stringify(input),
      encoding: "utf8",
      maxBuffer: 16 * 1024 * 1024,
      stdio: ["pipe", "pipe", "pipe"]
    })
  )
for (const { name, fixture: file, priority, intent, chosen, receipt } of fixture.layout) {
  const { priority: _authored, ...base } = networkFixture(file)
  const request = { ...base, ...(priority ? { priority } : {}) }
  const stated = layoutSolve({ ...request, intent })
  assert.deepEqual(stated.intent, receipt, name + ": receipt")
  assert.equal(stated.priority, chosen, name + ": priority")
  if (priority) assert.equal(chosen, priority, name + ": a stated priority stands")
  const byHand = layoutSolve({ ...base, priority: chosen })
  assert.equal("intent" in byHand, false, name + ": no intent, no receipt")
  assert.deepEqual(drawing(stated), byHand, name + ": the priority reproduces the layout")
  for (const entry of receipt.aims)
    for (const lever of entry.levers ?? [])
      assert.deepEqual(lever, { setting: "priority", value: chosen }, name)
}

// The native registry ranks the render, aggregate, network and chart solver
// profiles, plus a lookup table. Physics recipes have their own executable registry.
const registry = read("contracts/chart-capabilities.json")
const intentTool = (command, input) =>
  execFileSync(resolve(recommender), [command], {
    input: input === undefined ? "" : JSON.stringify(input),
    encoding: "utf8",
    stdio: ["pipe", "pipe", "pipe"]
  })
assert.equal(intentTool("capabilities"), readFileSync("contracts/chart-capabilities.json", "utf8"))
assert.equal(intentTool("vocabulary"), readFileSync("contracts/intent-vocabulary.json", "utf8"))
assert.equal(registry.vocabulary, "intent-vocabulary.json")
// Semiotic 3 has no descriptor for these chart solvers. The registry names no
// source for them, and their rubrics and scores are its own.
const unsourced = ["scatterplot-matrix", "tile-map", "word-cloud", "motif-braid", "dependency-forest", "resolution-atlas", "boundary-loom"]
const ranked = []
const solvers = []
const solverIds = new Set(chartSolverCorpus.map(([id]) => id))
for (const chart of chartCapabilities()) {
  if (["render", "aggregate", "network"].includes(chart.owner)) {
    ranked.push(chart)
  } else if (chart.owner === "solver") {
    assert.ok(solverIds.has(chart.profile), chart.component + " must name a chart solver")
    solvers.push(chart)
    if (!unsourced.includes(chart.profile)) ranked.push(chart)
  } else {
    assert.equal(chart.owner, "physics", chart.component + " has an unknown owner")
  }
}
assert.deepEqual(
  registry.charts.filter((chart) => chart.source).map(({ id, owner, source }) => [id, owner, source.component]).sort(),
  ranked.map(({ profile, owner, component }) => [profile, owner, component]).sort(),
  "the registry and the handbook agree on every natively ranked chart"
)
assert.deepEqual(registry.charts.filter((chart) => !chart.source).map((chart) => chart.id), ["table", ...unsourced])
assert.deepEqual(
  registry.charts.filter((chart) => chart.owner === "solver").map((chart) => chart.id).sort(),
  solvers.map((chart) => chart.profile).sort(),
  "the registry ranks every chart solver in the handbook"
)
const tasks = vocabulary.tasks.map((task) => task.id)
const readings = frames.frames.map((frame) => frame.id)
for (const chart of registry.charts) {
  for (const task of Object.keys(chart.tasks)) assert.ok(tasks.includes(task), chart.id + " " + task)
  for (const reading of chart.readings) assert.ok(readings.includes(reading), chart.id + " " + reading)
  assert.ok(chart.data in registry.data, chart.id + " " + chart.data)
}
// A chart solver carries no reading that its handbook record does not
// establish: some layer of the record holds every fact the reading requires.
const handbook = read("fixtures/frames/handbook.json")
for (const { route, profile } of solvers) {
  const records = handbook.charts.filter((record) => record.path === route)
  assert.equal(records.length, 1, route + " has one handbook record")
  const established = frames.frames
    .filter((frame) => records[0].layers.some((layer) => frame.requires.every((fact) => layer.facts.includes(fact))))
    .map((frame) => frame.id)
  for (const reading of registry.charts.find((chart) => chart.id === profile).readings)
    assert.ok(established.includes(reading), `${profile} carries ${reading}, which ${route} does not establish`)
}
// A reading the engine witnesses on a chart's own example is one the registry
// says that chart carries. The registry may say more: an example need not use
// every channel.
let witnessed = 0
for (const { input } of examples) {
  const chart = registry.charts.find((entry) => entry.owner === "network" && entry.id === input.kind)
  if (!chart) continue
  const report = JSON.parse(
    execFileSync(resolve(native), ["frames"], { input: JSON.stringify(input), encoding: "utf8" })
  )
  for (const { frame } of report.matches) {
    assert.ok(chart.readings.includes(frame), `${chart.id} is witnessed carrying ${frame}`)
    witnessed++
  }
}
assert.ok(witnessed >= 20, "network examples witness the registry's readings")

const recommend = (request) => JSON.parse(intentTool("recommend", request))
for (const { name, request, answer } of fixture.recommend) {
  assert.deepEqual(recommend(request), answer, name)
  if (request.intent) assert.ok(validIntent(request.intent), name + " " + JSON.stringify(validIntent.errors))
  for (const pick of answer.recommendations) {
    const { tasks: taskPart, priorities, audience } = pick.parts
    assert.equal(pick.score, taskPart + priorities + audience, name + ": a score is the sum of its parts")
    assert.ok(taskPart > 0, name + ": every recommended chart serves a task")
  }
  const offered = new Set([...answer.recommendations.map((pick) => pick.chart), ...answer.refused.map((entry) => entry.chart)])
  assert.equal(offered.size, answer.recommendations.length + answer.refused.length, name + ": no chart is both")
  assert.equal("stretch" in answer, Boolean(request.intent?.audience), name + ": stretch picks need an audience")
  assert.equal(answer.basis.purpose === "stated", Boolean(answer.basis.from === "tasks"), name)
}
for (const { intent, error } of fixture.refused) {
  const message = refusal(() => recommend({ version: 1, data: { kind: "table" }, intent }))
  assert.ok(message?.includes(error), `${JSON.stringify(intent)}: expected "${error}", got "${message}"`)
}

// The view suggestion in the communication package answers three intents by
// rule. Among the views it can offer, the recommender picks the same one.
const components = Object.fromEntries(
  registry.charts.map((chart) => [chart.id, chart.source?.component ?? chart.label])
)
const points = [1, 2, 3, 4, 5].map((x) => ({ id: "p" + x, x, y: x * x }))
const bars = ["A", "B", "C"].map((category, i) => ({ id: category, category, value: i + 2 }))
for (const [task, rows, fields, data] of [
  ["trend", points, { id: "id", x: "x", y: "y" }, { kind: "table", rows: 5, x: "ordered", distinctX: 5, measures: 1 }],
  ["lookup", points, { id: "id", x: "x", y: "y" }, { kind: "table", rows: 5, x: "ordered", distinctX: 5, measures: 1 }],
  ["compare-categories", bars, { id: "id", category: "category", value: "value" }, { kind: "table", rows: 3, measures: 1, categoryFields: 1, categories: 3 }]
]) {
  const suggested = suggestChartViews({ rows, fields, intent: task })
  assert.deepEqual(suggested.diagnostics, [], task)
  const answer = recommend({
    version: 1,
    data,
    charts: ["line", "bar", "table"],
    intent: { purpose: { intents: [{ id: task }] } }
  })
  assert.equal(components[answer.recommendations[0].chart], suggested.suggestions[0].component, task)
}

// An average over simultaneous goals and a minimax decision under
// uncertainty legitimately favor different charts on identical observations.
const shop = { version: 1, charts: ["line", "scatter", "connected-scatterplot"],
  data: { kind: "table", rows: 8, x: "ordered", distinctX: 8, measures: 2, series: 1 } }
const alternatives = ["trend", "correlation", "outlier-detection"]
const average = recommend({ ...shop, intent: { purpose: { intents: alternatives.map(id => ({ id })) } } })
const cautious = recommend({ ...shop, decision: { possibleTasks: alternatives } })
assert.equal(average.recommendations[0].chart, "scatter")
assert.equal(cautious.recommendations.find(r => r.chart === "scatter").decision.worstRegret, 400)
assert.equal(cautious.decision.bestNow, "line")
assert.deepEqual(cautious.decision.regretByQuestions, [300, 100, 0])

// A chart's task score can lead the registry while its marks have lost a
// selected cohort. Check the portable reader's wire format with the native CLI.
const stamp = { scope: "visits", origin: "declared", generation: 0, sourceRevision: 2 }
const pin = { ...stamp, sourceRevision: 1, id: "queue", members: ["a", "b"] }
const views = {
  line: { ...stamp, marks: [{ id: "a", members: ["a"] }, { id: "b", members: ["b"] }] },
  scatter: { ...stamp, marks: [{ id: "mixed", members: ["a", "b", "outside"] }] }
}
const progressive = {
  version: 1, data: { kind: "table", rows: 12, x: "ordered", distinctX: 12, measures: 2 },
  charts: ["line", "scatter"], limit: 1, decision: { possibleTasks: ["outlier-detection"] }
}
assert.equal(recommend(progressive).decision.bestNow, "scatter")
progressive.decision.continuity = { pin, views }
assert.equal(recommend(progressive).decision.bestNow, "line")
assert.equal(recommend(progressive).refused[0].continuity.blocked, 2)

console.log(
  `Checked the intent schema against both vocabularies, ${registry.charts.length} registered charts, ${fixture.recommend.length} recommendations, ${fixture.network.length} network receipts and ${fixture.exact.length} exact profiles natively and in WebAssembly, ${fixture.layout.length} version 1 layouts, ${unchanged} unchanged drawings, ${fixture.accepted.length} accepted and ${fixture.refused.length} refused intents.`
)
