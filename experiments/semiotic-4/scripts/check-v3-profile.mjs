import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { createRequire } from "node:module"
import { resolve } from "node:path"

const line = {
  data: [
    { key: "mon", time: 0, sales: 2 }, { key: "tue", time: 1, sales: 4 },
    { key: "wed", time: 2, sales: null },
    { key: "thu", time: 3, sales: 1 }, { key: "fri", time: 4, sales: 5 }
  ],
  xAccessor: "time", yAccessor: "sales", xLabel: "Day", yLabel: "Sales",
  title: "Daily sales", curve: "linear", gapStrategy: "break"
}
const bar = {
  data: [
    { key: "loss", item: "West", delta: -3 }, { key: "flat", item: "East", delta: 0 },
    { key: "gain", item: "North", delta: 4 }
  ],
  categoryAccessor: "item", valueAccessor: "delta", categoryLabel: "Region", valueLabel: "Change",
  title: "Regional change", sort: false
}

// A global x sort would move Friday ahead of the gap. Both traces must rise.
const unordered = { ...line, data: [
  { ...line.data[1], time: 4 }, { ...line.data[0], time: 3 }, line.data[2],
  { ...line.data[4], time: 1 }, { ...line.data[3], time: 0 }
] }
const ranked = { ...bar, orientation: "horizontal", valueExtent: [-10, 10],
  data: [...bar.data, { key: "big-loss", item: "South", delta: -9 }] }
const ranking = [
  ["asc", ["East", "West", "North", "South"]],
  ...["desc", true, "auto"].map(sort => [sort, ["South", "North", "West", "East"]])
]
const fixedLine = { ...line, xExtent: [-1, 5], yExtent: [0, 10] }
const fixedBar = { ...bar, valueExtent: [-5, 10] }
function checkScales(path, columns) {
  assert.deepEqual(path.xDomain, fixedLine.xExtent)
  assert.deepEqual(path.yDomain, fixedLine.yExtent)
  assert.deepEqual(columns.yDomain, fixedBar.valueExtent)
}

