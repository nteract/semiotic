import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { solverCharts, styledCharts } from "./solver-chart-requests.mjs"
import { directionCases, orderingCases } from "./native-chart-requests.mjs"

const Ajv2020 = createRequire(import.meta.url)("ajv/dist/2020")
const read = path => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"))
const ajv = new Ajv2020({ strict: true })
ajv.addSchema(read("../contracts/theme.schema.json"), "theme.schema.json")
ajv.addSchema(read("../contracts/intent.schema.json"), "intent.schema.json")
ajv.addSchema(read("../contracts/static-chart.schema.json"), "static-chart.schema.json")
const validate = ajv.getSchema("static-chart.schema.json")
const evidence = ajv.compile(read("../contracts/static-evidence.schema.json"))
const solver = ajv.compile(read("../contracts/solver-source.schema.json"))
for (const [component, input] of [...Object.entries(solverCharts), ...styledCharts]) {
  assert(solver(input), component + " " + ajv.errorsText(solver.errors))
  for (const bad of [{ version: 3 }, { chart: "unknown" }, { data: null }, { marks: [] }, { title: "" }])
    assert.equal(solver({ ...input, ...bad }), false, component)
}
{
  const input = solverCharts.GaugeChart
  const data = { ...input.data, sweep: 240, cornerRadius: 15, arcWidth: .22, centerLabel: "Used",
    annotations: [{ type: "needle", value: 60, label: "Goal", color: "#ae3700" }] }
  assert.ok(solver({ ...input, data }), ajv.errorsText(solver.errors))
  for (const patch of [{ sweep: 0 }, { cornerRadius: -1 }, { arcWidth: 1 }, { annotations: [{ value: 50 }] }])
    assert.equal(solver({ ...input, data: { ...data, ...patch } }), false)
}
for (const chart of ["dot", "swarm", "violin", "box"]) {
  const source = { version: 1, chart, plot: { width: 240, height: 160 } }
  const data = { groups: [], valueExtent: [-5, 12], orientation: "radial" }
  assert.ok(solver({ ...source, data }), ajv.errorsText(solver.errors))
  for (const extra of [{ valueExtent: [0] }, { orientation: "across" }, { bins: 129 }])
    assert.equal(solver({ ...source, data: { ...data, ...extra } }), false)
  assert.equal(solver({ ...source, data: { ...data, bins: 25, showIQR: true } }), chart === "violin")
  assert.equal(solver({ ...source, data: { ...data, ridge: 2, orientation: "horizontal" } }), chart === "violin")
  assert.equal(solver({ ...source, data: { ...data, ridge: 2 } }), false)
  assert.equal(solver({ ...source, data: { ...data, outlierRadius: 7, showOutliers: true } }), chart === "box")
}
assert.equal(solver({ ...solverCharts.WordCloud, data: [{ id: "a", text: "One", fontSize: 16, weight: 1 }] }), false)
const { BubbleChart, QuadrantChart, CandlestickChart, ScatterplotMatrix, AreaChart } = solverCharts
const eachRow = (source, change) => ({ ...source, data: { ...source.data, rows: source.data.rows.map(change) } })
const grouped = row => ({ ...row, category: "East" })
const range = ({ open, close, ...row }) => row
for (const valid of [eachRow(BubbleChart, grouped), eachRow(QuadrantChart, grouped), eachRow(ScatterplotMatrix, grouped), eachRow(CandlestickChart, range),
  { ...QuadrantChart, data: { ...QuadrantChart.data, quadrants: { topLeft: "Watch" }, centerLines: true } }])
  assert.ok(solver(valid), valid.chart + " " + ajv.errorsText(solver.errors))
for (const invalid of [eachRow(AreaChart, grouped), eachRow(CandlestickChart, grouped), eachRow(CandlestickChart, ({ open, ...row }) => row),
  eachRow(BubbleChart, row => ({ ...row, category: "" })), { ...BubbleChart, data: { ...BubbleChart.data, centerLines: true } },
  { ...QuadrantChart, data: { ...QuadrantChart.data, quadrants: { middle: "A" } } }])
  assert.equal(solver(invalid), false, JSON.stringify(invalid))
