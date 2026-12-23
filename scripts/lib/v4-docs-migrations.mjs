// Review the reader's task explicitly. A matching component label can describe
// a different input, and a single view can serve several v3 update patterns.
import assert from "node:assert/strict"

const conversions = [
  ["LineChart", "line", "The converter produces a static line request for mountChart. Use lineBy to separate series and break the path at missing values.", true],
  ["BarChart", "bar", "Pass one row per category. For repeated categories choose the reduction with prepareV3Bars first.", true],
  ["Scatterplot", "scatter", "Use field names for position and size. Pass the result to Scatterplot from @semiotic/react/scatter. Check radius versus area scaling."],
  ["GroupedBarChart", "grouped-bar", "Map groupBy to series. Pass the converted data and plot to the grouped view and preserve series order across filters."],
  ["StackedBarChart", "stacked-bar", "Map stackBy to series. Pass the converted data and plot to the stacked view. Keep the denominator when showing shares."]
]

// Reuse the owner when only the delivery of observations or the field binding
// changes. Keep ordering, aggregation, geometry and interaction limits explicit.
const requests = [
  ["ForceDirectedGraph", "network", "Use mountNetwork with the force layout. Keep IDs stable for custom node marks, parallel edges and linked views. Check clearance after graph changes."],
  ["RealtimeLineChart", "line", "Push observations to the line. Declare series and seriesField for separate paths. Event-time ordering is limited to a single series."],
  ["RealtimeSwarmChart", "scatter", "Plot time on x and value on y. Coincident readings can overlap. For packed points within categories use SwarmPlot."],
  ["Histogram", "histogram", "Bin a measurement with xField. Count raw rows or sum pre-counted rows with valueField."],
  ["TemporalHistogram", "histogram", "Supply the bounded rows at creation. Bin timestamps with xField and choose the interval in the same time units."],
  ["RealtimeHistogram", "histogram", "Push observations into the configured bins. Choose a count or a supplied weight and check what remains after eviction."],
  ["Heatmap", "heatmap", "Declare numeric bins or ordered categories on each axis. Choose count, sum or mean for each cell."],
  ["RealtimeHeatmap", "heatmap", "Push time and value observations into the two configured axes. Keep the cell aggregation explicit."],
  ["WaterfallChart", "waterfall", "Supply signed changes in order. Use step spacing for categories or time spacing for observed times."],
  ["RealtimeWaterfallChart", "waterfall", "Push signed changes. Evicted changes carry into the opening balance. Enable connectors to show continuity."],
  ["ParallelCoordinatesRecipe", "parallel-coordinates", "Declare ordered dimensions with a domain for each axis and supply each record’s values in that order. Missing axes fail the batch."],

  ["AreaChart", "area", "Supply a measured series with a zero baseline. Replace the full frame on update."],
  ["StackedAreaChart", "stacked-area", "Keep series order stable. Check positive and negative layers separately before normalizing."],
  ["DifferenceChart", "difference", "Align two series by position. The band splits at linear crossings."],
  ["MultiAxisLineChart", "multi-axis-line", "Assign each series its own value scale. Label units so readers can distinguish the axes."],
  ["BumpChart", "bump", "Supply series over ordered observations for ranking. Check ties before relying on the order."],
  ["ConnectedScatterplot", "connected-scatterplot", "Give each point a unique ID. Use orderField for traversal order when the path can double back."],
  ["QuadrantChart", "quadrant", "Specify numeric thresholds. Custom quadrant labels and center lines still require v3."],
  ["BubbleChart", "bubble", "Supply a nonnegative size per point. Area encodes size. The radius follows its square root."],
  ["CandlestickChart", "candlestick", "Supply open, high, low and close for every row. Keep v3 for high-low ranges without a body."],
  ["ScatterplotMatrix", "scatterplot-matrix", "Use rows of measurements for paired panels and eight-bin diagonal histograms. Verify linked brushing separately."],
  ["LikertChart", "likert", "Order response bands and identify the neutral response to split around zero."],
  ["SwarmPlot", "swarm", "Pack identified observations into category bands while preserving the measurement. Time-positioned readings use the scatterplot."],
  ["BoxPlot", "box", "Supply grouped samples. Compare interpolated quartiles, Tukey whiskers and outliers with the previous summary."],
  ["ViolinPlot", "violin", "Supply grouped samples for mirrored Gaussian densities. Check smoothing before comparing shapes."],
  ["DotPlot", "dot", "Set category order explicitly when the previous view relied on automatic sorting."],
  ["PieChart", "pie", "Supply named parts of one total. Preserve the order of slices."],
  ["DonutChart", "donut", "Use proportional sectors with an inner radius. Treat custom center content as a separate presentation concern."],
  ["GaugeChart", "gauge", "Use the measured arc on a semicircular track. Keep v3 for a configurable needle and sweep."],
  ["FunnelChart", "funnel", "Supply successive stage widths in process order."],
  ["SwimlaneChart", "swimlane", "Keep subcategory order within each horizontal lane."],
  ["RadarChart", "radar", "Pivot long data into one row per polygon, with the same spoke order in every row."],
  ["WordCloud", "word-cloud", "Supply measured words and weights for horizontal packing. Check omissions and use a table for exact comparisons."],

  ["SankeyDiagram", "sankey", "Use forward weighted links. Keep time intervals in a process layout when elapsed time matters."],
  ["ChordDiagram", "chord", "Group directed values by pair. Arc size follows outgoing value and a ribbon collects both directions."],
  ["TreeDiagram", "tree", "Choose a depth tree or a cluster with aligned leaves. Check other orientations separately."],
  ["Treemap", "treemap", "Map the hierarchy to nodes and leaf values. Compare areas after a change of tiling."],
  ["CirclePack", "circlepack", "Size leaves by value and use enclosure for ancestry. Parent area includes packing space."],
  ["OrbitDiagram", "orbit", "Use rings to show a static hierarchy. Keep v3 for continuous orbital rotation."],
  ["MotifBraidChart", "motif-braid", "Group journeys by shared prefixes. Preserve IDs because overlapping motifs can include the same person."],
  ["DependencyForestChart", "dependency-forest", "Keep residual edges alongside the displayed backbone. Check required paths separately."],
  ["ChoroplethMap", "choropleth", "Supply closed region rings and preserve holes. Check the projection at date-line crossings."],
  ["ProportionalSymbolMap", "proportional-symbol-map", "Supply locations and values. Symbol area encodes the measure."],
  ["FlowMap", "flow-map", "Supply endpoints for great-circle paths. Keep v3 for moving particles."],
  ["DistanceCartogram", "distance-cartogram", "Supply measured travel costs from an origin. Distance from the center encodes cost along the initial bearing."]
]

