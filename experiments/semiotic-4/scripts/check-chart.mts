import { checkChartSvg } from "./svg-conformance.mjs"
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { preparePresentation, readLabels, validateLabels } from "../packages/control-ts/chart.mts"
import type { ChartWords, Presentation } from "../packages/control-ts/chart.mts"
import type { ScatterScene } from "../packages/control-ts/scatter.mts"

type SourceId = number | string
type Row = { id: SourceId; x?: number; y?: number }
type Snapshot = ScatterScene & { presentation: Presentation; selected: number | null; sourceMap: [number, SourceId][] }

const binary = process.argv[2] ? resolve(process.argv[2]) : fileURLToPath(new URL("../target/debug/semiotic4-scatter", import.meta.url))
const plot = { width: 640, height: 240 }
const base = { version: 3, idType: "u32", capacity: 20, plot, commands: [] }

function invoke(mode: string, input: object) {
  const result = spawnSync(binary, [mode], { input: JSON.stringify(input), encoding: "utf8" })
  if (result.error) throw result.error
  assert.equal(result.signal, null)
  return result
}

let charts = 0
function check(rows: Row[], options: {
  select?: SourceId
  resize?: typeof plot
  words?: ChartWords
} = {}) {
  const commands: object[] = [{ op: "replace", expectedRevision: 0, rows }]
  if (options.select !== undefined) commands.push({ op: "select", expectedRevision: commands.length, id: options.select })
  if (options.resize) commands.push({ op: "resizeViewport", expectedRevision: commands.length, plot: options.resize })
  const request = { ...base, idType: typeof rows[0]?.id === "string" ? "string" : "u32", ...options.words, commands }
  const sceneResult = invoke("scene", request)
  assert.equal(sceneResult.status, 0, sceneResult.stderr)
  const scene: Snapshot = JSON.parse(sceneResult.stdout)
  const c = scene.presentation
  assert.deepEqual(c, preparePresentation(scene, scene.selected, options.words))
  const svgResult = invoke("svg", request)
  assert.equal(svgResult.status, 0, svgResult.stderr)
  checkChartSvg(svgResult.stdout, scene)

  const names = new Map(scene.sourceMap)
  const visible = rows.filter(row => row.x !== undefined && row.y !== undefined)
  assert.deepEqual(c.accessibility.navigation.map(id => names.get(id)), visible.map(row => row.id))
  assert.deepEqual(c.accessibility.table.rowIds.map(id => names.get(id)), rows.map(row => row.id))
  assert.deepEqual(c.evidence, { retained: rows.length, drawn: visible.length, omitted: rows.length - visible.length })
  assert.deepEqual(c.diagnostics, [
    ...(visible.length === 0 ? ["emptyScene"] : []),
    ...(visible.length < rows.length ? ["missingCoordinates"] : [])
  ])
  assert.deepEqual(c.selected === null ? null : names.get(c.selected), options.select ?? null)
  const labels = readLabels(options.words ?? {})
  assert.deepEqual(c.accessibility.table.columns, [
    { field: "id", label: "Record ID" }, { field: "x", label: labels.xLabel }, { field: "y", label: labels.yLabel }
  ])
  assert.deepEqual([c.title, c.axes.x.label, c.axes.y.label, c.legend.label],
    [labels.title, labels.xLabel, labels.yLabel, labels.seriesLabel])
  const size = options.resize ?? plot
  assert.deepEqual([c.plotRect.width, c.plotRect.height], [size.width, size.height])
  assert.ok(c.plotRect.x > 0 && c.plotRect.y > 0)
  assert.ok(c.viewport.width > c.plotRect.x + size.width && c.viewport.height > c.plotRect.y + size.height)
  charts++
  return c
}

