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
// First incoming handle at the second observation, rounded as the released
// server writes it. Compare both renderers at the same scale and plot size.
const curveSample = {
  data: [1,2,0,3].map((y,x) => ({ key: String(x), x, y })), xExtent: [0,3], yExtent: [0,3]
}
const handles = { monotoneX: [108.889,96.667], monotoneY: [163.333,128.889],
  basis: [108.889,128.889], cardinal: [108.889,80.556], catmullRom: [112.275,88.036] }
const bar = {
  data: [
    { key: "loss", item: "West", delta: -3 }, { key: "flat", item: "East", delta: 0 },
    { key: "gain", item: "North", delta: 4 }
  ],
  categoryAccessor: "item", valueAccessor: "delta", categoryLabel: "Region", valueLabel: "Change",
  title: "Regional change", sort: false
}

const sales = {
  title: "Regional sales", lineBy: "region", curve: "linear", gapStrategy: "break",
  data: [
    { key: "na", region: "North", x: 1, y: 7 }, { key: "sb", region: "South", x: 4, y: 6 },
    { key: "nb", region: "North", x: 2, y: null }, { key: "sa", region: "South", x: 3, y: -2 },
    { key: "nc", region: "North", x: 3, y: 5 }, { key: "nd", region: "North", x: 4, y: 2 }
  ]
}
// A color change alone keeps one connected path in both released renderers.
const colorOnly = { title: sales.title, colorBy: "region", curve: "linear", data: [
  sales.data[0], sales.data[3], sales.data[5]
] }
const scatter = { title: sales.title, data: sales.data.filter(d => d.y !== null), colorBy: "region" }
const sized = { sizeBy: "units", sizeRange: [2, 14], data: [0, 25, 100].map((units, i) => ({ x: i, y: i, key: "t" + i, units })) }
const constant = { ...sized, data: sized.data.map(row => ({ ...row, units: 25 })) }
const defaultSize = { sizeBy: "units", data: sized.data }
const sizeCases = [[sized, [2, 5, 14]], [constant, [8, 8, 8]], [defaultSize, [3, 6, 15]]]
const totals = { title: "Regional changes", orientation: "horizontal", data: [
  { key: "an", category: "A", region: "North", value: -3 }, { key: "as", category: "A", region: "South", value: 2 },
  { key: "bn", category: "B", region: "North", value: 3 }, { key: "bs", category: "B", region: "South", value: 4 }
] }
const matrices = [
  ["GroupedBarChart", { ...totals, groupBy: "region" }],
  ["StackedBarChart", { ...totals, stackBy: "region" }]
]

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

// The same fixture list runs in each released server and the clean packed adapter.
function checkLayout(read) {
  const compact = { width: 320, height: 210, showLegend: true,
    data: ["Nord-Ouest", "Sud"].flatMap((s, i) => [0, 1].map(x =>
      ({ id: s + x, s, x, y: 15 + x + i, category: String(x), value: x + i + 1 }))) }
  const crowded = n => ({ width: 600, data: Array.from({ length: n }, (_, i) =>
    ({ id: "row-" + i, s: "region-" + i, x: i, y: i + 1, category: "All", value: i + 1 })) })
  for (const [props, width, height] of [[{}, 137, 100], [{ margin: "auto" }, 137, 100], [{ margin: 18 }, 189, 174],
    [{ showLegend: false }, 210, 100], [{ margin: { left: 25 } }, 182, 100],
    [{ width: 180 }, 8, 100], [{ width: 180, margin: { right: 105 } }, 5, 100],
    [{ width: 180, showLegend: false }, 70, 100],
    [{ width: 90, height: 90 }, 1, 1], [{ width: 110.5, height: 110.5, showLegend: false }, 1, 1],
    [{ width: 120, margin: { left: undefined, right: 105 } }, 1, 100],
    [crowded(6), 351, 100], [crowded(12), 337, 100], [{ ...crowded(18), width: 840 }, 506, 100]]) {
    for (const [component, split] of [["LineChart", { lineBy: "s", colorBy: "s" }],
      ["Scatterplot", { colorBy: "s" }], ["GroupedBarChart", { groupBy: "s" }], ["StackedBarChart", { stackBy: "s" }]]) {
      const plot = read(component, { ...compact, ...props, ...split })
      assert.deepEqual([plot.width, plot.height], [width, height], component)
    }
  }
  const labeled = { ...compact, showLegend: undefined, lineBy: "s", colorBy: "s", directLabel: true }
  const missing = compact.data.map(row => row.s === "Sud" ? row : { ...row, y: null })
  for (const [props, width] of [[{}, 168.5], [{ directLabel: { fontSize: 14 } }, 149],
    [{ directLabel: { position: "start", fontSize: 14 } }, 179],
    [{ showLegend: true, directLabel: { position: "start", fontSize: 14 } }, 106],
    [{ margin: { right: 12 } }, 238], [{ margin: 18 }, 284], [{ margin: { left: 25 } }, 213.5],
    [{ data: missing }, 210], [{ data: missing, gapStrategy: "zero" }, 168.5]]) {
    assert.equal(read("LineChart", { ...labeled, ...props }).width, width, JSON.stringify(props))
  }
  const tiny = read("BarChart", { ...bar, width: 90, height: 90 })
  assert.deepEqual([tiny.width, tiny.height], [1, 1])
  for (const [props, height] of [[{ title: undefined, categoryLabel: undefined }, 196], [{}, 144],
    [{ orientation: "horizontal", categoryLabel: undefined }, 144],
    [{ orientation: "horizontal", valueLabel: undefined }, 172]]) {
    const plot = read("BarChart", { ...bar, width: 325, height: 220, margin: 12, ...props })
    assert.deepEqual([plot.width, plot.height], [301, height])
  }
}

