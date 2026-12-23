// Coverage describes the v3 page as a whole. A Rust layout that returns marks
// still needs a view to provide the interactions of a mounted v3 component.
const experiment = "experiments/semiotic-4/"
const scatter = "packages/browser/src/types.ts"
const staticChart = "contracts/static-chart.md"
const chartUpdates = "contracts/chart-updates.md"
const network = "contracts/network-families.md"
const custom = { href: "/v4/reference/custom-charts", label: "Custom charts and network layouts" }
const flows = "contracts/network-author.md"
const physics = "crates/physics/src/lib.rs"
const animationGuide = { href: "/v4/reference/animation", label: "V4 animation API" }
const evidenceGuide = { href: "/v4/reference/semantic-scene", label: "Inspect navigation and render evidence" }
const furnitureGuide = { href: "/v4/reference/chart-furniture", label: "Axes, legends, themes and chart state" }
// What every chart-feeds mount shares, said once.
const tableSelection = " Choose a row in the live data table to select the same mark on the plot."
const shared = tableSelection + " The request takes a theme, style rules and an intent. The mount takes a tooltip function, and its handle reports what a reader hovers, focuses and selects. Radii and strokes follow the plot, and mode: \"sparkline\" sets the chart inside a line of text."
// What the line, bar and scatter hosts share with the chart-feeds mounts.
const small = tableSelection + " Axes, the legend and the drawn title can each be left out, radii and strokes follow the plot, and mode: \"sparkline\" sets the chart inside a line of text."
// What tree, chord, sankey, circle pack, orbit and treemap add.
const placed = " The request takes a plot, and the mount places the owner's layout in it."

function partial(evidence, available, remaining, related) {
  return { status: "partial", available, remaining, evidence: experiment + evidence, related }
}

const highlight = " Use legendInteraction: \"highlight\" to preview or lock several entries without changing totals. Use linkCharts() to follow their records into other views. Surviving names keep their colors on updates."
const categorical = new Set(["mountBump", "mountArea", "mountStackedArea", "mountDifference", "mountMultiAxisLine",
  "mountGroupedBar", "mountStackedBar", "mountLikert", "mountSwimlane", "mountPie", "mountDonut", "mountFunnel"])

function solverMount(name, behavior) {
  return partial("contracts/chart-solvers.md",
    name + " " + behavior + " and draws the result on Canvas, with the axes and legend the chart has. A pointer or keyboard selection reads the underlying data. The same data and plot can produce a native SVG and paged readings in Rust, Python, Node and MCP." + (categorical.has(name) ? highlight : "") + shared,
    "The v4 mount accepts complete solver frames and draws each at once. Accessors, a legend a reader can filter with, brushing and motion between frames still use the v3 component on this page.",
    furnitureGuide)
}

const mapGuide = { href: "/v4/reference/geo-frame", label: "Try GeoFrame and all five maps" }
function mapMount(name, behavior) {
  return partial("contracts/geo-frame.md", name + " " + behavior +
    ". The geo option adds a shared frame, named readings, contextual layers and an accessible data table." + shared,
    "The v3 page also uses its own accessor and styling APIs. Globe rotation and animated particles remain in v3.", mapGuide)
}

function v3Only(remaining, evidence = "contracts/chart-updates.md") {
  return { status: "planned", remaining, evidence: experiment + evidence }
}