const escapedId = " A&\"\t\r\n𐐀 <script/>"
const words = { title: 'Revenue <budget> & "actuals"', axes: { x: { label: "Years > 2020" }, y: { label: "USD & cents" } }, seriesLabel: "Apostrophe's series" }
const mixed: Row[] = [{ id: "missing", y: 50 }, { id: escapedId, x: -10, y: 8 }, { id: "last", x: 10, y: 2 }]
const mixedView = check(mixed, { words, select: escapedId })
assert.deepEqual(mixedView.axes.x.ticks.map(t => [t.value, t.pixel, t.label]), [[-10, 0, "-10"], [0, 320, "0"], [10, 640, "10"]])
assert.deepEqual(mixedView.axes.y.ticks.map(t => [t.value, t.pixel, t.label]), [[2, 240, "2"], [5, 120, "5"], [8, 0, "8"]])
const resized = check(mixed, { select: "missing", resize: { width: 10, height: 8 } })
assert.deepEqual(resized.axes.x.ticks.map(t => t.pixel), [0])
assert.deepEqual(resized.axes.y.ticks.map(t => t.pixel), [8])
const empty = check([])
assert.deepEqual(empty.axes.x.ticks, [])
assert.deepEqual(empty.axes.y.ticks, [])
check([{ id: 29 }], { select: 29 })
const singleton = check([{ id: 2, x: 1e-7, y: -123_456 }])
assert.deepEqual(singleton.axes.x.ticks, [{ value: 1e-7, pixel: 320, label: "1e-7" }])
assert.deepEqual(singleton.axes.y.ticks, [{ value: -123456, pixel: 120, label: "-123456" }])
const wide = check([{ id: 0, x: -Number.MAX_VALUE, y: 0 }, { id: 1, x: Number.MAX_VALUE, y: Number.MIN_VALUE }])
assert.deepEqual(wide.axes.x.ticks.map(t => t.value), [-Number.MAX_VALUE, 0, Number.MAX_VALUE])
assert.deepEqual(wide.axes.y.ticks.map(t => t.label), ["0", "5e-324"])
const ties = check([{ id: 1, x: 1_000_000_000_000_000.25, y: 1_000_000_000_000_000.75 }])
assert.equal(ties.axes.x.ticks[0].label, "1.0000000000000002e15")
assert.equal(ties.axes.y.ticks[0].label, "1.0000000000000008e15")
// Halving a span of short decimals lands a rounding error away from the short
// decimal between them. Both implementations settle on the same value and keep
// the mark at the computed centre.
for (const [lo, hi, mid] of [[1.1, 5.8, 3.45], [-1.3, 1.5, 0.1], [0.3, 0.9, 0.6], [-5.7, 5.9, 0.1], [100.1, 200.4, 150.25]]) {
  const settled = check([{ id: 0, x: lo, y: lo }, { id: 1, x: hi, y: hi }])
  for (const [axis, extent] of [[settled.axes.x, 640], [settled.axes.y, 240]] as const) {
    assert.deepEqual(axis.ticks.map(t => [t.value, t.label]), [[lo, String(lo)], [mid, String(mid)], [hi, String(hi)]])
    assert.ok(Math.abs(axis.ticks[1].pixel - extent / 2) < 1e-9)
  }
}
const narrow = check([{ id: 8, x: Number.MAX_VALUE, y: 1 }], { select: 8, resize: { width: 1, height: 1 }, words: {
  title: "t", axes: { x: { label: "x" }, y: { label: "y" } }, seriesLabel: "s"
} })
assert.deepEqual(narrow.sizes, { pointRadius: 0.25, selectionWidth: 0.25, crowded: ["point", "selection"] })
assert.equal(narrow.markBleed, 0.375)
const tickHalfWidth = narrow.axes.x.ticks[0].label.length * 7.5 / 2
assert.ok(narrow.plotRect.x + 0.5 >= tickHalfWidth)
assert.ok(narrow.viewport.width >= narrow.plotRect.x + 0.5 + tickHalfWidth)
check([], { words: { title: "🪐".repeat(120) } })

for (const [field, words] of [["title", { title: "" }], ["axes.x.label", { axes: { x: { label: "   " } } }],
  ["axes.y.label", { axes: { y: { label: "\u0085" } } }], ["seriesLabel", { seriesLabel: "\ufffe" }],
  ["title", { title: "🪐".repeat(121) }], ["title", { title: "tab\tinside" }]] as const) {
  assert.deepEqual(validateLabels(words), { error: "invalidLabel", field })
  for (const mode of ["scene", "svg", "trace"]) {
    const rejection = invoke(mode, { ...base, ...words })
    assert.notEqual(rejection.status, 0)
    assert.equal(rejection.stdout, "")
    assert.deepEqual(JSON.parse(rejection.stderr), { error: "invalidLabel", field })
  }
}
// Each of these members is malformed.
for (const words of [{ title: null }, { axes: [] }, { extra: "label" }, { title: 3 }, { title: "\udfff" }]) {
  assert.deepEqual(validateLabels(words), { error: "invalidInput" })
  for (const mode of ["scene", "svg", "trace"]) {
    const rejection = invoke(mode, { ...base, ...words })
    assert.notEqual(rejection.status, 0)
    assert.equal(rejection.stdout, "")
    assert.deepEqual(JSON.parse(rejection.stderr), { error: "invalidInput" })
  }
}
console.log(`Verified charts and parsed native SVG for ${charts} cases, including selection, clipping, source IDs, ticks, and accessible rows.`)