// Three options that 3.15.3 added or widened. A chart that leaves them out must draw the same
// SVG in both releases, and 3.15.2 must ignore the ones it does not know.
function checkLaterOptions(version, draw) {
  const later = version === "3.15.3"
  const tree = { data: { id: "world", children: [
    { id: "EU", children: [{ id: "FR", value: 4 }, { id: "DE", value: 6 }] },
    { id: "AS", children: [{ id: "JP", value: 5 }, { id: "KR", value: 3 }] }
  ] } }
  const links = { nodes: ["a", "b", "c"].map(id => ({ id })), edges: [
    ["a", "b", 4], ["b", "a", 2], ["a", "c", 1], ["a", "b", 3]
  ].map(([source, target, value]) => ({ source, target, value })) }
  const travelDuration = [{ upTo: 40, duration: 150 }, { duration: 400 }]
  for (const [component, props, changed] of [
    ["Treemap", { ...tree, paddingTop: 0 }, false],
    // A number has always moved the children down. Only 3.15.3 calls a function.
    ["Treemap", { ...tree, paddingTop: 20 }, true],
    ["Treemap", { ...tree, paddingTop: (_, depth) => depth ? 18 : 0 }, later],
    ["OrbitDiagram", { ...tree, edgePortGap: 0 }, false],
    ["OrbitDiagram", { ...tree, edgePortGap: 20 }, later],
    ["ForceDirectedGraph", { ...links, edgePortGap: 0 }, false],
    ["ForceDirectedGraph", { ...links, edgePortGap: 20 }, later],
    // A duration never reaches a settled server frame.
    ["LineChart", { data: curveSample.data, animate: { duration: 300, travelDuration } }, false],
    ["BarChart", { ...bar, animate: { travelDuration } }, false]
  ]) {
    const { animate, edgePortGap, paddingTop, ...plain } = props
    assert.equal(draw(component, props) !== draw(component, plain), changed,
      [version, component, JSON.stringify({ animate, edgePortGap, paddingTop: String(paddingTop) })].join(" "))
  }
}

