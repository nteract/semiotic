import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { loadScatterRuntime, ScatterError } from "../packages/browser/dist/index.js"
import { scatterProjector } from "../packages/browser/dist/runtime.js"
import { trappingPort } from "../packages/host-core/test/trapping-engine.mjs"
import { checkChartSvg } from "./svg-conformance.mjs"

const binary = resolve(process.argv[2] ?? "target/debug/semiotic4-scatter")
const bytes = readFileSync(new URL("../packages/browser/dist/semiotic_scatter_wasm.wasm", import.meta.url))
const module = await WebAssembly.compile(bytes)
assert.deepEqual(WebAssembly.Module.imports(module), [])
const runtime = await loadScatterRuntime(module)
const json = path => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"))
const native = (mode, request) => execFileSync(binary, [mode],
  { input: JSON.stringify(request), encoding: "utf8", maxBuffer: 20 * 1024 * 1024 }).trimEnd()
const { traces } = json("../fixtures/live-scatter-v1.json")
let count = 0
for (const { name, capacity, plot, idType, steps } of traces) {
  const request = { version: 3, capacity, plot, ...(idType && { idType }), commands: [] }
  const owner = runtime.createOwner(request)
  const trace = JSON.parse(native("trace", { ...request, commands: steps.map(s => s.command) }))
  assert.deepEqual(owner.frame().scene, trace.initial, name)
  for (const [i, step] of steps.entries()) {
    const receipt = owner.dispatch(step.command)
    assert.deepEqual(receipt, step.result, `${name} receipt ${i}`)
    assert.deepEqual(receipt, trace.steps[i].result, name)
    if ("revision" in receipt) request.commands.push(step.command)
    const { scene, svg } = owner.frame()
    assert.deepEqual(owner.scene(), scene, name)
    assert.deepEqual(scene, trace.steps[i].snapshot, `${name} scene ${i}`)
    assert.equal(svg, native("svg", request), `${name} SVG ${i}`)
    count++
  }
  owner.dispose()
}

const base = { version: 3, capacity: 2, plot: { width: 100, height: 80 }, commands: [] }
const example = json("../examples/live-scatter.json")
const sized = { ...base, capacity: 4,
  points: { size: { label: "Volume & units", domain: [0, 100], range: [2, 14] } },
  commands: [{ op: "replace", expectedRevision: 0, rows: [
    { id: 0, x: 1, y: 1, size: 0 }, { id: 1, x: 1, y: 1, size: 100 },
    { id: 2, x: 1, y: 1 }, { id: 3, x: 2, y: 5, size: 25 }
  ] }, { op: "select", expectedRevision: 1, id: 1 }] }
const sizedOwner = runtime.createOwner(sized)
const sizedFrame = sizedOwner.frame()
assert.deepEqual(sizedFrame.scene, JSON.parse(native("scene", sized)))
assert.equal(sizedFrame.svg, native("svg", sized))
checkChartSvg(sizedFrame.svg, sizedFrame.scene)
assert.deepEqual(sizedOwner.dispatch({ op: "update", expectedRevision: 2, row: { id: 2, size: NaN } }), { error: "invalidInput" })
assert.deepEqual(sizedOwner.frame(), sizedFrame)
sizedOwner.dispose()
const symbols = ["circle", "triangle", "diamond", "star", "square", "chevron", "cross", "wye",
  { custom: [[-1,-1],[1,0],[-1,1]] }]
const symbolRequest = { ...base, capacity: symbols.length, points: { radius: 7 },
  commands: [{ op: "replace", expectedRevision: 0, rows: symbols.map((symbol, id) => ({ id, symbol, x: id, y: id })) },
    { op: "select", expectedRevision: 1, id: 2 }] }
