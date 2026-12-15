import { chartCapabilities } from "../packages/communication/capabilities.mjs"
import { chartFeedRequest } from "./chart-feed-requests.mjs"

// The portable form adds a version and solver name to a framework mount request.
// Word boxes are measured by the author so every consumer lays out the same text.
export const solverCharts = Object.fromEntries(chartCapabilities()
  .filter(entry => entry.owner === "solver")
  .map(({ component, profile: chart }) => {
    const [{ data, plot = { width: 360, height: 240 } }] = chartFeedRequest(chart)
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
export const solverReadingIds = {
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
