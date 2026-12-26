import assert from "node:assert/strict"
import { readFileSync, readdirSync, existsSync } from "node:fs"
import { createRequire } from "node:module"
import { fileURLToPath } from "node:url"
import { chartCapabilities, answerChart, describeFrameReadings, observeChartAnswer } from "../packages/communication/dist/index.mjs"
import * as feeds from "../packages/layout-feed/index.mjs"
import { studio, enrollment } from "../examples/record-lessons.mjs"
import { mountScatterplotMatrix, mountRadar, mountBubble } from "../packages/layout-feed/index.mjs"
import { mountGeoFrame, createGeoFrame, mountGeoCustomChart } from "../packages/layout-feed/index.mjs"
import { mountQuadrant } from "../packages/layout-feed/index.mjs"
import { mountCandlestick } from "../packages/layout-feed/index.mjs"
import { createTimeChart } from "../packages/layout-feed/time.mjs"
import { createCountChart, createNetworkChart, createPhysicsChart, mountHistogram, mountHeatmap, mountWaterfall } from "../packages/layout-feed/index.mjs"

import * as solverMounts from "../packages/layout-feed/solver-mounts.mjs"
import { indexedReadings, readingPage } from "../packages/layout-feed/readings.mjs"
import { frameworkCharts } from "../packages/layout-feed/framework-charts.mjs"
import { corpus, plot } from "../graduation/chart-solvers/corpus.mjs"
import { solverWitnesses } from "./solver-mount-witnesses.mjs"

const require = createRequire(import.meta.url)
const { JSDOM } = require("jsdom")
const ts = require("typescript")
const workspace = new URL("../", import.meta.url)
const json = relative => JSON.parse(readFileSync(new URL(relative, workspace), "utf8"))
const capabilities = chartCapabilities({ includeFrames: true })
const registered = new Set(capabilities.map(c => c.component))
const exercised = new Set()

