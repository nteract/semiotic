# Headless chart geometry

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

## Chart assignments

| Chart keys | Input and geometry a chart author can rely on |
| --- | --- |
| `bump`, `multi-axis-line` | A matrix has named `series` and ordered `rows` containing an ID and one finite value per series. An optional numeric x per row defaults to its index. Bump ranks higher values first and gives ties the same competition rank. Multi-axis line returns a separate value scale per series under `series:<name>`. |
| `area`, `stacked-area`, `difference` | Areas close against zero. Stacks accumulate positive and negative values separately. A stack inserts a sample wherever a series changes sign. Its first polygon is keyed by series and subsequent pieces also include the row ID where that interval starts. With `normalize: true`, the denominator is the sum of absolute values at each sample. Stacks allow up to 65,536 series values including inserted samples. Difference requires two series and divides the band at each linear crossing. Its mark key names the interval's starting row and the higher series. |
| `bubble`, `quadrant` | Bubble radius is proportional to the square root of nonnegative size. Quadrant emits four background rectangles at the data-space threshold and one point per row. The threshold defaults to the origin and is included in the scale domains. |
| `scatterplot-matrix`, `radar` | Matrix columns name quantitative dimensions. Each off-diagonal panel supplies points keyed by both dimensions and source ID. The diagonal contains eight-bin marginal histograms. Radar uses at least three named axes and one closed polygon per row on a common nonnegative scale. |
| `candlestick` | Input rows contain ID, distinct numeric x and OHLC. Results include a high–low wick and an open–close body for each ID. The narrowest x gap limits body width. |
| `grouped-bar`, `stacked-bar`, `likert`, `swimlane` | Supply a matrix, using row IDs as categories or lanes. Groups subdivide each band and stacks share a baseline. Likert needs ordered, nonnegative response counts. An odd middle response straddles zero. Swimlane puts series side by side within horizontal lanes. |
| `dot`, `swarm`, `box`, `violin` | Use named groups of identified scalar samples. Dot and swarm preserve measured y. Swarm finds collision-free positions within a category and reports when placement fails. Box uses interpolated quartiles and Tukey 1.5-IQR whiskers, retaining source IDs for outliers. Violin samples a Gaussian density at 65 positions between observed extrema. A constant distribution becomes a line. |
| `pie`, `donut`, `gauge`, `funnel` | Supply named part values. Sectors use radians from positive x clockwise, with pies starting at twelve o'clock. Donut adds an inner radius ratio. Gauge expects one in-domain reading and returns the semicircular track and value arc. Funnel connects adjacent stage widths in authored order. |
| `choropleth`, `proportional-symbol-map`, `flow-map` | Coordinates are longitude and latitude in degrees. Maps use a centered, square Web Mercator world. Join each numeric region value to an ID before calling the solver. A region takes an exterior ring followed by holes, with each ring closed. Holes may start in a different longitude copy from the exterior. Draw polygon pieces with even-odd fill. Flow samples shortest great-circle routes and splits at the date line. An antipodal route needs an authored intermediate waypoint. |
| `tile-map`, `distance-cartogram` | Tile geometry takes a center and integer zoom 0–22. Keys give zoom, wrapped tile x, tile y and horizontal world copy for 256-pixel XYZ tiles. The chart owns clipping and image loading. A distance cartogram keeps initial bearings from its origin and scales radial distance by supplied travel cost. The four reference rings divide that cost range into quarters. |
| `word-cloud` | Measure each word's bounding width and height at its specified font size before solving. The solver scales those measurements by relative weight and places horizontal words without intersections. If packing fails it reports the word ID. |
| `motif-braid`, `dependency-forest` | Supply identified state trajectories to braid. Shared prefixes have shared points and retain all contributing trajectory IDs. Supply directed nodes and edges to forest. It selects a deterministic breadth-first backbone, trying stronger outgoing edges first, and emits each other edge as residual, including cycles. |
| `resolution-atlas`, `boundary-loom` | Supply the graph and strictly decreasing edge-weight thresholds. Each threshold gives weakly connected components, member IDs and cycle rank. Atlas draws membership transitions. Loom fixes one column per edge, marks its endpoints, and records whether the endpoints share a component at each threshold. |

## Mount work

Key rendered marks by the pair `[role, key]`. The key itself is an array so an authored ID may contain punctuation. Geometry is in top-left-origin plot pixels. Draw plot marks in scene order and clip to the viewport. Persist source rows in the chart owner and use their IDs to join user-facing values, labels and units. Each solve is a fresh frame. Interaction, accessibility pages, incremental retention, and painting belong to the individual chart assignment.

`mountBubble` is the Canvas consumer for `bubble`. It retains the submitted rows, paints each observation, and joins the tooltip and table to the source size. A push sends a new complete frame. The solver still retains no source history. [Initial rows and replacement pushes](chart-updates.md)

Circle pack, tree (including cluster), orbit, chord and forward Sankey have Canvas mounts backed by the retained network owner. [Mounted APIs](chart-updates.md) · [Network scene contracts](network-families.md)

`mountQuadrant` is the Canvas consumer for `quadrant`. It retains the submitted rows, paints the four threshold rectangles and each observation, and joins the tooltip and table to the source coordinates. A push sends a new complete frame. The solver still retains no source history. [Initial rows and replacement pushes](chart-updates.md)

`mountCandlestick` is the Canvas consumer for `candlestick`. It retains the submitted rows. A horizontal body marks equal opening and closing prices, including a session with four identical prices. The table reads open and close, and the tooltip reports all four source values. A push sends a new complete frame. The solver still retains no source history. [Initial rows and replacement pushes](chart-updates.md)

`mountScatterplotMatrix` is the Canvas consumer for `scatterplot-matrix`. It retains the submitted rows, paints each off-diagonal point and diagonal histogram, and joins the tooltip and table to the source values of that point's two series. A push sends a new complete frame. The solver still retains no source history. [Initial rows and replacement pushes](chart-updates.md)

`mountRadar` is the Canvas consumer for `radar`. It retains the submitted rows, paints each spoke and closed polygon, and joins the tooltip and table to that row's source values. A push sends a new complete frame. The solver still retains no source history. [Initial rows and replacement pushes](chart-updates.md)

The request limit is 2 MiB. Plot dimensions range from 1 to 16,384 pixels. Input magnitudes are bounded, IDs are unique within their collection, and each scene admits up to 65,536 marks. Denser searches and projections have additional limits. A missing datum can be handled by splitting the series into contiguous runs before solving. Optional chart features such as interaction, tiled image hosting, polar polygon winding, alternate projections, rotated words and graph motif mining need their own implementations.
