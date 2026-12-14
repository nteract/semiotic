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

export const nativeCharts = {
  ...networkCharts,
  LineChart: { version: 3, chart: "line", plot, rows },
  BarChart: { version: 3, chart: "bar", plot, rows: [
    { id: "A", category: "North", value: 4 }, { id: "B", category: "South", value: -2 }
  ] },
  ConnectedScatterplot: { version: 3, chart: "connected-scatterplot", plot, rows },
  Scatterplot: { version: 2, plot, idType: "string", capacity: 10,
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