const { GeoFrame, GeoCustomChart, WeightedMatrix } = solverCharts
for (const projection of ["equalEarth", "orthographic", { type: "naturalEarth", meridian: 150 }, { type: "albersUsa" }])
  assert.ok(solver({ ...GeoFrame, projection, graticule: true }), ajv.errorsText(solver.errors))
for (const invalid of [
  { ...WeightedMatrix, plot: GeoFrame.plot }, { ...WeightedMatrix, theme: "midnight" },
  { ...GeoFrame, axes: { x: { ticks: 0 } } }, { ...GeoFrame, view: { center: [0, 20] } },
  { ...GeoFrame, projection: { type: "mercator", meridian: 10 } }, { ...GeoFrame, projection: { type: "equalEarth", meridian: 181 } },
  { ...GeoFrame, projection: "peirce" }, { ...WeightedMatrix, graticule: true },
  { ...GeoFrame, layout: GeoCustomChart.layout }, { ...GeoFrame, chart: "geo-custom-chart" },
  { ...GeoCustomChart, layout: { nodes: [{ ...GeoCustomChart.layout.nodes[0], svg: "<path/>" }] } }
]) assert.equal(solver(invalid), false, JSON.stringify(invalid))
const line = read("../examples/line.json")
const bar = read("../examples/bar.json")
function check(input, valid) {
  assert.equal(validate(input), valid, ajv.errorsText(validate.errors))
}
for (const { input } of read("../fixtures/static-breadth-v4.json")) check(input, true)
check(line, true)
for (const curve of ["linear", "step", "stepBefore", "stepAfter", "monotoneX", "monotoneY", "basis", "cardinal", "catmullRom"]) {
  check({ ...line, curve }, true)
  check({ ...line, curve, direction: true }, curve === "linear")
  check({ ...bar, curve }, false)
}
for (const curve of [null, "natural", "step-before", 1]) check({ ...line, curve }, false)
const usd = { currency: "USD" }
check({ ...line, units: { x: { time: "utc" }, y: usd } }, true)
check({ ...bar, units: { value: { ...usd, minimumFractionDigits: 0 } } }, true)
for (const units of [null, {}, { x: null }, { x: { time: "local" } }, { x: usd }, { y: { currency: "usd" } },
  { y: { ...usd, minimumFractionDigits: null } }, { y: { ...usd, minimumFractionDigits: 7 } },
  { y: { ...usd, round: true } }, { value: usd }]) check({ ...line, units }, false)
check({ ...bar, units: { y: usd } }, false)
check({ ...line, units: { y: usd }, aggregate: { size: 5, stat: "count" } }, false)
check({ ...line, units: { x: { time: "utc" } }, aggregate: { size: 5, stat: "count" } }, true)
const note = { type: "label", id: "note", placement: "fixed", noWrap: true, label: "Lead", dx: -70, dy: -32 }
for (const [input, anchor] of [[line, { x: 2, y: 4 }], [bar, { category: "South", value: 12 }]]) {
  check({ ...input, annotations: [{ ...note, ...anchor }] }, true)
  check({ ...input, annotations: [{ ...note, pointId: "absent" }] }, true)
  for (const invalid of [note, { ...note, ...anchor, pointId: "ambiguous" }, { ...note, ...anchor, noWrap: false },
    { ...note, ...anchor, dx: 20000 }, { ...note, ...anchor, placement: "auto" }])
    check({ ...input, annotations: [invalid] }, false)
}
check({ ...line, annotations: [{ ...note, category: "South", value: 12 }] }, false)
check({ ...bar, annotations: [{ ...note, x: 1, y: 2 }] }, false)
const named = { ...line, series: ["North"], rows: line.rows.map(row => ({ ...row, series: "North" })) }
check(named, true)
for (const invalid of [{ series: undefined }, { series: ["North", "North"] }, { rows: line.rows },
  { direction: true }, { aggregate: { size: 2 } }, { eventTime: { lateness: 0 } }, { forecastSteps: 1 }]) {
  check({ ...named, ...invalid }, false)
}
check({ ...bar, series: ["North"] }, false)
check({ ...line, axes: { x: { extent: [-3, 8] } }, direction: true }, true)
check({ ...line, direction: false }, true)
check(bar, true)

