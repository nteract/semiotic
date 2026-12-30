import { reviewCases } from "./review-chart-requests.mjs"
import { shipments } from "../examples/frameworks/shipments/shipments.mts"
import { solverCharts, solverReadingIds, styledCharts } from "./solver-chart-requests.mjs"

// Exercise these against the packaged engines, browser mounts and MCP with
// identical rows. Reversing x is deliberate. Sorting would change the path.
const plot = { width: 280, height: 120 }
const axis = { start: 0, step: 2, bins: 3 }
const rows = [{ id: "A", x: 4, y: 1 }, { id: "B", x: 1, y: 2 }, { id: "C", x: 3, y: 3 }]

// The largest y lies just beyond a bounded native frame. A paged reader
// must find it and a one-page reader must decline to report a maximum.
export function pagedScatter() {
  const rows = Array.from({ length: 101 }, (_, i) => ({ id: "point-" + i, x: i, y: i * 2 }))
  return {
    nativeSource: { ...nativeCharts.Scatterplot, capacity: rows.length, commands: [{ op: "replace", expectedRevision: 0, rows }] },
    request: { sourceId: "observations", question: { kind: "extreme", operation: "max", column: 1 } }
  }
}

// Siblings deliberately share a label. A citation must use the path of IDs.
const nodes = [{ id: "root" }, { id: "A", parent: "root" }, { id: "B", parent: "root", value: 3 },
  { id: "A1", label: "Store", parent: "A", value: 2 }, { id: "A2", label: "Store", parent: "A", value: 5 }]
const networkPlot = { width: 360, height: 230 }
const links = {
  nodes: ["North", "South", "East", "West"].map(id => ({ id })),
  edges: [{ id: "ns", source: "North", target: "South", value: 5 }, { id: "ne", source: "North", target: "East", value: 2 },
    { id: "sw", source: "South", target: "West", value: 4 }, { id: "ew", source: "East", target: "West", value: 3 }]
}
export const networkCharts = {
  TreeDiagram: { kind: "tree", nodes, plot: networkPlot },
  Treemap: { kind: "treemap", nodes, plot: networkPlot },
  CirclePack: { kind: "circlepack", nodes, plot: networkPlot },
  OrbitDiagram: { kind: "orbit", nodes, plot: networkPlot },
  ChordDiagram: { kind: "chord", ...links, plot: networkPlot },
  SankeyDiagram: { kind: "sankey", ...links, plot: networkPlot },
  ForceDirectedGraph: { kind: "force", ...links },
  ProcessSankey: { kind: "process", nodes: links.nodes,
    edges: links.edges.map((edge, i) => ({ ...edge, startTime: i, endTime: i + 1 })) }
}

const parts = { fields: { id: "id", parent: "parent", value: "value" },
  rows: nodes.map(({ id, parent, value }) => ({ id, parent: parent ?? null, value: value ?? null })) }
const flow = { intent: "flow", fields: { id: "id", source: "source", target: "target", value: "value" } }
export const networkChoices = {
  TreeDiagram: { intent: "hierarchy", ...parts },
  Treemap: { intent: "part-to-whole", ...parts },
  SankeyDiagram: { ...flow, rows: links.edges },
  ChordDiagram: { ...flow, rows: [...links.edges, { id: "wn", source: "West", target: "North", value: 2 }] }
}

