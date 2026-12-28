import { chartCapabilities } from "../packages/communication/capabilities.mjs"
// Compare an actual retained WASM owner with a fresh solve and an independent native process.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { readFileSync, readdirSync } from "node:fs"
import { createNetworkChart, createPhysicsChart } from "../packages/layout-feed/index.mjs"

const read = name => JSON.parse(readFileSync(name, "utf8"))
const compiled = name => WebAssembly.compile(readFileSync(name))
const network = { source: await compiled("target/network-author.wasm") }
const physics = { source: await compiled("target/physics-feed.wasm") }
const nativeNetwork = "target/release/semiotic4-network"
const nativePhysics = "target/release/semiotic4-physics"
function native(bin, args, input) {
  return JSON.parse(execFileSync(bin, args, { input: JSON.stringify(input), maxBuffer: 32 * 1024 * 1024 }))
}

function sameNative(actual, expected) {
  if (typeof expected === "number" && !Number.isInteger(expected)) {
    assert.equal(typeof actual, "number")
    assert.ok(Number.isFinite(actual))
    assert.ok(Math.abs(actual - expected) <= 1e-10 * Math.max(1, Math.abs(expected)))
  } else if (expected && typeof expected === "object") {
    assert.ok(actual !== null && typeof actual === "object")
    assert.equal(Array.isArray(actual), Array.isArray(expected))
    assert.deepEqual(Object.keys(actual).sort(), Object.keys(expected).sort())
    for (const key of Object.keys(expected)) sameNative(actual[key], expected[key])
  } else assert.deepEqual(actual, expected)
}

const author = readdirSync("fixtures/network-author").flatMap(file => read("fixtures/network-author/" + file)).map(c => c.input)
// Exercise non-default projections through fresh, streamed and native owners.
author.push(
  { ...author.find(x => x.kind === "tree"), orientation: "horizontal", edgeStyle: "curve", branchPlacement: "centered" },
  { ...author.find(x => x.kind === "tree"), kind: "cluster", orientation: "radial", edgeStyle: "curve" },
  { ...author.find(x => x.kind === "chord"), groupWidth: 32, padAngle: 0.08 }
)
const optimal = readdirSync("fixtures/network").filter(f => /optimal|^process-arrangement\.json/.test(f)).map(f => read("fixtures/network/" + f))
for (const kind of ["cluster-optimal", "partition-optimal"]) optimal.push({ ...optimal.find(i => i.kind === "tree-optimal"), kind })
optimal.push({ ...optimal.find(i => i.kind === "dag-optimal"), kind: "sankey-optimal" })
for (const request of [...author, ...optimal]) {
  const { nodes, edges, candidates, ...config } = request
  const batch = candidates ? { candidates } : { nodes, ...(edges ? { edges } : {}) }
  const once = await createNetworkChart(request, network)
  const feed = await createNetworkChart(config, network)
  assert.equal(feed.snapshot(), null, request.kind)
  assert.equal(feed.push([]), null)
  const full = once.snapshot()
  assert.deepEqual(feed.push(batch), full, request.kind)
  sameNative(full, native(nativeNetwork, ["author"], request))
  // The primary collection can be explicitly empty, with edges already present.
  const primary = candidates ? "candidates" : "nodes"
  const waiting = await createNetworkChart({ ...request, [primary]: [] }, network)
  assert.equal(waiting.snapshot(), null, request.kind)
  assert.deepEqual(waiting.push({ [primary]: request[primary] }), full, request.kind)
  waiting.dispose()
  assert.throws(() => feed.push(nodes ? { nodes: [nodes[0]] } : { candidates: [candidates[0]] }))
  assert.deepEqual(feed.snapshot(), full, "failed network update committed")
  assert.deepEqual(feed.push([]), full)
  once.dispose()
  assert.deepEqual(feed.snapshot(), full)
  feed.dispose()
  assert.throws(() => feed.snapshot(), /disposed/)
}

const physicsProfiles = new Set(chartCapabilities().filter(c => c.owner === "physics").map(c => c.component))
const frame = read("fixtures/physics/lower-bound.json")
const recipes = read("fixtures/physics/review.json")
for (const { source: request } of recipes) {
  const { chart, spec } = request.recipe
  if (!physicsProfiles.has(chart)) {
    assert.throws(() => createPhysicsChart(request, physics), /Unknown physics chart/)
    assert.throws(() => createPhysicsChart({ ...frame, chart }, physics), /Unknown physics chart/)
    continue
  }
  const { data, combines, ...options } = spec
  const batch = Object.fromEntries(Object.entries({ data, combines }).filter(([, value]) => value !== undefined))
  const once = await createPhysicsChart(request, physics)
  const feed = await createPhysicsChart({ ...request, recipe: { chart, spec: options } }, physics)
  assert.equal(feed.snapshot(), null, chart)
  const full = once.snapshot()
  assert.deepEqual(feed.push(batch), full, chart)
  const projection = native(nativePhysics, ["project"], request)
  sameNative(full, { projection, report: native(nativePhysics, [], projection.request) })
  assert.throws(() => feed.push({ id: [] }), undefined, chart)
  assert.deepEqual(feed.snapshot(), full)
  feed.dispose()
  once.dispose()
}
const { bodies, ...frameOptions } = frame
const physical = await createPhysicsChart(frameOptions, physics)
sameNative(physical.push(bodies), { projection: null, report: native(nativePhysics, [], frame) })
physical.dispose()

