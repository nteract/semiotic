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
const nativePhysics = "crates/physics/target/release/semiotic4-physics"
function native(bin, args, input) {
  return JSON.parse(execFileSync(bin, args, { input: JSON.stringify(input), maxBuffer: 32 * 1024 * 1024 }))
}

function sameNative(actual, expected) {
  if (typeof expected === "number" && !Number.isInteger(expected)) {
    assert.ok(Math.abs(actual - expected) <= 1e-10 * Math.max(1, Math.abs(expected)))
  } else if (expected && typeof expected === "object") {
    assert.deepEqual(Object.keys(actual).sort(), Object.keys(expected).sort())
    for (const key of Object.keys(expected)) sameNative(actual[key], expected[key])
  } else assert.deepEqual(actual, expected)
}

const author = readdirSync("fixtures/network-author").flatMap(file => read("fixtures/network-author/" + file)).map(c => c.input)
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
  assert.throws(() => feed.push(nodes ? { nodes: [nodes[0]] } : { candidates: [candidates[0]] }))
  assert.deepEqual(feed.snapshot(), full, "failed network update committed")
  assert.deepEqual(feed.push([]), full)
  once.dispose()
  assert.deepEqual(feed.snapshot(), full)
  feed.dispose()
  assert.throws(() => feed.snapshot(), /disposed/)
}

const recipes = read("fixtures/physics/review.json")
for (const { source: request } of recipes) {
  const { chart, spec } = request.recipe
  const { data, nodes, links, modules, pipes, combines, remove, ...options } = spec
  const batch = Object.fromEntries(Object.entries({ data, nodes, links, modules, pipes, combines, remove }).filter(([, value]) => value !== undefined))
  const once = await createPhysicsChart(request, physics)
  const feed = await createPhysicsChart({ ...request, recipe: { chart, spec: options } }, physics)
  assert.equal(feed.snapshot(), null, chart)
  const full = once.snapshot()
  if (nodes) {
    assert.equal(feed.push({ nodes }), null, "node metadata can precede packets")
    delete batch.nodes
  }
  assert.deepEqual(feed.push(batch), full, chart)
  const projection = native(nativePhysics, ["project"], request)
  sameNative(full, { projection, report: native(nativePhysics, [], projection.request) })
  assert.throws(() => feed.push({ id: [] }), undefined, chart)
  assert.deepEqual(feed.snapshot(), full)
  feed.dispose()
  once.dispose()
}
const frame = read("fixtures/physics/lower-bound.json")
const { bodies, ...frameOptions } = frame
const physical = await createPhysicsChart(frameOptions, physics)
sameNative(physical.push(bodies), { projection: null, report: native(nativePhysics, [], frame) })
physical.dispose()

// Repeated successful pushes, input reuse, a dangling link, and recovery on the same owner.
const graph = author.find(x => x.kind === "force")
const { nodes, edges, ...config } = graph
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
console.log(`Verified ${author.length + optimal.length} network sources, ${recipes.length} physics recipes, and a direct PhysicsFrame against fresh WASM and native Rust.`)
