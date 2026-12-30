# Ordinary charts with initial data and push updates

[Network and Plot](custom-charts.md) accept append batches and whole replacements with the same layout and mark callbacks. Pass `{ nodes, edges }` to a graph and an array of rows to a plot. Both retain all arrivals until reset.

Static rows and pushes share the same `animation` option. Marks use stable source identities across updates. [Animation and streaming encodings](animation.md)

A dashboard can adopt the bounded identity window and rollback owner independently, share a source selection across charts, place a tooltip beside the current mark and measure how much the layout moved after a push. [Streaming primitives](stream-primitives.md) · [Interaction](interaction.md) · [Tooltip placement](tooltip.md) · [Temporal stability](temporal-stability.md)

Semiotic 4 uses Rust as the source of chart state and geometry. The browser runs the relevant Rust module through WASM. TypeScript connects it to the DOM, Canvas, workers and framework lifecycles. Static initial data and subsequent pushes use the same chart owner. Once a chart is displayed, work starts when its source changes. The consumer controls the arrival rate.

These streaming mounts and their framework adapters draw on Canvas by default. Line, bar, connected scatterplot, histogram, heatmap, waterfall and treemap accept an explicit SVG renderer. Use `mountLine(element, request, { renderer: "svg" })` for SVG marks. Missing observations split the path on both surfaces. On Canvas the plot is one tab stop. Arrow keys follow the drawn points, Shift and an arrow follow an axis, and Escape dismisses the tooltip. Source values and omitted rows remain available in the table.

## Choosing how to supply records

Choose the chart by the question the reader wants to answer. When adding a chart, choose its name from its visual encoding and exercise both initial data and subsequent pushes against the same owner. Supply `data` for the first view, call `push(rowOrRows)` as observations arrive, or do both. A named mount sets up its axes, accessible table, pointer and keyboard inspection, and default motion. Use the same `animation` option to tune the transition or set it to `false`. The mounted renderer honors reduced motion. [Compare five ordinary charts using initial data and pushes](/v4-examples/chart-updates/index.html)

