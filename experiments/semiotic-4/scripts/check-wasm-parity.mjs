import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { loadScatterRuntime, ScatterError } from "../packages/browser/dist/index.js"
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
  const request = { version: 2, capacity, plot, ...(idType && { idType }), commands: [] }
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

const base = { version: 2, capacity: 2, plot: { width: 100, height: 80 }, commands: [] }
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
fails(() => runtime.createOwner({ ...base, version: 3 }), "unsupportedVersion")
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
console.log(`WASM matched ${count} native transitions and SVGs; verified long-lived owners, disposal and limit recovery.`)
