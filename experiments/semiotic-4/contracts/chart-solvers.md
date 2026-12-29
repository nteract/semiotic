# Chart geometry and Canvas mounts

Import the optional solver entry point from the experiment build. Each request supplies a complete data frame and its viewport. Create one instance per worker or consumer and reuse it across frames. The solver returns plain JSON. A refused request throws, and the instance can immediately accept another request.

```js
import { loadChartSolvers } from "@semiotic-experiment/chart-feeds/solvers"

const engine = await loadChartSolvers()
try {
  const scene = engine.solve({
    chart: "bubble",
    plot: { width: 240, height: 160 },
    data: { rows: [
      { id: "North", x: 1, y: 3, size: 1 },
      { id: "South", x: 3, y: 1, size: 4 }
    ] }
  })
  // North has radius 6 and South has radius 12 with the default maximum radius.
  for (const mark of scene.marks) console.log(mark.key, mark.role, mark.radius)
} finally {
  engine.dispose()
}
```

Build with `npm --prefix packages/layout-feed run build` from the experiment directory. Native consumers can send the same JSON to `cargo run --release --locked -p semiotic4-chart-solvers` on standard input. See the [public request and shape types](../packages/layout-feed/solvers.d.mts).

A refusal has a kind as well as a sentence. The browser entry point throws the sentence, such as `too many points`. A Rust caller reads the kind from `SolveError::refusal()`, and `semiotic4-static` reports it as a code:

| Kind | Native code | Meaning |
| --- | --- | --- |
| `InputTooLarge` | `inputTooLarge` | The request is larger than 2 MiB |
| `UnknownChart` | `unknownChart` | The chart key is not one the solver draws |
| `Limit` | `solverLimit` | A [bound](limits.md) on rows, marks, keys or placement work was passed |
| `DoesNotFit` | `doesNotFit` | A swarm point or a measured word has no place in the plot |
| `Malformed`, `Invalid` | `invalidInput` | The request is not the JSON its chart reads, or a value is outside what the chart admits |

An empty series list or an empty list of required thresholds returns `invalidInput`, even with no rows. More than 32 series or thresholds returns `solverLimit`. For a choropleth, an open ring returns `invalidInput` and more than 65,536 vertices across all rings returns `solverLimit`.

## Native snapshots

All 32 chart keys below also work in the native `semiotic4-static` renderer in this checkout. Add `version: 1` and the solver key as `chart` to a mount’s `{plot, data}`. The optional `title` supplies the SVG accessible name. For candlesticks, keep the mount’s `data: {rows}` wrapper. Supply a measured width and height for every word. The browser can measure unboxed text locally, while a server needs those dimensions to reproduce the layout.

The default view includes fitted sizes, axes and legends where applicable. It accepts complete snapshots up to 2 MiB. Each side of the final image can be at most 8,192 pixels and the total area at most 16,777,216 pixels. Use the mount’s `theme`, `styleRules`, `axes`, `legend` and `mode` settings. An axis takes `label`, `ticks`, `draw` and `brush`, and the renderer draws nothing for a brush. `legend` is a boolean here, because a native drawing has no reader to choose an entry. An intent can choose share normalization on eligible stacks. Explicit normalization wins. Use [GeoFrame](geo-frame.md) for layered maps. Browser animation and JavaScript callbacks stay with the mount. A font substitution can change glyph outlines within a word box. Reading coordinates are relative to the plot in the evidence. They describe the same selection targets the browser offers.

Each plotted series keeps its authored observations. An interpolated sign crossing adds a bend without adding a reading. A wick belongs to its candle, and a map feature split at the seam can have two visible copies. Read the table IDs to distinguish those copies. The reported mark count measures selectable readings. It can differ from the number of SVG elements.

[Notebook example and runtime instructions](native-delivery.md) · [Native request schema](solver-source.schema.json) · [Cross-runtime samples](../scripts/solver-chart-requests.mjs)

## Chart assignments

