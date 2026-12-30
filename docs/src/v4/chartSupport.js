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
const tickWords = " Supply format.x or format.y in the browser options to name ticks. Use units for portable output."
const nodeWords = " Set nodeLabel in the browser options to name incoming nodes. For snapshots supply label on each node."

function partial(evidence, available, remaining, related) {
  return { status: "partial", available, remaining, evidence: experiment + evidence, related }
}

const highlight = " Use legend: { interaction: \"highlight\" } to preview or lock several entries without changing totals. Use linkCharts() to follow their records into other views. Surviving names keep their colors on updates."
const filter = " Use legend: { interaction: \"filter\" } to let a reader take entries out of the drawing, which is solved again from the rest."
const categorical = new Set(["mountBump", "mountArea", "mountStackedArea", "mountDifference", "mountMultiAxisLine",
  "mountGroupedBar", "mountStackedBar", "mountLikert", "mountSwimlane", "mountPie", "mountDonut", "mountFunnel"])

const brush = " Set brush: true on its numeric axis to let a reader mark a range with a pointer or the keyboard. The application reads state().brushed in the units of the axis. Link the chart with linkCharts() and a brush option to mark the brushed rows in other charts and veil the rest."
const brushable = new Set(["mountBump", "mountArea", "mountStackedArea", "mountDifference", "mountMultiAxisLine", "mountGroupedBar",
  "mountStackedBar", "mountLikert", "mountSwimlane", "mountDot", "mountSwarm", "mountBox", "mountViolin"])

function solverMount(name, behavior) {
  const filters = categorical.has(name) && name !== "mountDifference"
  const brushes = brushable.has(name)
  const v3 = ["Accessors", ...(filters ? [] : ["a legend a reader can filter with"]), ...(brushes ? [] : ["brushing"])]
  return partial("contracts/chart-solvers.md",
    name + " " + behavior + " and draws the result on Canvas, with the axes and legend the chart has. A pointer or keyboard selection reads the underlying data. Set animation: true for an entrance and call push(data) to animate to the next complete frame. The same data and plot can produce a native SVG and paged readings in Rust, Python, Node and MCP." + (categorical.has(name) ? highlight + (filters ? filter : "") : "") + (brushes ? brush : "") + shared,
    new Intl.ListFormat("en").format(v3) + " still require the v3 component." + (brushes ? " A brush on one chart does not dim the marks outside it." : ""),
    furnitureGuide)
}

const mapGuide = { href: "/v4/reference/geo-frame", label: "Try GeoFrame and all five maps" }
function mapMount(name, behavior) {
  return partial("contracts/geo-frame.md", name + " " + behavior +
    ". Set animation: true to move symbols and fade changed map boundaries and routes on a push. The geo option adds a shared frame, six projections including a globe, named readings, contextual layers and an accessible data table." + shared,
    "The v3 page also uses its own accessor and styling APIs.", mapGuide)
}