// Repeated successful pushes, input reuse, a dangling link, and recovery on the same owner.
const graph = author.find(x => x.kind === "force")
const { nodes, edges, ...config } = graph
await assert.rejects(createNetworkChart({ ...config, unsupported: true }, network))
await assert.rejects(createNetworkChart({ kind: "unknown-network" }, network))
const ranked = author.find(request => request.candidates)
await assert.rejects(createNetworkChart({ ...ranked, authored: "", candidates: [] }, network))
const edgeFirst = await createNetworkChart(config, network)
assert.throws(() => edgeFirst.push({ edges: [{ ...edges[0], value: "wrong" }] }))
assert.throws(() => edgeFirst.push({ edges: [edges[0], edges[0]] }))
assert.throws(() => edgeFirst.push({ edges: [{ ...edges[0], source: "" }] }))
assert.throws(() => edgeFirst.push({ edges: Array.from({ length: 257 }, (_, i) => ({ ...edges[0], id: String(i) })) }))
assert.equal(edgeFirst.push({ edges }), null)
const edgeFull = await createNetworkChart(graph, network)
assert.deepEqual(edgeFirst.push({ nodes }), edgeFull.snapshot())
edgeFull.dispose()
edgeFirst.dispose()
// Missing rows must not hide invalid metadata.
for (const invalid of [
  { kind: "matrix", goals: { avoidCrossings: 10 } },
  { kind: "tree", edges: [edges[0]] },
  { kind: "circlepack-optimal", width: 0 },
  { kind: "dag-optimal", fixedLayers: [1, 1] },
  { kind: "treemap-optimal", parentId: " " },
  { kind: "process", edges: [{ id: "a", source: "x", target: "y", value: 1, startTime: 2, endTime: 1 }] },
  { kind: "circular", routing: { gap: 0 } },
  { kind: "circular-optimal", routing: { maxFullLinks: 257 } },
  { ...ranked, candidates: [], goals: { balanceShapes: 1 } },
  { ...ranked, candidates: [], measures: {} }
]) await assert.rejects(createNetworkChart(invalid, network), undefined, invalid.kind)
const pool = await createNetworkChart({ ...ranked, candidates: [] }, network)
assert.throws(() => pool.push(ranked.candidates[1]))
assert.equal(pool.snapshot(), null)
const fullPool = await createNetworkChart(ranked, network)
assert.deepEqual(pool.push(ranked.candidates), fullPool.snapshot())
fullPool.dispose()
pool.dispose()
await assert.rejects(createPhysicsChart({
  version: 1, priority: "separation", budget: 64,
  recipe: { chart: "EventDropChart", spec: { width: 0 } }
}, physics))
const mixture = recipes.find(x => x.source.recipe.chart === "CrucibleChart").source
const { combines, data: ingredients } = mixture.recipe.spec
const emptyMix = { ...mixture, recipe: { chart: "CrucibleChart", spec: {} } }
await assert.rejects(createPhysicsChart({ ...emptyMix, version: 999 }, physics))
await assert.rejects(createPhysicsChart({ ...emptyMix, budget: 0 }, physics))
const batch = await createPhysicsChart(emptyMix, physics)
assert.throws(() => batch.push({ combines: [{ ...combines[0], sources: [] }] }))
assert.throws(() => batch.push({ combines: [{ ...combines[0], loss: -1 }] }))
assert.throws(() => batch.push({ combines: [{ ...combines[0], product: "" }] }))
assert.equal(batch.push({ combines }), null)
const combined = await createPhysicsChart(mixture, physics)
assert.deepEqual(batch.push(ingredients), combined.snapshot())
batch.dispose()
combined.dispose()

// Raw JSON clients can supply duplicate object keys that a JS object cannot
// express. Retaining the original bytes lets the native typed decoder reject
// these before pending metadata enters the authoritative source.
const api = new WebAssembly.Instance(network.source).exports
function sendText(operation, text) {
  const bytes = new TextEncoder().encode(text)
  const ptr = api.feed_input(bytes.length)
  assert.ok(ptr)
  new Uint8Array(api.memory.buffer, ptr, bytes.length).set(bytes)
  return api[operation]()
}
assert.equal(sendText("feed_open", JSON.stringify({ ...config, nodes: [], edges: [] })), 0)
assert.equal(sendText("feed_push", '{"edges":[{"id":"a","id":"b","source":"a","target":"b"}]}'), 1)
assert.equal(sendText("feed_push", JSON.stringify({ nodes, edges })), 0)
const feed = await createNetworkChart(config, network)
feed.push(nodes[0])
const rest = nodes.slice(1)
const intermediate = feed.push(rest)
const fresh = await createNetworkChart({ ...config, data: nodes }, network)
assert.deepEqual(intermediate, fresh.snapshot())
assert.throws(() => feed.push({ edges: [{ ...edges[0], target: "__missing__" }] }))
assert.deepEqual(feed.snapshot(), intermediate)
assert.deepEqual(feed.push({ edges }), (await createNetworkChart(graph, network)).snapshot())
intermediate.kind = "mutated-by-caller"
assert.equal(feed.snapshot().kind, graph.kind)
assert.throws(() => feed.push({ edges: [], typo: [] }))
feed.dispose()
fresh.dispose()
console.log(`Verified ${author.length + optimal.length} network sources, ${physicsProfiles.size} physics recipes, and a direct PhysicsFrame against fresh WASM and native Rust.`)