export const chartSupport = {
  "/charts/line-chart": partial(
    "contracts/line-ingestion.md",
    "mountLine accepts x/y or time/value observations through initial data and push. Declare series and a seriesField for independent paths and gaps on one scale. For one series, use eventTime to order late arrivals and aggregate for tumbling or hopping windows. Each window records its contributing sample range. A tooltip, table or threshold question can expose a peak hidden by a plotted mean. Use any of the nine v3 curves. Set directLabel to name endpoints, fillArea to shade selected series to zero and zonedTime to label local dates with their offsets. Missing coordinates break the path. Set sort to “x” for stable ascending order within each continuous run. Use xExtent and yExtent to hold scales across updates, orderField for a separate sequence and direction on a linear path to mark the latest step when there is room. The same cue is available in native SVG and MCP PNG. A trend annotation fits a regression. An envelope connects supplied upper and lower bounds. The line uses Canvas by default and also supports SVG." + small,
    "Windowing multiple series and directional time axes still use v3.",
    evidenceGuide,
  ),
  "/charts/bump-chart": solverMount("mountBump",
    "ranks each series at successive observations"),
  "/charts/area-chart": solverMount("mountArea",
    "closes a measured series against the zero baseline"),
  "/charts/difference-chart": solverMount("mountDifference",
    "splits the band between two measured series at each linear crossing"),
  "/charts/stacked-area-chart": solverMount("mountStackedArea",
    "draws positive and negative layers, including normalized stacks"),
  "/charts/scatterplot": partial(
    scatter,
    "mountScatterplot accepts x/y or time/value observations, with optional source IDs, category colors and a fixed area or radius scale. Sized points report exact coincidences and keep missing sizes in the table. The example bins the drawn points with mountHeatmap and shows the order IDs in each cell. The correlation suggester checks default dot separation and identifies the first conflicting pair. The refund diamond keeps its ID after a correction. Use symbolBy and symbolMap for categories or return a named shape or polygon from customMark. Pass regression to scatterAnnotations for linear, polynomial or LOESS trends. The chart accepts initial data and pushes." + small,
    "Use v3 for arbitrary SVG paths and callbacks that draw directly into a graphics context.",
    evidenceGuide,
  ),
  "/charts/connected-scatterplot": partial(
    chartUpdates,
    "mountConnectedScatterplot connects finite x/y points in arrival order or by orderField. Share the line chart’s point annotations, xExtent, yExtent and optional frozen direction cue. Native SVG and MCP PNG also support the cue. React, Vue and Angular export ConnectedScatterplot from /line. The line owner paints the path and a source mark for each point. Initial rows and later pushes share that chart, and a bounded window keeps the newest points." + small,
    "Function accessors and automatic color gradients by order still use v3.",
  ),
  "/charts/bubble-chart": partial(
    "contracts/chart-updates.md",
    "mountBubble paints one disk per row on Canvas. Radius follows the square root of the size measure. The table gives each point’s ID, coordinates and original size. Initial rows and a later push share the chart. A push replaces the whole frame. The chart draws both axes." + shared,
    "Custom size accessors, color by category with a legend, regression lines and brush still use v3.",
    furnitureGuide,
  ),
  "/charts/heatmap": partial(
    chartUpdates,
    "mountHeatmap draws numeric bins or named categories on each axis. Supply initial records or push more to count observations, sum values or show their mean per cell. With idField, binTrace reports each cell’s source IDs, values and omitted inputs. A selected cell follows both intervals as a trailing grid moves. The chart draws both axes, and a theme sets the color ramp." + shared,
    "Cell values can be shown with showValues. A legend for the color ramp, tick formats and the other archived label options stay in v3.",
  ),
  "/charts/waterfall-chart": partial(
    chartUpdates,
    "mountWaterfall draws signed changes at successive steps or observation times from initial records and later pushes. When a bounded window drops a row, its change remains in the starting balance. Set connectors to draw the gap between consecutive retained bars at the balance they share. The chart draws both axes." + shared,
    "Custom connector color and width, time-axis orientations and tick formats of the archived examples use v3.",
  ),
  "/charts/scatterplot-matrix": partial(
    chartUpdates,
    "mountScatterplotMatrix paints off-diagonal points and eight-bin diagonal histograms on Canvas. The table identifies each point and names the two fields and values for its panel. Initial rows and a later push share the chart. A push replaces the whole frame. The chart names each series along the bottom and left edges." + shared,
    "Color by category with a legend, cell size and gap, point radius, diagonal density and brush still use v3.",
    furnitureGuide,
  ),
  "/charts/quadrant-chart": partial(
    chartUpdates,
    "mountQuadrant paints four rectangles at a numeric threshold and one point per row on Canvas. The table identifies each point and gives its source coordinates. Initial rows and a later push share the chart. A push replaces the whole frame. The chart draws both axes." + shared,
    "Custom accessors, quadrant labels, center lines, point size, color by category with a legend and authored annotations still use v3.",
    furnitureGuide,
  ),
  "/charts/multi-axis-line-chart": solverMount("mountMultiAxisLine",
    "returns a measured path and an independent value scale for each series"),
  "/charts/candlestick-chart": partial(
    chartUpdates,
    "mountCandlestick paints a high-low wick and an open-close body for each row on Canvas. The table gives the session, x coordinate and all four prices. Initial rows and a later push share the chart. A push replaces the whole frame. The chart draws both axes, and a theme colors rises and falls." + shared,
    "Custom accessors, high/low range mode, body width and authored annotations still use v3.",
    furnitureGuide,
  ),
  "/charts/bar-chart": partial(
    staticChart,
    "Mount a signed bar per category with a zero baseline, string IDs, keyboard navigation and a data table. Set orientation to horizontal or vertical. Rank by signed value (value-asc or value-desc) or size of change (magnitude-asc or magnitude-desc). A push keeps arrival order for eviction and display order for reading. Use styleRules to highlight categories. The suggester prefers the table for unequal bar endpoints less than a pixel apart. Initial rows and pushes share the same Canvas host. The renderer option also supports SVG." + small,
    "Supply one row per category. Aggregate repeated categories explicitly before mounting. Custom sort callbacks require preordered rows.",
    evidenceGuide,
  ),
  "/charts/stacked-bar-chart": solverMount("mountStackedBar",
    "accumulates gains and losses separately in horizontal or vertical stacks. Normalize by the sum of absolute values in each category"),
  "/charts/likert-chart": solverMount("mountLikert",
    "lays out ordered response bands and splits a neutral category around zero"),
  "/charts/swarm-plot": solverMount("mountSwarm",
    "packs identified disks in vertical, horizontal or radial categories with optional fixed value limits"),
  "/charts/box-plot": solverMount("mountBox",
    "computes grouped quartiles, a median and Tukey whiskers with configurable outliers. Use prepareBoxPlot to trace each reading. The solver accepts horizontal or radial orientation and fixed value limits"),
  "/charts/histogram": partial(
    chartUpdates,
    "mountHistogram bins numeric values or timestamps, with optional grouped or stacked categories. Initial data and pushes can count observations, sum a field or compute a mean in each bin. With idField, binTrace links each bar to its contributing rows and reports omissions. On a moving grid, selection follows the same interval and group until it leaves the chart. The chart draws both axes and a legend for its categories." + shared,
    "Faceting, relative-frequency axes, tick formats, brushing and different bin widths along one time axis (xZones) remain available in v3.",
  ),
  "/charts/violin-plot": solverMount("mountViolin",
    "computes a mirrored Gaussian density in each category with optional quartile and median overlays, fixed value limits and horizontal or radial orientation"),
  "/charts/dot-plot": solverMount("mountDot",
    "positions observations on vertical, horizontal or radial category bands with optional fixed value limits"),
  "/charts/pie-chart": solverMount("mountPie",
    "computes sectors in proportion to the named values"),
  "/charts/donut-chart": solverMount("mountDonut",
    "computes value-proportional sectors with a chosen inner radius"),
  "/charts/gauge-chart": solverMount("mountGauge",
    "returns a semicircular track and the arc representing the measured value"),
  "/charts/grouped-bar-chart": solverMount("mountGroupedBar",
    "places series side by side within each category, horizontally or vertically"),
  "/charts/funnel-chart": solverMount("mountFunnel",
    "connects successive stage widths in authored order"),
  "/charts/radar-chart": partial(
    chartUpdates,
    "mountRadar paints one closed polygon per row and a spoke for each series on Canvas. The table names the row and gives the value at every spoke. Initial rows and a later push share the chart. A push replaces the whole frame. The chart names each spoke and lists its rows in a legend." + highlight + shared,
    "Point radius, a fixed value extent, value labels along the spokes and authored annotations still use v3.",
    furnitureGuide,
  ),
  "/charts/swimlane-chart": solverMount("mountSwimlane",
    "places subcategory bars in horizontal lanes"),
  "/charts/force-directed-graph": partial(
    "contracts/custom-charts.md",
    "mountNetwork uses the force solver by default. Set radius and edgeWidth with a number, field or function. Supply a nodeMark or edgeMark to change individual shapes. Enable zoomable to explore nodes and links." + shared,
    "Interactive simulation forces, node dragging and iteration controls still use v3.",
    custom,
  ),
  "/charts/chord-diagram": partial(
    network,
    "mountChord paints grouped arcs and ribbons on Canvas. An arc's angle follows outgoing value, and one ribbon collects both directions. relations(id) lists each directed transfer that touches a group. The plot is one tab stop; arrow keys move a cursor over the groups." + shared + placed,
    "Pad angle, group width, custom labels, a legend and flow particles still use v3 or the unmounted owner. The mounted marks are not SVG elements.",
    animationGuide,
  ),
  "/charts/sankey-diagram": partial(
    flows,
    "mountSankey paints the forward Sankey scene on Canvas. Each node is a rectangle and each forward link is a stroke whose width follows its value. The plot is one tab stop; arrow keys move a cursor over the nodes and links." + shared + placed,
    "Circular returns, orientation, alignment, interactive styling and flow particles still use v3 or the unmounted owner. The mounted marks are not SVG elements.",
    animationGuide,
  ),
  "/charts/motif-braid-chart": solverMount("mountMotifBraid",
    "shares geometry for trajectory prefixes and preserves contributing IDs"),
  "/charts/dependency-forest-chart": solverMount("mountDependencyForest",
    "selects a directed backbone and identifies residual edges"),
  "/charts/resolution-atlas-chart": solverMount("mountResolutionAtlas",
    "tracks threshold components and cycle rank across panels"),
  "/charts/boundary-loom-chart": solverMount("mountBoundaryLoom",
    "positions edge columns and records membership at each threshold"),
  "/charts/process-sankey": partial(
    flows,
    "The timed process layout compares lane orders, crossings and clearance for activity bands and constant-width transfers. With animation.flow, particles follow each transfer and can encode its value through particle rate or speed.",
    "Applications draw the returned scene and its motion frames. Curved, time-varying transfer ribbons and smooth interpolation between ribbon shapes still need a v4 renderer.",
    animationGuide,
  ),
  "/charts/tree-diagram": partial(
    network,
    "mountTree paints a tree or a cluster on Canvas. Pass layout: \"cluster\" to align every leaf; omission paints the depth tree. Each parent link is a straight branch, and each node is a disk. The plot is one tab stop; arrow keys move a cursor over the nodes." + shared + placed,
    "branchPlacement, orientation, label callbacks, edge style, perspective and motion still use v3 or the unmounted owner. The mounted marks are not SVG elements.",
  ),
  "/charts/treemap": partial(
    network,
    "mountTreemap paints leaf rectangles from the treemap owner. The treemap layout returns rectangles proportional to leaf values. Set tiling.mode to \"adaptive\" to compare binary cuts, strips and windmills for a reading task in the requested plot. networkStability() measures how far matching leaves move and how much their areas change between layouts." + shared + placed,
    "Nested child accessors, label modes, padding and the interactive legend still use v3.",
    { href: "/v4/reference/temporal-stability", label: "Measure change between treemaps" },
  ),
  "/charts/circle-pack": partial(
    network,
    "mountCirclePack paints every disk from the circle-pack owner on Canvas. Leaf area follows the leaf value, and a parent disk encloses its children. The plot is one tab stop; arrow keys move a cursor over the disks." + shared + placed,
    "Depth-based color, label callbacks, the interactive legend and motion still use v3. The mounted marks are not SVG elements.",
  ),
  "/charts/orbit-diagram": partial(
    network,
    "mountOrbit paints the static orbit on Canvas. Each parent draws a ring, each child sits on that ring, and each parent link is a straight branch. The plot is one tab stop; arrow keys move a cursor over the nodes." + shared + placed,
    "Continuous orbital rotation, perspective, disk-clearance scaling and motion still use v3 or the unmounted owner. The mounted marks are not SVG elements.",
  ),
  "/charts/choropleth-map": mapMount("mountChoropleth",
    "projects closed region rings with holes and splits date-line crossings"),
  "/charts/proportional-symbol-map": mapMount("mountProportionalSymbolMap",
    "projects locations and scales symbol area to the source value"),
  "/charts/flow-map": mapMount("mountFlowMap",
    "samples great-circle routes and splits paths at the date line"),
  "/charts/distance-cartogram": mapMount("mountDistanceCartogram",
    "places destinations by initial bearing and measured travel cost"),
  "/charts/tile-map": mapMount("mountTileMap",
    "returns visible XYZ tile coordinates and wrapped world-copy rectangles"),
  "/charts/word-cloud": solverMount("mountWordCloud",
    "packs measured horizontal words at weight-scaled sizes"),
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
    "contracts/custom-charts.md",
    "Mounted scatter, line, heatmap, histogram and waterfall charts accept initial rows and later pushes. Use mountPlot to adjust their positions or draw custom geometry.",
    "The full StreamXYFrame plugin lifecycle remains in v3.",
    custom,
  ),
  "/frames/ordinal-frame": partial(
    "contracts/custom-charts.md",
    "mountPlot accepts a categorical field on either axis. Draw custom marks with a band scale, table, legend and linked selection.",
    "Use a dedicated solver for a stack, distribution or radial projection. The full StreamOrdinalFrame component remains in v3.",
    custom,
  ),
  "/frames/network-frame": partial(
    "contracts/custom-charts.md",
    "mountNetwork accepts force, radial, arc, supplied positions and a layout function. Render composite marks on Canvas or SVG with pan, zoom and linked records.",
    "The full StreamNetworkFrame plugin lifecycle, perspective and simulation controls remain in v3.",
    custom,
  ),
  "/frames/geo-frame": partial("contracts/geo-frame.md",
    "GeoFrame projects areas, routes and symbols together. Use named endpoints, update records by ID, fit across the date line, and pan and zoom a Mercator or equirectangular map. XYZ tiles share the Mercator viewport." + shared,
    "Globe rotation, additional projections, particle trails and raw custom SVG overlays still use the archived component.", mapGuide),
  "/frames/physics-frame": partial(
    "contracts/physics-frame.md",
    "The frame replays up to 64 identified disks on an integer board and compares terminal placements for eleven recipes. Animation frames can show a body’s trail across observed updates.",
    "The general v3 frame’s rendering layers, arbitrary shapes, sensors and custom simulation controllers still use v3.",
    animationGuide,
  ),
}