const shapes = runtime.createOwner(symbolRequest)
const shaped = shapes.frame()
assert.deepEqual(shaped.scene, JSON.parse(native("scene", symbolRequest)))
assert.equal(shaped.svg, native("svg", symbolRequest))
assert.deepEqual(shaped.scene.rows.map(r => r.vertices?.length ?? 0), [0,3,4,10,4,4,12,9,3])
checkChartSvg(shaped.svg, shaped.scene)
shapes.dispose()
const held = runtime.createOwner(example)
assert.deepEqual(held.frame().scene, JSON.parse(native("scene", example)))
assert.equal(held.frame().svg, native("svg", example))
// A themed scatterplot is the same scene and the same SVG natively and in WASM.
const themes = json("../fixtures/theme-v1.json")
for (const { name, input, svg: drawn = [], absent = [] } of themes.scatter) {
  const owner = runtime.createOwner(input)
  const { scene, svg } = owner.frame()
  assert.deepEqual(scene, JSON.parse(native("scene", input)), name)
  assert.equal(svg, native("svg", input), name)
  for (const text of drawn) assert.ok(svg.includes(text), name + ": " + text)
  for (const text of absent) assert.ok(!svg.includes(text), name + ": " + text)
  checkChartSvg(svg, scene)
  owner.dispose()
}
for (const { name, input, error, code, path } of themes.refusals.filter(refusal => refusal.engine === "scatter")) {
  assert.throws(() => runtime.createOwner(input), ({ diagnostic }) =>
    diagnostic.error === error && diagnostic.code === code && diagnostic.path === path, name)
}
function fails(action, code) {
  assert.throws(action, err => err instanceof ScatterError && err.diagnostic.error === code)
}
// A valid WASM file with the wrong ABI must fail explicitly, including on a
// static host that serves its binary files as application/octet-stream.
const incompatible = await loadScatterRuntime("data:application/octet-stream;base64,AGFzbQEAAAA=")
fails(() => incompatible.createOwner(base), "incompatibleWasm")
const wasm = globalThis.WebAssembly
try {
  globalThis.WebAssembly = undefined
  await assert.rejects(loadScatterRuntime(module), err => err instanceof ScatterError && err.diagnostic.error === "wasmUnavailable")
} finally {
  globalThis.WebAssembly = wasm
}
const reentrant = runtime.createOwner(base)
assert.throws(() => reentrant.dispatch({ op: "clear", get expectedRevision() { reentrant.dispose(); return 0 } }),
  { name: "InvalidStateError" })
fails(() => runtime.createOwner({ ...base, version: 2 }), "unsupportedVersion")
fails(() => runtime.createOwner({ ...base, capacity: 50001 }), "capacityLimit")
fails(() => runtime.createOwner({ ...base, commands: [{ op: "remove", expectedRevision: 0, id: 7 }] }), "missingId")
const stream = runtime.createOwner({ ...base, capacity: 50000 })
assert.deepEqual(stream.dispatch({ op: "setCapacity", expectedRevision: 0, capacity: 50001 }), { error: "capacityLimit" })
assert.deepEqual(stream.dispatch({ op: "setCapacity", expectedRevision: 9, capacity: 50001 }), { error: "staleRevision" })
assert.deepEqual(stream.dispatch({ op: "setCapacity", expectedRevision: 0, capacity: 1 }), { revision: 1 })

// More than 50,000 offered rows across successive calls to the same bounded owner.
for (let i = 0; i < 2; i++) {
  const rows = Array.from({ length: 25001 }, (_, j) => ({ id: i * 25001 + j }))
  assert.deepEqual(stream.dispatch({ op: "appendBatch", expectedRevision: i + 1, rows }), { revision: i + 2 })
}
assert.deepEqual(stream.frame().scene.sourceMap, [[50001, 50001]])
for (const x of [NaN, undefined, Infinity, 1n]) {
  assert.deepEqual(stream.dispatch({ op: "update", expectedRevision: 3, row: { id: 50001, x } }), { error: "invalidInput" })
}
assert.deepEqual(stream.dispatch({ op: "append", expectedRevision: 3, row: { id: "x".repeat(4 * 1024 * 1024) } }),
  { error: "inputTooLarge" })
stream.dispose()
stream.dispose()
assert.throws(() => stream.frame(), { name: "InvalidStateError" })
assert.throws(() => stream.dispatch({ op: "clear", expectedRevision: 3 }), { name: "InvalidStateError" })
assert.deepEqual(held.frame().scene, JSON.parse(native("scene", example)))
held.dispose()

// XML escaping can make the exported frame larger than the admitted command.
const large = runtime.createOwner({ ...base, capacity: 12000, idType: "string" })
const prefix = "&".repeat(240)
const rows = Array.from({ length: 12000 }, (_, i) => ({ id: prefix + i, x: 1, y: 1 }))
assert.deepEqual(large.dispatch({ op: "replace", expectedRevision: 0, rows }), { revision: 1 })
fails(() => large.frame(), "outputTooLarge")
assert.deepEqual(large.dispatch({ op: "clear", expectedRevision: 1 }), { revision: 2 })
assert.deepEqual(large.frame().scene.rows, [])
large.dispose()