const layouts = [
  ["ProcessSankey", "process", "Use the timed process layout for lanes and constant-width transfers. A forward Sankey would lose the time axis."],
  ["GaltonBoardChart", "GaltonBoardChart", "Assign measurements to bins before replay. Keep simulated turns separate from observed values."],
  ["EventDropChart", "EventDropChart", "Place events by window and use the watermark at arrival to identify late readings."],
  ["UnitPileChart", "UnitPileChart", "Break amounts into units and a remainder. Preserve the measured total for each group."],
  ["CollisionSwarmChart", "CollisionSwarmChart", "Keep the measured x position fixed and compare vertical placements. Disclose remaining overlap."],
  ["PacketFlowChart", "PacketFlowChart", "Choose units per packet for horizontal or vertical links. Preserve measured throughput separately."],
  ["ProcessFlowChart", "ProcessFlowChart", "Place work in ordered stage columns. Grouped completion rules still need the v3 application."],
  ["GauntletChart", "GauntletChart", "Apply named removals and read the surviving inventory and viability at each step."],
  ["CrucibleChart", "CrucibleChart", "Track ingredient and product IDs, amounts and loss across combines. Author playback separately."],
  ["ChainReactionChart", "ChainReactionChart", "Supply dependencies, lanes and completion states for readiness and depth. Schedule playback separately."]
]