| Chart keys | Input and geometry a chart author can rely on |
| --- | --- |
| `bump`, `multi-axis-line` | A matrix has named `series` and ordered `rows` containing an ID and one finite value per series. An optional numeric x per row defaults to its index. Bump ranks higher values first and gives ties the same competition rank. Multi-axis line returns a separate value scale per series under `series:<name>`. |
| `area`, `stacked-area`, `difference` | Areas close against zero. Stacks accumulate positive and negative values separately. A stack inserts a sample wherever a series changes sign. Its first polygon is keyed by series and subsequent pieces also include the row ID where that interval starts. With `normalize: true`, the denominator is the sum of absolute values at each sample. Stacks allow up to 65,536 series values including inserted samples. Difference requires two series and divides the band at each linear crossing. Its mark key names the interval's starting row and the higher series. |
| `bubble`, `quadrant` | Bubble radius is proportional to the square root of nonnegative size. Quadrant accepts `pointRadius` to inset the plot by the requested disk radius. It emits four background rectangles at the data-space threshold and one point per row. The threshold defaults to the origin and is included in the scale domains. A row may carry a `category`, given on every row or on none, with at most 32 distinct names. It colors the point and never moves it. Quadrant also accepts `quadrants` and `centerLines`, which the solver checks and a renderer draws. The live and native renderers reserve the disk radius at the borders by default. Center lines move the ticks onto the threshold axes. |
| `scatterplot-matrix`, `radar` | Matrix columns name quantitative dimensions. Each off-diagonal panel supplies points keyed by both dimensions and source ID. The diagonal contains eight-bin marginal histograms. A matrix row may carry a `category` as a bubble row does. Radar uses at least three named axes and one closed polygon per row on a common nonnegative scale. |
| `candlestick` | Input rows contain ID, distinct numeric x and OHLC. Results include a high–low wick and an open–close body for each ID. The narrowest x gap limits body width. The raw solver accepts the original row array or a frame with `rows` and optional `bodyWidth` in pixels. A mount and a native request use the frame. Leave `open` and `close` off every row to get one `range` path from low to high per ID. A request that mixes the two is refused. |
| `grouped-bar`, `stacked-bar`, `likert`, `swimlane` | Supply a matrix, using row IDs as categories or lanes. Groups subdivide each band and stacks share a baseline. Set `data.groupPadding` on grouped bars to reserve a fraction of each slot as a gap, from 0 up to but excluding 1. Set `theme.marks.bar.cornerRadius` in pixels to soften rectangles and closed angular marks. Likert needs ordered, nonnegative response counts. An odd middle response straddles zero. The default response colors run from orange through neutral gray to blue. Swimlane puts series side by side within horizontal lanes. |
| `dot`, `swarm`, `box`, `violin` | Use named groups of identified scalar samples. Dot and swarm preserve the measured coordinate in [each orientation](#comparing-distributions). Swarm finds collision-free positions within a category and reports when placement fails. Box uses interpolated quartiles and Tukey 1.5-IQR whiskers, retaining source IDs for outliers. Violin samples a Gaussian density at 65 positions between observed extrema. A constant distribution becomes a line. |
| `pie`, `donut`, `gauge`, `funnel` | Supply named part values. Sectors use radians from positive x clockwise, with pies starting at twelve o'clock. Donut adds an inner radius ratio. [Gauge](#reading-a-gauge) places one reading, the fill, the dial and any annotations on a shared angular scale. Funnel connects adjacent stage widths in authored order. Set `data.orientation` to `horizontal` for labeled steps running down the page, or `vertical` for bars running across with hatched losses. |
| `choropleth`, `proportional-symbol-map`, `flow-map` | Coordinates are longitude and latitude in degrees. Maps use a centered, square Web Mercator world. Join each numeric region value to an ID before calling the solver. A region takes an exterior ring followed by holes, with each ring closed. Holes may start in a different longitude copy from the exterior. Draw polygon pieces with even-odd fill. Flow samples shortest great-circle routes and splits at the date line. An antipodal route needs an authored intermediate waypoint. |
| `tile-map`, `distance-cartogram` | Tile geometry takes a center and integer zoom 0–22. Keys give zoom, wrapped tile x, tile y and horizontal world copy for 256-pixel XYZ tiles. The chart owns clipping and image loading. A distance cartogram keeps initial bearings from its origin and scales radial distance by supplied travel cost. The four reference rings divide that cost range into quarters. |
| `word-cloud` | Measure each word's bounding width and height at its specified font size before solving. The solver scales those measurements by relative weight and places horizontal words without intersections. If packing fails it reports the word ID. |
| `motif-braid`, `dependency-forest` | Supply identified state trajectories to braid. Shared prefixes have shared points and retain all contributing trajectory IDs. Supply directed nodes and edges to forest. It selects a deterministic breadth-first backbone, trying stronger outgoing edges first, and emits each other edge as residual, including cycles. |
| `resolution-atlas`, `boundary-loom` | Supply the graph and strictly decreasing edge-weight thresholds. Each threshold gives weakly connected components, member IDs and cycle rank. Atlas draws membership transitions. Loom fixes one column per edge, marks its endpoints, and records whether the endpoints share a component at each threshold. |

### Reading a gauge

A solid needle and the end of the colored band indicate the current reading. In the occupancy example, a dashed needle stays at the limit while the reading changes.

```js
const data = {
  rows: [{ id: "Occupied", value: 72 }],
  domain: [0, 100],
  sweep: 240,
  arcWidth: 0.24,
  cornerRadius: 20,
  centerLabel: "Occupied (%)",
  annotations: [
    { value: 0, label: "0%" },
    { value: 50, label: "50%" },
    { value: 80, label: "Limit 80%", type: "needle", color: "#ad481d" },
    { value: 100, label: "100%" }
  ]
}
const gauge = await mountGauge(host, { data, plot: { width: 480, height: 276 }, animation: true })
gauge.push({ ...data, rows: [{ id: "Occupied", value: 38 }] })
```

Use the same `data` in a native `gauge` request. The default domain is 0–100. The sweep runs clockwise around twelve o’clock and defaults to 180 degrees. Choose a positive `sweep` up to 360, and set `arcWidth` to a fraction of the radius between 0 and 1 (default 0.3). The track and fill use `cornerRadius` in pixels. Corners shrink to fit small readings. A zero reading leaves the track empty.

Set `showNeedle: false` for a fill-only reading. `needleColor` overrides the theme text color. Each annotation has a value on the same scale and a label. The default `type: "tick"` marks the band. Use `"needle"` for a dashed reference from the pivot. Colors use six-digit hex. The gauge accepts up to 32 annotations. Reference marks stay out of the measurement table.

The low-level solver keeps the full semicircle when given only rows and a domain. Its pivot sits on the bottom edge of the plot. Pass `showNeedle: true` to request a fitted dial and readout, as the browser and native renderers do by default.

### Publishing grouped and stacked bars

Use the [adapter](v3-react-profile.md#publishing-a-filtered-total) or supply `data.barTraces` on `grouped-bar` and `stacked-bar`. Provide one object per cell, in row order and then series order, even when the reading is zero. The Rust solver checks the whole snapshot before accepting a frame.

* Each object names its `category` (row ID), `series`, `revision` (nonnegative safe integer), `unit`, `aggregate` and ordered `inputs`. Each input has a distinct printable `sourceId` of up to 256 UTF-8 bytes and a finite numeric `value`. Snapshot metadata must agree across cells. The 50,000-input limit applies across the whole matrix. The request byte limit still applies.
* Use `identity` for one reading, `sum` or `mean` for measurements, or `count` with one unit per input. Each list must reproduce the raw cell value. An empty list represents an explicitly filled zero. An observed zero retains its source ID.
* For a normalized stack include `denominator` in every trace. It equals the sum of the absolute cell values for that category, including zero for an all-zero category. Omit this field on other bars. State `normalize` explicitly when using an intent that might change the default.
* Omit `barTraces` to share only the matrix. Filtered and missing observations stay in the adapter's local trace. The solver returns its usual geometry. The [native SVG](static-chart.md#publishing-bar-contributors), semantic rows and mounted chart use the validated data to identify each cell.

## Browser mounts

All 32 chart keys have named Canvas mounts in `@semiotic-experiment/chart-feeds`. The following mounts take the same `data` as their Rust solver. Pass a complete replacement to `push(data)`. A successful solve advances the revision, including a valid empty frame. A rejected frame preserves the last drawing, selection and revision. The plot is one keyboard stop. Home and End select the first and last reading, the arrow keys move between readings, and Escape dismisses the tooltip. The HTML table after the plot is paginated and sits in a `<details>` element.

- `mountBump`, `mountArea`, `mountDifference`, `mountStackedArea`
- `mountMultiAxisLine`, `mountGroupedBar`, `mountStackedBar`, `mountLikert`
- `mountSwimlane`, `mountDot`, `mountSwarm`, `mountBox`
- `mountViolin`, `mountPie`, `mountDonut`, `mountGauge`
- `mountFunnel`, `mountChoropleth`, `mountProportionalSymbolMap`, `mountFlowMap`
- `mountTileMap`, `mountDistanceCartogram`, `mountWordCloud`, `mountMotifBraid`
- `mountDependencyForest`, `mountResolutionAtlas`, `mountBoundaryLoom`

```js
import { mountBump } from "@semiotic-experiment/chart-feeds"

const chart = await mountBump(element, {
  title: "Rank by survey wave",
  plot: { width: 400, height: 180 },
  data: { series: ["North", "South"], rows: [
    { id: "May", values: [12, 9] },
    { id: "June", values: [15, 15] }
  ] }
})
const page = chart.semanticScene(0, 10)
chart.push({ series: ["North", "South"], rows: [{ id: "July", values: [11, 14] }] })
chart.dispose()
```

Each mount draws the axes and legend its chart has, and takes a theme, style rules and an intent in its request. Its handle reports what the reader hovers, focuses and selects, and `reset(data)` is the same complete replacement as `push(data)` that also moves `state().generation` on. The solver decides the marks alone: ticks, labels, margins and colors come from the drawing module, and a request with `axes: false` and `legend: false` and no theme, rules or intent loads it only when the plot's short side is under 96 pixels. [Axes, legends, themes and chart state](chart-furniture.md)

Radii and strokes follow the plot. A size the solver accepts and the request leaves out is fitted before the solve: `radius` on a dot or swarm chart, `maxRadius` on a bubble chart and `innerRatio` on a donut. A size the request states is sent unchanged, and the solver's own validation still refuses an invalid one. Nothing is sent at the usual size, so the solver's request is the one it always was. A point the solver drew at a radius of its own choosing is drawn at the plot's point size, and a proportional symbol map scales every symbol by one factor. A sector whose hole reaches its edge, and a point whose radius is not above zero, draw nothing. A swarm at 3×3 and a word cloud at 60×12 and below are refused, as they were before. [Sizes that follow the plot](chart-sizes.md)

The tooltip joins each rank or series path to the nearest submitted observation along x. A difference band identifies the higher series and the values at both ends of the interval. Sample IDs are local to a distribution group. Atlas readings identify the threshold and component, and the snapshot includes the solver’s full membership lists. `semanticScene()` describes reading anchors and bounds. Use `snapshot().marks` for exact paths, holes and sectors.

All five geographic mounts also accept a [shared map context](geo-frame.md). In that mode the source ID owns all parts of a split region or route. The single-solver behaviors below describe requests without that option.

`mountWordCloud` measures visible word text in the browser’s sans-serif font. A caller supplying both `width` and `height` selects the word’s layout box explicitly. `mountTileMap` shows the XYZ tile footprints and world copies. Image tiles, a provider and interactive map navigation remain additional work.

### Motion between frames

Enable a transition on the browser mount. Give each series and observation a stable name or ID. Calling `push` with the complete next frame moves the existing marks. Calling `reset` starts a new generation immediately.

```js
import { mountArea } from "@semiotic-experiment/chart-feeds"

const frame = june => ({
  series: ["Copies"],
  rows: [{ id: "May", values: [24] }, { id: "June", values: [june] }, { id: "July", values: [43] }]
})
const chart = await mountArea(element, {
  data: frame(31),
  animation: { transition: { durationMs: 700, easing: "easeInOut" } }
})
await chart.animation.finished()
chart.push(frame(56))
await chart.animation.finished()
chart.dispose()
```

All 32 chart keys support transitions in the browser. Bubbles and quadrant points move by ID. Radar polygons interpolate along matching spokes. Candle bodies move by their top and bottom edges, so changing direction never folds a candle. Wicks and intervals use the same clock. The scatterplot matrix crossfades its panels together. See [geographic transitions](geo-frame.md#motion-between-frames) for maps and [complete scenes](animation.md#complete-scenes) for authored charts. Static SVG and native requests take the destination data alone.

Use `animation: true` for 300 ms or omit it for an immediate update. A transition accepts `durationMs`, `delayMs`, `easing` and either `"fade"` or `"none"` for `enter` and `exit`. All vertices share the same clock. A boundary whose vertex count or observation order changes fades between drawings. Pointer hits follow the moving marks. Retiring marks cannot be selected. The table, snapshot and semantic scene report the accepted data throughout. A refused frame leaves the last accepted one in place. If the motion engine cannot present a solved frame, the mount shows the destination and reports `presentationError`. See [playback and reduced motion](animation.md#playback-accessibility-and-cost).

The same animation object accepts `stale` for feed freshness and `texture` for active filled paths. [Forecast example and rule precedence](theming.md#when-data-is-incomplete) · [Activity and reduced motion](animation.md#patterned-readings)

### Tracing a box plot

`prepareBoxPlot` takes a flat table and returns grouped `data` for the solver and a `trace` for the application. A median need not be an order amount. In this example the two middle orders are Web and Store. Adding the refund leaves Web in the middle and makes the refund a second outlier.

```js
import { mountBox, prepareBoxPlot } from "@semiotic-experiment/chart-feeds"

const orders = [
  { id: "Retail", region: "South", amount: 20 },
  { id: "Web", region: "South", amount: 26 },
  { id: "Store", region: "South", amount: 28 },
  { id: "Wholesale", region: "South", amount: 80 },
  { id: "Pending", region: "South", amount: null }
]
const prepare = (data, revision) => prepareBoxPlot({
  data, categoryField: "region", valueField: "amount", revision, unit: "USD", inset: 8
})
const first = prepare(orders, 1)
const chart = await mountBox(element, { data: first.data, axes: { y: { label: "Amount (USD)" } } })
const next = prepare([...orders, { id: "Refund", region: "South", amount: -7 }], 2)
chart.reset(next.data)
const south = next.trace.groups[0]
chart.select(south.median.markId)
```

| South | Count | Lower quartile | Median | Upper quartile | Whiskers | Outliers |
| --- | ---: | ---: | --- | ---: | --- | --- |
| First | 4 | $24.50 | $27 from Web and Store | $41 | $20 to $28 | Wholesale $80 |
| Corrected | 5 | $20 | $26 from Web | $28 | $20 to $28 | Wholesale $80, Refund −$7 |

* Each row needs a globally unique string ID (`idField` defaults to `id`) and a category. Both must fit in 256 UTF-8 bytes. Pass `includeIds` to filter the table. Unknown and repeated IDs are errors. Each `trace.inputs` row retains its source ID, category, value and any omission. An excluded row is `filtered`. An included null or absent measurement is `missingValue`. Zero and negative values count. The solver accepts up to 4,096 included samples.
* Groups follow first category appearance in the source. Empty categories have no box. Pass `includeIds: []` to clear every group. Each group's `count` and `sourceIds` cover all included measurements, including outliers. All boxes share one value scale. Filtering can change its domain.
* `quartiles.q1`, `median` and `quartiles.q3` interpolate at zero-based ranks `(count - 1) * p` for p of 0.25, 0.5 and 0.75. Each lists every source tied at either contributing rank in input order. The `whisker.lower` and `whisker.upper` observations are the extremes within 1.5 interquartile ranges of the box, including the boundaries. Each outlier has its own `sourceId`. The `markId` of each box, median, whisker, cap or outlier matches a selectable table row.
* The caller supplies `revision` and `unit`. Keep the matching trace after a successful replacement. The chart's own revision counts accepted updates. For native SVG and semantic rows, send the same grouped data in a version 1 `box` request and keep the trace alongside it. The export contains the mark IDs and readings. It does not embed the original transaction table.
* The optional `data.inset` reserves pixels at both ends of the value scale. Choose enough room for the outlier radius and selection outline. The default of zero preserves the original geometry and can clip marks at the extremes. An inset must be nonnegative and less than half the available value span. Both Canvas and native SVG outline the quartiles and use a 20% fill so the median remains visible. A style rule can override the fill opacity.

### Geometry and existing chart APIs

Key rendered marks by the pair `[role, key]`. The key itself is an array so an authored ID may contain punctuation. Geometry is in top-left-origin plot pixels. Draw plot marks in scene order and clip to the viewport. Persist source rows in the chart owner and use their IDs to join user-facing values, labels and units. Each solve is a fresh frame. The browser mount owns painting, interaction and accessible readings. The standalone solver remains stateless.

`mountBubble` is the Canvas consumer for `bubble`. It retains the submitted rows, paints each observation, and joins the tooltip and table to the source size. The live table includes both source coordinates, and the category when rows name one. A push sends a new complete frame. The solver still retains no source history. [Initial rows and replacement pushes](chart-updates.md)

Circle pack, tree (including cluster), orbit, chord and Sankey have Canvas mounts backed by the retained network owner. [Mounted APIs](chart-updates.md) · [Network scene contracts](network-families.md)

`mountQuadrant` is the Canvas consumer for `quadrant`. It retains the submitted rows, paints the four threshold rectangles and each observation, and joins the tooltip and table to the source coordinates. The live table identifies each point even when positions coincide. Named regions add a Quadrant column and categories add a Category column. A push sends a new complete frame. The solver still retains no source history. [Initial rows and replacement pushes](chart-updates.md)

`mountCandlestick` is the Canvas consumer for `candlestick`. It retains the submitted rows. A horizontal body marks equal opening and closing prices, including a session with four identical prices. The live table identifies the session and its x coordinate and reports open, high, low and close. The tooltip reports all four prices. The two semantic cells remain open and close. For rows without an open and a close they are low and high. A push sends a new complete frame. The solver still retains no source history. [Initial rows and replacement pushes](chart-updates.md)

`mountScatterplotMatrix` does not consume the `scatterplot-matrix` solver. It is a composition of linked charts: a plot for each pair of fields and a histogram for each field, joined so that a highlight, the legend and a brush reach every panel. It retains the submitted rows and gives them to its panels. The solver stays the native and static rendering of the same data. [The mounted matrix](chart-updates.md#scatterplot-matrix)

`mountRadar` is the Canvas consumer for `radar`. It retains the submitted rows, paints each spoke and closed polygon, and joins the tooltip and table to that row's source values. The live table has a column for the row ID and one for every spoke. The semantic cells retain the first two values. A push sends a new complete frame. The solver still retains no source history. [Initial rows and replacement pushes](chart-updates.md)

The request limit is 2 MiB. Plot dimensions range from 1 to 16,384 pixels. Input magnitudes are bounded, IDs are unique within their collection, and each scene admits up to 65,536 marks. Denser searches and projections have additional limits. A missing datum can be handled by splitting the series into contiguous runs before solving. Optional chart features such as tiled image hosting, polar polygon winding, alternate projections, rotated words and graph motif mining need their own implementations.

### Comparing distributions

Use the same `data.valueExtent` on dot, swarm, box and violin charts to
keep a reading in place when a filter removes the largest order. Set two
increasing finite bounds that contain every sample. An out-of-range update
is refused and the previous frame remains interactive. Without bounds the
scale follows the current groups. Reserve a category by keeping its ID with
an empty sample list. It keeps its slot and palette position.

```js
const data = {
  orientation: "horizontal", valueExtent: [-10, 100],
  bins: 25, showIQR: true,
  groups: [
    { id: "North", samples: [
      { id: "refund", value: -7 }, { id: "retail", value: 20 },
      { id: "web", value: 26 }, { id: "wholesale", value: 80 }
    ] },
    { id: "South", samples: [] }
  ]
}
const chart = await mountViolin(container, { data })
chart.reset({ ...data, groups: data.groups.map(g => ({
  ...g, samples: g.samples.filter(row => row.id !== "wholesale")
})) })
```

* `orientation` defaults to `"vertical"`. Horizontal charts read from left
  to right. Radial charts start at twelve o'clock and step clockwise by
  category. Values increase outward over the outer three quarters of the
  radius. The legend lists categories and the table gives exact readings.
  Swarms can refuse a crowded band, including at the inner edge of a ring.
* On boxes, `showOutliers` defaults to true. Hiding the dots keeps all samples
  in the statistics and domain. `outlierRadius` sets their radius in pixels,
  limited by the band and value span. Use `inset` to leave room at both ends.
* On violins, `bins` sets the number of intervals between the observed
  minimum and maximum, from 2 through 128. The default is 64. These are
  evaluation intervals for a Gaussian density. Use `bandwidth` for smoothing
  and `showIQR: true` for the middle half of the sample and its median.
  The density links to all sample IDs. The overlay links to the observations
  that determine its ranks, including ties. The default shows density alone.
* For a ridgeline, set `ridge` on a horizontal violin chart. It is the number
  of rows the tallest density may cover, up to 8, and rows overlap above 1.
  Each group rises from its own line, level with its name. All groups share one
  density scale, so a group with half the spread stands about twice as tall. Violins
  scale each shape to its own peak and cannot be compared by width. A group
  whose readings are all equal is drawn as a line, since it has no density.
  The pointer reads the ridge in front.