if (process.argv[2] === "--reference") {
  // Resolve the real v3 renderer in an isolated installation.
  const load = createRequire(resolve(process.argv[3], "package.json"))
  const version = load("semiotic/package.json").version
  assert.equal(version, process.argv[4] ?? "3.15.0")
  const { renderChartWithEvidence } = load("semiotic/server")
  if (["3.15.2", "3.15.3"].includes(version)) {
    checkLayout((component, props) => {
      const { evidence, svg } = renderChartWithEvidence(component, props)
      if (component === "LineChart" && props.width === 320 && props.showLegend) {
        assert.equal(evidence.margin.right, 113)
        assert.equal(evidence.markCountByType.line, 2)
        assert.match(svg, /Nord-Ouest/)
      }
      return evidence.plot
    })
    for (const field of ["nodeIdAccessor", "nodeIDAccessor"]) {
      const { svg, evidence } = renderChartWithEvidence("Treemap", { width: 320, height: 210, [field]: "code",
        data: { code: "world", children: [{ code: "alpha", value: 2 }, { code: "beta", value: 1 }] } })
      assert.equal(evidence.nodeCount, 3)
      for (const label of ["alpha", "beta"]) assert.ok(svg.includes(label), field + " retains " + label)
    }
    checkLaterOptions(version, (component, props) => renderChartWithEvidence(component, { width: 400, height: 300, ...props }).svg)
  }
  const { report } = await import("../examples/regional-upgrade/report.mjs")
  for (const corrected of [false, true]) {
    const { bars, line, scatter } = report(corrected)
    const posted = renderChartWithEvidence("Scatterplot", scatter)
    assert.deepEqual(posted.evidence.markCountByType, { point: 11 })
    assert.equal(scatter.data.find(row => row.id === "Refund").amount, corrected ? -7 : -5)
    const trend = renderChartWithEvidence("LineChart", line)
    assert.deepEqual(trend.evidence.markCountByType, { line: 1 })
    assert.deepEqual(line.data.map(row => row.amount), corrected ? [41, 63, 53, 145] : [41, 58, 60, 145])
    assert.match(trend.svg, /2026-03-02/)
    assert.match(trend.svg, /USD 100\.00/)
    const result = renderChartWithEvidence("BarChart", bars)
    assert.match(result.svg, /USD 150\.00/)
    const sorted = bars.data.map(({ id, amount }) => ({ id, value: amount })).sort((a, b) => b.value - a.value)
    assert.deepEqual(sorted.map(r => [r.id, r.value]), corrected ? [["North", 155], ["South", 147]] : [["South", 154], ["North", 150]])
    assert.deepEqual(result.evidence.categories, sorted.map(r => r.id))
    const [first, second] = [...result.svg.matchAll(/<rect x="[^"]+" y="[^"]+" width="([^"]+)"/g)].slice(-2)
    assert.ok(Math.abs(first[1] / second[1] - sorted[0].value / sorted[1].value) < 1e-8)
  }
  // Record the released server's ID-only omission alongside its coordinate control.
  const labels = renderChartWithEvidence("LineChart", { ...line, pointIdAccessor: "key", annotations: [
    { type: "label", pointId: "tue", label: "By identifier" },
    { type: "label", x: 1, y: 4, label: "By coordinate", dx: 12, dy: 14 }
  ] })
  assert.match(labels.svg, />By coordinate<\//)
  if (["3.15.2", "3.15.3"].includes(version)) assert.doesNotMatch(labels.svg, /By identifier/)
  checkScales(renderChartWithEvidence("LineChart", fixedLine).evidence, renderChartWithEvidence("BarChart", fixedBar).evidence)
  assert.deepEqual(renderChartWithEvidence("LineChart", colorOnly).evidence.markCountByType, { line: 1 })
  assert.deepEqual(renderChartWithEvidence("LineChart", { ...colorOnly, lineBy: "region" }).evidence.markCountByType, { line: 2 })
  assert.deepEqual(renderChartWithEvidence("LineChart", sales).evidence.markCountByType, { line: 3 })
  assert.deepEqual(renderChartWithEvidence("Scatterplot", scatter).evidence.markCountByType, { point: 5 })
  for (const [props, expected] of sizeCases) {
    const { svg } = renderChartWithEvidence("Scatterplot", props)
    assert.deepEqual([...svg.matchAll(/<circle [^>]* r="([^"]+)"/g)].map(match => Number(match[1])), expected)
  }
  for (const [component, props] of matrices) {
    const result = renderChartWithEvidence(component, props)
    assert.deepEqual(result.evidence.categories, ["A", "B"])
    assert.deepEqual(result.evidence.markCountByType, { rect: 4 })
  }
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
  for (const curve of ["step", "stepBefore", "stepAfter"]) {
    const runs = paths(renderChartWithEvidence("LineChart", { ...line, curve }))
    assert.equal(runs.length, 2)
    for (const run of runs) {
      const points = run.slice(1).split("L").map(pair => pair.split(",").map(Number))
      const [[x, y]] = points, [endX, endY] = points.at(-1)
      const middle = (x + endX) / 2
      const bends = curve === "step" ? [[middle, y], [middle, endY]]
        : curve === "stepBefore" ? [[x, endY]] : [[endX, y]]
      assert.deepEqual(points.slice(1, -1), bends)
    }
  }
  for (const [curve, expected] of Object.entries(handles)) {
    const [d] = paths(renderChartWithEvidence("LineChart", { ...curveSample, curve }))
    assert.deepEqual(d.split("C")[1].split(",").slice(2,4).map(Number), expected)
  }
  for (const gapStrategy of ["interpolate", "zero"]) {
    const data = gapStrategy === "zero" ? line.data.map(row => ({ ...row, sales: row.sales ?? 0 }))
      : line.data.filter(row => row.sales !== null)
    assert.deepEqual(paths(renderChartWithEvidence("LineChart", { ...line, gapStrategy })),
      paths(renderChartWithEvidence("LineChart", { ...line, data })))
  }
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
  const dashboard = process.argv[2] === "--dashboard"
  const { StaticChart } = await import(dashboard ? "@semiotic/react/static" : "@semiotic-experiment/scatter-react/static")
  const profile = await import("@semiotic/migrate/v3")
  const { fromV3Chart, V3ProfileError } = profile
  const options = { plot: { width: 360, height: 180 }, idField: "key" }
  assert.throws(() => import.meta.resolve(dashboard ? "@semiotic/react/v3" : "@semiotic-experiment/scatter-react/v3"),
    { code: "ERR_PACKAGE_PATH_NOT_EXPORTED" })
  const measured = fromV3Chart("LineChart", { ...line, pointIdAccessor: "key" })
  assert.equal(measured.rows[0].id, "mon")
  assert.deepEqual(measured.plot, { width: 490, height: 290 })
  assert.equal(measured.legend, false)
  checkLayout((component, props) => {
    const result = fromV3Chart(component, props, component === "BarChart" ? { idField: "key" } : undefined)
    assert.equal(result.legend, props.showLegend ?? false)
    return result.plot
  })
  assert.doesNotThrow(() => renderToString(createElement(StaticChart, { request: measured })))
  assert.doesNotThrow(() => renderToString(createElement(StaticChart, {
    request: fromV3Chart("BarChart", { data: [{ id: "a", category: "A", value: 4 }] }) })))
  assert.doesNotThrow(() => renderToString(createElement(StaticChart, {
    request: { ...measured, fitWidth: true }, tooltip: reading => reading.text })))
  assert.throws(() => fromV3Chart("LineChart", { ...line, margin: { left: -1 } }), /margin.left/)
  assert.deepEqual(fromV3Chart("LineChart", { ...line, height: 90, pointIdAccessor: "key" }).plot, { width: 490, height: 1 })
  assert.throws(() => fromV3Chart("LineChart", { ...line, height: 0 }), /height/)
  for (const [component, props] of [["LineChart", line], ["BarChart", bar]]) {
    assert.throws(() => fromV3Chart(component, { ...props, animate: { travelDuration: [{ duration: 400 }] } }, options),
      error => error.field === "animate" && error.message.includes("transition.travel"))
  }
  assert.throws(() => fromV3Chart("LineChart", { ...line, width: -1 }), /width/)
  for (const margin of ["auto", 18]) {
    assert.throws(() => fromV3Chart("LineChart", { ...line, margin }, options),
      error => error.field === "margin" && error.message.includes("evidence.plot"))
  }
  function render(component, props, skipped = []) {
    const request = fromV3Chart(component, props, options)
    const fallback = JSON.parse(execFileSync(process.env.SEMIOTIC4_STATIC_BIN, ["frame"], { input: JSON.stringify(request) }))
    const markup = renderToString(createElement(StaticChart, { request, fallback }))
    assert.match(markup, /<img\b[^>]*src="data:image\/svg\+xml/)
    assert.match(markup, /<table\b/)
    assert.ok(markup.includes(props.title))
    if (request.sort) {
      assert.ok(markup.includes(fallback.scene.sortDescription))
      assert.ok(fallback.svg.includes(fallback.scene.sortDescription))
    }
    for (const row of props.data) assert.equal(markup.includes(">" + row.key + "<"), !skipped.includes(row.key), row.key)
    return fallback.scene
  }
  const note = { type: "label", pointId: "tue", label: "By identifier", dx: 12, dy: 14 }
  const labeled = render("LineChart", { ...line, pointIdAccessor: "key", annotations: [
    note, { ...note, pointId: "mon", x: 1, y: 4, label: "By coordinate" }, { ...note, pointId: "unknown" }
  ] })
  assert.deepEqual(labeled.annotations.map(({ label, pointId, x, y }) => [label, pointId, x, y]),
    [["By identifier", "tue", 90, 45], ["By coordinate", undefined, 90, 45]])
  for (const [props, field, fix] of [
    [{ annotations: [{ ...note, type: "callout" }] }, "annotations[0].type", /use label/],
    [{ annotations: [{ ...note, color: "red" }] }, "annotations[0].color", /remove this field/],
    [{ annotations: [note, { ...note, id: "annotation-0" }] }, "annotations[1].id", /unique/],
    [{ pointIdAccessor: "other" }, "pointIdAccessor", /options.idField/],
  ]) assert.throws(() => fromV3Chart("LineChart", { ...line, ...props }, options),
    e => e instanceof V3ProfileError && e.field === field && fix.test(e.message))
  const fixed = render("LineChart", fixedLine)
  checkScales(fixed, render("BarChart", fixedBar))
  assert.deepEqual(fixed.segments[0][0], { id: "mon", x: 60, y: 144 })
  const selective = { ...sales, data: sales.data.filter(row => row.region === "North" || row.y === 6)
    .map(row => row.region === "South" ? { ...row, y: null } : row), yExtent: [1, 7] }
  const unfilled = fromV3Chart("LineChart", { ...selective, fillArea: ["South"] }, options)
  assert.deepEqual(unfilled.axes.y.extent, [1, 7])
  assert.throws(() => fromV3Chart("LineChart", { ...selective, fillArea: ["North"] }, options), /yExtent.*zero/)
  const lineScene = render("LineChart", line)
  assert.deepEqual(lineScene.segments.map(segment => segment.map(point => point.id)), [["mon", "tue"], ["thu", "fri"]])
  assert.deepEqual(lineScene.omissions, [{ id: "wed", fields: ["y"] }])
  assert.deepEqual([lineScene.labels.xLabel, lineScene.labels.yLabel], ["Day", "Sales"])
  for (const curve of ["step", "stepBefore", "stepAfter"]) {
    const stepped = render("LineChart", { ...line, curve })
    assert.equal(stepped.curve, curve)
    assert.deepEqual(stepped.segments, lineScene.segments)
  }
  for (const curve of ["basis", "monotoneX", "monotoneY", "cardinal", "catmullRom"]) {
    const request = fromV3Chart("LineChart", { ...curveSample, curve }, { ...options, plot: { width: 490, height: 290 } })
    const sample = JSON.parse(execFileSync(process.env.SEMIOTIC4_STATIC_BIN, ["scene"], { input: JSON.stringify(request) }))
    assert.deepEqual(sample.segments[0][1].spline.slice(0,2).map(v => +v.toFixed(3)), handles[curve])
    const styled = render("LineChart", { ...sales, curve, directLabel: { position: "start", fontSize: 13 },
      fillArea: ["North"], areaOpacity: 0.2, gapStrategy: "interpolate" }, ["nb"])
    assert.deepEqual(styled.areaSegments, [0])
    assert.equal(styled.segments[0][1].spline.length, 6)
    assert.deepEqual(styled.directLabels.map(l => l.pointId), ["na", "sa"])
    assert.ok(styled.directLabels.every(l => l.textX < 0 && l.fontSize === 13))
  }
  const joined = render("LineChart", { ...sales, curve: "stepAfter", gapStrategy: "interpolate" }, ["nb"])
  assert.deepEqual(joined.series, ["North", "South"])
  assert.deepEqual(joined.segments.map(run => run.map(p => p.id)), [["na", "nc", "nd"], ["sa", "sb"]])
  const zeroLine = render("LineChart", { ...line, curve: "stepBefore", gapStrategy: "zero" })
  assert.deepEqual(zeroLine.rows.map(row => row.y), [2, 4, 0, 1, 5])
  assert.deepEqual(zeroLine.segments[0].map(p => p.id), ["mon", "tue", "wed", "thu", "fri"])
  assert.equal(line.data[2].sales, null)
  const sorted = render("LineChart", unordered)
  assert.deepEqual(sorted.segments.map(segment => segment.map(point => point.id)), [["mon", "tue"], ["thu", "fri"]])
  assert.deepEqual(unordered.data.map(d => d.key), ["tue", "mon", "wed", "fri", "thu"])
  // Tuesday arrives after Wednesday's gap. The released chart leaves it there, so the request carries
  // that order in place of the v4 sort, which would move Tuesday before the gap.
  const late = { ...line, data: [0, 2, 4, 3, 1].map(i => line.data[i]) }
  const withinRuns = { ...line, data: [1, 0, 2, 4, 3].map(i => line.data[i]) }
  assert.equal(fromV3Chart("LineChart", withinRuns, options).sort, "x")
  assert.equal("sort" in fromV3Chart("LineChart", unordered, options), false)
  assert.equal("sort" in fromV3Chart("LineChart", late, options), false)
  assert.deepEqual(render("LineChart", late).segments.map(segment => segment.map(point => point.id)), [["mon"], ["tue", "thu", "fri"]])
  for (const [sort, expected] of ranking) {
    const scene = render("BarChart", { ...ranked, sort })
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
  const barScene = render("BarChart", bar)
  assert.deepEqual(barScene.categories, ["West", "East", "North"])
  assert.deepEqual([barScene.labels.xLabel, barScene.labels.yLabel], ["Region", "Change"])
  const [negative, zero, positive] = barScene.bars
  assert.ok(negative.height > 0 && positive.height > 0)
  assert.equal(zero.height, 0)
  assert.equal(negative.y, barScene.baseline)
  assert.equal(zero.y, barScene.baseline)
  assert.equal(positive.y + positive.height, barScene.baseline)
  const split = render("LineChart", { ...colorOnly, lineBy: "region" })
  assert.deepEqual(split.segments.map(run => run.map(row => row.id)), [["na", "nd"], ["sa"]])
  const regional = render("LineChart", sales)
  assert.deepEqual(regional.series, ["North", "South"])
  assert.deepEqual(regional.segments.map(run => run.map(row => row.id)), [["na"], ["nc", "nd"], ["sa", "sb"]])
  const fixedSeries = { ...options, series: regional.series }
  const dates = fromV3Chart("LineChart", { ...sales, data: [{ ...sales.data[1], x: new Date(4000) }] }, fixedSeries)
  assert.deepEqual(dates.rows, [{ id: "sb", series: "South", x: 4000, y: 6 }])
  assert.deepEqual(dates.series, regional.series)
  const evidence = (request, binary = process.env.SEMIOTIC4_STATIC_BIN) =>
    JSON.parse(execFileSync(binary, ["evidence"], { input: JSON.stringify(request) }))
  // Compare the actual ink in the three owners, including the filtered view.
  const fills = result => [...result.svg.matchAll(/<(?:g|circle) [^>]*data-source-id=[^>]*>/g)]
    .map(([tag]) => tag.match(/fill="([^"]+)"/)?.[1])
  const [north, , , south] = fills(evidence(fromV3Chart("LineChart", sales, fixedSeries)))
  assert.ok(north && south && north !== south)
  assert.deepEqual(fills(evidence(dates)), [south])
  const mapped = fromV3Chart("Scatterplot", { ...sized, symbolBy: "key", symbolMap: { t1: "star" } }, options)
  assert.deepEqual(mapped.commands[0].rows.map(row => row.symbol), ["circle", "star", "triangle"])
  const dots = fromV3Chart("Scatterplot", scatter, fixedSeries)
  assert.equal(dots.points.colors.South, "var(--semiotic-category-2)")
  const points = evidence(dots, process.env.SEMIOTIC4_SCATTER_BIN)
  assert.deepEqual(fills(points), [north, south, south, north, north])
  assert.deepEqual(points.evidence.markCountByType, { point: 5 })
  assert.deepEqual(points.semanticScene.table.rows.map(row => row.id), scatter.data.map(row => row.key))
  assert.equal(points.semanticScene.table.rows[0].shape.radius, 5)
  const { prepareV3Bars } = profile
  const scatterEvidence = request => evidence(request, process.env.SEMIOTIC4_SCATTER_BIN)
  for (const [props, expected] of sizeCases) {
    const rendered = scatterEvidence(fromV3Chart("Scatterplot", props, options))
    assert.deepEqual(rendered.semanticScene.table.rows.map(row => row.shape.radius), expected)
  }
  assert.throws(() => fromV3Chart("Scatterplot", sized, { ...options, sizeDomain: [1, 99] }), /options.sizeDomain/)
  assert.throws(() => fromV3Chart("Scatterplot", sized, { ...options, sizeScale: "log" }), /options.sizeScale/)
  const transactions = [
    { key: "sale", region: "North", x: 1, y: 4, amount: 25 },
    { key: "free", region: "North", x: 1, y: 4, amount: 0 },
    { key: "refund", region: "North", x: 2, y: 2, amount: -5 },
    { key: "missing", region: "North", x: 1, y: 4, amount: null },
    { key: "south", region: "South", x: 3, y: 1, amount: 100 },
    { key: "outside", region: "South", x: 4, y: 1, amount: 10 }
  ]
  const includeIds = transactions.slice(0, -1).map(t => t.key)
  const report = (data, revision, aggregate = "sum", ids = includeIds, publishContributors) => prepareV3Bars("BarChart",
    { categoryAccessor: "region", valueAccessor: "amount", data },
    { ...options, aggregate, trace: { revision, unit: "USD", includeIds: ids, ...(publishContributors !== undefined && { publishContributors }) } })
  const initial = report(transactions, 1)
  assert.ok(initial.request.rows.every(row => !("barTrace" in row)))
  assert.doesNotMatch(evidence(initial.request).svg, /data-bar-trace|refund/)
  const inherited = Object.assign(Object.create({ publishContributors: true }), { revision: 1, unit: "USD", includeIds })
  const privateReport = prepareV3Bars("BarChart", { categoryAccessor: "region", valueAccessor: "amount", data: transactions },
    { ...options, aggregate: "sum", trace: inherited })
  assert.deepEqual(privateReport.request, initial.request)
  assert.throws(() => report(transactions, 1, "sum", includeIds, "yes"), /trace.publishContributors/)
  for (const aggregate of ["sum", "mean", "count"]) {
    const { request, trace } = report(transactions, 7, aggregate, includeIds, true)
    const { svg, semanticScene } = evidence(request)
    assert.doesNotMatch(svg, /outside/)
    if (aggregate !== "count") assert.doesNotMatch(svg, /"missing"|&quot;missing&quot;/)
    for (const row of semanticScene.table.rows) {
      const inputs = trace.inputs.filter(r => r.markId === row.id).map(({ sourceId, value }) => ({ sourceId, value }))
      assert.deepEqual(row.details.barTrace, { revision: 7, unit: "USD", aggregate, inputs })
      const sum = inputs.reduce((total, input) => total + input.value, 0)
      assert.equal(row.cells[1], aggregate === "mean" ? sum / inputs.length : sum)
    }
  }
  const before = JSON.stringify(initial.trace)
  const corrected = transactions.map(t => t.key === "refund" ? { ...t, region: "South", amount: -7 } : t)
  const next = report(corrected, 2)
  for (const [data, result, revision, region, totals] of [
    [transactions, initial, 1, "North", [20, 100]], [corrected, next, 2, "South", [25, 93]]
  ]) {
    const trace = JSON.parse(JSON.stringify(result.trace))
    assert.deepEqual([trace.unit, trace.revision, trace.aggregate], ["USD", revision, "sum"])
    assert.deepEqual(trace.groups, result.sources)
    assert.deepEqual(trace.groups.map(g => g.value), totals)
    const barRows = evidence(result.request).semanticScene.table.rows
    assert.deepEqual(barRows.map(r => [r.id, r.cells[1]]), trace.groups.map(g => [g.markId, g.value]))
    const byId = new Map(trace.inputs.map(row => [row.sourceId, row]))
    assert.equal(byId.get("missing").omission, "missingValue")
    assert.equal(byId.get("outside").omission, "filtered")
    assert.equal(byId.get("free").value, 0)
    assert.equal(byId.get("refund").markId, region)
    assert.deepEqual(trace.groups.flatMap(g => g.sourceIds).sort(), ["free", "refund", "sale", "south"])
    for (const group of trace.groups) {
      const members = group.sourceIds.map(id => byId.get(id))
      assert.ok(members.every(row => row.markId === group.markId))
      assert.equal(members.reduce((sum, row) => sum + row.value, 0), group.value)
    }
    const rows = data.filter(row => byId.get(row.key).omission !== "filtered")
      .map(row => ({ ...row, magnitude: row.amount == null ? null : Math.abs(row.amount) }))
    const details = scatterEvidence(fromV3Chart("Scatterplot", {
      data: rows, sizeBy: "magnitude", sizeRange: [2, 14], colorBy: "region"
    }, { ...fixedSeries, sizeDomain: [0, 100], sizeScale: "area", sizeLabel: "Magnitude (USD)" })).semanticScene.table.rows
    assert.deepEqual(details.filter(row => row.shape).map(row => row.id).sort(), trace.groups.flatMap(g => g.sourceIds).sort())
    assert.equal(details[0].shape.radius, Math.sqrt(52))
    assert.equal(details[1].shape.radius, 2)
    assert.equal(details[0].details.coincident, 1)
    assert.equal(details[2].details.category, region)
    assert.equal(details[2].details.size, revision === 1 ? 5 : 7)
    assert.deepEqual(details[3].missing, ["size"])
    assert.equal(details[3].shape, null)
  }
  assert.equal(JSON.stringify(initial.trace), before)
  assert.equal(report(transactions, 1, "mean").trace.groups[0].meanDivisor, 3)
  assert.equal(report(transactions, 1, "count").trace.groups[0].value, 4)
  assert.deepEqual(report(transactions, 1, "sum", []).trace.groups, [])
  for (const ids of [["absent"], ["free", "free"]]) assert.throws(() => report(transactions, 1, "sum", ids), /includeIds/)
  assert.throws(() => report(transactions, -1), /trace.revision/)
  assert.throws(() => report([...transactions, transactions[5]], 1), /unique string ID/)
  for (const [component, props] of matrices) {
    const { request, sources } = prepareV3Bars(component, props, fixedSeries)
    assert.deepEqual(request, fromV3Chart(component, props, fixedSeries))
    const trace = { revision: 4, unit: "USD" }
    const published = prepareV3Bars(component, props, { ...fixedSeries, trace: { ...trace, publishContributors: true } })
    assert.equal(request.data.barTraces, undefined)
    const cells = evidence(published.request).semanticScene.table.rows
    assert.deepEqual(cells.map(row => row.details.barTrace), sources.map(({ category, series, sourceIds, value }) =>
      ({ category, series, ...trace, aggregate: "identity", inputs: [{ sourceId: sourceIds[0], value }] })))
    assert.deepEqual(cells.map(row => row.id), sources.map(source => source.markId))
    const filtered = prepareV3Bars(component, props, { ...options, trace: { ...trace, includeIds: [] } })
    const missing = prepareV3Bars(component, { ...props, data: props.data.map(row => ({ ...row, value: null })) },
      { ...options, aggregate: "sum", trace })
    for (const [empty, reason] of [[filtered, "filtered"], [missing, "missingValue"]]) {
      assert.deepEqual(empty.request.data.series, ["North", "South"])
      assert.deepEqual(empty.request.data.rows, [])
      assert.deepEqual(empty.trace.groups, [])
      assert.deepEqual(empty.trace.inputs.map(r => [r.sourceId, r.omission]), props.data.map(row => [row.key, reason]))
      assert.deepEqual(evidence(empty.request).semanticScene.table.rows, [])
    }
    const partial = prepareV3Bars(component, props, { ...options, trace: { ...trace, includeIds: ["as"] } })
    assert.deepEqual(partial.request.data.series, ["South"])
    assert.deepEqual(partial.request.data.rows, [{ id: "A", values: [2] }])
    const pinned = prepareV3Bars(component, props, { ...options, series: ["West"], trace: { ...trace, includeIds: [] } })
    assert.deepEqual(pinned.request.data.series, ["West"])
    const result = evidence(request)
    assert.deepEqual(fills(result), [north, south, north, south])
    const rows = result.semanticScene.table.rows
    assert.deepEqual(rows.map(r => r.id), sources.map(s => s.markId))
    assert.deepEqual(rows.map(r => r.cells[1]), totals.data.map(d => d.value))
    assert.deepEqual(sources.map(s => s.sourceIds), totals.data.map(d => [d.key]))
    const [loss, gain, first, second] = rows.map(r => r.shape)
    assert.ok(Math.abs(loss.x + loss.width - gain.x) < 1e-8)
    if (component === "StackedBarChart") {
      assert.equal(loss.y, gain.y)
      assert.ok(Math.abs(first.x + first.width - second.x) < 1e-8)
    } else {
      assert.ok(loss.y < gain.y)
      assert.equal(first.x, second.x)
    }
  }
  const repeated = { ...totals, data: [...totals.data, { ...totals.data[0], key: "extra", value: 5 }] }
  const stack = { ...repeated, stackBy: "region", normalize: true }
  assert.throws(() => fromV3Chart("StackedBarChart", stack, fixedSeries), /options.aggregate/)
  const reduced = prepareV3Bars("StackedBarChart", stack, { ...fixedSeries, aggregate: "sum" })
  assert.deepEqual(reduced.sources[0].sourceIds, ["an", "extra"])
  assert.deepEqual(reduced.sources.map(s => [s.value, s.denominator]), [[2, 4], [2, 4], [3, 7], [4, 7]])
  assert.deepEqual(reduced.request.data.rows[0].values, [2, 2])
  const normalized = prepareV3Bars("StackedBarChart", stack, { ...fixedSeries, aggregate: "sum",
    trace: { revision: 3, unit: "USD", includeIds: totals.data.map(row => row.key), publishContributors: true } })
  assert.ok(!JSON.stringify(normalized.request).includes("extra"))
  const normalizedPage = evidence(normalized.request)
  assert.ok(!JSON.stringify(normalizedPage).includes("extra"))
  assert.deepEqual(normalizedPage.semanticScene.table.rows.map(r => r.details.barTrace.denominator), [5, 5, 7, 7])
  assert.deepEqual(normalized.trace.groups.map(g => g.denominator), [5, 5, 7, 7])
  assert.equal(normalized.trace.inputs.at(-1).omission, "filtered")
  assert.equal(normalized.trace.inputs[0].markId, normalized.sources[0].markId)
  const sparse = { ...matrices[0][1], data: totals.data.slice(1) }
  assert.throws(() => fromV3Chart("GroupedBarChart", sparse, fixedSeries), /emptyCell/)
  const filled = prepareV3Bars("GroupedBarChart", sparse, { ...fixedSeries, emptyCell: "zero" })
  assert.deepEqual(filled.sources[0].sourceIds, [])
  assert.equal(filled.sources[0].value, 0)
  for (const [aggregate, value] of [["sum", 2], ["mean", 1], ["count", 2]]) {
    const prepared = prepareV3Bars("GroupedBarChart", { ...repeated, groupBy: "region" }, {
      ...fixedSeries, aggregate, emptyCell: "zero",
      trace: { revision: 7, unit: "units", includeIds: ["an", "extra"], publishContributors: true }
    })
    const [measured, empty] = evidence(prepared.request).semanticScene.table.rows
    assert.equal(measured.cells[1], value)
    assert.deepEqual(measured.details.barTrace.inputs.map(input => input.sourceId), ["an", "extra"])
    assert.equal(empty.cells[1], 0)
    assert.deepEqual(empty.details.barTrace.inputs, [])
  }
  for (const [aggregate, expected] of [["sum", 4], ["mean", 4 / 3], ["count", 3]]) {
    const { sources, request } = prepareV3Bars("BarChart", repeated, { ...options, aggregate })
    assert.deepEqual(sources[0].sourceIds, ["an", "as", "extra"])
    assert.equal(sources[0].value, expected)
    assert.equal(evidence(request).semanticScene.table.rows[0].id, sources[0].markId)
  }
  const invalid = [
    ["LineChart", { ...line, xFormat: String }, "xFormat"],
    ["LineChart", { ...line, yFormat: String }, "yFormat"],
    ["BarChart", { ...bar, valueFormat: String }, "valueFormat"],
    ["LineChart", colorOnly, "colorBy"],
    ["LineChart", { ...sales, colorBy: "other" }, "colorBy"],
    ["Scatterplot", { ...scatter, data: sales.data }, "data[2].y"],
    ["Scatterplot", { ...scatter, symbolMap: {} }, "symbolMap"],
    ["Scatterplot", { ...scatter, symbolBy: "key", symbolMap: { t1: "evil" } }, "symbolMap.t1"],
    ["Scatterplot", { ...scatter, pointOpacity: 2 }, "pointOpacity"],
    ["Scatterplot", { ...scatter, sizeBy: "count" }, "sizeBy"],
    ["Scatterplot", { ...sized, sizeBy: d => d.units }, "sizeBy"],
    ["Scatterplot", { ...sized, pointRadius: 1 }, "pointRadius"],
    ["Scatterplot", { ...sized, sizeRange: [5, 4] }, "sizeRange"],
    ["Scatterplot", { ...sized, data: [{ ...sized.data[0], units: -1 }] }, "data[0].units"],
    ["GroupedBarChart", totals, "groupBy"],
    ["LineChart", { ...line, xExtent: [1, 5] }, "xExtent"],
    ["LineChart", { ...line, yExtent: [0, 4] }, "yExtent"],
    ["LineChart", { ...line, xExtent: [0, Infinity] }, "xExtent[1]"],
    ["LineChart", { ...line, yExtent: [0] }, "yExtent"],
    ["LineChart", { ...fixedLine, data: [] }, "xExtent"],
    ["BarChart", { ...bar, data: [bar.data[2]], valueExtent: [1, 7] }, "valueExtent"],
    ["BarChart", { ...bar, valueExtent: [-2, 6] }, "valueExtent"],
    ["UnknownChart", line, "component"], ["LineChart", { ...line, width: 600 }, "width"],
    ["LineChart", { ...line, onClick: () => {} }, "onClick"], ["LineChart", { ...line, curve: "natural" }, "curve"],
    ["LineChart", { ...line, directLabel: { position: "middle" } }, "directLabel.position"],
    ["LineChart", { ...sales, fillArea: ["East"] }, "fillArea"],
    ["LineChart", { ...line, areaOpacity: -1 }, "areaOpacity"],
    ["LineChart", { ...line, fillArea: true, yExtent: [1, 5] }, "yExtent"],
    ["LineChart", { ...line, fillArea: true, yExtent: [-5, -1],
      data: line.data.map(d => ({ ...d, sales: d.sales === null ? null : -d.sales })) }, "yExtent"],
    ["LineChart", { ...line, gapStrategy: "zero", yExtent: [1, 5] }, "yExtent"],
    ["LineChart", { ...line, gapStrategy: "interpolate", data: [line.data[2], line.data[2]] }, "data[1].key"],
    ["LineChart", { ...line, gapStrategy: "bridge" }, "gapStrategy"], ["LineChart", { ...line, xAccessor: d => d.time }, "xAccessor"],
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
  console.log("Standalone v3 converter and V4 React renderer passed native geometry, SSR and unsupported-prop diagnostics")
}