export const chartSupport = {
  "/charts/line-chart": partial(
    "contracts/line-ingestion.md",
    "mountLine accepts x/y or time/value observations through initial data and push. Declare series and a seriesField for independent paths and gaps on one scale. For one series, use eventTime to order late arrivals and aggregate for tumbling or hopping windows. Each window records its contributing sample range. A tooltip, table or threshold question can expose a peak hidden by a plotted mean. Use any of the nine v3 curves. Set directLabel to name endpoints, fillArea to shade selected series to zero and zonedTime to label local dates with their offsets. Missing coordinates break the path. Set sort to “x” for stable ascending order within each continuous run. Set axes.x.extent and axes.y.extent to hold scales across updates, orderField for a separate sequence and direction on a linear path to mark the latest step when there is room. The same cue is available in native SVG and MCP PNG. A trend annotation fits a regression. An envelope connects supplied upper and lower bounds. The line uses Canvas by default and also supports SVG. Set axes.x.brush to brush along x. A line that is fed as it goes takes the brush while empty." + small,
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
    "mountScatterplot accepts x/y or time/value observations, with optional source IDs, category colors and a fixed area or radius scale. Sized points report exact coincidences and keep missing sizes in the table. The example bins the drawn points with mountHeatmap and shows the order IDs in each cell. The correlation suggester checks default dot separation and identifies the first conflicting pair. The refund diamond keeps its ID after a correction. Use symbolBy and symbolMap for categories or return a named shape or polygon from customMark. Pass regression to scatterAnnotations for linear, polynomial or LOESS trends. The chart accepts initial data and pushes. Set brush: true on both axes to draw a rectangle. The points under it are still read and selected." + small,
    "A brush on one chart does not dim the points outside it. Use v3 for arbitrary SVG paths and callbacks that draw directly into a graphics context.",
    evidenceGuide,
  ),
  "/charts/connected-scatterplot": partial(
    chartUpdates,
    "mountConnectedScatterplot connects finite x/y points in arrival order or by orderField. Share the line chart’s point annotations, axis extents and optional frozen direction cue. Native SVG and MCP PNG also support the cue. React, Vue and Angular export ConnectedScatterplot from /line. The line owner paints the path and a source mark for each point. Initial rows and later pushes share that chart, and a bounded window keeps the newest points. Set brush: true on both axes to draw a rectangle." + small,
    "Function accessors and automatic color gradients by order still use v3.",
  ),
  "/charts/bubble-chart": partial(
    "contracts/chart-updates.md",
    "mountBubble paints one disk per row on Canvas. Radius follows the square root of the size measure. The table gives each point’s ID, coordinates and original size. A category on each row colors the points and gives them a legend that can highlight them or take them out of the drawing. Initial rows and a later push share the chart. A push replaces the whole frame. The chart draws both axes. Set brush: true on both to draw a rectangle with a pointer or set it with the keyboard. Set animation: true for keyed transitions between data frames." + shared,
    "Custom size accessors and regression lines still use v3. A brush on one chart does not dim the points outside it.",
    furnitureGuide,
  ),
  "/charts/heatmap": partial(
    chartUpdates,
    "mountHeatmap draws numeric bins or named categories on each axis. Supply initial records or push more to count observations, sum values or show their mean per cell. With idField, binTrace reports each cell’s source IDs, values and omitted inputs. A selected cell follows both intervals as a trailing grid moves. The chart draws both axes, and a theme sets the color ramp. With legend: true it lists all five stops above the plot, wrapping when needed. Use units for dates or currency on numeric bins and currency on summed or averaged values. On numeric bins, brush: true on both axes marks whole cells." + tickWords + shared,
    "Cell values can be shown with showValues. A continuous ramp legend and the other archived label options stay in v3.",
  ),
  "/charts/waterfall-chart": partial(
    chartUpdates,
    "mountWaterfall draws signed changes at successive steps or observation times from initial records and later pushes. When a bounded window drops a row, its change remains in the starting balance. Set connectors on the mount or view.connectors in a native request to join adjacent bars at their shared balance. Set units.value for a common currency on changes and balances and units.x for UTC or local times on timed steps. Set axes.y.brush to brush the running total, and axes.x.brush when the steps are times." + tickWords + shared,
    "Custom connector color and width and additional time-axis orientations use v3.",
  ),
  "/charts/scatterplot-matrix": partial(
    chartUpdates,
    "mountScatterplotMatrix composes linked charts: a plot for each pair of fields and a histogram of each field on the diagonal, on one lattice of shared axes. One legend, one summary and one table of the source rows serve every panel. Hovering or focusing a point or a bar marks its rows in every panel, and a row of the table pins them. Set brush to crossfilter, intersect or union to let a reader brush any panel with a pointer or the keyboard. The rows inside are marked in the other panels, the rest are veiled, and state() lists the rows that pass. A category on each row colors the points and gives them a legend that highlights them or takes them out of the drawing. New rows within the same fields and bins are drawn in place, and brushes survive new rows, new limits and a new theme. checkpoint() saves the brushes. The request takes a theme, style rules and an intent. The mount takes a tooltip function and a format for each field, and its handle reports what a reader highlights, brushes and hides. Set animation: true to crossfade complete drawings on a push.",
    "A matrix takes up to six fields and 30,000 points across its plots, and is not drawn inside a line of text. Cell size and gap, point radius and diagonal density still use v3. The native SVG and MCP renderings draw the panels without the links.",
    furnitureGuide,
  ),
  "/charts/quadrant-chart": partial(
    chartUpdates,
    "mountQuadrant paints four rectangles at a numeric threshold and one point per row on Canvas. The table identifies each point and gives its source coordinates. Set data.pointRadius to reserve space for each disk. Name the regions, draw the center lines and color points by category with a legend. Initial rows and a later push share the chart. A push replaces the whole frame. The chart draws both axes. Set brush: true on either to mark a range. Set animation: true for keyed transitions between data frames." + shared,
    "Custom accessors, region colors and authored annotations still use v3.",
    furnitureGuide,
  ),
  "/charts/multi-axis-line-chart": solverMount("mountMultiAxisLine",
    "returns a measured path and an independent value scale for each series"),
  "/charts/candlestick-chart": partial(
    chartUpdates,
    "mountCandlestick paints a high-low wick and an open-close body for each row on Canvas. The table gives the session, x coordinate and all four prices. Set data.bodyWidth to cap the candle width in pixels. Rows with only a high and a low are drawn as ranges. Initial rows and a later push share the chart. A push replaces the whole frame. The chart draws both axes, and a theme colors rises and falls. Set axes.x.brush for a range of sessions, axes.y.brush for prices, or both. Set animation: true for keyed transitions between data frames." + shared,
    "Custom accessors and authored annotations still use v3.",
    furnitureGuide,
  ),
  "/charts/bar-chart": partial(
    staticChart,
    "Mount a signed bar per category with a zero baseline, string IDs, keyboard navigation and a data table. Set orientation to horizontal or vertical. Rank by signed value (value-asc or value-desc) or size of change (magnitude-asc or magnitude-desc). A push keeps arrival order for eviction and display order for reading. Use styleRules to highlight categories. The suggester prefers the table for unequal bar endpoints less than a pixel apart. Initial rows and pushes share the same Canvas host. The renderer option also supports SVG. Set brush: true on the value axis to mark a range of values." + small,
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
    "mountHistogram bins numeric values or timestamps, with optional grouped or stacked categories. Initial data and pushes can count observations, sum a field or compute a mean in each bin. With idField, binTrace links each bar to its contributing rows and reports omissions. On a moving grid, selection follows the same interval and group until it leaves the chart. The chart draws both axes and a legend for its categories. Set units.x to show dates or currency on bins, or units.value for summed or averaged amounts. Set axes.x.brush to brush along the bins, with the ends on their edges." + tickWords + shared,
    "Faceting, relative-frequency axes and different bin widths along one time axis (xZones) remain available in v3.",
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
    "places the needle and rounded fill on a shared scale with labeled ticks and optional reference needles"),
  "/charts/grouped-bar-chart": solverMount("mountGroupedBar",
    "places series side by side within each category, horizontally or vertically"),
  "/charts/funnel-chart": solverMount("mountFunnel",
    "connects successive stage widths in authored order"),
  "/charts/radar-chart": partial(
    chartUpdates,
    "mountRadar paints one closed polygon per row and a spoke for each series on Canvas. The table names the row and gives the value at every spoke. Initial rows and a later push share the chart. A push replaces the whole frame. The chart names each spoke and lists its rows in a legend. Set animation: true for keyed transitions between data frames." + highlight + shared,
    "Point radius, a fixed value extent, value labels along the spokes and authored annotations still use v3.",
    furnitureGuide,
  ),
  "/charts/swimlane-chart": solverMount("mountSwimlane",
    "places subcategory bars in horizontal lanes"),
  "/charts/force-directed-graph": partial(
    "contracts/custom-charts.md",
    "mountNetwork uses the force solver by default. Arc and radial layouts also work in all ten environments. Set nodeLabels to label the built-in disks. Set radius and edgeWidth with a number, field or function. Supply a nodeMark or edgeMark to change individual shapes. Enable zoomable to explore nodes and links. Enable draggable to pin nodes. Set simulation to adjust link distance, strength, repulsion and iteration count. Use chart.simulation to pause, step or restart. Press L and N to follow links from the keyboard." + shared,
    "A layout returning a complete drawing controls its own positions.",
    custom,
  ),
  "/charts/chord-diagram": partial(
    network,
    "mountChord paints grouped arcs and ribbons on Canvas. Use padAngle for the gap in radians, groupWidth for ring thickness and nodeLabels for names. An arc's angle follows outgoing value, and one ribbon collects both directions. Use animation.flow to show both directions. relations(id) lists each directed transfer that touches a group. The plot is one tab stop; arrow keys move a cursor over the groups. L steps through a group's transfers and N goes to the group at the other end. Set animation to move matching connections and fade whole layouts when the connections change." + nodeWords + shared + placed,
    "Mounted chord diagrams draw on Canvas and use group names in place of a legend.",
    animationGuide,
  ),
  "/charts/sankey-diagram": partial(
    flows,
    "mountSankey draws horizontal or vertical flows. Use animation.flow for particles. Set orientation, nodeLabels, nodeAlign and edgeColorBy (source, target or gradient) to guide reading. Pass routing to include circular returns. After routing.maxFullLinks full returns (four by default), matching ends fade out and back in. The plot is one tab stop; arrow keys move a cursor over the nodes and links. With transitions enabled, matching bands move between layouts." + nodeWords + shared + placed,
    "Native SVG exports preserve the gradients and return rails. Particles run in the browser.",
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
    "mountProcess draws stock as a band that grows on arrival, shrinks on departure and has gaps when empty. Curved transfers carry their amount between the two event times. Hover a band to read the stock held there. Set orientation to vertical for time flowing downward. Set taper to narrow transfers toward arrival. The table lists every transfer with its value, start and end. Set the brush on the time axis. Set animation: true to crossfade complete drawings on a push." + shared + placed,
    "Use animation.flow to follow moving transfers in the browser. The native table lists nodes with their timed relationships.",
    animationGuide,
  ),
  "/charts/tree-diagram": partial(
    network,
    "mountTree paints a tree or a cluster on Canvas. Pass layout: \"cluster\" to align every leaf; omission paints the depth tree. Set orientation to vertical, horizontal or radial and edgeStyle to line or curve. branchPlacement chooses centered or shortest-horizontal before projection. Turn on nodeLabels and colorByDepth to trace generations. The plot is one tab stop; arrow keys move a cursor over the nodes. L steps through a node's parent and children and N goes there. Set animation to move matching connections and fade whole layouts when the connections change." + nodeWords + shared + placed,
    "The mounted marks use Canvas. The archived SVG example uses v3.",
  ),
  "/charts/treemap": partial(
    network,
    "mountTreemap paints leaf rectangles. Use nodeLabels to name leaves where they fit and colorByDepth to distinguish levels. The treemap layout returns rectangles proportional to leaf values. Set tiling.mode to \"adaptive\" to compare binary cuts, strips and windmills for a reading task in the requested plot. networkStability() measures how far matching leaves move and how much their areas change between layouts." + nodeWords + shared + placed,
    "Nested child accessors, padding and the interactive legend still use v3.",
    { href: "/v4/reference/temporal-stability", label: "Measure change between treemaps" },
  ),
  "/charts/circle-pack": partial(
    network,
    "mountCirclePack paints every disk from the circle-pack owner on Canvas. Set colorByDepth to distinguish levels and nodeLabels to name leaves where they fit. Leaf area follows the leaf value, and a parent disk encloses its children. The plot is one tab stop; arrow keys move a cursor over the disks. L steps through a disk's parent and children and N goes there. Set animation: true to crossfade complete drawings on a push." + nodeWords + shared + placed,
    "The interactive legend still uses v3. The mounted marks are not SVG elements.",
  ),
  "/charts/orbit-diagram": partial(
    network,
    "Set rotation to true for a continuously turning orbit with a pause button, or set degreesPerSecond and paused on rotation. Set nodeLabels to name disks and colorByDepth to distinguish levels. Each parent draws a ring, each child sits on that ring, and each parent link is a straight branch. The plot is one tab stop; arrow keys move a cursor over the nodes. L steps through a node's parent and children and N goes there. Set animation: true to crossfade complete drawings on a push." + nodeWords + shared + placed,
    "The browser can rotate the layout. Standalone exports show a single position.",
  ),
  "/charts/choropleth-map": mapMount("mountChoropleth",
    "projects closed region rings with holes and splits date-line crossings"),
  "/charts/proportional-symbol-map": mapMount("mountProportionalSymbolMap",
    "projects locations and scales symbol area to the source value"),
  "/charts/flow-map": mapMount("mountFlowMap",
    "samples great-circle routes, splits paths at the date line and shows projected particle trails with animation.flow"),
  "/charts/distance-cartogram": mapMount("mountDistanceCartogram",
    "places destinations by initial bearing and measured travel cost"),
  "/charts/tile-map": mapMount("mountTileMap",
    "returns visible XYZ tile coordinates and wrapped world-copy rectangles"),
  "/charts/word-cloud": solverMount("mountWordCloud",
    "packs measured horizontal words at weight-scaled sizes"),
  "/charts/galton-board-chart": partial(
    physics,
    "The physics recipe maps measured values to bins and returns disk placements. The native sampler can also reproduce seeded mechanical turns and bin counts.",
    "settledView counts the same readings by bin in a mounted chart, without motion. The gallery distinguishes observed values from a replay of seeded peg turns. Mechanical paths with per-ball styling and reference lines still use v3.",
  ),
  "/charts/event-drop-chart": partial(
    physics,
    "The recipe puts events into time windows and classifies late arrivals using each event’s watermark at arrival. Its report preserves the event IDs.",
    "settledView counts the same events by window in a mounted chart and colors the late ones. Live source rails, admission animation, clock callbacks and the full event ledger still use v3.",
  ),
  "/charts/unit-pile-chart": partial(
    physics,
    "The measured recipe divides each row into full units and a remainder, preserves the amount by category and returns a disk placement for each unit.",
    "settledView stacks the same units in a mounted chart. Replay the numbered parcels with a gravity drop and a rebound. Custom color callbacks still use v3.",
  ),
  "/charts/collision-swarm-chart": partial(
    physics,
    "The recipe holds each disk on the x coordinate derived from its measured value and compares vertical placements for separation.",
    "settledView opens the same readings as a packed swarm, without motion or overlap, or as a dot plot when they are too close to pack. The per-row radius accessor, settle controls and hover callbacks still use v3.",
  ),
  "/charts/gauntlet-chart": partial(
    physics,
    "The recipe applies named attachment removals and reports each surviving inventory, viability score and terminal column.",
    "settledView shows what each project keeps and loses in a mounted chart. The v3 component supplies gate choreography, tether drawing, crash detection and interactive playback.",
  ),
  "/charts/crucible-chart": partial(
    physics,
    "The recipe tracks ingredient and product IDs and amounts through combine events, including cumulative loss and the active mass balance.",
    "settledView draws the same balance as a mounted Sankey, from the ingredients to what remains and what was lost, for up to 128 columns and 256 flows. crucibleView replays a bounded batch in four phases. Custom reaction events and observation callbacks still use v3.",
  ),
  "/charts/physics-custom-chart": partial(
    physics,
    "Use dropView for identified items that fill named columns. To separate tied readings, use PhysicsCustomChart with authored sites and let Plot draw the chosen positions.",
    "JavaScript layout callbacks, arbitrary colliders, sensors and overlay marks still use v3.",
  ),
  "/charts/big-number": partial(
    "contracts/custom-charts.md",
    "valueView prepares a plot of one number with its unit, the change from a comparison, the share of a target reached, a meter and threshold colors. mountPlot draws it on Canvas with a data table, keyboard readings, themes and SVG export, and reset replaces the number without mounting again.",
    "Embedded trend and corner charts, staleness, the inline and thumbnail modes and card styling still use the v3 component on this page.",
    custom,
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
    "mountNetwork accepts force, radial, arc, supplied positions and a layout function. Render composite marks on Canvas or SVG with pan, zoom, linked records and a tilted perspective.",
    "The StreamNetworkFrame plugin lifecycle remains in v3. Use simulation on a v4 network with positions.",
    custom,
  ),
  "/frames/geo-frame": partial("contracts/geo-frame.md",
    "GeoFrame projects areas, routes and symbols together. Use named endpoints, update records by ID, fit across the date line, and pan and zoom any of six projections, including a globe and a U.S. map with insets. Switch projections without losing the selection. XYZ tiles share the Mercator viewport." + shared,
    "Custom parallels, tilted maps, particle trails and raw custom SVG overlays still use the archived component.", mapGuide),
  "/frames/physics-frame": partial(
    "contracts/physics-frame.md",
    "The frame replays up to 64 identified disks on an integer board and compares terminal placements for five measured recipes and a custom board. Animation frames can show a body’s trail across observed updates.",
    "The general v3 frame’s rendering layers, arbitrary shapes, sensors and custom simulation controllers still use v3.",
    animationGuide,
  ),
}
