// Coverage describes the v3 page as a whole. A Rust layout that returns marks
// still needs a view to provide the interactions of a mounted v3 component.
const experiment = "experiments/semiotic-4/"
const scatter = "packages/browser/src/types.ts"
const staticChart = "contracts/static-chart.md"
const rows = "packages/static-host/src/types.ts"
const counts = "packages/layout-feed/count.d.mts"
const time = "packages/layout-feed/time.d.mts"
const network = "contracts/network-families.md"
const flows = "contracts/network-author.md"
const physics = "verification/physics/README.md"
const animationGuide = { href: "/v4/reference/animation", label: "V4 animation API" }

function partial(evidence, available, remaining, related) {
  return { status: "partial", available, remaining, evidence: experiment + evidence, related }
}

function v3Only(remaining, evidence = "contracts/chart-updates.md") {
  return { status: "planned", remaining, evidence: experiment + evidence }
}

export const chartSupport = {
  "/charts/line-chart": partial(
    staticChart,
    "Mount a single numeric series with stable row IDs. Missing coordinates break the line. The SVG host accepts initial rows and later pushes, and includes keyboard navigation and a data table.",
    "Multiple series, smooth curves, confidence bands and custom point styling still use the v3 LineChart.",
  ),
  "/charts/bump-chart": v3Only(
    "Ranking series across observations, highlighting top ranks and sizing rank ribbons are available in v3.",
  ),
  "/charts/area-chart": v3Only(
    "Filled areas between a line and its baseline, ranged areas and gradient fills are available in v3.",
  ),
  "/charts/difference-chart": v3Only(
    "Comparing two series with differently colored bands on either side of each crossing is available in v3.",
  ),
  "/charts/stacked-area-chart": v3Only(
    "Stacking series, normalizing them to shares and drawing the resulting filled layers are available in v3.",
  ),
  "/charts/scatterplot": partial(
    scatter,
    "Plot identified numeric x/y records in SVG or Canvas. Initial rows, pushes, updates, selection, worker rendering and fixed snapshots are supported.",
    "Per-record color and size encodings, regression overlays and custom mark styling still use the v3 Scatterplot.",
  ),
  "/charts/connected-scatterplot": v3Only(
    "An ordered path through observations with point labels and an order accessor is available in the v3 ConnectedScatterplot. The v4 scatter host draws individual points.",
    scatter,
  ),
  "/charts/bubble-chart": v3Only(
    "Encoding a third measure as bubble size and showing categorical bubble colors require the v3 BubbleChart. The v4 scatter host uses a shared radius.",
    scatter,
  ),
  "/charts/heatmap": partial(
    counts,
    "The v4 count API returns counts in a fixed grid of numeric x/y bins, including the cells changed by a push.",
    "The value-weighted grid on this page, its color scale, cell labels and interaction require the v3 Heatmap. Applications draw their own v4 count cells.",
  ),
  "/charts/waterfall-chart": partial(
    time,
    "The waterfall API returns signed rectangles in arrival order, with configurable gap and increase/decrease colors. It carries the cumulative balance across window evictions.",
    "Applications draw the returned marks and supply axes and tooltips. The ready-to-mount WaterfallChart on this page and its field accessors are v3 APIs.",
  ),
  "/charts/scatterplot-matrix": v3Only(
    "Building a grid of pairwise scatterplots, drawing diagonal distributions and linking brushes across cells are available in v3.",
  ),
  "/charts/quadrant-chart": v3Only(
    "Quadrant thresholds, shaded regions and quadrant labels require the v3 QuadrantChart.",
    scatter,
  ),
  "/charts/multi-axis-line-chart": v3Only(
    "Independent value scales and axes for series expressed in different units require the v3 MultiAxisLineChart.",
    staticChart,
  ),
  "/charts/realtime-line-chart": partial(
    rows,
    "A regular v4 line chart accepts initial data and pushed rows through the same handle. Set capacity to retain the latest readings and use numeric time for x.",
    "Event-time watermarks, aggregation, configurable time direction and cursor styling on this page still use the v3 RealtimeLineChart.",
  ),
  "/charts/realtime-swarm-chart": partial(
    time,
    "The swarm API returns circles at each reading’s time and value, with category colors, configurable radius and a retained window. Coincident observations can overlap.",
    "Applications paint the points and provide interaction. The v3 component’s time orientation, log scale and custom point callbacks still require v3.",
  ),
  "/charts/realtime-waterfall-chart": partial(
    time,
    "The v4 waterfall API returns cumulative bar geometry for initial readings and pushes. Dropping an old reading carries its contribution into the next starting balance.",
    "The mounted chart, connector styling, directional time axes and tooltip callbacks shown here still use v3.",
  ),
  "/charts/realtime-heatmap": partial(
    counts,
    "Choose fixed numeric bins for time and value and push readings into a bounded window. The v4 count API reports changed cells as readings arrive or expire.",
    "The example’s cell painting, custom color scale, non-count aggregations and cursor overlays use v3.",
  ),
  "/charts/realtime-histogram": partial(
    counts,
    "The v4 count API maintains fixed-width bins over a bounded window. Each push reports the counts for just the bins that changed.",
    "Stacked categories, alternative aggregations, time-axis controls and the mounted bar renderer on this page still use v3.",
  ),
  "/charts/candlestick-chart": v3Only(
    "Open, high, low and close marks with rising and falling candle styles require the v3 CandlestickChart.",
  ),
  "/charts/bar-chart": partial(
    staticChart,
    "Mount a signed vertical bar per category with a zero baseline, string IDs, keyboard navigation and a data table. Initial rows and pushes share the same SVG host.",
    "Horizontal orientation, repeated categories, custom sort orders and per-category styling still use v3. A v4 bar request takes one row per category.",
  ),
  "/charts/stacked-bar-chart": v3Only(
    "Stacking several values inside a category and normalizing the stack to a percentage require the v3 StackedBarChart.",
    staticChart,
  ),
  "/charts/likert-chart": v3Only(
    "Diverging response bands, the neutral split and Likert category labels are available in v3.",
  ),
  "/charts/swarm-plot": v3Only(
    "The categorical beeswarm layout here requires the v3 SwarmPlot. The v4 time swarm places points at their measured coordinates, where they can overlap.",
    "examples/time-charts/README.md",
  ),
  "/charts/box-plot": v3Only(
    "Computing quartiles, whiskers and outliers and drawing a box per category are available in v3.",
  ),
  "/charts/histogram": partial(
    counts,
    "The v4 count API bins numeric samples using an explicit start, step and number of bins and reports updates as the retained window changes.",
    "The category facets, relative frequencies, brushing and mounted histogram renderer on this page still use v3.",
  ),
  "/charts/violin-plot": v3Only(
    "The mirrored distribution shape, density smoothing and interquartile overlays are available in v3.",
  ),
  "/charts/dot-plot": v3Only(
    "The categorical dot layout with ordered bands and category-aware axes requires the v3 DotPlot.",
  ),
  "/charts/pie-chart": v3Only(
    "Value-proportional pie sectors, angular controls and slice interaction require the v3 PieChart.",
  ),
  "/charts/donut-chart": v3Only(
    "Ring sectors with inner-radius control and center content require the v3 DonutChart.",
  ),
  "/charts/gauge-chart": v3Only(
    "The radial value indicator, threshold bands and gauge labels are available in v3.",
  ),
  "/charts/grouped-bar-chart": v3Only(
    "Placing several series side by side inside each category requires the v3 GroupedBarChart.",
    staticChart,
  ),
  "/charts/funnel-chart": v3Only(
    "Funnel stages and their decreasing-width geometry require the v3 FunnelChart.",
  ),
  "/charts/radar-chart": v3Only(
    "Mapping each category to a radial axis and connecting series into polygons requires the v3 RadarChart.",
  ),
  "/charts/swimlane-chart": v3Only(
    "Subcategory bars inside labeled lanes and coordinated lane brushing require the v3 SwimlaneChart.",
  ),
  "/charts/force-directed-graph": partial(
    network,
    "The force layout compares node positions and link routes and reports clearance. On graph updates, animation.highlight can mark arrivals and animation.stale can flag a quiet feed.",
    "The mounted graph, radius and edge-width accessors, and controls for force strength and simulation iterations still use v3.",
    animationGuide,
  ),
  "/charts/chord-diagram": partial(
    network,
    "The chord layout bundles both link directions into ribbons and preserves their record IDs. With animation.flow, particles follow each direction separately, including self-loops.",
    "Applications draw the returned scene. The mounted diagram’s pad angle, group width, custom labels and legend interaction still use v3.",
    animationGuide,
  ),
  "/charts/sankey-diagram": partial(
    flows,
    "Sankey layouts accept graph updates. Circular returns use top or bottom tracks or fade at the ends below a value or count cutoff. With animation.flow, particles follow the visible portions of each link, including separated return ports.",
    "Applications draw the scene. The v3 component’s orientation, alignment, sizing and interactive styling options are separate from the v4 layout goals.",
    animationGuide,
  ),
  "/charts/motif-braid-chart": v3Only(
    "Preparing motif occurrences and displaying their strands, provenance and selection requires the v3 atlas reader. V4’s general candidate ranker takes precomputed measurements.",
    network,
  ),
  "/charts/dependency-forest-chart": v3Only(
    "Preparing a dependency backbone, showing residual edges and collapsing branches require the v3 atlas reader. The v4 tree layout accepts a supplied hierarchy.",
    network,
  ),
  "/charts/resolution-atlas-chart": v3Only(
    "Preparing successive partitions of a graph and comparing group membership and cycle rank across panels requires the v3 Resolution Atlas reader.",
    network,
  ),
  "/charts/boundary-loom-chart": v3Only(
    "Drawing nodes as rows, edges as columns and the history of each edge’s group membership requires the v3 Boundary Loom reader.",
    network,
  ),
  "/charts/process-sankey": partial(
    flows,
    "The timed process layout compares lane orders, crossings and clearance for activity bands and constant-width transfers. With animation.flow, particles follow each transfer and can encode its value through particle rate or speed.",
    "Applications draw the returned scene and its motion frames. Curved, time-varying transfer ribbons and smooth interpolation between ribbon shapes still need a v4 renderer.",
    animationGuide,
  ),
  "/charts/tree-diagram": partial(
    network,
    "Tree, cluster, treemap, partition and circle-pack layouts accept parent IDs and preserve the hierarchy when comparing sibling orders. Tree and cluster minimize horizontal branch travel for the chosen leaf order. Set branchPlacement to centered to center each parent between its outer children.",
    "Convert nested children to parent IDs and draw the returned scene. The v3 orientation, label, edge-style and perspective controls still use v3.",
  ),
  "/charts/treemap": partial(
    network,
    "The treemap layout returns rectangles proportional to leaf values. Compare sibling order and rectangle shape using weighted goals.",
    "The mounted treemap and its nested child accessors, label modes, padding and interactive legend still use v3.",
  ),
  "/charts/circle-pack": partial(
    network,
    "The circle-pack layout returns disks with area proportional to leaf value and preserves enclosure within parent disks.",
    "The mounted hierarchy view, depth-based color, label callbacks and interactive legend still use v3.",
  ),
  "/charts/orbit-diagram": partial(
    network,
    "The orbit layout returns a static scene with children on rings centered on their parents. Layout goals can compare order and disk clearance.",
    "Continuous orbital rotation, perspective and the ready-to-mount OrbitDiagram on this page still use v3.",
  ),
  "/charts/choropleth-map": v3Only(
    "Projecting geographic regions, joining measures to areas and coloring their boundaries require the v3 ChoroplethMap.",
  ),
  "/charts/proportional-symbol-map": v3Only(
    "Placing value-scaled symbols at projected geographic coordinates requires the v3 ProportionalSymbolMap.",
  ),
  "/charts/flow-map": v3Only(
    "Geographic projection, great-circle routes and map navigation still require the v3 FlowMap. V4 can animate particles along a path an application has already projected into plot coordinates.",
    "contracts/animation.md",
  ),
  "/charts/distance-cartogram": v3Only(
    "Deforming geographic positions using measured travel costs and drawing reference rings require the v3 DistanceCartogram.",
  ),
  "/charts/tile-map": v3Only(
    "Loading basemap tiles and keeping their overlay marks aligned during pan and zoom require the v3 TileMap.",
  ),
  "/charts/word-cloud": v3Only(
    "Packing measured words with font sizes, rotations, masks and group hulls requires the v3 WordCloud.",
  ),
  "/charts/galton-board-chart": partial(
    physics,
    "The physics recipe maps measured values to bins and returns disk placements. The native sampler can also reproduce seeded mechanical turns and bin counts.",
    "The mounted board with playback, per-ball styling, hover and reference lines still uses v3.",
  ),
  "/charts/event-drop-chart": partial(
    physics,
    "The recipe puts events into time windows and classifies late arrivals using each event’s watermark at arrival. Its report preserves the event IDs.",
    "Live source rails, admission animation, clock callbacks and the interactive event ledger on this page still use v3.",
  ),
  "/charts/unit-pile-chart": partial(
    physics,
    "The measured recipe divides each row into full units and a remainder, preserves the amount by category and returns a disk placement for each unit.",
    "The mounted pile, mechanical example generator, color callbacks and playback controls still use v3.",
  ),
  "/charts/collision-swarm-chart": partial(
    physics,
    "The recipe holds each disk on the x coordinate derived from its measured value and compares vertical placements for separation.",
    "The mounted swarm and its per-row radius accessor, settle controls and hover callbacks still use v3.",
  ),
  "/charts/packet-flow-chart": partial(
    physics,
    "The physics recipe places identified packet bodies on horizontal or vertical links. Set unitsPerPacket to convert throughput into a packet count. Body positions support transitions and trails across updates.",
    "The mounted packet simulation, custom route paths and continuous emission of simulated bodies still use v3. For a visual stream of particles along a network edge, use the v4 animation.flow channel.",
    animationGuide,
  ),
  "/charts/flow-circuit-chart": partial(
    physics,
    "A separate v4 physics recipe takes modules, pipes and queue readings and returns positioned module gauges.",
    "The atlas component on this page takes a prepared circuit, an edition and a reading. Its time cursor, linked selections and rendered transfers still require v3.",
  ),
  "/charts/process-flow-chart": partial(
    physics,
    "The recipe takes measured work and stage names and places bodies in the columns of the authored stage sequence.",
    "Grouped completion, capacity callbacks, custom body marks and the mounted process view still use v3.",
  ),
  "/charts/gauntlet-chart": partial(
    physics,
    "The recipe applies named attachment removals and reports each surviving inventory, viability score and terminal column.",
    "The v3 component supplies gate choreography, tether drawing, crash detection and interactive playback.",
  ),
  "/charts/crucible-chart": partial(
    physics,
    "The recipe tracks ingredient and product IDs and amounts through combine events, including cumulative loss and the active mass balance.",
    "The phases, bonds, playback controls and observation callbacks on this page still use the mounted v3 chart.",
  ),
  "/charts/chain-reaction-chart": partial(
    physics,
    "The recipe takes dependencies, lanes and completion states and returns each task’s readiness and depth column.",
    "Schedule playback, progress accessors, blocker explanations and the mounted task view still use v3.",
  ),
  "/charts/physics-custom-chart": partial(
    physics,
    "The custom recipe takes identified disks, positions, velocities, fixed flags and alternative sites. It returns a trace and compares settled placements.",
    "JavaScript layout callbacks, arbitrary colliders, sensors and overlay marks on this page still use v3.",
  ),
  "/charts/big-number": v3Only(
    "Value formatting, comparison deltas, target meters and threshold states require the v3 BigNumber component.",
  ),
  "/frames/xy-frame": partial(
    "contracts/chart-updates.md",
    "V4 provides mounted scatter and line charts, plus count or time APIs for heatmap, histogram, waterfall and swarm data. These accept initial rows and later pushes.",
    "The configurable StreamXYFrame component, its family of XY scene builders and custom chart layers on this page still use v3.",
  ),
  "/frames/ordinal-frame": partial(
    staticChart,
    "A v4 bar chart can draw a signed value for each category, receive pushes and expose a navigable data table.",
    "The general StreamOrdinalFrame component, stacked or radial projections, distribution summaries and custom pieces still use v3.",
  ),
  "/frames/network-frame": partial(
    network,
    "The network API compares layouts, scores goals and accepts node and edge updates. Its animation frames track nodes by ID, follow directed links with particles and can texture adjacency-matrix cells.",
    "Applications supply the view. The mounted StreamNetworkFrame, custom layout plugins and pan, zoom and perspective controls on this page still use v3.",
    animationGuide,
  ),
  "/frames/geo-frame": v3Only(
    "The geographic frame, its projection and tile pipeline, and its map navigation events are available in v3.",
  ),
  "/frames/physics-frame": partial(
    "contracts/physics-frame.md",
    "The frame replays up to 64 identified disks on an integer board and compares terminal placements for eleven recipes. Animation frames can show a body’s trail across observed updates.",
    "The general v3 frame’s rendering layers, arbitrary shapes, sensors and custom simulation controllers still use v3.",
    animationGuide,
  ),
}