// The same drawings exercise the Rust CLI, WASM, both mounted renderers and
// MCP's rasterizer. Explicit extents keep a CSS pixel equal to one plot unit.
const a = { id: "A", x: 18, y: 48 }
const b = { id: "B", x: 162, y: 48 }
const at = (id, x, y = 48) => ({ id, x, y })
const rule = (id, style) => [{ when: { field: "id", eq: id }, style }]
const directions = [
  ["thin", [a, b], "shown"],
  ["forward", [a, b], "shown"],
  ["reverse", [b, a], "shown"],
  ["diagonal", [at("A", 12, 7), at("B", 170, 78)], "shown", { theme: "dark" }],
  ["exact clearance", [a, at("B", 42)], "shown"],
  ["too short", [a, at("B", 41.99)], "withheld"],
  ["returns along previous stroke", [a, b, at("C", 18)], "withheld"],
  ["coincident", [a, at("B", 18)], "no-step"],
  ["edge", [at("A", 18, 2), at("B", 162, 2)], "withheld"],
  ["alternate site", [at("P", 90, 80), at("Q", 90, 16), a, b], "shown"],
  ["projected", [a, b], "shown", { styleRules: rule("B", { dataState: "projected" }) }],
  ["large mark", [a, at("B", 54)], "withheld", { styleRules: rule("B", { radius: 28 }) }],
  ["hidden", [a, b], "withheld", { styleRules: rule("B", { opacity: 0 }) }],
  ["heavy", [a, b], "withheld", { styleRules: rule("B", { strokeWidth: 8 }) }],
  ["remote thick edge", [at("P", 18, 94), at("Q", 162, 94), at("R", 162, 60), at("S", 18, 60), a, b],
    "shown", { styleRules: rule("Q", { strokeWidth: 12 }) }],
  ["gap", [a, { id: "gap", x: 35, y: null }, b], "no-step", {}, true],
  ["trailing gap", [a, b, { id: "gap", x: 170 }], "no-step", {}, true]
]
export const directionCases = directions.flatMap(([name, points, status, options, lineOnly]) =>
  (lineOnly ? ["line"] : ["line", "connected-scatterplot"]).map(chart => ({
    name: chart + " " + name,
    status: chart === "line" ? status : name === "thin" ? "withheld" : name === "heavy" ? "shown" : status,
    component: chart === "line" ? "LineChart" : "ConnectedScatterplot",
    input: { version: 4, chart, plot: { width: 180, height: 96 }, direction: true,
      axes: { x: { extent: [0, 180] }, y: { extent: [0, 96] } }, rows: points,
      ...(chart !== "line" && name !== "thin" && !options?.theme && !options?.styleRules && points.length === 2 &&
        { styleRules: rule(points[1].id, { strokeWidth: 2 }) }), ...options }
  })))

export const nativeCharts = {
  ...solverCharts,
  ...networkCharts,
  LineChart: { version: 4, chart: "line", plot, rows },
  BarChart: { version: 4, chart: "bar", plot, rows: [
    { id: "A", category: "North", value: 4 }, { id: "B", category: "South", value: -2 }
  ] },
  ConnectedScatterplot: { version: 4, chart: "connected-scatterplot", plot, rows },
  Scatterplot: { version: 3, plot, idType: "string", capacity: 10,
    commands: [{ op: "replace", expectedRevision: 0, rows }] },
  Histogram: {
    source: { chart: "histogram", x: axis, data: rows.map(({ x }) => ({ x })) },
    view: { chart: "histogram", plot, x: axis }
  },
  Heatmap: {
    source: { chart: "heatmap", aggregation: "count", x: axis, y: axis, data: rows.map(({ x, y }) => ({ x, y })) },
    view: { chart: "heatmap", aggregation: "count", plot, x: axis, y: axis }
  },
  WaterfallChart: {
    source: { chart: "waterfall", capacity: 10, plot, data: [
      { id: "A", time: 0, value: 4 }, { id: "B", time: 1, value: -2 }
    ] },
    view: { chart: "waterfall", x: "step", plot }
  }
}

// The same source crosses every native consumer boundary. Keep explicit
// expectations so all consumers cannot silently agree on a lost observation.
const hierarchyIds = ["root", "A", "A1", "A2", "B"]
const networkIds = ["South", "North", "East", "West"]
const abc = ["A", "B", "C"]
export const readingIds = {
  ...solverReadingIds,
  TreeDiagram: hierarchyIds, Treemap: ["A1", "A2", "B"], CirclePack: hierarchyIds, OrbitDiagram: hierarchyIds,
  ChordDiagram: networkIds, ForceDirectedGraph: networkIds, ProcessSankey: ["North", "South", "East", "West"],
  SankeyDiagram: ["link:ns", "link:ne", "link:sw", "link:ew", "node:North", "node:South", "node:East", "node:West"],
  LineChart: abc, Scatterplot: abc, ConnectedScatterplot: abc, BarChart: ["A", "B"], WaterfallChart: ["A", "B"],
  Histogram: ["bin:0", "bin:1", "bin:2"], Heatmap: ["bin:2", "bin:3", "bin:4"]
}
// Each family keeps its public presentation grammar. Scatter uses points,
// retained bins and steps carry the look on their view.
export const styledNativeCharts = [...styledCharts, ...Object.entries(nativeCharts)
  .filter(([, input]) => input.version !== 1).map(([component, original]) => {
    const input = structuredClone(original)
    const view = input.view ?? input
    view.theme = "dark"
    if (component === "Scatterplot") view.points = { fill: "#e83571", radius: 4 }
    else view.styleRules = [{ when: { field: "id", eq: readingIds[component][0] },
      style: { fill: "#e83571" } }]
    return [component, input]
  })]

