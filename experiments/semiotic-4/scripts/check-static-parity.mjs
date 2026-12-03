import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { fileURLToPath } from "node:url"

const binary = resolve(process.argv[2] ?? "target/debug/semiotic4-static")
const wasm = resolve(process.argv[3] ?? "packages/static-host/dist/semiotic_static_wasm.wasm")
const module = await WebAssembly.compile(readFileSync(wasm))
assert.deepEqual(WebAssembly.Module.imports(module), [])
const { exports: api } = new WebAssembly.Instance(module)
assert.equal(api.static_abi_version(), 1)
assert.equal("scatter_call" in api, false)
const encoder = new TextEncoder()
const decoder = new TextDecoder("utf-8", { fatal: true })

function frame(input, status) {
  const bytes = encoder.encode(JSON.stringify(input))
  const ptr = api.static_input(bytes.length)
  assert.ok(ptr > 0)
  new Uint8Array(api.memory.buffer, ptr, bytes.length).set(bytes)
  assert.equal(api.static_render(), status)
  return decoder.decode(new Uint8Array(api.memory.buffer, api.static_output_ptr(), api.static_output_len()))
}

function native(mode, input) {
  return execFileSync(binary, [mode], { input: JSON.stringify(input), encoding: "utf8", maxBuffer: 17 * 1024 * 1024 }).trimEnd()
}

const read = path => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"))
const fixtures = read("../fixtures/static-breadth-v3.json")
const cases = [
  ...fixtures,
  ...["line", "bar"].flatMap(chart => [
    { name: chart + " example", input: read("../examples/" + chart + ".json") },
    { name: "empty " + chart, input: { version: 3, chart, plot: {width: 1, height: 1}, rows: [] } }
  ])
]
const frames = []
for (const { name, input, expect } of cases) {
  const text = frame(input, 0)
  assert.equal(text, native("frame", input), name)
  const { scene, svg } = JSON.parse(text)
  assert.deepEqual(scene, JSON.parse(native("scene", input)), name)
  assert.equal(svg, native("svg", input), name)
  for (const [key, expected] of Object.entries(expect ?? {})) {
    assert.deepEqual(scene[key], expected, name + " " + key)
  }
  frames.push({ scene, svg })
}
// Parse actual XML and inspect mark attributes and path commands independently
// of the native serializer. Comparing matching Rust outputs alone misses paint bugs.
execFileSync("python3", [fileURLToPath(new URL("./check-static-svg.py", import.meta.url))], {
  input: JSON.stringify(frames), stdio: ["pipe", "inherit", "inherit"]
})
const base = cases[0].input
for (const [input, error] of [
  [{ ...base, aggregate: null }, "invalidInput"],
  [{ ...base, eventTime: null }, "invalidInput"],
  [{ ...base, aggregate: {size: 5, retain: null} }, "invalidInput"],
  [{ ...base, aggregate: {size: 5, hop: null} }, "invalidInput"],
  [{ ...base, aggregate: {window: "hopping", size: 5, hop: 6} }, "invalidAggregation"],
  [{ ...base, chart: "bar", rows: [], eventTime: {lateness: 0} }, "lineIngestionRequiresLine"],
  [{ ...base, rows: [[1, 2, 3]] }, "invalidInput"],
  [{ ...base, rows: [{id: "duplicate"}, {id: "duplicate"}] }, "duplicateId"],
  [{ ...base, plot: {width: 0, height: 2} }, "invalidPlot"],
  [{ ...base, labels: { title: "\u0000" } }, "invalidLabel"],
  [{ ...base, rows: [{id: "line\nbreak"}] }, "invalidId"],
  [{ ...base, chart: "bar", rows: [{id: "one", category: "A"}, {id: "two", category: "A"}] }, "duplicateCategory"]
]) {
  assert.deepEqual(JSON.parse(frame(input, 1)), { error })
}
assert.equal(api.static_input(4 * 1024 * 1024 + 1), 0)
assert.equal(frame(base, 0), native("frame", base))
console.log(`Verified ${cases.length} complete native/WASM frames, standalone SVGs, schema errors and recovery.`)