// Public entry points are discovered from package manifests. Map an opening to the
// profile(s) it dispatches, including aliases, framework wrappers and generic owners.
const family = owner => capabilities.filter(c => c.owner === owner).map(c => c.component)
const lineBar = ["LineChart", "BarChart"]
const rects = ["Histogram", "Heatmap", "WaterfallChart"]
// A framework chart opens the profile its component is named for. The waterfall component kept its older name.
const framed = frameworkCharts.map(([, , component]) => [component, [component === "Waterfall" ? "WaterfallChart" : component]])
const openings = {
  mountChart: lineBar, StaticChart: lineBar, StaticChartComponent: lineBar,
  mountLine: ["LineChart"], Line: ["LineChart"],
  mountConnectedScatterplot: ["ConnectedScatterplot"], ConnectedScatterplot: ["ConnectedScatterplot"],
  Scatterplot: ["Scatterplot"], mountScatterplot: ["Scatterplot"], mountScatter: ["Scatterplot"],
  mountWorkerScatter: ["Scatterplot"], attachScatterplot: ["Scatterplot"],
  mountSnapshot: ["Scatterplot"], connectSnapshot: ["Scatterplot"],
  createPhysicsChart: family("physics"), createNetworkChart: family("network"),
  attachFeedChart: framed.flatMap(([, profiles]) => profiles), ...Object.fromEntries(framed),
  createCountChart: ["Histogram", "Heatmap"],
  createTimeChart: ["WaterfallChart"], mountHistogram: ["Histogram"],
  createRecordFrame: ["IntersectionChart", "ParallelCoordinates", "TrajectoryChart", "WeightedMatrix", "WeightedNetwork"],
  mountIntersections: ["IntersectionChart"],
  mountParallelCoordinates: ["ParallelCoordinates"],
  mountTrajectories: ["TrajectoryChart"],
  mountWeightedMatrix: ["WeightedMatrix"],
  mountWeightedNetwork: ["WeightedNetwork"],
  mountScatterplotMatrix: ["ScatterplotMatrix"],
  ...Object.fromEntries(solverWitnesses.map(({ mount, component }) => [mount, [component]])),
  mountGeoFrame: ["GeoFrame"], createGeoFrame: ["GeoFrame"], mountGeoCustomChart: ["GeoCustomChart"],
  mountPlot: ["Plot"], mountNetwork: ["Network"], renderPlot: ["Plot"], renderNetwork: ["Network"],
  mountRadar: ["RadarChart"],
  mountBubble: ["BubbleChart"],
  mountQuadrant: ["QuadrantChart"],
  mountCandlestick: ["CandlestickChart"],
  mountTree: ["TreeDiagram"],
  mountOrbit: ["OrbitDiagram"],
  mountChord: ["ChordDiagram"],
  mountSankey: ["SankeyDiagram"],
  mountProcess: ["ProcessSankey"],
  mountTreemap: ["Treemap"], mountCirclePack: ["CirclePack"], mountHeatmap: ["Heatmap"], mountWaterfall: ["WaterfallChart"],
}
const supportExports = new Set([
  // React presentation layers render caller-supplied rows and marks. The source
  // chart, when present, still owns the readings, selection and evidence.
  "DataTable", "TableBar", "Membership", "MarkChart", "Mark", "MarkShape", "MarkLabel",
  "IconGrid", "IconKey", "StackDifference", "StackFlow", "Bipartite",
  // Stateless geometry has no mounted or retained communication owner.
  "assessMetaphor", "tripleWeightRange", "loadChartSolvers", "geoAreas", "planInsightViews",
  "composeMarks", "arrowHead", "arrowPath", "motionPaths", "mountMotionAnnotations", "physicsMotionRequest", "annotateMark", "partitionMarks", "revisitPartition", "defineBindings",
  // Indexes membership supplied by existing owners. Opens no chart.
  "loadContinuity", "linkCharts",
  // The application builder chooses and opens the charts. This owns the swap.
  "createLinkedDashboard",
  // Replays an upstream log into an existing line. The line owns the readings.
  "createLineReplay",
  // Turns a physics recipe into another mount's request. That mount owns the readings.
  "calendarView",
  "settledView",
  "valueView",
  "rangeView",
  // Stands where a chart will be. It opens none and holds no readings.
  "chartPlaceholder",
  // Prepares time-zone offsets. The chart owns the formatted readings.
  "zonedTime",
  // The list of framework charts names mounts. It opens none.
  "frameworkCharts",
  // Both adapters accept a mount supplied by the caller. That mount owns the readings.
  "chartAction", "defineChartElement",
  "HostError", "ArtifactError", "ScatterError", "loadScatterRuntime", "scatterProjector", "observeSemanticPages", "mountAnnotationLayer",
  "networkAnnotationFrame", "physicsAnnotationFrame", "scatterAnnotations", "readingAnnotations", "loadInteraction", "loadStaticEvidenceRenderer",
  "loadStaticRenderer", "staticFallback", "paintAnimationOverlay", "createTransactionalFeed", "openTransaction",
  "fromV3Chart", "prepareV3Bars", "prepareBoxPlot", "V3ProfileError", "loadArtifact",
  "attachAnimation", "selectAnimation", "createRetention", "createLinkedSelection", "bindMount",
  "admission", "consume", "maxPending", "presentation", "presentationProgress", "canRequestFrame",
  "confirmsRevision", "decideFrame", "followsFrame", "matchesFrame", "nextFrameRequest", "validFullFrame", "validRevision",
  "annotateChartAnswer", "answerChart", "bindExternalFinding", "chartCapabilities", "chartFromArrow",
  "createChartConversation", "describeFrameReadings", "explainTotalChange", "joinTraces", "rankTrace", "readTrace", "traceRecords", "traceWindows", "frameCapabilities", "intentCapabilities", "observeChartAnswer", "observeLinkedAnswers",
  "resolveAnswerAnnotation", "suggestChartViews", "translateChart", "verifyChartAnswer",
  "ThemeError", "applyThemeVariables", "categoryColors", "defineTheme", "resolveTheme", "themeValue", "tooltipStyle"
])
const compiledPackages = new Set(["browser", "static-host", "layout-feed", "animation", "communication", "stream-primitives"])
const sourceOwners = new Set(["react", "vue", "angular", "dom-adapters", "snapshot"])
// The package the hosts share exports their internals to them, not to an author. Each name an author
// can reach from it is one a host exports again, and is classified there.
const sharedInternals = new Set(["host-core"])
const adapterSources = []
const available = new Set()
function registerExports(names, entry) {
  for (const name of names) {
    if (supportExports.has(name)) continue
    assert.ok(Object.hasOwn(openings, name), entry + " exports " + name + "; classify its communication surface")
    available.add(name)
    assert.ok(openings[name].length > 0, name + " needs an active profile")
    for (const component of openings[name]) {
      assert.ok(registered.has(component), name + " opens an unregistered " + component)
      exercised.add(component)
    }
  }
}
for (const name of readdirSync(new URL("packages/", workspace))) {
  const manifestPath = "packages/" + name + "/package.json"
  if (!existsSync(new URL(manifestPath, workspace))) continue
  const manifest = json(manifestPath)
  if (!manifest.exports || sharedInternals.has(name)) continue
  assert.ok(compiledPackages.has(name) || sourceOwners.has(name), "Classify package " + manifest.name + " for communication coverage")
  for (const [subpath, target] of Object.entries(manifest.exports)) {
    const file = typeof target === "string" ? target : target.import ?? target.default
    if (!file?.match(/\.[cm]?js$/)) continue
    const entry = name + "/" + subpath
    if (compiledPackages.has(name)) {
      registerExports(Object.keys(await import(new URL("packages/" + name + "/" + file, workspace))), entry)
    } else {
      // These entry points are built in adapter and delivery CI. Read their runtime
      // exports through TypeScript so fast CI needs no framework installation.
      const source = file.replace(/^\.\/dist\//, "src/").replace(/\.js$/, ".ts")
      adapterSources.push({ entry, path: fileURLToPath(new URL("packages/" + name + "/" + source, workspace)) })
    }
  }
}
const program = ts.createProgram(adapterSources.map(s => s.path), { module: ts.ModuleKind.NodeNext, jsx: ts.JsxEmit.ReactJSX, skipLibCheck: true })
const checker = program.getTypeChecker()
for (const { entry, path } of adapterSources) {
  const file = program.getSourceFile(path)
  assert.ok(file, entry + " has no matching source entry point")
  const symbols = checker.getExportsOfModule(checker.getSymbolAtLocation(file))
  const names = symbols.filter(s => {
    if (s.declarations?.every(d => ts.isExportSpecifier(d) && (d.isTypeOnly || d.parent.parent.isTypeOnly))) return false
    const target = s.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(s) : s
    return Boolean(target.flags & ts.SymbolFlags.Value)
  }).map(s => s.name)
  registerExports(names, entry)
}
assert.deepEqual([...available].sort(), Object.keys(openings).sort(), "Declared chart openings must resolve to real exports")
assert.deepEqual([...exercised].sort(), [...registered].sort(), "Each chart needs a public opening")

const engine = name => WebAssembly.compile(readFileSync(new URL("packages/layout-feed/dist/" + name + ".wasm", workspace)))
const [network, physics, counts, time, rectView] = await Promise.all(["network-author", "physics-feed", "count-feed", "time-plot", "rect-view"].map(engine))
const byProfile = (owner, profile) => capabilities.find(c => c.owner === owner && c.profile === profile)
const tested = new Set()

// Paging a retained layout must keep exactly the same keyboard neighbors
// across page boundaries, ties and omitted rows. Count geometry reads so a
// regression to sorting every page fails without a wall-clock threshold.
{
  const meta = { component: "test", columns: ["x", "y"], revision: 0, width: 120, height: 100 }
  let visits = 0
  const source = Array.from({ length: 513 }, (_, id) => {
    const x = id % 5, y = id % 7
    const shape = id % 11 === 0 ? null : id % 2
      ? { kind: "point", x, y, radius: 2 } : { kind: "rect", x, y, width: 2, height: 4 }
    return { id, cells: [x, y], get shape() { visits++; return shape } }
  })
  const indexed = indexedReadings(source)
  assert.equal(visits, 0)
  for (const offset of [0, 91, 510, 512, 513, 0]) {
    const before = visits
    const page = indexed(meta, offset, 3)
    if (before) assert.ok(visits - before <= page.table.rows.length * 2, "Only visit geometry on this page")
    assert.deepEqual(page, readingPage(meta, source, offset, 3))
    page.evidence.markCountByType.point = -1
    for (const row of page.table.rows) if (row.navigation) row.navigation.next = -1
  }
}

async function checkPaging(owner, profile, expected, revision = 0) {
  const { component, basis } = profile
  assert.ok(expected.length > 0, component + " needs a nonempty witness")
  const rows = []
  let offset = 0
  do {
    const page = await owner.semanticScene(offset, 2)
    assert.equal(page.table.totalRows, expected.length, component)
    assert.equal(page.table.offset, offset)
    assert.equal(page.sourceRevision, revision)
    assert.equal(page.evidence.basis ?? "render", basis)
    assert.equal(page.evidence.component, profile.owner === "network" ? profile.profile : component)
    const next = Math.min(offset + 2, expected.length)
    assert.equal(page.table.nextOffset, next < expected.length ? next : null)
    assert.equal(page.table.rows.length, next - offset)
    for (const row of page.table.rows) {
      assert.equal(row.rowIndex, rows.length)
      rows.push(row)
    }
    offset = next
  } while (offset < expected.length)
  assert.deepEqual(rows.map(({ id, cells }) => [id, cells]), expected, component + " values and order")
  const after = await owner.semanticScene(expected.length + 99, 1)
  assert.equal(after.table.offset, expected.length)
  assert.deepEqual(after.table.rows, [])
  assert.equal(after.table.nextOffset, null)
  const request = { sourceId: component, question: { kind: "extreme", column: 1, operation: "max" } }
  const first = await owner.semanticScene(0, 1)
  if (expected.length > 1) assert.equal(answerChart(first, request).status, "incomplete")
  const answer = await observeChartAnswer(owner, request, { pageSize: 1 })
  assert.equal(answer.status, "answered")
  const max = Math.max(...expected.filter((_, i) => rows[i].shape).map(([, cells]) => cells[1]))
  assert.equal(expected.find(([id]) => id === answer.citations[0].id)[1][1], max)
  assert.equal(answer.source.basis, basis)
  tested.add(component)
  return rows
}

const ordered = values => values.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
const networkFixtures = [...json("fixtures/network-author/families.json"), ...json("fixtures/network-author/flows.json")]
networkFixtures.push({ input: {
  kind: "process", nodes: ["A", "B", "C", "idle"].map(id => ({ id })),
  edges: [
    { id: "ab", source: "A", target: "B", value: 2, startTime: 0, endTime: 3 },
    { id: "bc", source: "B", target: "C", value: 2, startTime: 3, endTime: 5 }
  ]
} })
// Reconstruct the target from the actual stock strips. The order scorer's
// reference rectangle can put its midpoint inside an empty interval.
function processAnchor(lane, scene) {
  const area = s => s.amount * (s.right - s.left)
  const span = lane.spans.reduce((best, s) => !best || area(s) > area(best) ? s : best, null)
  const [x, y, h] = lane.handoffs[0] ?? [.5, lane.center, 0]
  const at = span ? [(span.left + span.right) / 2, (span.from + span.to) / 2] : [x, y + h / 2]
  return [at[0] * scene.width, at[1] * scene.height]
}
for (const { input } of networkFixtures) {
  const owner = await createNetworkChart(input, { source: network })
  try {
    const report = owner.snapshot()
    const scene = report.candidates?.[report.ranking.selected].scene ?? report.scene
    // Layout variants without independent handbook entries use the same public owner.
    const profile = byProfile("network", input.kind) ?? { component: input.kind, profile: input.kind, owner: "network", basis: "layout" }
    const lanes = input.kind === "process" ? scene.inventory.lanes : null
    const anchors = scene.nodes.map((n, i) => [n.id, lanes ? processAnchor(lanes[i], scene) : [n.x, n.y]])
    const rows = await checkPaging(owner, profile, anchors)
    const links = new Map()
    for (const edge of scene.edges) for (const r of edge.records ?? [edge]) links.set(r.id, r)
    for (const { id, shape, cells, rowIndex, details } of rows) {
      const lane = lanes?.[rowIndex]
      assert.deepEqual(shape, lane?.peak === 0 ? null : { kind: "point", x: cells[0], y: cells[1], radius: 0 })
      if (lane) {
        const { opening, peak, closing, levels } = lane
        assert.deepEqual(details.inventory, { opening, peak, closing, levels })
      }
      const adjacent = owner.relations(id)
      assert.equal(adjacent.status, "answered")
      assert.equal(adjacent.sourceRevision, 0)
      const incident = [...links.values()].filter(r => r.source === id || r.target === id)
      const expected = incident.map(({ id, source, target, value }) => ({ id, source, target, ...(Number.isFinite(value) && { value }) }))
      assert.deepEqual(ordered(adjacent.relations), ordered(expected), input.kind + " relations of " + id)
    }
    for (const edge of input.edges ?? []) {
      assert.ok(owner.relations(edge.source).relations.some(r => r.id === edge.id && r.target === edge.target),
        input.kind + " lost source relationship " + edge.id)
    }
    assert.deepEqual(owner.relations("missing-endpoint"), { sourceRevision: 0, id: "missing-endpoint", status: "not-found", relations: [] })
    const capabilities = owner.readingCapabilities()
    const hierarchy = ["tree", "cluster", "orbit", "treemap", "circlepack", "partition"].includes(input.kind)
    const hasFlows = ["chord", "sankey", "process", "dag", "circular"].includes(input.kind)
    assert.equal(capabilities.containment, hierarchy)
    assert.deepEqual(capabilities.measures.map(m => m.id),
      hierarchy ? ["leaf-value", "subtree-value"] : hasFlows ? ["incoming", "outgoing"] : ["node-value"])
    if (hierarchy) {
      for (const node of input.nodes) {
        const relation = owner.containment(node.id)
        assert.deepEqual([relation.status, relation.parent, relation.children.sort()],
          ["answered", node.parent ?? null, input.nodes.filter(n => n.parent === node.id).map(n => n.id).sort()])
      }
      assert.equal(owner.containment("unreported").status, "not-found")
    } else assert.equal(owner.containment(input.nodes[0].id).status, "unsupported")
    for (const m of capabilities.measures) {
      const measured = owner.measure(m.id)
      const parents = new Set((input.nodes ?? []).map(node => node.parent))
      const included = scene.nodes.filter(node => !hierarchy || parents.has(node.id) === (m.id === "subtree-value"))
      const field = ["incoming", "outgoing"].includes(m.id) ? m.id : "value"
      const expected = included.map(node => [node.id, node[field]])
      const page = measured.semanticScene()
      assert.deepEqual(page.evidence.measure, m)
      assert.deepEqual(page.table.rows.map(r => [r.id, r.cells[1]]), expected)
      assert.deepEqual(page.table.rows.map(r => r.shape), lanes ? rows.map(row => row.shape) : included.map(node => node.shape === "rect"
        ? { kind: "rect", x: node.left, y: node.top, width: node.width, height: node.height }
        : { kind: "point", x: node.x, y: node.y, radius: node.shape === "circle" ? node.r : 0 }))
      const max = await observeChartAnswer(measured, { sourceId: input.kind, question: { kind: "extreme", column: 1, operation: "max" } }, { pageSize: 2 })
      assert.equal(max.extreme?.value, Math.max(...expected.map(([, value]) => value)))
      assert.deepEqual(max.evidence.measure, m)
    }
    assert.throws(() => owner.measure("unreported"), RangeError)
    if (input.kind === "treemap") {
      const leaves = owner.measure("leaf-value"), root = input.nodes.find(n => !n.parent)
      const previous = leaves.semanticScene().sourceRevision
      assert.throws(() => owner.push({ id: root.id }))
      assert.equal(leaves.semanticScene().sourceRevision, previous)
      owner.push({ id: "new-leaf", parent: root.id, label: "New leaf", value: 42 })
      assert.equal(leaves.semanticScene().sourceRevision, previous + 1)
      assert.deepEqual(owner.containment("new-leaf"), { sourceRevision: previous + 1, id: "new-leaf", status: "answered", parent: root.id, children: [] })
      const latest = await observeChartAnswer(leaves, { sourceId: "tree", question: { kind: "lookup", id: "new-leaf" } })
      assert.deepEqual(latest.citations[0].cells, ["New leaf", 42])
    }
  } finally { owner.dispose() }
}
for (const { source } of json("fixtures/physics/review.json")) {
  const profile = byProfile("physics", source.recipe.chart)
  assert.ok(profile, "Unregistered physics recipe " + source.recipe.chart)
  const owner = await createPhysicsChart(source, { source: physics })
  try {
    const { projection, report } = owner.snapshot()
    const expected = report.optimized.positions.map((p, i) => [projection.request.bodies[i].id, [p.x, p.y]])
    const rows = await checkPaging(owner, profile, expected)
    for (const row of rows) assert.deepEqual(row.shape, { kind: "point", x: row.cells[0], y: row.cells[1], radius: 0 })
    assert.equal(owner.relations, undefined)
    const measures = owner.readingCapabilities().measures
    assert.equal(measures.length > 0, !["PhysicsCustomChart", "PacketFlowChart"].includes(source.recipe.chart))
    for (const m of measures) {
      const measured = owner.measure(m.id)
      const page = measured.semanticScene()
      assert.deepEqual(page.evidence.measure, { ...m, origin: "physics-projection" })
      assert.deepEqual(page.table.rows.map(row => [row.id, row.cells[1], !!row.shape]),
        projection.semantics.map(r => [r.id, r[m.id], r[m.id] !== null]))
      for (const row of page.table.rows.filter(r => r.shape)) {
        const body = projection.request.bodies.findIndex(b => b.id === row.id)
        assert.deepEqual(row.shape, { kind: "point", ...report.optimized.positions[body], radius: projection.request.bodies[body].radius })
      }
      const max = await observeChartAnswer(measured, { sourceId: source.recipe.chart, question: { kind: "extreme", column: 1, operation: "max" } }, { pageSize: 1 })
      assert.deepEqual(max.evidence.measure, m)
      assert.equal(max.extreme.value, Math.max(...projection.semantics.map(r => r[m.id]).filter(Number.isFinite)))
    }
    if (source.recipe.chart === "GaltonBoardChart") {
      const measured = owner.measure("value")
      const answer = await observeChartAnswer(measured, { sourceId: "galton",
        question: { kind: "compare", left: "lot-a", right: "lot-b", column: 1 } })
      assert.deepEqual(answer.citations.map(r => r.cells[1]), [38, 42])
      assert.equal(answer.comparison.difference, -4)
      assert.deepEqual(answer.chart.rows.map(r => r.value), [38, 42])
    }
    if (source.recipe.chart === "FlowCircuitChart") {
      const answer = await observeChartAnswer(owner.measure("queued"), { sourceId: "circuit", question: { kind: "lookup", id: "Output" } })
      assert.deepEqual(answer.citations.map(r => [r.cells, r.plotted]), [[["Output", null], false]])
      assert.match(answer.text, /omitted from this measure/)
      assert.equal(answer.chart, null)
    }
  } finally { owner.dispose() }
}

const { window } = new JSDOM("<main></main>")
const host = window.document.querySelector("main")
// JSDOM has no layout engine. Fixed viewports never emit a browser resize.
window.ResizeObserver = class { observe() {} disconnect() {} }
// These fixtures inspect source readings in JSDOM. Packed browser checks sample the painted pixels.
window.HTMLCanvasElement.prototype.getContext = () => ({
  setLineDash() {}, setTransform() {}, clearRect() {}, save() {}, restore() {}, beginPath() {}, rect() {},
  translate() {}, scale() {}, fillText() {}, measureText() {
    return { actualBoundingBoxLeft: 0, actualBoundingBoxRight: 9, actualBoundingBoxAscent: 7, actualBoundingBoxDescent: 2 }
  },
  clip() {}, arc() {}, fill() {}, fillRect() {}, moveTo() {}, lineTo() {}, closePath() {}, stroke() {}
})
window.Path2D = class { arc() {} rect() {} moveTo() {} lineTo() {} closePath() {} }
const solverEngine = await engine("chart-solvers")
const staticEngine = await WebAssembly.compile(readFileSync(new URL("packages/static-host/dist/semiotic_static_wasm.wasm", workspace)))
const scatterEngine = await WebAssembly.compile(readFileSync(new URL("packages/browser/dist/semiotic_scatter_wasm.wasm", workspace)))
const { loadContinuity, mountLine, mountChart, mountConnectedScatterplot } = await import("../packages/static-host/dist/index.js")
const { mountScatterplot } = await import("../packages/browser/dist/index.js")
const points = [{ id: "before", x: 1, y: 5 }, { id: "after", x: 3, y: -2 }]
const pointValues = points.map(({ id, x, y }) => [id, [x, y]])
const axis = { start: 0, step: 1, bins: 2 }
// A chart with axes, a legend or a theme asks the drawing module for them. Node cannot fetch it from a file.
const furnished = [solverEngine, counts, time]
const mounts = [
  // The matrix is a plot for each pair of fields and a histogram for each field, so its engine is the one that counts.
  ["ScatterplotMatrix", mountScatterplotMatrix, counts,
    { data: { series: ["left", "right"], rows: [{ id: "a", values: [2, 5] }] } },
    [[JSON.stringify(["left", "right", "a"]), [2, 5]], [JSON.stringify(["right", "left", "a"]), [5, 2]]]],
  ["RadarChart", mountRadar, solverEngine,
    { data: { series: ["A", "B", "C"], rows: [{ id: "first", values: [2, 5, 4] }, { id: "next", values: [4, 1, 3] }] } },
    [["first", [2, 5]], ["next", [4, 1]]]],
  ["BubbleChart", mountBubble, solverEngine,
    { data: { rows: [{ id: "A", x: 1, y: 3, size: 1 }, { id: "B", x: 3, y: 1, size: 4 }] } },
    [["A", ["A", 1]], ["B", ["B", 4]]]],
  ["QuadrantChart", mountQuadrant, solverEngine,
    { data: { rows: [{ id: "A", x: -1, y: -2 }, { id: "B", x: 3, y: 2 }] } },
    [["A", [-1, -2]], ["B", [3, 2]]]],
  ["CandlestickChart", mountCandlestick, solverEngine,
    { data: { rows: [{ id: "A", x: 0, open: 2, high: 5, low: 1, close: 4 }, { id: "B", x: 1, open: 3, high: 5, low: 1, close: 2 }] } },
    [["A", [2, 4]], ["B", [3, 2]]]],
  ["LineChart", mountLine, staticEngine, { data: points }, pointValues],
  ["Scatterplot", mountScatterplot, scatterEngine, { data: points }, pointValues],
  ["ConnectedScatterplot", mountConnectedScatterplot, staticEngine, { data: points }, pointValues],
  ["BarChart", mountChart, staticEngine, { version: 4, chart: "bar", plot: { width: 280, height: 140 },
    data: [{ id: "before", category: "First", value: 5 }, { id: "after", category: "Last", value: -2 }] },
    [["before", ["First", 5]], ["after", ["Last", -2]]]],
  ["Histogram", mountHistogram, counts,
    { x: axis, capacity: 4, data: [{ x: 0 }, { x: 0 }, { x: 1 }, { x: null }] },
    [["bin:0", ["[0, 1)", 2]], ["bin:1", ["[1, 2)", 1]]]],
  ["Heatmap", mountHeatmap, counts,
    { x: axis, y: axis, valueField: "v", aggregation: "sum", capacity: 4,
      data: [{ x: 0, y: 1, v: 3 }, { x: 0, y: 1, v: 2 }, { x: 1, y: 0, v: 9 }, { x: null, y: 1, v: 1 }] },
    [["bin:1", ["≥ 1 · [0, 1)", 9]], ["bin:2", ["[0, 1) · ≥ 1", 5]]]],
  ["WaterfallChart", mountWaterfall, time,
    { capacity: 4, data: [{ id: "open", value: 7 }, { id: "gap", value: null }, { id: "close", value: -2 }] },
    [["open", ["open", 7]], ["gap", ["gap", null]], ["close", ["close", -2]]]]
]
function checkRects(rows) {
  const marks = [...host.querySelectorAll("rect[data-source-id]")]
  const plotted = rows.filter(r => r.shape !== null)
  assert.equal(marks.length, plotted.length)
  for (const row of plotted) {
    const rect = marks.find(el => el.dataset.sourceId === row.id)
    assert.ok(rect, row.id + " has no painted rectangle")
    assert.equal(row.shape.kind, "rect")
    for (const key of ["x", "y", "width", "height"]) assert.equal(row.shape[key], Number(rect.getAttribute(key)), row.id + "." + key)
  }
}
try {
  for (const [component, mount, source, request, expected] of mounts) {
    const profile = capabilities.find(c => c.component === component)
    const owner = await mount(host, request, { source, animation: false, ...((component === "Scatterplot" || rects.includes(component)) && { renderer: "svg" }), ...(furnished.includes(source) && { viewSource: rectView }),
      ...(component === "ScatterplotMatrix" && { indexSource: staticEngine }) })
    try {
      await owner.ready
      const page = await owner.semanticScene()
      const rows = await checkPaging(owner, profile, expected, page.sourceRevision)
      if (component === "ScatterplotMatrix") {
        const reader = await loadContinuity("matrix", staticEngine)
        const panel = await reader.read(owner)
        const selected = panel.pin(rows[0].id)
        assert.equal(selected.members.length, 1)
        assert.equal(panel.trace(selected).matches.length, request.data.series.length * (request.data.series.length - 1))
      }
      if (owner.semanticFrames) {
        const { origin, readings } = describeFrameReadings(await owner.semanticFrames())
        assert.equal(origin, "static")
        assert.ok(readings.some(r => r.frame === "measurements"))
      }
      if (["WaterfallChart", "Histogram", "Heatmap"].includes(component)) {
        checkRects(rows)
        if (profile.owner === "aggregate") assert.deepEqual(page.evidence.observations, { retained: 4, counted: 3, omitted: 1 })
        else assert.deepEqual(rows.filter(r => !r.shape).map(r => r.id), ["gap"])
        const push = component === "WaterfallChart" ? { id: "next", value: 19 } : { x: 1, ...(component === "Heatmap" && { y: 1, v: 11 }) }
        await owner.push(push)
        const changed = await owner.semanticScene()
        assert.equal(changed.sourceRevision, page.sourceRevision + 1)
        checkRects(changed.table.rows)
        assert.equal(answerChart(changed, { sourceId: component, expectedRevision: page.sourceRevision,
          question: { kind: "overview" } }).status, "stale-source")
      }
    } finally { owner.dispose() }
  }
  const shared = feeds.createRecordFrame({ ...studio, data: enrollment() })
  const recordReader = await loadContinuity("studio", staticEngine)
  const charts = new Map()
  try {
    for (const [kind, mount, component] of frameworkCharts.filter(([, , name]) => openings.createRecordFrame.includes(name))) {
      const owner = await feeds[mount](host, { frame: shared })
      charts.set(kind, owner)
      const { readings } = describeFrameReadings(owner.semanticFrames())
      assert.equal(readings.some(r => r.frame === "connections"), kind.startsWith("weighted-"))
      assert.equal(readings.some(r => r.frame === "sequences"), kind === "trajectories")
      assert.equal(readings.some(r => r.frame === "flows"), false)
      assert.ok(readings.some(r => r.frame === "measurements"))
      const expected = shared.marks(kind).map(m => [m.id, [m.label, m.value]])
      await checkPaging(owner, capabilities.find(c => c.component === component), expected, 1)
      const snapshot = (await recordReader.read(owner)).snapshot()
      assert.deepEqual(snapshot.marks, owner.contributorFrame().marks)
    }
    const masked = await feeds.mountIntersections(host, { frame: shared, showIds: false })
    try {
      const table = host.querySelectorAll("table")
      assert.doesNotMatch(table[table.length - 1].textContent, /Ada|Eli|Record IDs/)
      assert.deepEqual(masked.contributorFrame().marks[0].members, ["Ada", "Eli"])
    } finally { masked.dispose() }
    const view = kind => recordReader.read(charts.get(kind))
    const source = await view("intersections")
    const id = shared.marks("intersections")[0].id
    const pin = source.pin(id)
    assert.deepEqual(pin.members, ["Ada", "Eli"])
    // The original Print/Photo pair happens to contain exactly Ada and Eli.
    assert.equal((await view("weighted-matrix")).trace(pin).single, JSON.stringify(["pair", "Print", "Photo"]))
    assert.equal((await view("trajectories")).trace(pin).exact, true)
    shared.push(enrollment(true))
    assert.equal((await view("weighted-matrix")).trace(pin).exact, false)
    const update = (await view("intersections")).trace(pin)
    assert.deepEqual(update.blocked, ["Ada"])
    assert.equal(update.covered, 1)
    shared.reset(enrollment())
    assert.equal(charts.get("intersections").select("unknown"), false)
    const next = await view("intersections")
    assert.throws(() => next.trace(pin), /generation/)
  } finally { for (const owner of charts.values()) owner.dispose() }
  const options = { source: network, viewSource: rectView }
  const { verifyDrawings } = await import("./check-drawings.mjs")
  await verifyDrawings(feeds, options)
  for (const [component, request, expected] of [
    ["Network", { data: { nodes: [{ id: "a" }, { id: "b" }], edges: [{ id: "e", source: "a", target: "b", value: 5 }] } },
      [["link:e", ["a → b", 5]], ["node:a", ["a", null]], ["node:b", ["b", null]]]],
    ["Plot", { data: [{ id: "first", x: 2, y: 4 }, { id: "last", x: 1, y: 3 }] },
      [["first", [2, 4]], ["last", [1, 3]]]]
  ]) {
    const view = await feeds["mount" + component](host, request, options)
    try {
      await checkPaging(view, byProfile("render", component.toLowerCase()), expected)
      const rendered = await feeds["render" + component](request, options)
      assert.deepEqual(rendered.scene, view.semanticScene())
      assert.equal(rendered.svg, view.toSVG())
    } finally { view.dispose() }
  }
  const geo = { plot, data: { points: [{ id: "harbor", position: [170, 0], value: 4 },
    { id: "jetty", position: [-170, 0], value: 7 }] } }
  const mapOptions = { source: solverEngine, viewSource: rectView }
  for (const [component, open] of [
    ["GeoFrame", () => createGeoFrame(geo, { source: solverEngine })],
    ["GeoFrame", () => mountGeoFrame(host, geo, mapOptions)],
    ["GeoCustomChart", () => mountGeoCustomChart(host, { ...geo, layout: ({ nodes }) => ({ nodes }) }, mapOptions)]
  ]) {
    const owner = await open()
    try {
      await checkPaging(owner, capabilities.find(c => c.component === component),
        [["harbor", ["harbor", 4]], ["jetty", ["jetty", 7]]], 0)
      assert.ok(describeFrameReadings(owner.semanticFrames()).readings.some(r => r.frame === "places"))
    } finally { owner.dispose() }
  }
  for (const { chart, mount, component, cells } of solverWitnesses) {
    const data = corpus.find(([id]) => id === chart)[1](false)
    const owner = await solverMounts[mount](host, { plot, data }, { source: solverEngine, viewSource: rectView })
    try {
      const page = owner.semanticScene(0, 1)
      assert.equal(page.evidence.component, component)
      assert.equal(page.evidence.scope, byProfile("solver", chart).unit)
      assert.deepEqual(page.table.rows[0].cells, cells, chart)
      const answer = await observeChartAnswer(owner, { sourceId: component,
        question: { kind: "lookup", id: page.table.rows[0].id } }, { pageSize: 1 })
      assert.equal(answer.status, "answered", chart)
      tested.add(component)
    } finally { owner.dispose() }
  }
} finally { window.close() }
for (const component of registered) assert.ok(tested.has(component), "Missing semantic owner fixture for " + component)
const rawTime = await createTimeChart({ chart: "waterfall", capacity: 3, plot: { width: 200, height: 96 },
  data: [{ id: "first", time: 1, value: 7 }, { id: "gap", time: 2, value: null }, { id: "last", time: 3, value: -3 }] }, { source: time })
try {
  const snapshot = rawTime.snapshot()
  const rows = await checkPaging(rawTime, { component: "WaterfallChart", basis: "layout" },
    snapshot.rows.map(r => [r.id, [r.time, r.value]]), snapshot.revision)
  assert.deepEqual(rows.filter(r => r.shape).map(({ id, shape, details }) => [id, shape, details.change]),
    snapshot.marks.map(m => [m.id, { kind: "rect", x: m.x, y: m.y, width: m.width, height: m.height },
      { before: m.baseline, after: m.cumEnd }]))
  assert.equal(rows[1].shape, null)
  assert.equal(rawTime.semanticScene().evidence.width, snapshot.plot.width)
  rawTime.push({ id: "later", time: 4, value: 8 })
  assert.equal(rawTime.semanticScene().sourceRevision, snapshot.revision + 1)
} finally { rawTime.dispose() }

const rawHistogram = await createCountChart({ chart: "histogram", x: { categories: ["low", "high"] },
  categoryField: "group", aggregation: "mean", valueField: "v", capacity: 4,
  data: [{ x: "low", group: "a", v: -1 }, { x: "low", group: "a", v: 5 },
    { x: "high", group: null, v: 4 }, { x: "other", v: 99 }] }, { source: counts })
try {
  const first = rawHistogram.observationPage(0, 1)
  assert.deepEqual(first, { version: 1, sourceRevision: 0, component: "Histogram", basis: "aggregate",
    geometry: "unavailable", aggregation: "mean", observations: { retained: 4, counted: 3, omitted: 1 },
    offset: 0, nextOffset: 1, totalRows: 2, rows: [{ rowIndex: 0, id: 'group:[0,"a"]',
      dimensions: [{ field: "x", index: 0, category: "low" }], group: { field: "group", category: "a" }, count: 2, value: 2 }] })
  const second = rawHistogram.observationPage(first.nextOffset, 1)
  assert.equal(second.nextOffset, null)
  assert.deepEqual(second.rows[0].group, { field: "group", category: null })
  const past = rawHistogram.observationPage(80, 1)
  assert.equal(past.offset, 2)
  assert.deepEqual(past.rows, [])
  assert.throws(() => rawHistogram.observationPage(0, 513), RangeError)
  assert.throws(() => rawHistogram.push({ x: 2, v: 1 }))
  assert.deepEqual(rawHistogram.observationPage(0, 1), first, "a rejected batch must preserve the reading")
  first.rows[0].dimensions[0].category = "mutated"
  assert.equal(rawHistogram.observationPage().rows[0].dimensions[0].category, "low")
  rawHistogram.push({ x: "low", group: "a", v: 7 })
  assert.equal(rawHistogram.observationPage().rows[0].value, 6)
  rawHistogram.clear()
  assert.equal(rawHistogram.observationPage().totalRows, 0)
} finally { rawHistogram.dispose() }
const rawHeat = await createCountChart({ chart: "heatmap", x: axis, y: axis,
  data: [{ x: 1, y: 42 }, { x: 1, y: 1 }, { x: 0, y: 0 }] }, { source: counts })
try {
  const { rows, totalRows, aggregation } = rawHeat.observationPage()
  assert.equal(totalRows, 2)
  assert.equal(aggregation, "count")
  assert.deepEqual(rows.map(r => r.value), [1, 2])
  assert.deepEqual(rows[1].dimensions, ["x", "y"].map(field =>
    ({ field, index: 1, lower: 1, upper: null, upperInclusive: false })))
} finally { rawHeat.dispose() }
console.log("Verified " + registered.size + " registered charts against public openings, WASM source rows, layout anchors and mounted marks.")
