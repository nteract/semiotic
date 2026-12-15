import { chartCapabilities } from "../packages/communication/capabilities.mjs"
import { chartFeedRequest, recordCharts } from "./chart-feed-requests.mjs"

// The portable form adds a version and solver name to a framework mount request.
// Word boxes are measured by the author so every consumer lays out the same text.
const records = new Set(recordCharts.map(([id]) => id))
export const solverCharts = Object.fromEntries(chartCapabilities({ includeFrames: true })
  .filter(entry => entry.owner === "solver" || records.has(entry.profile))
  .map(({ component, profile: chart }) => {
    const [request] = chartFeedRequest(chart)
    if (records.has(chart)) return [component, { version: 1, chart, ...request }]
    const { data, plot = { width: 360, height: 240 } } = request
    if (chart === "geo-custom-chart") return [component, { version: 1, chart, data, plot, layout: { nodes: [
      { id: "island", shape: "polygon", rings: [[[20, 100], [105, 40], [155, 160], [28, 180]]] },
      { id: "port", shape: "path", points: [[160, 120], [280, 90]], stroke: 3 },
      { id: "port", shape: "point", x: 280, y: 90, radius: 13 }
    ] } }]
    // Exercise paging on distributions even when a group produces a single outline.
    if (chart === "violin") data.groups.push({ ...data.groups[0], id: "B" })
    return [component, { version: 1, chart, plot, data }]
  }))

// Independent expectations for the authored fixture, including reading order.
// A submitted knot, a rendered region copy and a node membership have different keys.
const key = (role, ...parts) => JSON.stringify([role, parts])
const ab = ["A", "B"]
const times = ["morning", "evening"]
const paths = role => ab.flatMap(s => times.map(id => JSON.stringify([role, [s], id])))
const bars = times.flatMap(t => ab.map(s => key("bar", t, s)))
const samples = ["0", "1", "2", "3"].map(id => key("sample", "A", id))
const panels = ["height", "weight", "age"]
const edges = ["ab", "bc", "ca"]
const seam = role => ["0", "1"].map(copy => key(role, "seam", copy))
const ids = (kind, keys) => keys.map(key => JSON.stringify([kind, ...key]))
const [clay, print, photo] = ["Clay", "Print", "Photo"]
const pairs = ids("pair", [[clay, print], [clay, photo], [print, photo]])
const [visit, make, teach] = ["Visit", "Make", "Teach"]
export const solverReadingIds = {
  GeoFrame: ["west", "east"], GeoCustomChart: ["island", "port"],
  IntersectionChart: ids("intersections", [[clay, print, photo], [clay, print], [clay, photo], [clay], [print], [photo]]),
  WeightedNetwork: pairs, WeightedMatrix: pairs,
  ParallelCoordinates: ids("parallel-coordinates", [[3,7,4], [6,1,3], [2,3,9], [8,4,2], [4,9,6], [7,6,8], [5,2,7], [9,8,5]]),
  TrajectoryChart: ids("trajectories", [[visit,make,teach], [visit,visit,make], [visit,make,visit], [make,teach,teach],
    [make,make,make], [visit,make,make], [make,visit,make]]),
  BubbleChart: ["North", "East", "South"], QuadrantChart: ["a", "b", "c"], CandlestickChart: ["Mon", "Tue", "Wed"],
  RadarChart: ["Plan A", "Plan B"],
  ScatterplotMatrix: panels.flatMap(x => panels.filter(y => x !== y).flatMap(y =>
    ["p", "q", "r"].map(id => JSON.stringify([x, y, id])))),
  BumpChart: paths("rank"), AreaChart: paths("area"), StackedAreaChart: paths("area"), MultiAxisLineChart: paths("series"),
  DifferenceChart: ["B", "A"].map(s => key("difference", "morning", s)),
  GroupedBarChart: bars, StackedBarChart: bars, SwimlaneChart: bars,
  LikertChart: ["against", "neutral", "for"].map(v => key("bar", "q", v)),
  DotPlot: samples, SwarmPlot: samples, BoxPlot: ["whisker", "quartiles", "lower", "upper", "median"].map(k => key(k, "A")),
  ViolinPlot: ab.map(id => key("density", id)), PieChart: ab.map(id => key("slice", id)),
  DonutChart: ab.map(id => key("slice", id)), GaugeChart: ["track", "reading"].map(k => key(k, "level")),
  FunnelChart: ab.map(id => key("stage", id)), WordCloud: ["B", "A"].map(id => key("word", id)),
  ChoroplethMap: seam("region"), FlowMap: seam("route"),
  ProportionalSymbolMap: ["east", "north"].map(id => key("symbol", id)),
  TileMap: ["0", "1"].flatMap(y => ["0", "1"].map(x => key("tile", "1", x, y, "0"))),
  DistanceCartogram: [...["1", "2", "3", "4"].map(k => key("cost-ring", k)), key("place", "east"), key("place", "north")],
  MotifBraidChart: [key("prefix", "A"), key("prefix", "A", "B"), key("prefix", "A", "C"),
    key("trajectory", "one"), key("trajectory", "two")],
  DependencyForestChart: [key("backbone", "ab"), key("backbone", "bc"), key("residual", "ca"),
    ...["A", "B", "C"].map(id => key("node", id))],
  ResolutionAtlasChart: [key("member", "4", "A", "A"), key("member", "4", "A", "B"), key("member", "4", "C", "C"),
    ...["2", "1"].flatMap(t => ["A", "B", "C"].flatMap(id => [key("membership", t, id), key("member", t, "A", id)]))],
  BoundaryLoomChart: [...edges.flatMap(id => ["edge-column", "source", "target"].map(role => key(role, id))),
    ...["4", "2", "1"].flatMap(t => edges.map(id => key(t === "4" && id !== "ab" ? "boundary" : "internal", id, t)))]
}

// Exercise the portable presentation boundary on each profile, including
// compound group IDs and individual readings on multi-observation paths.
export const styledCharts = Object.entries(solverCharts).map(([component, source]) => [component, {
  ...source, theme: "dark",
  ...(!records.has(source.chart) && { axes: { x: { ticks: 4 }, y: true },
    labels: { xLabel: "Across", yLabel: "Amount", y2Label: "Other" } }),
  styleRules: [{ when: { field: "id", eq: solverReadingIds[component][0] },
    style: { fill: "#e83571", opacity: 0.8 } }]
}])