| Former v3 chart | Ordinary v4 entry point | What to encode |
| --- | --- | --- |
| RealtimeHistogram and its temporal profile | `mountHistogram` | Bin a measurement or a timestamp using `xField`. Count raw observations, or use `valueField` to sum pre-counted rows. `categoryField` stacks categories in a bin and `categoryLayout: "grouped"` places them side by side. |
| RealtimeHeatmap | `mountHeatmap` | Bin two dimensions. Color each cell by count, sum or mean. A categorical axis preserves the order of its supplied labels. |
| RealtimeLineChart | `mountLine` | Use `series` and `seriesField` to keep each group’s path and gaps separate. Set `eventTime` to reorder late readings or `aggregate` to plot summaries over tumbling or hopping windows. [Line ingestion options](line-ingestion.md) |
| GroupedBarChart and StackedBarChart | `mountGroupedBar`, `mountStackedBar` | Pass `data.series` and one `data.rows` entry per category with values in series order. Set `data.orientation` to `"horizontal"` for horizontal groups or stacks. Use [prepareV3Bars](v3-react-profile.md) for long tables and the IDs behind each cell. |
| ConnectedScatterplot | `mountConnectedScatterplot` | Draw one series in arrival order or by `orderField`. Each point has a unique string ID and finite `x` and `y`. A later point may move left. The path shares the line host’s `axes.y.extent`, `annotations`, title control and frozen direction cue. Function accessors and automatic order coloring remain separate. |
| Chord | `mountChord` | Paint one arc for each group with outgoing value, and a dot for a group with none. One ribbon collects both directions between a pair. The network owner retains the graph. This mount has no separate capacity window and does not evict nodes or edges. |
| Sankey | `mountSankey` | Paint each node as a rectangle and each forward link as a stroke whose width follows its value. The network owner retains the graph. This mount has no separate capacity window and does not evict nodes or edges. |
| RealtimeSwarmChart | `mountScatterplot` | Place each reading at its actual time (`x`) and value (`y`). `points` controls radius, opacity, fallback fill and colors by category. Coincident readings can overlap. The categorical Beeswarm uses a different placement rule. |
| RealtimeWaterfallChart | `mountWaterfall` | Accumulate signed changes. Use `x: "step"` for equally spaced steps or `x: "time"` to preserve the spacing of observed times. Evicted changes carry into the opening balance. Set `connectors: true` to draw each gap at the shared balance. |
| Treemap | `mountTreemap` | Paint one rectangle for each leaf. Area follows the leaf value. The network owner retains the hierarchy. This mount has no separate capacity window and does not evict leaves. |
| Orbit | `mountOrbit` | Paint the static orbit on Canvas. Each parent draws a ring, each child sits on that ring, and each parent link is a straight branch. The network owner retains the hierarchy. This mount has no separate capacity window and does not evict nodes. |
| Tree | `mountTree` | Paint a tree or a cluster on Canvas. `layout: "cluster"` aligns every leaf; omission paints the depth tree. Branches can be straight or curved in vertical, horizontal and radial layouts. The network owner retains the hierarchy. This mount has no separate capacity window and does not evict nodes. |
| Circle pack | `mountCirclePack` | Paint one disk for each node on Canvas. Leaf area follows the leaf value, and a parent disk encloses its children. The network owner retains the hierarchy. This mount has no separate capacity window and does not evict nodes. |
| Radar | `mountRadar` | Paint one closed polygon per row and a spoke for each series. The chart retains the submitted rows and joins each polygon to its source values. A push replaces the whole frame. |
| Scatterplot matrix | `mountScatterplotMatrix` | Mount a plot for each pair of fields and a histogram for each field, linked so that a highlight, the legend and a brush reach every panel. The matrix retains the submitted rows. A push draws the given rows in place of the ones drawn. [Scatterplot matrix](#scatterplot-matrix) |
| Bubble | `mountBubble` | Paint one disk per row on Canvas. Radius follows the square root of nonnegative size. An optional category colors it. The chart retains the submitted rows and joins each disk to that source size. A push replaces the whole frame. |
| Candlestick | `mountCandlestick` | Paint a high-low wick and an open-close body for each row on Canvas, or a high-low range when no row has an open and a close. The chart retains the submitted rows and joins each candle to its source OHLC. A push replaces the whole frame. |
| Quadrant | `mountQuadrant` | Paint four rectangles at a numeric threshold and one point per row on Canvas. Regions can be named and points colored by category. The chart retains the submitted rows and joins each point to its source coordinates. A push replaces the whole frame. |

For a Heatmap, each observation with a numeric `value` contributes that amount. An observation without a value field contributes one. Set `aggregation: "count"` to count every observation at a valid position regardless of its value. For a Waterfall, `{ step: "Sales", value: 40 }` creates a labeled step. Use `xField` and `valueField` for other column names. Scatterplot accepts `{ x, y }` and `{ time, value }`, including a JavaScript Date on the horizontal axis. Supply IDs when other interactions need to refer to specific records.

The chart directory, frame explorer and machine index use the ordinary names. Old handbook links take readers to the corresponding configuration. The original v3 components and articles remain available under `/v3`.

Use `await chart.semanticFrames()` on a mounted line or bar to find out which readings its current marks support. For example, evicting one of two adjacent observations can leave a single point and remove the line’s Sequences witness. [Semantic frames](semantic-frames.md)

```js
import { mountLine } from "@semiotic-experiment/static-host"

const chart = mountLine(element, {
  plot: { width: 540, height: 240 },
  capacity: 120, data: [{ id: "09:00", x: 0, y: 21 }]
})
await chart.push([{ id: "09:01", x: 1, y: 22 }, { id: "09:02", x: 2, y: null }])
```

Connected scatterplots use display order to progress from thin purple to thick yellow along Viridis. An explicit theme or style rules take over the ink and stroke widths, including the colors used on dark backgrounds.

```js
import { mountConnectedScatterplot } from "@semiotic-experiment/static-host"

const connected = mountConnectedScatterplot(element, {
  plot: { width: 360, height: 180 },
  orderField: "step",
  direction: true,
  animation: false,
  annotations: [{ type: "label", pointId: "B", label: "Turn" }],
  data: [{ id: "B", x: 0, y: 2, step: 2 }, { id: "A", x: 2, y: 0, step: 1 }]
})
await connected.push({ id: "C", x: 1, y: 1.5, step: 3 })
const placed = await connected.annotationScene()
const cue = placed.annotations.find(a => a.origin === "motion" && a.kind === "direction")
```

React, Vue and Angular expose `ConnectedScatterplot` from each adapter’s `./line` entry. Pass the points as `data`. The handle supports the same push and replacement operations as the direct mount.

A connected scatterplot requires each point's ID. The example visits A, then B to the left, then changes direction toward C. Supply `data`, call `push`, or do both. When `capacity` is set, the window retains the latest points in the chosen order. A rejected push leaves both the marks and the semantic revision intact. Read `await connected.semanticScene()` for the plotted coordinates, table cells and keyboard neighbors. Its evidence identifies the component as `ConnectedScatterplot`.

Both `mountLine` and `mountConnectedScatterplot` accept `orderField`. Each snapshot or batch sorts by that column before the window is applied. Use unique finite numbers or valid JavaScript dates. New batches must advance beyond the previous maximum. Use `setData` to correct history or `clear` to begin again. Without `orderField`, arrival order remains the default. The field determines sequence only. Keep meaningful IDs for tooltips and the table. Line event-time buffering and aggregation use x as their clock and cannot be combined with this separate ordering option.

Keep a shared scale across snapshots with `axes.x.extent` and `axes.y.extent`. In the [inventory example](/charts/connected-scatterplot), Monday has the highest stock. When it leaves the window, the other days keep their positions because the ranges still include them. An observation outside the stated limits expands the domain. Inspect `semanticScene()` for the actual domains.

The [direction marker](motion-annotations.md) is optional. Read `annotationScene()` after a commit to learn whether it fit. A short step, missing endpoint, crossing or label can leave too little room. Changing the display size can change the answer without changing any source rows.

Build the static host from the v4 branch for this entry point. The downloadable preview built at `8cb6f1bb95d0` predates the connected scatterplot.

```js
import { mountWaterfall } from "@semiotic-experiment/chart-feeds"

const chart = await mountWaterfall(element, {
  plot: { width: 240, height: 160 },
  initialValue: 20,
  capacity: 2,
  connectors: true,
  data: [
    { id: "A", step: "Open", value: 6 },
    { id: "B", step: "Dip", value: -3 },
    { id: "C", step: "Rise", value: 8 }
  ]
})
await chart.update({ connectors: false })
```

With capacity 2, Dip and Rise remain. The evicted Open change stays in the starting balance, so Dip runs from 26 to 23 and Rise from 23 to 31. The connector crosses their gap at 23. `update({ connectors: false })` removes that line and leaves the bars, table rows and hit targets. An empty chart or a single bar draws no connector. `chart.push` reports an invalid batch by throwing. It does not return a rejected promise.

Use `connectors: true` on `mountWaterfall` and its framework adapters. For Python, Rust, Node.js and MCP, set `view.connectors` to `true` in the [native request](native-delivery.md). Set the spacing with `gap` on the mount or `source.gap` in the native request. Connectors default to off. The lower-level `createTimeChart` returns the bar geometry. Build `@semiotic-experiment/chart-feeds` from this checkout with `npm --prefix packages/layout-feed run build`. The preview packages published at `8cb6f1b` do not include chart-feeds. Use the mount’s `tooltip(reading)` option for custom text. The v3 chart also exposes connector color and width and horizontal time-axis orientation. [Tooltip options](chart-furniture.md#mount-options)

An ordinary unaggregated line or bar retains up to 50,000 rows by default. Setting `capacity` to an integer from 1 to 50,000 retains the newest rows in arrival order. The line mount supplies stable row IDs when they are omitted. The lower-level wire requires explicit IDs. IDs, and categories on bar charts, must be unique within the retained dataset. Null values still occupy a row in the window. A rejected batch leaves the previous rendering and dataset available.

## What gets updated

| Chart profile | Input and push API | Work on an accepted batch |
| --- | --- | --- |
| Scatterplot | `mountScatterplot(element, { data, capacity, ... })`, `chart.push(rowOrRows)` | Rust maintains the retained rows and axis extrema. The browser receives prefix removals and new rows/marks, with changed axes when needed. Surviving table rows keep their DOM identity. Explicit full scene export remains available. |
| Line and bar | `mountLine(element, request)` or `mountChart(element, barRequest)`, `await chart.push(rowOrRows)` | Rust parses the new records and updates its typed dataset. [Display order](static-chart.md) applies after retention. A new row can move the selected mark without changing its identity or the next record due for eviction. Global geometry and axis labels are calculated once per batch. The host updates the keyed table, refreshes the axes and repaints the marks. |
| Connected scatterplot | `mountConnectedScatterplot(element, request)`, `await chart.push(rowOrRows)` | The same line owner retains the points and replaces the path and point marks. Setting `capacity` keeps the newest arrivals. |
| Histogram and heatmap | `mountHistogram(element, request)` or `mountHeatmap(element, request)`, `chart.push(rowOrRows)` | Rust retains the bounded observations and updates the bins touched by arrivals and evictions. When fixed-width trailing intervals advance, Rust moves the occupied cell totals. A backward shift can bring earlier retained observations into view. Rust then names the rectangles that changed and the host updates those elements in place. `chart.reset(rows)` replaces every retained observation. |
| Waterfall | `mountWaterfall(element, request)`, `chart.push(rowOrRows)` | Rust maintains an opening balance and computes bar geometry from the retained window. Every bar's place depends on the whole window, so Rust names all of them after a push and the host moves the elements it already holds. `await chart.reset(rows)` replaces every retained change. Use `chart.update({ connectors })` to show or hide the gaps at shared balances. |
| Treemap | `mountTreemap(element, request)`, `chart.push(nodeOrNodes)` | Rust retains the hierarchy and returns leaf rectangles. A duplicate id is rejected and the previous leaves stay. There is no capacity window. |
| Orbit | `mountOrbit(element, request)`, `chart.push(nodeOrNodes)` | Rust retains the hierarchy and returns parent-centered rings, node positions and straight parent links. A duplicate id is rejected and the previous orbit stays. There is no capacity window. |
| Tree | `mountTree(element, request)`, `chart.push(nodeOrNodes)` | `layout` selects `tree` or `cluster`. Rust retains the hierarchy and returns projected node positions and parent paths. A duplicate id is rejected and the previous drawing stays. There is no capacity window. |
| Circle pack | `mountCirclePack(element, request)`, `chart.push(nodeOrNodes)` | Rust retains the hierarchy and returns every disk. A duplicate id is rejected and the previous disks stay. There is no capacity window. |
| Radar | `mountRadar(element, request)`, `chart.push(rows)` | The chart retains the submitted rows and solves a fresh frame. An empty push and a rejected batch leave the previous polygons, source values and revision. |
| Scatterplot matrix | `mountScatterplotMatrix(element, request)`, `await matrix.push(rows)` | The matrix retains the submitted rows and gives them to its linked panels. The panels are kept while the fields and their bins are, and built again otherwise. An empty push leaves the matrix as it is, and a malformed batch throws before anything changes. |
| Bubble | `mountBubble(element, request)`, `chart.push(rows)` | The chart retains the submitted rows and solves a fresh frame. An empty push and a rejected batch leave the previous disks, source sizes and revision. |
| Candlestick | `mountCandlestick(element, request)`, `chart.push(rows)` | The chart retains the submitted rows and solves a fresh frame. An empty push and a rejected batch leave the previous candles, source OHLC and revision. |
| Quadrant | `mountQuadrant(element, request)`, `chart.push(rows)` | The chart retains the submitted rows and solves a fresh frame. An empty push and a rejected batch leave the previous rectangles, source coordinates and revision. |
| Network | `createNetworkChart(request)`, e.g. `chart.push({ nodes, edges })` | Rust retains the authored graph and validates and solves a batch together. One edge can change positions anywhere in a layout. The result uses the same goal weights and author solver as a fresh graph. |
| Physics | `createPhysicsChart(request)`, e.g. `chart.push({ data, combines })` for Crucible | Rust retains the authored recipe, then projects and solves the updated input together. The six recipe profiles and the direct frame use their existing layout, validation and size limits. |
| Chord | `mountChord(element, request)`, `chart.push(nodeOrEdges)` | Rust retains the graph and returns group arcs and ribbons. A duplicate id is rejected and the previous chord stays. There is no capacity window. |
| Sankey | `mountSankey(element, request)`, `chart.push(nodeOrEdges)` | Rust retains the graph and returns node rectangles, flows and optional returns. A duplicate id is rejected and the previous drawing stays. There is no capacity window. |

Every mount in `@semiotic-experiment/chart-feeds` also has `reset(data)`, which takes what the request's `data` takes and replaces it whole. The view, its data table and the reader's place in the page are kept, and `state().generation` moves on by one. On tree, orbit, circle pack, chord, Sankey and treemap a push adds to the retained hierarchy or graph and `reset` starts it again; these mounts and the waterfall resolve `reset` once the new layout is drawn, so `await` it. On the mounts that solve a fresh frame from each push, `reset` is that same replacement. The framework components send new `data` to `reset`. [Handle members](chart-furniture.md#handle-members)

Network and physics accept their existing native request forms as well as initial `data` for the primary collection. Use named batches when adding related collections together. Queries return an independent snapshot. A valid source still waiting for its primary data returns `null`. A push to an already populated chart returns the new report. Graph and physics feeds retain the whole authored history up to the family’s input limits. Evicting a graph node automatically would require a policy for its incident edges.

```js
import { mountHistogram, mountHeatmap, createNetworkChart } from "@semiotic-experiment/chart-feeds"

const histogram = await mountHistogram(element, {
  xField: "minute", x: { start: 0, step: 10, bins: 6 }, capacity: 120,
  data: [{ minute: 15 }]
})
histogram.push([{ minute: 25 }, { minute: 27 }])
// The table and bars now show 1 observation in [10, 20) and 2 in [20, 30).

// Keep five one-minute buckets visible. Crossing a minute starts a new bucket.
const requests = await mountHistogram(timeElement, {
  xField: "time", x: { step: 60_000, bins: 5 },
  data: [{ time: 121_000 }]
})
requests.push({ time: 185_000 })

const cells = await mountHeatmap(matrixElement, {
  xField: "shift", x: { categories: ["Day", "Night"] },
  yField: "ward", y: { categories: ["East", "West"] },
  valueField: "admissions"
})
cells.push({ shift: "Night", ward: "East", admissions: 5 })

const graph = await createNetworkChart({ kind: "force" })
const report = graph.push({ nodes: [{ id: "a" }, { id: "b" }], edges: [{ id: "a-b", source: "a", target: "b", value: 1 }] })
```

Set `showValues: true` to print the committed value of an occupied heatmap cell when that cell has room for the short text. For `aggregation: "count"`, the text is the observation count. Labels change with the cells. A contrasting outline keeps the numbers readable when Canvas selection fades the other cells or a style rule makes a fill translucent. The labels share the cells’ evidence rows. `update({ showValues: false })` removes the text and leaves the cells, table and hit targets.

```js
const counts = await mountHeatmap(element, {
  aggregation: "count", capacity: 3, showValues: true, animation: false,
  plot: { width: 660, height: 210 },
  x: { start: 0, step: 1, bins: 3 },
  y: { start: 0, step: 1, bins: 3 }
})
counts.push([{ x: 1, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 0 }])
// The occupied cells read 2 and 1.
counts.push({ x: 0, y: 1 })
// The oldest x = 1 observation was evicted. The occupied cells read 1 and 2.
await counts.update({ showValues: false })
```

Build this chart with `npm --prefix packages/layout-feed run build`. The downloadable preview at `8cb6f1b` does not include chart-feeds.

```js
import { mountTreemap } from "@semiotic-experiment/chart-feeds"

const treemap = await mountTreemap(element, {
  nodes: [
    { id: "root" },
    { id: "A", parent: "root", label: "A", value: 1 },
    { id: "B", parent: "root", label: "B", value: 3 }
  ]
})
const snapshot = treemap.push({ id: "C", parent: "root", label: "C", value: 2 })
```

`mountTreemap` paints leaf rectangles from the treemap owner. A root with children stays hidden. A lone root paints as a leaf. [Adaptive treemaps](treemap-adaptive.md) can compare additional layouts for a reading task. Push one node, such as `{ id, parent, label, value }`, or an array of nodes. The same chart accepts the initial hierarchy and later pushes. A rejected push, including a duplicate id, leaves the previous leaves in place. The network owner retains the hierarchy up to its existing limit of 64 nodes. This mount has no separate capacity window and does not evict leaves. Nested child accessors, padding and the interactive legend remain in v3.

```js
import { mountCirclePack } from "@semiotic-experiment/chart-feeds"

const packed = await mountCirclePack(element, {
  nodes: [
    { id: "root" },
    { id: "A", parent: "root", label: "A", value: 1 },
    { id: "B", parent: "root", label: "B", value: 3 }
  ]
})
const packedSnapshot = packed.push({ id: "C", parent: "root", label: "C", value: 2 })
```

`mountCirclePack` paints every disk from the circle-pack owner on Canvas. Leaf disk area follows the leaf value, and each parent disk encloses its children. The plot is one tab stop; arrow keys move a cursor over the disks. Push one node, such as `{ id, parent, label, value }`, or an array of nodes. The same chart accepts the initial hierarchy and later pushes. A rejected push, including a duplicate id, leaves the previous disks in place. The network owner retains the hierarchy up to its existing limit of 64 nodes. This mount has no separate capacity window and does not evict nodes. The interactive legend and motion remain in v3.

```js
import { mountBubble } from "@semiotic-experiment/chart-feeds"

const bubbles = await mountBubble(element, {
  plot: { width: 240, height: 160 },
  data: { rows: [
    { id: "North", x: 1, y: 3, size: 1 },
    { id: "South", x: 3, y: 1, size: 4 }
  ] }
})
const replaced = bubbles.push([
  { id: "East", x: 2, y: 2, size: 1 },
  { id: "North", x: 1, y: 3, size: 1 },
  { id: "South", x: 3, y: 1, size: 4 }
])
```

`mountBubble` paints the bubble solver's disks on Canvas. At 240 by 160, North has radius 6 and South has radius 12. The chart keeps the submitted rows, so inspecting South reads its source size of 4 rather than the painted radius. The plot is one tab stop; arrow keys move a cursor over the disks. A push replaces the whole frame. `push([])` and a rejected batch, including a negative size or a duplicate id, leave the previous disks and revision in place. The solver itself keeps no source history. Use `styleRules` to set fill and stroke per reading. Both numeric axes accept explicit tick values or a count, and a [brush](interaction.md#brushing-a-chart). Rows can name a [category](#color-points-by-category). The v3 chart also supports custom size accessors and regression lines. [Numeric ticks](chart-furniture.md#ticks-a-request-asks-for)

```js
import { mountRadar } from "@semiotic-experiment/chart-feeds"

const radar = await mountRadar(element, {
  plot: { width: 240, height: 160 },
  data: {
    series: ["A", "B", "C"],
    rows: [
      { id: "first", values: [4, 4, 4] },
      { id: "half", values: [2, 2, 2] }
    ]
  }
})
const replaced = radar.push([
  { id: "half", values: [2, 2, 2] },
  { id: "first", values: [4, 4, 4] }
])
```

`mountRadar` paints the radar solver on Canvas. At 240 by 160, three equal values reach a radius of 80. Axis A runs straight up from the center to (120, 0). The half row reaches radius 40, so it owns the center while the full triangle still owns the point above it. The live table names the row and every spoke. The tooltip reports the same values. The two cells in the semantic scene and selection callbacks keep the first two spoke values. The plot is one tab stop; arrow keys move a cursor over the polygons. A push replaces the whole frame. `push([])` and a rejected batch, including a negative value, a short values list or a duplicate id, leave the previous polygons and revision in place. The solver itself keeps no source history. The v4 mount draws the spoke names and a row legend. Use the request’s theme and style rules to color the rows, and the mount’s tooltip function to word a reading. Point radius, a fixed value extent and custom spoke labels are options on the v3 chart. [Chart furniture](chart-furniture.md#what-each-chart-draws)

Build chart-feeds from the v4 checkout with `npm --prefix packages/layout-feed run build` in `experiments/semiotic-4`. The downloadable preview tarball at `8cb6f1b` does not include chart-feeds.

```js
import { mountTree } from "@semiotic-experiment/chart-feeds"

const tree = await mountTree(element, {
  orientation: "horizontal", edgeStyle: "curve", nodeLabels: true, colorByDepth: true,
  nodes: [
    { id: "root", label: "All" },
    { id: "A", parent: "root", label: "A" },
    { id: "B", parent: "root", label: "B" }
  ]
})
const treeSnapshot = tree.push({ id: "C", parent: "root", label: "C" })
```

`mountTree` paints a tree or a cluster from the network owner on Canvas. Pass `layout: "cluster"` to place every leaf on one level; omission paints the depth tree. The default is a vertical tree with straight branches. Set `orientation` to `"horizontal"` or `"radial"` to change the direction. Set `edgeStyle` to `"curve"` for smooth branches. `branchPlacement` accepts `"shortest-horizontal"` (default) or `"centered"`. The distance guarantee concerns the original vertical layout before projection. The plot is one tab stop; arrow keys move a cursor over the nodes. Push one node, such as `{ id, parent, label, value }`, or an array of nodes. The same chart accepts the initial hierarchy and later pushes. A rejected push, including a duplicate id, leaves the previous nodes and branches in place. The network owner retains the hierarchy up to its existing limit of 64 nodes. This mount has no separate capacity window and does not evict nodes. Use the [node label option](network-author.md#naming-nodes) for custom names.

```js
import { mountOrbit } from "@semiotic-experiment/chart-feeds"

const orbit = await mountOrbit(element, {
  nodes: [
    { id: "root", label: "All" },
    { id: "A", parent: "root", label: "A" },
    { id: "B", parent: "root", label: "B" }
  ]
})
const orbitSnapshot = orbit.push({ id: "C", parent: "root", label: "C" })
```

`mountOrbit` paints the orbit from the orbit owner on Canvas. The root stays at the center, each child sits on its parent's ring, and each parent link is a straight branch. The plot is one tab stop; arrow keys move a cursor over the nodes. Push one node, such as `{ id, parent, label, value }`, or an array of nodes. The same chart accepts the initial hierarchy and later pushes. A rejected push, including a duplicate id, leaves the previous nodes and rings in place. The network owner retains the hierarchy up to its existing limit of 64 nodes. This mount has no separate capacity window and does not evict nodes. Set `rotation: true` to turn the complete layout or pass `{ degreesPerSecond: 10, paused: true }`. The default speed is 12 degrees per second. A positive rate turns counterclockwise and the magnitude can be at most 360. The pause button and `chart.rotation.setPaused(true)` stop movement. Reduced motion holds the current angle. `setPerspective` changes the view.

```js
import { mountQuadrant } from "@semiotic-experiment/chart-feeds"

const quadrants = await mountQuadrant(element, {
  plot: { width: 240, height: 160 },
  data: {
    threshold: [0, 0],
    rows: [
      { id: "a", x: -1, y: -2 },
      { id: "b", x: 3, y: 2 },
      { id: "d", x: 1, y: 1 }
    ]
  }
})
const replaced = quadrants.push([
  { id: "e", x: 2, y: 0 },
  { id: "a", x: -1, y: -2 },
  { id: "b", x: 3, y: 2 },
  { id: "d", x: 1, y: 1 }
])
```

`mountQuadrant` paints the quadrant solver's four rectangles and points on Canvas. At 240 by 160 with threshold `[0, 0]`, rows `a` (-1, -2) and `b` (3, 2) put the vertical split at 60 rather than the plot center. The chart keeps the submitted rows, so inspecting `d` reads source coordinates 1 and 1 rather than its painted pixel. The plot is one tab stop; arrow keys move a cursor over the points. A push replaces the whole frame. `push([])` and a rejected batch, including an unknown field or a duplicate id, leave the previous rectangles, points and revision in place. The solver itself keeps no source history. Both numeric axes accept tick values or a count. Use `format.x` and `format.y` to word their labels. [Numeric ticks](chart-furniture.md#ticks-a-request-asks-for)

Set `data.pointRadius` to a positive pixel radius below half the shorter plot side. This insets both scales so the disks at the extremes remain visible. Omitting it preserves the automatic size and edge-to-edge scales. A push keeps the radius unless it supplies another one. A reset without it restores the automatic size.

Name the regions with `data.quadrants`, an object with any of `topLeft`, `topRight`, `bottomLeft` and `bottomRight`. Each name is drawn in its region's outer corner, and the table and tooltip give it for every point in the region. A value on the threshold belongs to the right or the top. A name wider or taller than its region is left off the plot and stays in the readings. The browser measures a name in its font and the native renderer estimates it, so a name that only just fits can differ between them. `data.centerLines` draws the lines where the regions meet. A push of rows keeps the threshold, names and lines already set. `push({ rows, quadrants })` replaces the names, and `reset` replaces all of it.

```js
await mountQuadrant(element, {
  legend: { interaction: "highlight" },
  data: {
    threshold: [50, 20],
    quadrants: { topRight: "Keep", bottomLeft: "Review" },
    rows: [
      { id: "search", x: 72, y: 31, category: "Paid" },
      { id: "referral", x: 24, y: 9, category: "Organic" }
    ]
  }
})
```

```js
import { mountCandlestick } from "@semiotic-experiment/chart-feeds"

const prices = await mountCandlestick(element, {
  plot: { width: 240, height: 160 },
  data: { rows: [
    { id: "rise", x: 0, open: 2, high: 5, low: 1, close: 4 }
  ] }
})
const replaced = prices.push([
  { id: "rise", x: 0, open: 2, high: 5, low: 1, close: 4 },
  { id: "fall", x: 1, open: 3, high: 5, low: 1, close: 2 }
])
```

`mountCandlestick` paints the candlestick solver's wicks and bodies on Canvas. At 240 by 160, the rise candle's body runs from open 2 to close 4, so its height is 80 while the source close stays 4. Adding the fall candle narrows both bodies to the closest x gap. The chart keeps the submitted rows, so inspecting rise reads open 2, high 5, low 1 and close 4 rather than the painted height. The plot is one tab stop; arrow keys move a cursor over the candles. A push replaces the whole frame. `push([])` and a rejected batch, including an invalid OHLC interval or a duplicate x, leave the previous candles and revision in place. The solver itself keeps no source history. The theme’s success and danger roles color rises and falls. Both numeric axes accept tick requests. Set `data.bodyWidth` to a positive pixel width to cap each body. A narrow interval still wins. The wick stays centered. A push retains the cap. Use `reset({ rows })` to restore automatic width or switch to low–high ranges. The range view has no body and rejects an explicit cap. Custom accessors remain in v3.

Leave `open` and `close` off every row to draw a range from `low` to `high` with a dot at each end. The table, tooltip and semantic cells then read low and high. A chart holds candles or ranges, so a batch that mixes them is refused. [Chart furniture](chart-furniture.md#what-each-chart-draws)

The browser packages load WASM on demand. A network or physics source can also supply a compiled module. Disposing a chart releases its owner. A fixed chart can still be delivered as native SVG with its table or as a compiled snapshot when the application only needs to display a fixed result. [Delivery profiles](../examples/delivery/README.md)

For a histogram or either heatmap axis, `{step, bins}` anchors boundaries at integer multiples of `step`. The last interval contains the largest eligible coordinate among the retained observations. Each interval includes its lower edge and excludes its upper edge, including for negative timestamps. Older observations outside the visible intervals contribute to `omitted` and can return when the largest coordinate leaves the retained window. Supplying `start` fixes the grid in place. Supplying only `bins` lets the numeric widths adjust to the data.

With three unit intervals and a capacity of three, start with 2, −1 and 1. The grid covers `[0, 3)`, so −1 is retained but omitted. Push another 1. The oldest value, 2, leaves and the grid moves back to `[-1, 2)`. The first cell now counts −1 and the last counts both ones. A selected `[1, 2)` follows that interval from the middle slot to the last one. A selected `[2, 3)` clears.

Rust moves occupied totals when a trailing grid advances. If either axis retreats, it can still move the totals when every surviving observation was counted before the move. Otherwise it classifies the survivors again to recover newly visible observations. A change of automatic bin width also requires a fresh classification. A disappearing maximum never authorizes discarding earlier retained data.

While animation is paused, selection, keyboard inspection, tooltips and the data table describe the displayed bins. Ordinary arrows follow that table. Shift and an arrow also use table order while a newer grid is pending. On resume the chart publishes the latest displayed revision with its refreshed selection. A changed keyboard reading goes to the live region once. [Questions about a moving bin](chart-communication.md#following-a-moving-bin)

The mounted histogram and heatmap animate their displayed sums, means and category marks. The headless `createCountChart` projects one animation rectangle per occupied cell by observation count. For a custom headless view, supply `projectAnimation(frame)` in the second argument. It receives a full native snapshot. Use `frame.values` for per-cell sums or means and `frame.groups` for category values, then return animation marks with your layout coordinates, displayed value and stable ID. For trailing intervals, `axis.firstBin + index` identifies the interval as the grid moves. [Animation mark contract](animation.md)

```js
import { mountChord } from "@semiotic-experiment/chart-feeds"

const chord = await mountChord(element, {
  nodeLabels: true, padAngle: 0.05, groupWidth: 24,
  nodes: [{ id: "A", label: "A" }, { id: "B", label: "B" }],
  edges: [
    { id: "ab", source: "A", target: "B", value: 2 },
    { id: "ba", source: "B", target: "A", value: 3 }
  ]
})
const touching = chord.relations("A")
const chordSnapshot = chord.push({ edges: [{ id: "ac", source: "A", target: "C", value: 4 }], nodes: [{ id: "C", label: "C" }] })
```

`mountChord` paints the chord from the chord owner on Canvas. Each group's arc follows its outgoing value, a group with no outgoing amount is a dot, and one ribbon collects both directions between a pair. `relations(id)` lists every directed transfer that touches that group: `touching` contains `ab` from A to B with value 2 and `ba` from B to A with value 3. An unknown ID returns `not-found`. The next push advances `sourceRevision` on both that reading and `semanticScene()`. The plot is one tab stop; arrow keys move a cursor over the groups. Push a node, an array of nodes, or `{ nodes, edges }`. The same chart accepts the initial graph and later pushes. A rejected push, including a duplicate id, leaves the previous arcs and ribbons in place. The network owner retains the graph up to its existing limit of 64 nodes and 256 edges. This mount has no separate capacity window and does not evict nodes or edges. Set `padAngle` in radians per group (default 0.025) and `groupWidth` in layout units (default 15). A positive gap must leave room for the groups. The ring thickness must be positive and less than 165. Use `animation.flow` for particles in each reported direction.

```js
import { mountSankey } from "@semiotic-experiment/chart-feeds"

const sankey = await mountSankey(element, {
  nodeLabels: true, orientation: "vertical", theme: "light", edgeColorBy: "target",
  nodes: [
    { id: "dispatch", label: "Dispatch", layer: 0 },
    { id: "north", label: "North", layer: 1 },
    { id: "south", label: "South", layer: 1 }
  ],
  edges: [
    { id: "to-north", source: "dispatch", target: "north", value: 7 },
    { id: "to-south", source: "dispatch", target: "south", value: 2 }
  ]
})
const sankeySnapshot = sankey.push({
  nodes: [{ id: "depot", label: "Depot", layer: 2 }],
  edges: [{ id: "to-depot", source: "north", target: "depot", value: 4 }]
})
```

`mountSankey` draws curved links with widths proportional to flow. Pass `orientation: "vertical"` to read top to bottom. With a theme, `edgeColorBy` selects the source (default), target color or a `"gradient"` between them. Pass `routing: {}` to allow cycles. `routing.maxFullLinks` defaults to four. Excess returns fade out and back in as one keyboard stop. In a vertical flow the top and bottom routing sides become left and right. The plot is one tab stop. Arrow keys visit the links and then the nodes in paint order. [L and N](custom-charts.md#following-links) follow a node's links to the other end. Semantic row IDs use `link:<source ID>` and `node:<source ID>` so a node and link can share an authored ID. Push a node, an array of nodes, or `{ nodes, edges }`. The same chart accepts the initial graph and later pushes. A rejected push, including a duplicate id, leaves the previous rectangles and strokes in place. The network owner retains the graph up to its existing limit of 128 nodes and 256 edges. This mount has no separate capacity window and does not evict nodes or edges. Use [`nodeAlign`](network-author.md) for inferred columns and `animation.flow` for particles.

On a Sankey, [`edgeStyleBy`](theming.md#style-sankey-flows-by-endpoint) lets flows inherit the pending or projected design of an endpoint. Call `sankey.setEdgeStyleBy({ pending: "source", projected: "either" })` to change directions in place. For motion alone, use `sankey.setEdgePulseBy("source")`.

Build chart-feeds from the v4 checkout with `npm --prefix packages/layout-feed run build` in `experiments/semiotic-4`. The downloadable preview tarball at `8cb6f1b` does not include chart-feeds.

The other 27 chart solver mounts accept the native `data` shape at construction and on every `push(data)`. Each push replaces the chart's complete frame. The [browser mount reference](chart-solvers.md#browser-mounts) lists the exports and shows a rank chart replacement.

### Scatterplot matrix

```js
import { mountScatterplotMatrix } from "@semiotic-experiment/chart-feeds"

const matrix = await mountScatterplotMatrix(element, {
  plot: { width: 240, height: 160 },
  brush: "crossfilter",
  data: {
    series: ["A", "B"],
    rows: [
      { id: "morning", values: [1, 3] },
      { id: "evening", values: [3, 1] },
      { id: "night", values: [2, 2] }
    ]
  }
})
matrix.subscribe(({ brushed, passing }) => {
  // brushed: { '["A","B"]': { x: [1, 2], y: [2, 3.25] } }, passing: the ids of morning and night
})
matrix.cell("A", "B").brush({ x: [1, 2], y: [2, 3.25] })
const replaced = await matrix.push([
  { id: "dawn", values: [2, 2] },
  { id: "morning", values: [1, 3] },
  { id: "evening", values: [3, 1] },
  { id: "night", values: [2, 2] }
])
```

`mountScatterplotMatrix` is a composition of linked charts and not a chart of its own. It mounts a plot for each pair of fields and a histogram for each field, and joins them with [`linkCharts`](interaction.md#linked-brushes). A panel's x axis is its column's field and its y axis is its row's field, so the histograms run down the diagonal. `plot` is the plots of all the panels together, 480 by 360 unless stated, with 8 pixels between panels. At 240 by 160 with two fields each panel's plot is 116 by 76. A plot too small to give every panel 24 pixels a side is refused.

Each field has about eight bins on round edges, and every panel of the field is drawn between the first edge and the last. Values from 1 to 3 make nine bins of 0.25, from 1 to 3.25. Ticks are drawn along the bottom row and the left column. A histogram names its field inside its plot.

The link does the reading across panels. A row hovered, focused or pinned in one plot is highlighted in every other, and a histogram bar highlights the rows it counts. The matrix has one legend, one summary line, one data table and one status region. Activating a table row pins that row in every panel. Each panel is a chart with a tab stop of its own, read with the same keys as any chart, and `matrix.cell(x, y)` returns it. `matrix.cell(x)` is a field's histogram.

`brush` is a member of the matrix's request and not of an axis. `"crossfilter"`, `"intersect"` or `"union"` gives every panel a brush and says how the brushes combine. Left out or `false`, the panels take no brush. The other panels wash out the rows a brush leaves out, and a histogram washes each bar by the share of its rows that are left out. `axes` takes `ticks` and `draw` for `x` and `y` alone, because a panel's axes are named by its fields and run to their limits. `legend` is one legend for every panel, drawn when rows name a category: `{ interaction: "highlight" }`, the default, brings a category forward in every panel and `{ interaction: "filter" }` takes it out of them. Points wear their category's color. A histogram bar counts the rows of every category together, so beside colored points it wears the theme's neutral ink, and a style rule written for the bars still wins. `mode` and `inline` are refused.

`state()` is the link's state with the matrix's own: `highlight`, `brushed`, `brushing`, `passing`, `hidden`, `generation` and `sourceRevision`. `brushed` names each brushed panel as the JSON of its `[x, y]` fields. `clear()` lets go of every brush, pin and legend highlight. `checkpoint()` saves what the reader chose, and `options.resume` hands it to a matrix of the same data.

`push(rows)` draws these rows in place of the ones drawn and resolves with the new snapshot. The panels are kept while the fields and their bins stay the same, and built again otherwise. Brushes are carried over while the fields are the same. `push([])` leaves the matrix as it is. A malformed batch, including a short values list or a duplicate id, throws before anything changes. `reset(data)` replaces the fields too, and `update({ theme, styleRules })` restyles every panel and the legend. `snapshot()` lists the rows and each panel's place, with a plot's `extent` and a histogram's `bins`. `semanticScene()` gives one reading for each row in each plot, named by the JSON of `[x, y, id]`.

A matrix takes up to 6 fields, 4,096 rows and 30,000 points across its plots, which is its rows times its ordered pairs of fields. The Rust [`scatterplot-matrix` solver](chart-solvers.md) stays the native and static rendering of the same data. Cell size and gap and diagonal density are options on the v3 chart. [Matrix check](../scripts/check-scatterplot-matrix.mjs)

## Tracing a bin

Which orders did a heatmap cell replace? Give each input a stable `idField` and call `binTrace({ unit })` on a mounted histogram, a mounted heatmap or a headless `createCountChart` owner. This returns a detached record for the entire retained window, even when the table needs multiple pages. Use a nonempty unit for the result, such as orders for a count or USD for a mean.

```js
import { mountHeatmap } from "@semiotic-experiment/chart-feeds"

const orders = [
  { id: "Refund", day: 2, items: 1 },
  { id: "Retail", day: 3, items: 2 }
]
const chart = await mountHeatmap(element, {
  data: orders, idField: "id", aggregation: "count", showValues: true,
  xField: "day", x: { start: 1, step: 1, bins: 4 },
  yField: "items", y: { start: 1, step: 2, bins: 3 }
})
const before = chart.binTrace({ unit: "orders" })
chart.reset([{ ...orders[0], day: 3 }, orders[1]])
const after = chart.binTrace({ unit: "orders" })
const refund = after.inputs.find(row => row.sourceId === "Refund")
const cell = after.groups.find(group => group.markId === refund.markId)
// Two cells became one. The new cell has count 2 and sourceIds ["Refund", "Retail"].
```

In the scatterplot example, the heatmap receives only drawn points. The pending order stays in the scatter table with its missing size. The gift has size zero and contributes one order. A day 3 refund and a day 3 retail order share the item interval [1, 3) even though their point coordinates differ. Compare IDs to check coverage. An unchanged count alone cannot establish that the contributors stayed the same.

* `revision` is the count owner's committed revision. Match it to `observationPage().sourceRevision` or the mounted `semanticScene().sourceRevision`. While playback is paused, check `evidence.presentation.presentedRevision` before describing the visible cells. Independent owners have separate revision counters.
* `inputs` follows retained arrival order. Each row gives its typed `sourceId`, contribution `value` and either a `markId` or an `omission`. A count uses one. Sums and means use the resolved weight, including zero. Missing weights remain null unless the request supplies a default for an absent field.
* The first unusable coordinate is reported as `missingX`, `unknownX`, `missingY` or `unknownY`. Unknown means a category outside the named axis. A missing measure gives `missingValue`. A complete row outside the current grid gives `outsideBins` and can return when the grid moves. Evicted rows leave the trace.
* Each occupied entry in `groups` gives its `markId`, contributing `sourceIds`, resolved `dimensions`, optional category `group`, `count` and aggregate `value`. A mean includes `meanDivisor`. The last fixed numeric heatmap interval extends upward without limit, represented by a null upper edge. Use the emitted bounds and inclusion flags when reporting a range.
* A string ID and a numeric ID stay distinct. Use `reset` to correct an existing ID. A duplicate ID in one replacement or a push that reuses a live ID fails without changing the trace. Read a fresh trace after each accepted edit. Only share the result with readers allowed to see the IDs and measures, including omissions.

The [regional bar trace](v3-react-profile.md#tracing-a-correction) uses the same input and group fields for following IDs. Its revision belongs to the supplied ledger. For a lighter list of IDs without weights or omission reasons, use [contributorFrame()](continuity.md).

### Share one revision across bins

Use the same `orders` as above. Pass the data once and give each panel a unit. Choose the aggregate explicitly when switching between counts and weighted measures.

```js
import { createBinDashboard } from "@semiotic-experiment/chart-feeds/linked"

const dashboard = createBinDashboard(element)
const request = {
  scope: "fulfillment", revision: 1, idField: "id", data: orders,
  views: {
    Days: { chart: "histogram", unit: "orders", xField: "day", x: { bins: 2 } },
    Items: {
      chart: "heatmap", unit: "orders", aggregation: "count",
      xField: "day", x: { start: 1, step: 1, bins: 4 },
      yField: "items", y: { start: 1, step: 2, bins: 3 }
    }
  }
}
const current = await dashboard.replace(request)
const saved = current.snapshot()
const ids = current.recordsOf("Items", saved.views.Items.inputs[0].markId)
const updated = await dashboard.replace({
  ...request, revision: 2, data: [{ ...orders[0], day: 3 }, orders[1]]
})
// saved remains a historical copy. Only updated can answer new questions.
dashboard.dispose()
```

Use increasing safe integer revisions within one scope, including when only the bin edges change. Pass optional display settings by panel name as the second argument to `replace`. The shared request owns the data, ID field and retention. Every replacement stages all charts and their links before the swap. A failure leaves the prior edition live. Use `updated.links` for linked selection. Replacing, disposing or independently editing a panel invalidates the old live reader.

[Export the same request natively](native-delivery.md#export-a-bin-dashboard) for a browser-free check. Compare the outer dashboard revision. Each newly mounted count owner starts at its own revision zero.

## Dates and currency on bins and balances

Use `units` on a histogram, heatmap or waterfall request. For a native job, put the same object in `view.units`. Use numbers for all inputs, including epoch milliseconds for dates.

```js
const day = 86_400_000
const start = Date.UTC(2026, 11, 14)
const dollars = { currency: "USD" }
const chart = await mountHeatmap(element, {
  x: { start, step: day, bins: 7 },
  y: { categories: ["East", "West"] },
  valueField: "paid",
  aggregation: "sum",
  units: { x: { time: "utc" }, value: dollars },
  legend: true,
  data: [{ x: start, y: "East", paid: 24.5 }]
})
chart.push({ x: start + day, y: "West", paid: 42 })
```

| Reading | Unit |
| --- | --- |
| Numeric histogram bins | `x` accepts a currency or time unit. Use it for order amounts or dates. |
| Numeric heatmap bins | `x` and `y` each accept a currency or time unit. Leave category names alone. |
| Histogram bar height or heatmap color | `value` accepts currency for a sum or mean. Counts stay counts. |
| Waterfall | `value` gives changes and both balances one currency. Set `x: "time"` to use a time unit on `units.x`. |

[Currency and time settings](static-chart.md#dates-and-currency) are shared with lines and bars. A local time unit includes offsets to distinguish repeated hours. The currency code uses three uppercase letters. `minimumFractionDigits` pads short amounts without dropping extra decimals. An empty unit object or a unit that conflicts with the column is refused.

Ticks, scale labels, tables, chart descriptions of a change and default tooltips use the display units. On a [heatmap update](animation.md#heatmap-color-changes), color can change while the cells stay in place. A live heatmap with `showValues` only writes a formatted amount inside a cell when it fits. Its five legend stops wrap so the highest amount stays visible. Changing units leaves scale positions, counts, record membership, arithmetic and bin identities intact. `semanticScene()` and linked records keep exact interval strings and numeric measures. Brush extents stay in data coordinates.

### Custom browser tick labels

Pass `format.x` and `format.y` in the mount options. The functions receive
raw numeric coordinates (including epoch milliseconds), category names or
waterfall step names. Histogram heights and waterfall balances use `y`.
To suppress a label, return an empty string.
If a callback throws, the chart shows that revision with portable labels
and reports the error in `chart.presentationError`. The next successful
axis update clears the error.

```js
const weekday = new Intl.DateTimeFormat("en", { weekday: "short", timeZone: "UTC" })
const orders = await mountHistogram(element, {
  x: { start, step: day, bins: 7 }, units: { x: { time: "utc" } },
  data: [{ x: start }, { x: start + day }]
}, {
  format: {
    x: ms => weekday.format(new Date(ms)),
    y: n => n === 1 ? "1 order" : n + " orders"
  }
})
```

The browser supplies plain text for visible axes. Rust fits the words,
reserves room for them and drops overlapping labels. The axes and marks
scale together on resize. After a resize or font load, the browser checks
for clipping at the ends of the axes and overlap where they meet. It uses
spare space between labels to adjust the text while keeping each tick in
place. Tables, semantic intervals and native exports
keep the raw data and portable units described above. Leave functions
out of the serialized request.

## Rectangle presentation

A mounted histogram, heatmap or waterfall is drawn from two Rust modules. The chart owner (`count-feed.wasm` or `time-plot.wasm`) retains the observations and counts or accumulates them. The view module (`rect-view.wasm`) reads the owner's snapshot and each later receipt and decides everything a reader sees: rectangle geometry, tick positions and labels, fills, accessible labels, table cells, the summary sentence and the semantic pages. The host applies the result to the DOM. Its tooltip, keys, single tab stop and paged data table are the ones every chart has. [Shared host behaviour](host-core.md)

The host applies keyed changes. For custom browser ticks, a packet with
`tickValues` requests text for the named axes. The host returns one string
per value through `view_format_ticks` and uses the resulting viewport and
axis group for the same revision. A standard packet looks like this.

```json
{
  "presentation": "rect", "revision": 1, "replace": false,
  "title": "Histogram",
  "viewport": { "width": 508, "height": 236, "plot": { "x": 48, "y": 10, "width": 440, "height": 200 } },
  "columns": ["minute", "Count"],
  "chrome": "<g xmlns=\"http://www.w3.org/2000/svg\" aria-hidden=\"true\" …>…</g>",
  "upsert": [{ "id": "range:[\"[20, 30)\",null,null]", "bin": 2, "x": 146.67, "y": 0, "width": 73.33, "height": 200,
    "baseline": 200, "count": 2, "value": 2, "fill": "#267582", "cells": ["[20, 30)", "2"],
    "fingerprint": "[\"[20, 30)\",\"2\"]" }],
  "remove": [],
  "summary": "3 of 3 retained observations binned."
}
```

| Member | Meaning |
| --- | --- |
| `upsert` | The rectangles that are new or changed, each complete. A rectangle whose `id` the host already holds keeps its cursor identity and keyed table row. The optional SVG renderer also retains its mark element |
| `remove` | The IDs that left the chart |
| `replace` | The upserts name every rectangle and the host drops any other. Set whenever every rectangle was recomputed: the first packet, a reset, a restyle, or a change of the value scale or the bins |
| `order` | A waterfall's IDs in reading order, with every packet |
| `chrome` | The axis group as SVG: axis line, tick labels and, under a theme, the backdrop, grid, tick marks and zero baseline. It is sent only when it differs from the one last sent. The host admits it through the SVG allowlist and replaces the one group |
| `theme` | The resolved theme, or `null` without one, with the first packet and after a restyle. The host paints its tooltip from it |
| `intent` | What the view did with the request's `intent`, sent when the theme is. Absent when the request had none |
| `viewport`, `columns`, `title`, `description` | The size of the drawing, the plot's place inside it, and the table's column headings |
| `summary` | The sentence the status region and the table caption read |

A rectangle carries `x`, `y`, `width` and `height` in plot coordinates, `value`, `fill`, its table `cells`, and a `fingerprint` of what a reader would notice changing. Its accessible name is its columns and cells unless it carries a `label`, as a waterfall bar and a rectangle with a data state do. A histogram or heatmap rectangle adds `bin` and `count`, and `category` and `group` when the chart has categories. Bars add `baseline`. A rectangle that a style rule outlined or marked with a data state adds `paint` with `stroke`, `strokeWidth`, `strokeOpacity`, `fillOpacity`, `dash` and `state`.

Applying every packet in order gives the same rectangles, axes, table and semantic pages as opening a fresh view on the owner's final snapshot. The Rust property tests and the mounted browser checks compare the two. [Rust tests](../crates/static/tests/rect.rs) · [Mounted checks](../scripts/check-mounted-counts.mjs)

A histogram with a category field draws its categories stacked or side by side. `categoryLayout` sets that, and `stacked` is the default. With an `intent` and no `categoryLayout`, the first stated aim that a layout serves chooses it: `parts` gives `stacked` and `groups` gives `grouped`. Rust makes the choice, so every push, removal and replacement keeps the layout the intent chose. The packet carries what the view did with the intent as `intent` whenever it carries the theme: the first packet and after a restyle. The handle returned by `mountCountChart` and `mountWaterfall` exposes the report under the same name. A heatmap and a waterfall have no setting an aim chooses. They report each aim as shown or absent and draw what they drew. A malformed intent rejects the mount with `error: "invalidIntent"` and the `code` and `path` of the member at fault. [Reader intent](intent.md#histogram-heatmap-and-waterfall)

Without [display units](#dates-and-currency-on-bins-and-balances), the following defaults apply. Tick labels are thinned by the same label solver the line and bar axes use, so neighboring labels never overlap. A tick label and the ends of a heatmap's color scale are written at twelve significant digits, so the rounding noise of a computed bin edge reads as `0.3`. Digits left of the decimal point are never rounded away, so a thirteen-digit timestamp in milliseconds keeps every digit. The interval label of a bin, such as `[0.2, 0.30000000000000004)`, states its edges exactly.

The view module exports `view_abi()`, `view_input(len)`, `view_open(handle)`, `view_apply(handle)`, `view_present(handle)`, `view_semantics(handle, offset, limit)`, `view_restyle(handle)`, `view_close(handle)`, `view_output_ptr()` and `view_output_len()`, and `view_abi()` is 2. One instance of the module serves every chart on the page. A `handle` is a whole number the host chooses for one chart and passes on each of its calls, and `view_close` gives the handle back when the chart is disposed. The furniture presentation is in the same module, as `frame_open`, `frame_present`, `frame_sizes`, `frame_restyle` and `frame_close`, each with a handle of its own numbering. A host writes JSON into the input buffer and reads JSON from the output. `view_open` takes `{ "view", "snapshot" }`, `view_apply` takes the owner's receipt, and `view_restyle` takes `{ "theme", "styleRules" }` and repaints every rectangle on the next presentation without reopening the owner. A call returns 0, or 1 with a refusal in the output. `loadRectPresentation(source?)` wraps these calls. A mount accepts `viewSource` beside `source` in its options when the application serves the module itself or has compiled it already. The React, Vue and Angular components take it as the `viewSource` prop or input.

The native writer draws the same scene. Each rectangle in the file can take focus and has an accessible name, as a line or bar mark does:

```sh
cargo run --locked -p semiotic4-static -- rect svg < job.json > histogram.svg
cargo run --locked -p semiotic4-static -- rect scene < job.json
cargo run --locked -p semiotic4-static -- rect semantics 0 100 < job.json
```

The job is `{ "source": <owner request>, "view": <presentation request>, "pushes": [<rows>, …] }`. `view` names the `chart` and may carry `plot`, `title`, `description`, `theme`, `styleRules`, `intent` and the field names the table headings use. `scene` prints the packet a host would receive after the last push. [Themes on these charts](theming.md#histogram-heatmap-and-waterfall)

## Performance decisions

There is one supported live computation path for the v4 browser experiment. The TypeScript implementation under `packages/control-ts` is a frozen comparison fixture for the original scatter slice. Generated apps and supported chart packages load Rust/WASM. New chart families add one implementation. The historical M6 timings, including their original transfer sizes, remain available for comparison. [Matched streaming measurements](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/benchmarks/stream-updates.md) · [M6 record](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/benchmarks/m6-decision.md)

For animation and streaming, measure missed presentation deadlines at the target refresh rate. A 60 Hz display has about 16.7 ms per frame and a 120 Hz display about 8.3 ms. For input responsiveness, measure actual click, tap or keyboard latency. The Core Web Vitals “good” INP threshold is 200 ms or less at the 75th percentile of page visits, evaluated separately on mobile and desktop. The append benchmark times code through two animation-frame callbacks. It measures a lab paint opportunity. Field INP requires a user interaction. [Rendering performance](https://web.dev/articles/rendering-performance) · [Interaction to Next Paint](https://web.dev/articles/inp)

Revisit a second implementation only if repeated, matched tests show a user-visible shortfall on representative devices that the alternative resolves, and the improvement justifies maintaining parity across chart families and hosts. For startup, use time to the first usable chart under realistic transfer and cache conditions. For a live chart, use sustained update cadence, missed frames and responsiveness during interaction. Report run-to-run variation. A difference between two point estimates, an isolated serialization timing or a gzip size alone cannot establish that case.

## Review and replay

To run the five-chart comparison offline, run `npm --prefix packages/browser run build`, `npm --prefix packages/static-host run build`, `node scripts/build-chart-feeds.mjs --plots-only` and `node scripts/pack-chart-updates.mjs` from `experiments/semiotic-4`. Open `target/chart-updates/index.html`. The same page ships in the CI streaming-review artifact.

The interactive examples compare a pushed chart with a fresh chart containing the same history. They include missing measurements, eviction, changing domains, graph edges and physical bodies. The proof record states the exact model, packet representation and cases linked to production Rust. [Examples and build commands](../examples/stream-updates/README.md) · [Lean proofs and replay](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/streaming/README.md) · [Measurements and limitations](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/benchmarks/stream-updates.md)

## Color points by category

Bubble, quadrant and scatterplot matrix rows accept a `category`. The chart colors each category in order of first appearance, lists them in its legend and adds the category to the table and tooltip. Give every row a category or none. A request can name up to 32. Categories keep their colors through later pushes, as [series do](chart-furniture.md#follow-a-series), and `legend: { interaction: "highlight" }` makes the legend a set of buttons. A scatterplot matrix's one legend is a set of buttons unless the request says otherwise. Style rules can match `category`.

On a quadrant chart, categories take over color. The regions are then left untinted and the center lines divide them unless `centerLines` is `false`.