// The same opt-in inputs flow through native SVG, evidence and solver snapshots.
// Reconciliation and uniqueness across cells remain runtime checks.
const trace = { revision: 3, unit: "USD", aggregate: "sum", inputs: [{ sourceId: "sale", value: 2 }] }
const single = { ...bar, rows: [{ id: "A", category: "A", value: 2, barTrace: trace }] }
for (const validateSource of [validate, evidence]) {
  assert(validateSource(single), ajv.errorsText(validateSource.errors))
  for (const invalid of [null, { ...trace, aggregate: "identity" }, { ...trace, inputs: [] },
    { ...trace, revision: -1 }, { ...trace, aggregate: "count" }, { ...trace, denominator: 2 }])
    assert.equal(validateSource({ ...single, rows: [{ ...single.rows[0], barTrace: invalid }] }), false)
  assert.equal(validateSource({ ...single, rows: [{ ...single.rows[0], value: null }] }), false)
}
check({ ...line, rows: [{ ...line.rows[0], barTrace: trace }] }, false)

const cell = { ...trace, category: "A", series: "Web", aggregate: "identity" }
const data = { series: ["Web", "Store"], rows: [{ id: "A", values: [2, 0] }],
  barTraces: [cell, { ...cell, series: "Store", inputs: [] }] }
const normalized = { ...data, normalize: true, barTraces: data.barTraces.map(t => ({ ...t, denominator: 2 })) }
for (const chart of ["grouped-bar", "stacked-bar"]) {
  const input = { version: 1, chart, plot: bar.plot, data }
  assert(solver(input), ajv.errorsText(solver.errors))
  assert.equal(solver({ ...input, data: normalized }), chart === "stacked-bar")
  assert.equal(solver({ ...input, data: { ...data, normalize: true } }), false)
  assert.equal(solver({ ...input, data: { ...normalized, normalize: false } }), false)
  assert.equal(solver({ ...input, data: { ...data, barTraces: normalized.barTraces } }), false)
  for (const invalid of [null, trace, { ...cell, inputs: [...trace.inputs, ...trace.inputs] },
    { ...cell, aggregate: "count" }, { ...cell, unit: "" }, { ...cell, series: "" }, { ...cell, extra: true },
    { ...cell, inputs: [{ ...trace.inputs[0], extra: true }] }])
    assert.equal(solver({ ...input, data: { ...data, barTraces: [invalid, data.barTraces[1]] } }), false)
}
for (const chart of ["likert", "swimlane", "area", "stacked-area", "bump", "radar", "scatterplot-matrix"])
  assert.equal(solver({ version: 1, chart, plot: bar.plot, data }), false, chart)
check({ ...line, sort: "x" }, true)
check({ ...line, orientation: "vertical" }, false)
check({ ...line, sort: "value-asc" }, false)
check({ ...bar, sort: "x" }, false)
check({ ...bar, sort: "desc" }, false)
check({ ...bar, orientation: "horizontal", axes: { y: { extent: [-5, 10] } } }, false)
for (const sort of ["value-asc", "value-desc", "magnitude-asc", "magnitude-desc"]) {
  check({ ...bar, orientation: "horizontal", sort, axes: { x: { extent: [-5, 10] } } }, true)
  check({ ...bar, orientation: "vertical", sort, axes: { y: { extent: [-5, 10] } } }, true)
}
assert(evidence(bar))
for (const { name, input } of [...directionCases, ...orderingCases]) assert(evidence(input), name + " " + ajv.errorsText(evidence.errors))
const connected = directionCases.find(c => c.component === "ConnectedScatterplot").input
check(connected, false)
for (const input of [line, bar, connected]) {
  assert(evidence({ ...input, seriesLabel: "Route" }), ajv.errorsText(evidence.errors))
  for (const seriesLabel of [null, 1, "", "x".repeat(121)])
    assert.equal(evidence({ ...input, seriesLabel }), false)
}
for (const invalid of [{ annotations: [] }, { rows: [{ id: "a", x: 1 }] }, { rows: [{ id: "a", x: 1, y: null }] },
  { rows: [{ id: "a", x: 1, y: 2, lowerBounds: 0 }] }, { orderField: "date" }, { sort: "x" }, { curve: "step" }, { orientation: "horizontal" },
  { eventTime: { lateness: 0 } }, { aggregate: { size: 1 } }, { forecastSteps: 1 }])
  assert.equal(evidence({ ...connected, ...invalid }), false)