export const orderingCases = [
  { name: "ranked horizontal change", component: "BarChart", input: {
    ...nativeCharts.BarChart, orientation: "horizontal", sort: "value-asc", axes: { x: { extent: [-5, 5] } },
    rows: [...nativeCharts.BarChart.rows, { id: "flat", category: "West", value: 0 }]
  } },
  { name: "out of order line with gap", component: "LineChart", input: {
    ...nativeCharts.LineChart, sort: "x", rows: [
      { id: "b", x: 4, y: 2 }, { id: "a", x: 3, y: 1 }, { id: "gap", x: 2 },
      { id: "d", x: 1, y: 2 }, { id: "c", x: 0, y: 1 }
    ]
  } }
]

// The same correction crosses the binary, Rust, notebook, Node and MCP boundaries.
export const migrationCases = [
  ...["before", "after"].flatMap(stage => {
    const { flow, bars } = shipments(stage === "after")
    return [
      { name: "routes " + stage, component: "SankeyDiagram", input: { kind: "sankey", plot: flow.plot, ...flow.data } },
      { name: "branches " + stage, component: "StackedBarChart", input: { version: 1, chart: "stacked-bar", plot: bars.plot, data: bars.data } },
    ]
  }),
  ...[false, true].map(corrected => ({
    name: "inspection " + (corrected ? "after" : "before"), component: "LineChart",
    input: { version: 4, chart: "line", plot, rows: [
      { id: "a", x: 0, y: 1 }, { id: "b", x: 1, y: corrected ? 7 : 4 },
      { id: corrected ? "d" : "c", x: 2, y: 9 }
    ], annotations: [
      { id: "end", type: "callout-circle", label: "Inspection", pointId: "c", noWrap: true, radius: 6 },
      { id: "start", type: "callout-rect", label: "Start", pointId: "a", placement: "auto", noWrap: true }
    ] }
  }))
]
export const rejectedCases = migrationCases.filter(sample => sample.name.endsWith(" before")).map(sample => {
  const input = structuredClone(sample.input)
  let reason
  if (input.kind) {
    input.edges[0].target = "Unknown"
    reason = "unknown target on edge DG"
  } else if (input.data) {
    input.data.rows[1].values.pop()
    reason = "invalidInput"
  } else {
    input.rows[1].id = input.rows[0].id
    reason = "duplicateId"
  }
  return { component: sample.component, input, reason, engine: input.kind ? "network" : "static" }
})

export const consumerCases = [
  ...reviewCases,
  ...migrationCases,
  ...Object.entries(nativeCharts).map(([component, input]) => ({ name: component, component, input })),
  ...styledNativeCharts.map(([component, input]) => ({ name: component + " styled", component, input })),
  ...directionCases,
  ...orderingCases,
  { name: "interleaved sales", component: "LineChart", input: {
    ...nativeCharts.LineChart, series: ["West", "East"], sort: "x", rows: [
      { id: "a", series: "West", x: 2, y: 4 }, { id: "b", series: "East", x: 2, y: 3 },
      { id: "c", series: "West", x: 1, y: -2 }, { id: "gap", series: "East", x: 3 },
      { id: "d", series: "East", x: 4, y: 6 }
    ]
  } },
  ...["GroupedBarChart", "StackedBarChart"].map(component => ({
    name: component + " horizontal", component, input: {
      version: 1, chart: component === "GroupedBarChart" ? "grouped-bar" : "stacked-bar", plot,
      data: { orientation: "horizontal", series: ["West", "East"],
        rows: [{ id: "A", values: [4, -2] }, { id: "B", values: [4, 6] }] }
    }
  })),
  { name: "scatter across pages", component: "Scatterplot", input: pagedScatter().nativeSource }
].map(sample => ({
  ...sample, engine: sample.input.kind ? "network" : sample.component === "Scatterplot" ? "scatter" : "static"
}))
