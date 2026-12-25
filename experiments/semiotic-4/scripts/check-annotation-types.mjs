import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { resolveAnnotations } from "../packages/static-host/dist/annotation-spec.js"

const v3 = readFileSync(
  new URL(
    "../../../src/components/charts/shared/annotationRules.tsx",
    import.meta.url
  ),
  "utf8"
)
const sharedTypes = new Set(
  Array.from(v3.matchAll(/case "([\w-]+)":/g), (m) => m[1])
)
const tested = new Set()
const rows = [
  { id: "a", x: 0, y: 0, lowerBounds: -1, upperBounds: 1 },
  { id: "b", x: 1, y: 1, lowerBounds: 0, upperBounds: 2 },
  { id: "c", x: 2, y: 2, lowerBounds: 1, upperBounds: 3 }
]
function scene(chart, rows, extra = {}) {
  const req = {
    version: 4,
    chart,
    plot: { width: 240, height: 120 },
    rows,
    ...extra
  }
  return JSON.parse(
    execFileSync("target/debug/semiotic4-static", ["scene"], {
      input: JSON.stringify(req)
    })
  )
}
const line = scene("line", rows, { forecastSteps: 2, axes: { y: { extent: [-1, 5] } } })
const bar = scene("bar", [
  { id: "a", category: "North", value: -2 },
  { id: "b", category: "South", value: 2 }
])
function inspect(input, s = line) {
  const found = resolveAnnotations(s, [{ id: "note", ...input }])
  assert.equal(found.length, 1, input.type)
  assert.equal(
    found[0].id,
    "note",
    "anchor data must preserve annotation identity"
  )
  tested.add(input.type)
  return found[0]
}
const at = { pointId: "b", label: "Middle", title: "Reading" }
for (const type of [
  "label",
  "text",
  "callout",
  "callout-circle",
  "callout-rect"
]) {
  const note = inspect({
    ...at,
    type,
    radius: 4,
    radiusPadding: 2,
    width: 8,
    height: 5
  })
  assert.equal(note.x, 60)
  assert.equal(note.y, 80)
  assert.deepEqual(note.lines, ["Reading", "Middle"])
  if (type.includes("circle") || type === "callout")
    assert.equal(note.shapes[0].r, 6)
  if (type === "callout-rect") assert.equal(note.shapes[0].width, 8)
  if (type === "text") assert.equal(note.connector, false)
}
const horizontal = scene("bar", bar.rows, { orientation: "horizontal", sort: "value-desc" })
const newest = { type: "label", anchor: "latest", label: "Last arrival" }
const note = inspect(newest, horizontal)
assert.deepEqual([note.pointId, note.x, note.y], ["b", 240, 30])
const omitted = scene("bar", [...bar.rows, { id: "c", category: "East" }], { sort: "value-asc" })
assert.deepEqual(resolveAnnotations(omitted, [newest]), [])
const late = scene("line", [{ id: "later", x: 4, y: 4 }, { id: "arrival", x: 1, y: 1 }], { sort: "x" })
assert.equal(inspect(newest, late).pointId, "arrival")
const limit = inspect({ type: "y-threshold", value: 1 }, horizontal).shapes[0]
assert.deepEqual([limit.x1, limit.x2, limit.y1, limit.y2], [180, 180, 0, 120])
const highlight = inspect({ type: "category-highlight", category: "North" }, horizontal).shapes[0]
assert.deepEqual([highlight.x, highlight.y, highlight.width, highlight.height], [0, 60, 240, 60])
const range = inspect({ type: "band", y0: -1, y1: 1 }, horizontal).shapes[0]
assert.deepEqual([range.x, range.y, range.width, range.height], [60, 0, 120, 120])
for (const target of [{ pointId: "a" }, { category: "North", value: -2 }]) {
  const note = inspect({ type: "label", label: "Loss", ...target }, horizontal)
  assert.deepEqual([note.x, note.y], [0, 90])
}
const fit = inspect({ type: "trend" }, horizontal).shapes[0]
assert.deepEqual(fit.polyline, [{ x: 240, y: 30 }, { x: 0, y: 90 }])
const threshold = inspect({ type: "x-threshold", x: 1, value: 2 })
assert.equal(threshold.shapes[0].x1, 120)
assert.match(threshold.description, /2/)
assert.equal(inspect({ type: "y-threshold", value: 2 }).shapes[0].y1, 60)
assert.equal(inspect({ type: "x-band", x0: 1, x1: 2 }).shapes[0].width, 60)
assert.equal(inspect({ type: "band", y0: 2, y1: 1 }).shapes[0].height, 20)
assert.equal(
  inspect({ type: "frame-text", position: "top-right", text: 0 }).text,
  "0"
)
assert.equal(
  inspect({ type: "category-highlight", category: "North" }, bar).shapes[0]
    .width,
  120
)
assert.equal(
  inspect({ type: "highlight", field: "value", value: -2 }, bar).shapes[0].cy,
  120
)
assert.equal(
  inspect({ type: "highlight", filter: (r) => r.id !== "a" }).shapes.length,
  2
)
assert.equal(
  inspect({ type: "bracket", ...at, width: 12, bracketType: "square" })
    .shapes[0].d,
  "M60,80 L60,110 L72,110 L72,80"
)
const coordinates = [{ pointId: "a" }, { pointId: "b" }]
const enclosure = inspect({ type: "enclose", coordinates, padding: 0 })
  .shapes[0]