for (const chart of [line, bar]) {
  for (const axes of [true, false, {}, { x: false }, { y: false }, { x: false, y: true }])
    check({ ...chart, axes, legend: false, title: { draw: false } }, true)
  for (const fields of [{ axes: null }, { axes: [] }, { axes: { z: true } }, { axes: { y: 0 } }, { legend: null }, { title: { draw: 0 } }])
    check({ ...chart, ...fields }, false)
}
check({ ...line, forecastSteps: 2, axes: { y: { extent: [-5, 10] } }, rows: [{id: "a", x: 1, y: 4, lowerBounds: 2, upperBounds: 6}] }, true)
check({ ...bar, title: "🐚".repeat(120) }, true)
check({ ...line, rows: [{id: "🐚".repeat(64)}] }, true)
check({ ...line, eventTime: {lateness: 0, latePolicy: "keep"}, aggregate: {window: "hopping", size: 2.5, hop: 0.5, retain: 50000, contributors: true} }, true)
for (const stat of ["mean", "sum", "min", "max", "count"]) check({ ...line, aggregate: {size: 1, stat} }, true)
for (const invalid of [
  { ...bar, direction: false }, { ...bar, axes: { x: { extent: [1, 2] } } },
  { ...line, direction: null }, { ...line, direction: "yes" }, { ...line, axes: { x: { extent: [1] } } },
  { ...bar, eventTime: {lateness: 0} }, { ...bar, aggregate: {size: 1} },
  { ...line, eventTime: null }, { ...line, aggregate: null },
  { ...line, eventTime: {} }, { ...line, eventTime: {lateness: -1} },
  { ...line, eventTime: {lateness: "5s"} }, { ...line, eventTime: {lateness: 1, latePolicy: "reorder"} },
  { ...line, eventTime: {lateness: 1, idle: true} },
  { ...line, aggregate: {size: "10s"} }, { ...line, aggregate: {size: 0} },
  { ...line, aggregate: {size: 10, hop: 5} }, { ...line, aggregate: {window: "tumbling", size: 10, hop: 5} },
  { ...line, aggregate: {window: "hopping", size: 10, hop: 0} }, { ...line, aggregate: {size: 10, hop: null} },
  { ...line, aggregate: {size: 1, stat: "median"} }, { ...line, aggregate: {size: 1, retain: 50001} },
  { ...line, aggregate: {size: 1, retain: null} }, { ...line, aggregate: {size: 1, contributors: "yes"} }, { ...line, aggregate: {size: 1, start: 0} },
  { ...bar, forecastSteps: 1 }, { ...line, forecastSteps: 257 }, { ...line, axes: { y: { extent: [1] } } },
  { ...line, radius: 4 }, { ...line, chart: "area" }, { ...bar, version: 3 },
  { ...bar, rows: [["a", "A", 2]] }, { ...line, rows: bar.rows }, { ...bar, rows: line.rows },
  { ...line, rows: [{id: "a", x: "5"}] }, { ...bar, rows: [{id: 1, category: "A"}] },
  { ...bar, rows: [{id: "A", category: "\u0080"}] }, { ...bar, title: "\u2003" },
  { ...bar, rows: [{id: "\ud800", category: "A"}] }, { ...line, rows: [{id: "a".repeat(257)}] },
  { ...line, title: "🐚".repeat(121) }, { ...line, title: null },
  { ...line, plot: {width: 0, height: 1} }, { ...bar, plot: {width: 1, height: 16385} },
  { ...line, rows: Array(50001).fill({id: "x"}) }
]) check(invalid, false)
const fill = (style, when = { field: "value", gt: 1 }) => ({ ...bar, styleRules: [{ when, style }] })
for (const preset of ["semiotic", "semiotic-dark", "classic", "light", "dark", "high-contrast"]) check({ ...line, theme: preset }, true)
for (const { input } of read("../fixtures/theme-v1.json").static) check(input, true)
check({ ...line, theme: { colors: { primary: "#4e79a7", selection: "#111" }, typography: { titleFontSize: 20 }, anything: 1 } }, false)
check({ ...bar, theme: { version: 1, tokens: { brand: { blue: { $value: "#2468ac", $type: "color" } } }, colors: { primary: "{brand.blue}" } } }, true)
check(fill({ pattern: { type: "hatch", angle: 45 }, dataState: "projected", strokeDasharray: [4, 2] }), true)
check(fill({ pattern: { type: "grid", cell: "dot", pitch: 6 } }, true), true)
check(fill({ pattern: "none" }), true)
check(fill({ pattern: { type: "grid", cell: { polygon: [[0,0],[1,0],[.5,1]] }, shade: { top: .4, bottom: 1 } }, strokeOpacity: .45 }), true)
check({ ...line, theme: { version: 1, dataStates: { settled: { point: { fill: "#123456" } } } } }, true)
for (const cell of [{ polygon: [[0,0],[1,1]] }, { polygon: [[0,0],[1,0],[.5,3]] }, { path: "<path/>" }])
  check(fill({ pattern: { type: "grid", cell } }), false)
