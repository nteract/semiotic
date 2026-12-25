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
assert.equal(api.static_abi_version(), 2)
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
const fixtures = read("../fixtures/static-breadth-v4.json")
const themes = read("../fixtures/theme-v1.json")
const traced = { version: 4, chart: "bar", plot: { width: 350, height: 160 }, rows: [{
  id: "North", category: "North", value: 0.125,
  barTrace: { revision: 7, unit: "USD", aggregate: "sum", inputs: [
    { sourceId: 'sale"&<>', value: 1e20 }, { sourceId: "fee", value: 0.125 }, { sourceId: "refund", value: -1e20 },
  ] },
}] }
const dates = ["0001-01-01", "1900-03-01", "1969-12-31T23:59:59.999Z", "1970-01-01",
  "2000-02-29", "2026-03-08T07:30Z", "2026-03-08T07:30:01Z", "9999-12-31T23:59:59.999Z"]
const cases = [
  { name: "UTC readings and refunds", input: { version: 4, chart: "line", plot: { width: 220, height: 100 },
    units: { x: { time: "utc" }, y: { currency: "USD" } }, sort: "x",
    rows: dates.map((date, i) => ({ id: String(i), x: Date.parse(date), y: i - 2 })).reverse() },
    expect: { displayCells: dates.map((date, i) => [date, "USD " + (i - 2) + ".00"]) } },
  { name: "submillisecond and missing amount", input: { version: 4, chart: "line", plot: traced.plot,
    units: { x: { time: "utc" } }, rows: [{ id: "a", x: 0.5 }] }, expect: { displayCells: [["0.5 ms", null]] } },
  { name: "trace with fractional charge", input: { ...traced, units: { value: { currency: "USD" } } },
    expect: { displayCells: [[null, "USD 0.125"]] } },
  { name: "compensated bar contributors", input: traced },
  ...directionCases.filter(c => c.input.chart === "line"),
  ...orderingCases,
  ...["monotoneX", "monotoneY", "basis", "cardinal", "catmullRom"].map(curve => ({
    name: curve + " split stroke, direct labels, repeated x and independent fills",
    input: { version: 4, chart: "line", curve, plot: traced.plot, sort: "x",
      series: ["A", "B"], directLabel: true, fillArea: ["A"], areaOpacity: 0.25,
      styleRules: [{ when: { field: "id", eq: "b" }, style: { stroke: "#123456" } }],
      rows: [
        { id: "c", series: "A", x: 5, y: 1 }, { id: "d", series: "B", x: 3, y: 3 },
        { id: "a", series: "A", x: 1, y: 1 }, { id: "b", series: "A", x: 3, y: 2 },
        { id: "e", series: "B", x: 3, y: 4 }, { id: "f", series: "B", x: 5, y: 1 },
        { id: "gap", series: "A", x: 6 }, { id: "g", series: "A", x: 7, y: 1 }
      ] }, expect: { curve, areaSegments: [0], yDomain: [0, 4], navigation: ["a", "b", "c", "g", "d", "e", "f"] }
  })),
  { name: "repeated civil hour", input: { version: 4, chart: "line", plot: traced.plot,
    units: { x: { time: "local", start: 1793512800000, end: 1793523600000, offsetMinutes: -300, transitions: [[1793516400000,-360]] } },
    rows: [{ id: "early", x: 1793514600000, y: 3 }, { id: "late", x: 1793518200000, y: 1 }] },
    expect: { displayCells: [["2026-11-01T01:30-05:00",null], ["2026-11-01T01:30-06:00",null]] } },
  ...["step", "stepBefore", "stepAfter"].map(curve => ({
    name: curve + " with gaps, equal times and split strokes",
    input: { version: 4, chart: "line", curve, plot: traced.plot, sort: "x",
      series: ["A", "B"], styleRules: [{ when: { field: "id", eq: "b" }, style: { stroke: "#123456" } }],
      rows: [
        { id: "c", series: "A", x: 5, y: 0 }, { id: "d", series: "B", x: 3, y: 3 },
        { id: "a", series: "A", x: 1, y: 1 }, { id: "b", series: "A", x: 3, y: 2 },
        { id: "e", series: "B", x: 3, y: 4 }, { id: "gap", series: "B", x: 4 },
        { id: "f", series: "B", x: 5, y: 1 }
      ] }, expect: { curve, navigation: ["a", "b", "c", "d", "e", "f"] }
  })),
  ...["line", "bar"].map(chart => {
    const label = { type: "label", placement: "fixed", noWrap: true, label: "Five & rising", dx: -90, dy: 4 }
    const target = chart === "line" ? { x: 1, y: 5 } : { category: "East", value: 5 }
    return { name: chart + " fixed labels", input: { version: 4, chart, plot: { width: 280, height: 160 },
      rows: [{ id: "a", ...target }], annotations: [
        { ...label, id: "by-id", pointId: "a" }, { ...label, id: "by-coordinate", ...target },
        { ...label, id: "missing", pointId: "b" }
      ] } }
  }),
  { name: "windows with their contributors", input: { version: 4, chart: "line", plot: traced.plot,
    aggregate: { size: 5, stat: "sum", contributors: true },
    rows: [{ id: "a", x: 1, y: 2 }, { id: "gap", x: 2 }, { id: "b", x: 4, y: 3 }, { id: "c", x: 6, y: 1 }] },
    expect: { rows: [
      { id: "window:0", x: 2.5, y: 5, window: { start: 0, end: 5, count: 2, partial: false, sampleRange: { minimum: 2, maximum: 3 }, sourceIds: ["a", "b"] } },
      { id: "window:5", x: 7.5, y: 1, window: { start: 5, end: 10, count: 1, partial: true, sampleRange: { minimum: 1, maximum: 1 }, sourceIds: ["c"] } }
    ] } },
  ...fixtures,
  ...themes.static,
  ...["line", "bar"].flatMap(chart => [
    { name: chart + " example", input: read("../examples/" + chart + ".json") },
    { name: "empty " + chart, input: { version: 4, chart, plot: {width: 1, height: 1}, rows: [] } }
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
  if (input.directLabel) {
    assert.deepEqual(scene.directLabels.map(l => l.pointId), ["g", "f"])
    assert.ok(scene.directLabels[1].textY - scene.directLabels[0].textY >= 11)
    assert.equal(svg.match(/data-layer="direct-label"/g).length, 2)
    assert.ok(!svg.includes('data-layer="legend"'))
  }
  if (input.units?.x) {
    for (const tick of scene.ticks.x) assert.match(tick.label, /^\d{4}-\d\d-\d\d| ms$/)
  }
  const amount = input.units?.value ?? input.units?.y
  if (amount) {
    const ticks = input.orientation === "horizontal" ? scene.ticks.x : scene.ticks.y
    assert.ok(ticks.length && ticks.every(t => t.label.startsWith(amount.currency + " ")), name)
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
  [{ ...traced, units: { value: { currency: "EUR" } } }, "invalidBarTrace"],
  [{ ...traced, units: { y: { currency: "USD" } } }, "invalidInput"],
  ...[null, {}, { value: { currency: "USD" } }, { x: { time: "local" } }, { x: ["utc"] },
    { y: { currency: "eur" } }, { y: { currency: "JPY", minimumFractionDigits: 7 } },
    { y: { currency: "GBP", minimumFractionDigits: null } }].map(units => [{ ...base, units }, "invalidInput"]),
  [{ ...base, axes: { x: { extent: [2, 0] } } }, "invalidExtent"],
  [{ ...base, axes: { x: { extent: null } } }, "invalidInput"],
  [{ ...base, fillArea: ["absent"] }, "invalidSeries"],
  [{ ...base, areaOpacity: 1.5 }, "invalidInput"],
  [{ ...base, directLabel: { fontSize: 0 } }, "invalidInput"],
  [{ ...base, directLabel: [] }, "invalidInput"],
  [{ ...base, units: { x: { time: "local", start: 1, end: 5, offsetMinutes: 0, transitions: [[4,60],[3,0]] } } }, "invalidInput"],
  [{ ...base, direction: null }, "invalidInput"],
  [{ ...base, direction: "right" }, "invalidInput"],
  [{ ...base, chart: "bar", rows: [], direction: false }, "invalidInput"],
  [{ ...base, chart: "bar", rows: [], axes: { x: { extent: [0, 1] } } }, "invalidInput"],
  [{ ...base, aggregate: { size: 5, stat: "count" }, units: { y: { currency: "USD" } } }, "invalidInput"],
  [{ ...base, aggregate: null }, "invalidInput"],
  [{ ...base, eventTime: null }, "invalidInput"],
  [{ ...base, aggregate: {size: 5, retain: null} }, "invalidInput"],
  [{ ...base, aggregate: {size: 5, hop: null} }, "invalidInput"],
  [{ ...base, aggregate: {window: "hopping", size: 5, hop: 6} }, "invalidAggregation"],
  [{ ...base, chart: "bar", rows: [], eventTime: {lateness: 0} }, "lineIngestionRequiresLine"],
  [{ ...base, rows: [[1, 2, 3]] }, "invalidInput"],
  [{ ...base, rows: [{id: "duplicate"}, {id: "duplicate"}] }, "duplicateId"],
  [{ ...base, plot: {width: 0, height: 2} }, "invalidPlot"],
  [{ ...base, title: "\u0000" }, "invalidLabel"],
  [{ ...base, rows: [{id: "line\nbreak"}] }, "invalidId"],
  [{ ...base, chart: "bar", rows: [{id: "one", category: "A"}, {id: "two", category: "A"}] }, "duplicateCategory"]
]) {
  assert.deepEqual(JSON.parse(frame(input, 1)), { error })
}
assert.equal(api.static_input(4 * 1024 * 1024 + 1), 0)
assert.equal(frame(base, 0), native("frame", base))
console.log(`Verified ${cases.length} complete native/WASM frames, standalone SVGs, schema errors and recovery.`)