// An engine that traps inside a call leaves its state borrowed. Build one
// by hand: it opens, then stops on the first command.
function trappingEngine() {
  const text = value => [...new TextEncoder().encode(value)]
  const vec = items => [items.length, ...items.flat()]
  const section = (id, body) => [id, body.length, ...body]
  const body = code => [code.length + 2, 0, ...code, 0x0b]
  const reply = text('{"revision":0}')
  const exported = (name, kind, index) => [name.length, ...text(name), kind, index]
  return new Uint8Array([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0,
    ...section(1, vec([[0x60, 0, 1, 0x7f], [0x60, 1, 0x7f, 1, 0x7f], [0x60, 2, 0x7f, 0x7f, 1, 0x7f]])),
    ...section(3, vec([[0], [1], [0], [0], [2]])),
    ...section(5, vec([[0, 1]])),
    // Closing a chart needs no answer here, so the version function stands in for it.
    ...section(7, vec([exported("memory", 2, 0), exported("scatter_abi_version", 0, 0), exported("scatter_input", 0, 1),
      exported("scatter_output_ptr", 0, 2), exported("scatter_output_len", 0, 3), exported("scatter_call", 0, 4),
      exported("scatter_close", 0, 0)])),
    ...section(10, vec([body([0x41, 2]), body([0x41, 0x80, 0x08]), body([0x41, 16]), body([0x41, reply.length]),
      // scatter_call(handle, operation): if (operation == 2) unreachable; 0
      body([0x20, 1, 0x41, 2, 0x46, 0x04, 0x40, 0x00, 0x0b, 0x41, 0])])),
    ...section(11, vec([[0, 0x41, 16, 0x0b, reply.length, ...reply]]))])
}
const trapping = await loadScatterRuntime(await WebAssembly.compile(trappingEngine()))
const faulty = trapping.createOwner(base)
// Every scatterplot of a module shares one instance, so a second chart is in the engine that stops.
const beside = trapping.createOwner(base)
assert.deepEqual(beside.frame(), { revision: 0 })
const stopped = err => err instanceof ScatterError && err.code === "engineFault" && /cannot continue/.test(err.message)
// Nothing was decided, so a stopped engine throws where a refusal would return a receipt.
assert.throws(() => faulty.dispatch({ op: "clear", expectedRevision: 0 }), stopped)
// The instance is never entered again. The owner reports the same fault without calling it.
assert.throws(() => faulty.dispatch({ op: "clear", expectedRevision: 0 }), stopped)
assert.throws(() => faulty.frame(), stopped)
assert.equal(faulty.project, undefined)
faulty.dispose()
assert.throws(() => faulty.frame(), stopped)
// The chart beside it kept its rows in that instance, so it says the engine it shared was stopped.
const shares = err => stopped(err) && /another chart stopped the engine they shared/.test(err.message)
assert.throws(() => beside.frame(), shares)
assert.throws(() => beside.dispatch({ op: "select", expectedRevision: 0, id: 1 }), shares)
beside.dispose()
// A chart mounted afterwards opens in a fresh instance.
const renewed = trapping.createOwner(base)
assert.deepEqual(renewed.frame(), { revision: 0 })
renewed.dispose()
// A module that keeps a single chart would give every scatterplot the same rows.
const single = await loadScatterRuntime(await WebAssembly.compile(trappingPort("scatter", {
  constants: { scatter_abi_version: 2, scatter_call: 0 } })))
fails(() => single.createOwner(base), "incompatibleWasm")
// Projection runs both on an owner and in a worker host's shared projector.
// A trap retires the shared instance, including already extracted callbacks.
const projectionModule = await WebAssembly.compile(trappingPort("scatter", {
  constants: { scatter_abi_version: 2, scatter_call: 0, scatter_close: 0 }, traps: ["scatter_project"]
}))
const projecting = (await loadScatterRuntime(projectionModule)).createOwner(base)
const project = projecting.project
assert.throws(() => project(1, 0, 2, 80), stopped)
assert.throws(() => projecting.frame(), stopped)
assert.throws(() => project(1, 0, 2, 80), stopped)
const shared = scatterProjector(projectionModule)
assert.equal(scatterProjector(projectionModule), shared)
assert.throws(() => shared(1, 0, 2, 80), stopped)
assert.notEqual(scatterProjector(projectionModule), shared)
assert.throws(() => shared(1, 0, 2, 80), stopped)
// A chart drawn from another module is unaffected.
const after = runtime.createOwner(base)
assert.deepEqual(after.dispatch({ op: "clear", expectedRevision: 0 }), { revision: 1 })
after.dispose()

// A string ID is held only while its record is in the window, so a long
// stream of new names is bounded by the window and never by its length.
const names = runtime.createOwner({ ...base, capacity: 2, idType: "string" })
for (let i = 0; i < 3; i++) {
  const rows = Array.from({ length: 20000 }, (_, j) => ({ id: "reading-" + (i * 20000 + j), x: j, y: j }))
  assert.deepEqual(names.dispatch({ op: "appendBatch", expectedRevision: i, rows }), { revision: i + 1 })
}
assert.deepEqual(names.frame().scene.sourceMap, [[59998, "reading-59998"], [59999, "reading-59999"]])
names.dispose()
console.log(`WASM matched ${count} native transitions and SVGs; verified long-lived owners, disposal, a stopped and a shared engine and limit recovery.`)