for (const style of [
  { pattern: { type: "grid", cell: "circle" } }, { fill: { type: "hatch" } }, { fillPattern: "pulse" },
  { pattern: { type: "grid", speed: 2 } }, { cursor: "pointer" }, { mark: "point" }, { glyph: "diamond" },
]) check(fill(style), false)
for (const invalid of [
  { ...line, theme: "midnight" }, { ...line, theme: null }, { ...line, theme: 1 },
  { ...line, theme: { version: 2 } }, { ...line, theme: { version: 1, colours: {} } },
  { ...line, theme: { version: 1, colors: { ink: "#000" } } }, { ...line, theme: { version: 1, paint: "css" } },
  { ...line, theme: { version: 1, modes: { "night mode": {} } } },
  { ...line, theme: { version: 1, modes: { night: { extends: "dark" } } } },
  { ...line, theme: { version: 1, axis: { grid: { visible: "yes" } } } },
  { ...line, theme: { version: 1, dataStates: { stale: {} } } },
  { ...line, theme: { version: 1, dataStates: { pending: { fill: { pattern: { type: "dots" } } } } } },
  { ...line, styleRules: {} }, { ...line, styleRules: [{ style: {} }] }, { ...line, styleRules: [{ when: true }] },
  { ...bar, styleRules: Array(65).fill({ when: true, style: {} }) },
  fill({ fill: "#000" }, { field: "region", eq: "North" }), fill({ color: "#000" }),
  fill({ dataState: "stale" }), fill({ fill: { type: "grid" } }), fill({ fillOpacity: 2 }),
  fill({ fill: "#000" }, { within: [1] })
]) check(invalid, false)
// Every chart request carries the same intent definition, so the shared cases decide here too.
const intents = read("../fixtures/intent-v1.json")
for (const intent of intents.accepted) for (const chart of [line, bar]) check({ ...chart, intent }, true)
for (const { intent, schemaRefuses } of intents.refused) if (schemaRefuses) check({ ...line, intent }, false)
console.log("Validated the static chart schema against the breadth fixtures and wire boundary cases.")