// Keep related report entries searchable even where their semantics differ.
const retained = [
  ["BigNumber", "big-number", "Keep a value component for the number, units, comparison, target and thresholds. A chart layout adds no information."],
  ["MinimapChart", "minimap", "Keep the overview and detail on a shared viewport. Highlighting alone cannot set a range or provide keyboard zoom."],
  ["CalendarHeatmapRecipe", "calendar-heatmap", "A calendar recipe needs local day boundaries, a week start and a distinction between missing dates and zero. Numeric bins alone lose that structure."],
  ["RidgelinePlot", "ridgeline", "Compare ordered groups on a common density scale with explicit overlap. Independent area fills or mirrored violins change the reading."],
  ["FlowCircuitChart", "FlowCircuitChart", "Keep the atlas reader for interval replay, the time cursor and separate observed and modeled editions. The similarly named physics recipe positions queue gauges."]
]

const packages = {
  convert: "@semiotic/migrate/v3",
  feed: "@semiotic-experiment/chart-feeds",
  static: "@semiotic/static-host",
  scatter: "@semiotic/scatter-host"
}

function entryPoint(action, chart) {
  if (action === "retain") return {}
  if (action === "layout") {
    assert.equal(chart.surface, "Headless", chart.id)
    assert(["network", "physics"].includes(chart.owner), chart.id)
    return { api: chart.owner === "physics" ? "createPhysicsChart" : "createNetworkChart", module: packages.feed }
  }
  assert.equal(chart.outcomes["consumer-read-javascript"].state, "met", chart.id)
  if (action === "convert") return { api: "fromV3Chart", module: packages.convert }
  const module = chart.id === "scatter" ? packages.scatter
    : ["line", "bar", "connected-scatterplot"].includes(chart.id) ? packages.static : packages.feed
  return { api: chart.mount, module }
}

export function reviewMigrations(charts, tools) {
  const byId = new Map(charts.map(chart => [chart.id, chart]))
  const reviewed = new Map()
  for (const [action, rows] of Object.entries({ convert: conversions, request: requests, layout: layouts, retain: retained })) {
    for (const [name, id, guidance, wrapper] of rows) {
      const chart = byId.get(id)
      assert(chart, "Unknown migration destination " + id)
      assert(!reviewed.has(name), "Duplicate migration decision for " + name)
      if (name.startsWith("Realtime")) {
        assert.equal(chart.outcomes["consumer-push-javascript"].state, "met", "Missing live consumer test for " + name)
      }
      const route = { name, action, guidance, ...entryPoint(action, chart) }
      if (wrapper) route.wrapper = "@semiotic/react/v3"
      reviewed.set(name, { chart, route })
    }
  }
  // Preserve v3Names and schema order for existing search and JSON consumers.
  for (const chart of charts) {
    chart.v3Names = []
    chart.migrations = []
  }
  const views = new Set()
  for (const { function: { name } } of tools) {
    const decision = reviewed.get(name)
    assert(decision, "Review missing or duplicate v3 schema tool " + name)
    reviewed.delete(name)
    const { chart, route } = decision
    chart.v3Names.push(name)
    chart.migrations.push(route)
    if (route.action === "convert" || route.action === "request") views.add(chart.id)
  }
  assert.equal(reviewed.size, 0, "Stale migration decisions for " + [...reviewed.keys()].join(", "))
  return {
    tools: tools.length,
    browserTools: conversions.length + requests.length,
    browserViews: views.size,
    conversions: conversions.length,
    wrappers: conversions.filter(row => row[3]).length,
    requests: requests.length,
    layouts: layouts.length,
    retained: retained.length
  }
}