assert.equal(enclosure.cx, 30)
assert.equal(enclosure.cy, 90)
assert.ok(Math.abs(enclosure.r - Math.hypot(30, 10) - 1) < 1e-9)
const rect = inspect({ type: "rect-enclose", coordinates, padding: 0 })
  .shapes[0]
assert.deepEqual([rect.x, rect.y, rect.width, rect.height], [0, 80, 60, 20])
const widget = inspect({ type: "widget", px: 30, py: 20, content: "Read more" })
assert.equal(widget.text, "Read more")
assert.deepEqual([widget.x, widget.y], [30, 20])
const diff = inspect({ type: "difference", from: "a", to: "c" })
assert.equal(diff.text, "Δ +2")
assert.equal(diff.shapes.length, 3)
const trend = "M0,100 L60,80 L120,60"
for (const method of ["linear", "polynomial", "loess"]) {
  const note = inspect({ type: "trend", method })
  const values = note.shapes[0].d.match(/-?[\d.]+(?:e[+-]?\d+)?/gi).map(Number)
  assert.deepEqual(values.map(Math.round), [0, 100, 60, 80, 120, 60], method)
}
assert.equal(inspect({ type: "trend" }).shapes[0].d, trend)
for (const chart of [line, bar]) {
  const fit = inspect({ type: "trend", strokeWidth: 3, strokeDasharray: "4,2", color: "#70409a" }, chart)
  assert.equal(fit.description, "Linear trend")
  const [stroke] = fit.shapes
  assert.deepEqual([stroke.strokeWidth, stroke.strokeDasharray, stroke.stroke], [3, "4,2", "#70409a"])
}
const vertical = scene("line", rows.map(row => ({ ...row, x: 1 })))
assert.deepEqual(resolveAnnotations(vertical, [{ type: "trend" }]), [])
const envelope = inspect({ type: "envelope" }).shapes[0]
assert.equal(envelope.d, "M0,80 L60,60 L120,40 L120,80 L60,100 L0,120 Z")
const anomaly = inspect({ type: "anomaly-band", threshold: 1 })
assert.equal(anomaly.shapes.filter((s) => s.kind === "circle").length, 2)
const forecast = inspect({ type: "forecast", steps: 2 })
assert.deepEqual(
  forecast.shapes.map((s) => s.kind),
  ["path", "path"]
)
assert.deepEqual(
  forecast.shapes[1].d
    .match(/-?[\d.]+/g)
    .map(Number)
    .map(Math.round),
  [120, 60, 180, 40, 240, 20]
)
assert.deepEqual(
  [...sharedTypes].filter((t) => !tested.has(t)),
  [],
  "Every built-in v3 dispatch type needs a checked application"
)
assert.deepEqual(resolveAnnotations(bar, [{ type: "envelope" }]), [])
assert.throws(
  () =>
    resolveAnnotations(line, [
      { ...at, type: "text", id: "same" },
      { ...at, type: "label", id: "same" }
    ]),
  /unique/
)
const cache = new Map()
const sticky = { type: "text", id: "old", anchor: "sticky", ...at }
const first = resolveAnnotations(line, [sticky], cache)[0]
const after = scene("line", [rows[2]])
assert.equal(first.pointId, "b")
assert.deepEqual(resolveAnnotations(after, [sticky], cache)[0], { ...first, pointId: undefined },
  "A sticky annotation keeps its placed geometry after its source point leaves the chart")
assert.deepEqual(resolveAnnotations(after, [{ type: "text", ...at }]), [])
const latest = inspect({ type: "label", anchor: "latest", label: "Latest" })
assert.deepEqual([latest.x, latest.y], [120, 60])
const accepted = inspect({
  type: "label",
  label: "Test",
  anchor: "semantic",
  provenance: { stableId: "b", source: "user" }
})
assert.equal(accepted.x, 60)
assert.match(accepted.description, /Source user/)
assert.equal(
  resolveAnnotations(line, [
    { type: "label", ...at, provenance: { stableId: "draft" } },
    {
      type: "label",
      ...at,
      lifecycle: { status: "accepted", supersedes: "draft" }
    },
    { type: "label", ...at, lifecycle: { status: "retracted" } }
  ]).length,
  1
)
console.log(
  tested.size +
    " annotation types checked against native line/bar scenes, including every shared v3 dispatch type, anchor identity, window changes and derived geometry"
)

const fallback = resolveAnnotations(after, [
  { type: "label", id: "archived", pointId: "evicted", x: 2, y: 2, label: "Recorded position" }
])
assert.deepEqual([fallback[0].x, fallback[0].y], [120, 60])
assert.equal(fallback[0].pointId, undefined)