if (process.argv[2] === "--reference") {
  // Resolve the real v3 renderer in an isolated installation.
  const load = createRequire(resolve(process.argv[3], "package.json"))
  const version = load("semiotic/package.json").version
  assert.equal(version, process.argv[4] ?? "3.15.0")
  const { renderChartWithEvidence } = load("semiotic/server")
  checkScales(renderChartWithEvidence("LineChart", fixedLine).evidence, renderChartWithEvidence("BarChart", fixedBar).evidence)
  const lines = renderChartWithEvidence("LineChart", line)
  assert.equal(lines.evidence.status, "ok")
  assert.deepEqual(lines.evidence.markCountByType, { line: 2 })
  const segments = [...lines.svg.matchAll(/<path d="(M[^"]+)" fill="none"/g)].map(m => m[1])
  assert.equal(segments.length, 2)
  for (const segment of segments) {
    const [,x1,y1,x2,y2] = /^M([^,]+),([^L]+)L([^,]+),(.+)$/.exec(segment).map(Number)
    assert.ok(x2 > x1 && y2 < y1)
  }
  const reordered = renderChartWithEvidence("LineChart", unordered)
  const ordered = { ...unordered, data: [unordered.data[1], unordered.data[0], unordered.data[2], unordered.data[4], unordered.data[3]] }
  const paths = r => [...r.svg.matchAll(/<path d="(M[^"]+)" fill="none"/g)].map(m => m[1])
  assert.equal(paths(reordered).length, 2)
  assert.deepEqual(paths(reordered), paths(renderChartWithEvidence("LineChart", ordered)))
  for (const [sort, expected] of ranking) {
    const result = renderChartWithEvidence("BarChart", { ...ranked, sort })
    assert.deepEqual(result.evidence.categories, expected)
    const marks = [...result.svg.matchAll(/<rect x="([^"]+)" y="([^"]+)" width="([^"]+)" height="([^"]+)" fill="[^"]+"/g)]
      .slice(-4).map(m => ({ x: Number(m[1]), y: Number(m[2]), width: Number(m[3]) }))
    const baseline = marks[expected.indexOf("East")].x
    assert.equal(marks.length, 4)
    for (const [i, mark] of marks.entries()) {
      const value = ranked.data.find(d => d.item === expected[i]).delta
      if (i) assert.ok(mark.y > marks[i-1].y)
      assert.ok(Math.abs(mark.x + (value < 0 ? mark.width : 0) - baseline) < 1e-8)
      assert.equal(mark.width === 0, value === 0)
    }
  }
  const bars = renderChartWithEvidence("BarChart", bar)
  assert.equal(bars.evidence.status, "ok")
  assert.deepEqual(bars.evidence.categories, ["West", "East", "North"])
  assert.deepEqual(bars.evidence.markCountByType, { rect: 3 })
  const rects = [...bars.svg.matchAll(/<rect x="([^"]+)" y="([^"]+)" width="([^"]+)" height="([^"]+)" fill="[^"]+"/g)]
    .slice(-3).map(m => ({ x: Number(m[1]), y: Number(m[2]), height: Number(m[4]) }))
  assert.equal(rects.length, 3)
  const [loss,flat,gain] = rects
  assert.ok(loss.x < flat.x && flat.x < gain.x)
  assert.ok(loss.height > 0 && gain.height > 0 && flat.height === 0)
  assert.equal(loss.y, flat.y)
  assert.ok(Math.abs(gain.y + gain.height - flat.y) < 1e-8)
  console.log("Semiotic " + version + " reference passed segment ordering, gaps and ranked signed bars in both orientations")
} else {
  // The consumer harness copies this script into the externally installed React app.
  const { createElement } = await import("react")
  const { renderToString } = await import("react-dom/server")
  const { BarChart, LineChart, fromV3Chart, V3ProfileError } = await import("@semiotic-experiment/scatter-react/v3")
  const profile = await import("@semiotic-experiment/scatter-react/v3-profile")
  assert.equal(profile.fromV3Chart, fromV3Chart)
  const options = { plot: { width: 360, height: 180 }, idField: "key" }
  function render(component, props, Component) {
    const request = fromV3Chart(component, props, options)
    const fallback = JSON.parse(execFileSync(process.env.SEMIOTIC4_STATIC_BIN, ["frame"], { input: JSON.stringify(request) }))
    const markup = renderToString(createElement(Component, { ...props, portable: { ...options, fallback } }))
    assert.match(markup, /<img\b[^>]*src="data:image\/svg\+xml/)
    assert.match(markup, /<table\b/)
    assert.ok(markup.includes(props.title))
    if (request.sort) {
      assert.ok(markup.includes(fallback.scene.sortDescription))
      assert.ok(fallback.svg.includes(fallback.scene.sortDescription))
    }
    for (const row of props.data) assert.ok(markup.includes(">" + row.key + "<"))
    return fallback.scene
  }
  const fixed = render("LineChart", fixedLine, LineChart)
  checkScales(fixed, render("BarChart", fixedBar, BarChart))
  assert.deepEqual(fixed.segments[0][0], { id: "mon", x: 60, y: 144 })
  const lineScene = render("LineChart", line, LineChart)
  assert.deepEqual(lineScene.segments.map(segment => segment.map(point => point.id)), [["mon", "tue"], ["thu", "fri"]])
  assert.deepEqual(lineScene.omissions, [{ id: "wed", fields: ["y"] }])
  assert.deepEqual([lineScene.labels.xLabel, lineScene.labels.yLabel], ["Day", "Sales"])
  const sorted = render("LineChart", unordered, LineChart)
  assert.deepEqual(sorted.segments.map(segment => segment.map(point => point.id)), [["mon", "tue"], ["thu", "fri"]])
  assert.deepEqual(unordered.data.map(d => d.key), ["tue", "mon", "wed", "fri", "thu"])
  for (const [sort, expected] of ranking) {
    const scene = render("BarChart", { ...ranked, sort }, BarChart)
    assert.deepEqual(scene.categories, expected)
    assert.match(scene.sortDescription, /absolute value/)
    assert.deepEqual(scene.xDomain, ranked.valueExtent)
    assert.equal(scene.yDomain, null)
    assert.deepEqual([scene.labels.xLabel, scene.labels.yLabel], ["Change", "Region"])
    for (const [i, mark] of scene.bars.entries()) {
      if (i) assert.ok(mark.y > scene.bars[i-1].y)
      assert.equal(mark.x + (mark.value < 0 ? mark.width : 0), scene.baseline)
      assert.equal(mark.width === 0, mark.value === 0)
    }
  }
  assert.deepEqual(ranked.data.map(d => d.key), ["loss", "flat", "gain", "big-loss"])
  const barScene = render("BarChart", bar, BarChart)
  assert.deepEqual(barScene.categories, ["West", "East", "North"])
  assert.deepEqual([barScene.labels.xLabel, barScene.labels.yLabel], ["Region", "Change"])
  const [negative, zero, positive] = barScene.bars
  assert.ok(negative.height > 0 && positive.height > 0)
  assert.equal(zero.height, 0)
  assert.equal(negative.y, barScene.baseline)
  assert.equal(zero.y, barScene.baseline)
  assert.equal(positive.y + positive.height, barScene.baseline)
  const invalid = [
    ["LineChart", { ...line, xExtent: [1, 5] }, "xExtent"],
    ["LineChart", { ...line, yExtent: [0, 4] }, "yExtent"],
    ["LineChart", { ...line, xExtent: [0, Infinity] }, "xExtent[1]"],
    ["LineChart", { ...line, yExtent: [0] }, "yExtent"],
    ["LineChart", { ...fixedLine, data: [] }, "xExtent"],
    ["BarChart", { ...bar, data: [bar.data[2]], valueExtent: [1, 7] }, "valueExtent"],
    ["BarChart", { ...bar, valueExtent: [-2, 6] }, "valueExtent"],
    ["Scatterplot", line, "component"], ["LineChart", { ...line, width: 600 }, "width"],
    ["LineChart", { ...line, onClick: () => {} }, "onClick"], ["LineChart", { ...line, curve: "basis" }, "curve"],
    ["LineChart", { ...line, gapStrategy: "zero" }, "gapStrategy"], ["LineChart", { ...line, xAccessor: d => d.time }, "xAccessor"],
    ["LineChart", { ...line, data: [line.data[0], { ...line.data[1], time: "Monday" }] }, "data[1].time"],
    ["LineChart", { ...line, data: [line.data[0], line.data[0]] }, "data[1].key"],
    ["LineChart", { ...line, title: " " }, "title"],
    ["LineChart", { ...line, data: [Object.create(line.data[0])] }, "data[0].key"],
    ["BarChart", { ...bar, sort: "descending" }, "sort"],
    ["BarChart", { ...bar, sort: () => 0 }, "sort"],
    ["BarChart", { ...bar, orientation: "radial" }, "orientation"], ["BarChart", { ...bar, data: undefined }, "data"],
    ["BarChart", { ...bar, data: [{ ...bar.data[0], delta: null }] }, "data[0].delta"],
    ["BarChart", { ...bar, data: [bar.data[0], { ...bar.data[0], key: "other" }] }, "data[1].item"]
  ]
  for (const [component, props, field] of invalid) {
    assert.throws(() => fromV3Chart(component, props, options),
      err => err instanceof V3ProfileError && err.field === field)
  }
  console.log("Packed v3 React profile passed native geometry, SSR and unsupported-prop diagnostics")
}
