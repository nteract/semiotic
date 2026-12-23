import vocabulary from "./frame-vocabulary.json" with { type: "json" }
import intentVocabulary from "./intent-vocabulary.json" with { type: "json" }

// Each entry identifies an actual owner or recipe that the consumer test opens.
const profiles = [
  ["line-chart", "LineChart", "render", "line"],
  ["bar-chart", "BarChart", "render", "bar"],
  ["scatterplot", "Scatterplot", "render", "scatter"],
  ["connected-scatterplot", "ConnectedScatterplot", "render", "connected-scatterplot"],
  ["waterfall-chart", "WaterfallChart", "render", "waterfall"],
  ["heatmap", "Heatmap", "aggregate", "heatmap"],
  ["bubble-chart", "BubbleChart", "solver", "bubble"],
  ["quadrant-chart", "QuadrantChart", "solver", "quadrant"],
  ["candlestick-chart", "CandlestickChart", "solver", "candlestick"],
  ["scatterplot-matrix", "ScatterplotMatrix", "solver", "scatterplot-matrix"],
  ["bump-chart", "BumpChart", "solver", "bump", "solver mark readings"],
  ["area-chart", "AreaChart", "solver", "area", "solver mark readings"],
  ["difference-chart", "DifferenceChart", "solver", "difference", "solver mark readings"],
  ["stacked-area-chart", "StackedAreaChart", "solver", "stacked-area", "solver mark readings"],
  ["multi-axis-line-chart", "MultiAxisLineChart", "solver", "multi-axis-line", "solver mark readings"],
  ["grouped-bar-chart", "GroupedBarChart", "solver", "grouped-bar", "solver mark readings"],
  ["stacked-bar-chart", "StackedBarChart", "solver", "stacked-bar", "solver mark readings"],
  ["likert-chart", "LikertChart", "solver", "likert", "solver mark readings"],
  ["swimlane-chart", "SwimlaneChart", "solver", "swimlane", "solver mark readings"],
  ["dot-plot", "DotPlot", "solver", "dot", "solver mark readings"],
  ["swarm-plot", "SwarmPlot", "solver", "swarm", "solver mark readings"],
  ["box-plot", "BoxPlot", "solver", "box", "solver mark readings"],
  ["violin-plot", "ViolinPlot", "solver", "violin", "solver mark readings"],
  ["pie-chart", "PieChart", "solver", "pie", "solver mark readings"],
  ["donut-chart", "DonutChart", "solver", "donut", "solver mark readings"],
  ["gauge-chart", "GaugeChart", "solver", "gauge", "solver mark readings"],
  ["funnel-chart", "FunnelChart", "solver", "funnel", "solver mark readings"],
  ["choropleth-map", "ChoroplethMap", "solver", "choropleth", "solver mark readings"],
  ["proportional-symbol-map", "ProportionalSymbolMap", "solver", "proportional-symbol-map", "solver mark readings"],
  ["flow-map", "FlowMap", "solver", "flow-map", "solver mark readings"],
  ["tile-map", "TileMap", "solver", "tile-map", "solver mark readings"],
  ["distance-cartogram", "DistanceCartogram", "solver", "distance-cartogram", "solver mark readings"],
  ["word-cloud", "WordCloud", "solver", "word-cloud", "solver mark readings"],
  ["motif-braid-chart", "MotifBraidChart", "solver", "motif-braid", "solver mark readings"],
  ["dependency-forest-chart", "DependencyForestChart", "solver", "dependency-forest", "solver mark readings"],
  ["resolution-atlas-chart", "ResolutionAtlasChart", "solver", "resolution-atlas", "solver mark readings"],
  ["boundary-loom-chart", "BoundaryLoomChart", "solver", "boundary-loom", "solver mark readings"],
  ["radar-chart", "RadarChart", "solver", "radar"],
  ["histogram", "Histogram", "aggregate", "histogram"],
  ["force-directed-graph", "ForceDirectedGraph", "network", "force"],
  ["chord-diagram", "ChordDiagram", "network", "chord"],
  ["sankey-diagram", "SankeyDiagram", "network", "sankey"],
  ["process-sankey", "ProcessSankey", "network", "process"],
  ["tree-diagram", "TreeDiagram", "network", "tree"],
  ["treemap", "Treemap", "network", "treemap"],
  ["circle-pack", "CirclePack", "network", "circlepack"],
  ["orbit-diagram", "OrbitDiagram", "network", "orbit"],
  ["galton-board-chart", "GaltonBoardChart", "physics"],
  ["event-drop-chart", "EventDropChart", "physics"],
  ["unit-pile-chart", "UnitPileChart", "physics"],
  ["collision-swarm-chart", "CollisionSwarmChart", "physics"],
  ["packet-flow-chart", "PacketFlowChart", "physics"],
  ["flow-circuit-chart", "FlowCircuitChart", "physics"],
  ["process-flow-chart", "ProcessFlowChart", "physics"],
  ["gauntlet-chart", "GauntletChart", "physics"],
  ["crucible-chart", "CrucibleChart", "physics"],
  ["chain-reaction-chart", "ChainReactionChart", "physics"],
  ["physics-custom-chart", "PhysicsCustomChart", "physics"],
]
function questions(profile) {
  const available = ["overview", "table", "lookup"]
  if (!["difference", "flow-map"].includes(profile)) available.push("compare", "extreme")
  if (profile === "line") available.push("window-threshold")
  return available
}

