import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { directionCases, orderingCases } from "./native-chart-requests.mjs"
import { checkStaticSvg } from "./svg-conformance.mjs"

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
  return execFileSync(binary, [mode], {
    input: JSON.stringify(input), encoding: "utf8", maxBuffer: 17 * 1024 * 1024, stdio: ["pipe", "pipe", "pipe"]
  }).trimEnd()
}

const read = path => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"))
const fixtures = read("../fixtures/static-breadth-v3.json")
const themes = read("../fixtures/theme-v1.json")
const traced = { version: 3, chart: "bar", plot: { width: 350, height: 160 }, rows: [{
  id: "North", category: "North", value: 0.125,
  barTrace: { revision: 7, unit: "USD", aggregate: "sum", inputs: [
    { sourceId: 'sale"&<>', value: 1e20 }, { sourceId: "fee", value: 0.125 }, { sourceId: "refund", value: -1e20 },
  ] },
}] }
const cases = [
  { name: "compensated bar contributors", input: traced },
  ...directionCases.filter(c => c.input.chart === "line"),
  ...orderingCases,
  ...["line", "bar"].map(chart => {
    const label = { type: "label", placement: "fixed", noWrap: true, label: "Five & rising", dx: -90, dy: 4 }
    const target = chart === "line" ? { x: 1, y: 5 } : { category: "East", value: 5 }
    return { name: chart + " fixed labels", input: { version: 3, chart, plot: { width: 280, height: 160 },
      rows: [{ id: "a", ...target }], annotations: [
        { ...label, id: "by-id", pointId: "a" }, { ...label, id: "by-coordinate", ...target },
        { ...label, id: "missing", pointId: "b" }
      ] } }
  }),
  ...fixtures,
  ...themes.static,
  ...["line", "bar"].flatMap(chart => [
    { name: chart + " example", input: read("../examples/" + chart + ".json") },
    { name: "empty " + chart, input: { version: 3, chart, plot: {width: 1, height: 1}, rows: [] } }
  ])
]
for (const { name, input, expect } of cases) {
  const text = frame(input, 0)
  assert.equal(text, native("frame", input), name)
  const { scene, svg } = JSON.parse(text)
  assert.deepEqual(scene, JSON.parse(native("scene", input)), name)
  assert.equal(svg, native("svg", input), name)
  for (const [key, expected] of Object.entries(expect ?? {})) {
    assert.deepEqual(scene[key], expected, name + " " + key)
  }
  checkStaticSvg(svg, scene)
}
// The resolved theme, its contrast arithmetic included, is the same bytes natively and in WASM.
function resolved(query, status) {
  const bytes = encoder.encode(JSON.stringify(query))
  new Uint8Array(api.memory.buffer, api.static_input(bytes.length), bytes.length).set(bytes)
  assert.equal(api.static_theme(), status)
  return decoder.decode(new Uint8Array(api.memory.buffer, api.static_output_ptr(), api.static_output_len()))
}
const appearance = ({ theme, styleRules, chart }) => ({ theme, styleRules, chart })
for (const preset of ["semiotic", "semiotic-dark", "classic", "light", "dark", "high-contrast"]) {
  assert.equal(resolved({ theme: preset }, 0), native("theme", { theme: preset }), preset)
}
for (const { name, input, svg: drawn = [], absent = [] } of themes.static) {
  assert.equal(resolved(appearance(input), 0), native("theme", appearance(input)), name)
  const { svg } = JSON.parse(frame(input, 0))
  for (const text of drawn) assert.ok(svg.includes(text), name + ": " + text)
  for (const text of absent) assert.ok(!svg.includes(text), name + ": " + text)
}
for (const { name, input, error, code, path } of themes.refusals.filter(refusal => refusal.engine === "static")) {
  assert.deepEqual(JSON.parse(frame(input, 1)), { error }, name)
  const why = JSON.parse(resolved(appearance(input), 1))
  assert.deepEqual([why.error, why.code, why.path], [error, code, path], name)
  // The native command names the same place on stderr.
  let refusal
  try { native("svg", input) } catch (failure) { refusal = JSON.parse(failure.stderr) }
  assert.deepEqual(refusal, why, name)
}
const base = read("../examples/line.json")
for (const [input, error] of [
  [{ ...traced, rows: [{ ...traced.rows[0], value: 0 }] }, "invalidBarTrace"],
  [{ ...base, xExtent: [2, 0] }, "invalidExtent"],
  [{ ...base, xExtent: null }, "invalidInput"],
  [{ ...base, direction: null }, "invalidInput"],
  [{ ...base, direction: "right" }, "invalidInput"],
  [{ ...base, chart: "bar", rows: [], direction: false }, "invalidInput"],
  [{ ...base, chart: "bar", rows: [], xExtent: [0, 1] }, "invalidInput"],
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