export function chartCapabilities({ includeFrames = false } = {}) {
  const charts = profiles.map(([slug, component, owner, profile = component, unit]) => ({
    route: "/charts/" + slug, component, owner, profile,
    basis: { render: "render", solver: "render", aggregate: "aggregate", network: "layout", physics: "layout" }[owner],
    unit: unit ?? (profile === "scatterplot-matrix" ? "observations per panel" : { render: "retained rows", solver: "submitted rows", aggregate: "occupied bins", network: "node anchors", physics: "body positions" }[owner]),
    questions: questions(profile),
    relations: owner === "network",
    containment: owner === "network" && ["tree", "treemap", "circlepack", "orbit"].includes(profile),
    measures: owner === "network" || owner === "physics" ? "discover" : "columns",
    portableSource: profile === "line" || profile === "bar"
  }))
  if (includeFrames) for (const [component, profile, route] of [
    ["GeoFrame", "geo-frame", "/frames/geo-frame"], ["GeoCustomChart", "geo-custom-chart", "/reference/geo-frame#custom-geography"]
  ]) charts.push({
    route, component, owner: "solver", profile,
    basis: "render", unit: "geographic records", questions: ["overview", "table", "lookup"],
    relations: false, containment: false, measures: "columns", portableSource: false
  })
  if (includeFrames) for (const [profile, component, unit] of [
    ["intersections", "IntersectionChart", "exclusive intersections"],
    ["parallel-coordinates", "ParallelCoordinates", "distinct profiles"],
    ["trajectories", "TrajectoryChart", "complete paths"],
    ["weighted-matrix", "WeightedMatrix", "unordered pairs"],
    ["weighted-network", "WeightedNetwork", "unordered pairs"]
  ]) charts.push({
    route: "/reference/record-views#" + profile, component, owner: "aggregate", profile,
    basis: "aggregate", unit, questions: ["overview", "table", "lookup", "compare", "extreme"],
    relations: false, containment: false, measures: "columns", portableSource: false
  })
  if (includeFrames) for (const [component, profile, unit] of [
    ["Network", "network", "nodes and directed links"], ["Plot", "plot", "observations"]
  ]) charts.push({
    route: "/reference/custom-charts#" + profile, component, owner: "render", profile,
    basis: profile === "network" ? "layout" : "render", unit, questions: ["overview", "table", "lookup"],
    relations: false, containment: false, measures: "columns", portableSource: false
  })
  return charts
}

const intents = {
  measurements: "compare values", groups: "identify categories", sequences: "follow order",
  connections: "trace links", flows: "trace amounts", hierarchies: "inspect containment",
  places: "locate observations", dynamics: "inspect positions", parts: "compare shares",
  distributions: "inspect the distribution"
}
export function frameCapabilities() {
  return vocabulary.frames.map(({ id, question, requires }) => {
    if (!Object.hasOwn(intents, id)) throw Error("Frame is missing a communication intent: " + id)
    return { id, question, intent: intents[id], requires: [...requires] }
  })
}

/** The words a chart request's `intent` member accepts, read from the shipped vocabulary. */
export function intentCapabilities() {
  const { version, conditions, tasks, acts, strengths, sources, stakes, modalities } = intentVocabulary
  return {
    version,
    // A priority names a reading or a condition, in this order.
    aims: [
      ...vocabulary.frames.map(({ id, question }) => ({ id, kind: "reading", question })),
      ...conditions.map(({ id, question }) => ({ id, kind: "condition", question }))
    ],
    tasks: tasks.map(({ id, label, description, act, readings }) => ({ id, label, description, act, readings: [...readings] })),
    acts: acts.map(({ id, description }) => ({ id, description })),
    strengths: [...strengths], sources: [...sources], stakes: [...stakes], modalities: [...modalities]
  }
}

/** Explain the registered readings witnessed by a single layer. Declaration is an explicit origin. */
export function describeFrameReadings(report) {
  if (report?.version !== 1 || !["static", "network", "physics", "declared"].includes(report.origin) ||
      !Array.isArray(report.layers) || !Array.isArray(report.matches)) throw TypeError("Expected a v4 frame report")
  const facts = new Set(vocabulary.facts.map(f => f.id))
  const layers = new Map()
  for (const { id, facts: supplied } of report.layers) {
    if (typeof id !== "string" || !id.trim() || layers.has(id) || !Array.isArray(supplied) ||
        supplied.some(f => !facts.has(f)) || new Set(supplied).size !== supplied.length) throw TypeError("Invalid frame evidence")
    layers.set(id, new Set(supplied))
  }
  const readings = frameCapabilities().flatMap(({ id, intent, question, requires }) => {
    const witnesses = [...layers].filter(([, seen]) => requires.every(f => seen.has(f))).map(([layer]) => layer)
    return witnesses.length ? [{ frame: id, intent, question, layers: witnesses }] : []
  })
  if (report.matches.length !== readings.length || readings.some((r, i) => {
    const match = report.matches[i]
    return r.frame !== match?.frame || !Array.isArray(match.layers) || match.layers.length !== r.layers.length ||
      r.layers.some((layer, j) => layer !== match.layers[j])
  })) throw TypeError("Frame matches disagree with their layer evidence")
  return { origin: report.origin, readings }
}
