# Ordinary charts with initial data and push updates

Static rows and pushes share the same `animation` option. Marks use stable source identities across updates. [Animation and streaming encodings](animation.md)

A dashboard can adopt the bounded identity window and rollback owner independently, share a source selection across charts, place a tooltip beside the current mark and measure how much the layout moved after a push. [Streaming primitives](stream-primitives.md) · [Interaction](interaction.md) · [Tooltip placement](tooltip.md) · [Temporal stability](temporal-stability.md)

Semiotic 4 uses Rust as the source of chart state and geometry. The browser runs the relevant Rust module through WASM. TypeScript connects it to the DOM, Canvas, workers and framework lifecycles. Static initial data and subsequent pushes use the same chart owner. Once a chart is displayed, work starts when its source changes. The consumer controls the arrival rate.

## Choosing how to supply records

Choose the chart by the question the reader wants to answer. When adding a chart, choose its name from its visual encoding and exercise both initial data and subsequent pushes against the same owner. Supply `data` for the first view, call `push(rowOrRows)` as observations arrive, or do both. A named mount sets up its axes, accessible table, pointer and keyboard inspection, and default motion. Use the same `animation` option to tune the transition or set it to `false`. The mounted renderer honors reduced motion. [Compare five ordinary charts using initial data and pushes](/v4-examples/chart-updates/index.html)

| Former v3 chart | Ordinary v4 entry point | What to encode |
| --- | --- | --- |
| RealtimeHistogram and its temporal profile | `mountHistogram` | Bin a measurement or a timestamp using `xField`. Count raw observations, or use `valueField` to sum pre-counted rows. `categoryField` stacks categories in a bin and `categoryLayout: "grouped"` places them side by side. |
| RealtimeHeatmap | `mountHeatmap` | Bin two dimensions. Color each cell by count, sum or mean. A categorical axis preserves the order of its supplied labels. |
| RealtimeLineChart | `mountLine` | Connect successive values. Set `eventTime` to reorder late readings or `aggregate` to plot summaries over tumbling or hopping windows. [Line ingestion options](line-ingestion.md) |
| ConnectedScatterplot | `mountConnectedScatterplot` | Draw one series in arrival order. Each point has a unique string ID and finite `x` and `y`. The line owner paints the path through those points and a mark for each source ID. A later point may move left. Sorting by an order accessor, point labels and order-based color remain separate. |
| RealtimeSwarmChart | `mountScatterplot` | Place each reading at its actual time (`x`) and value (`y`). `points` controls radius, opacity, fallback fill and colors by category. Coincident readings can overlap. The categorical Beeswarm uses a different placement rule. |
| RealtimeWaterfallChart | `mountWaterfall` | Accumulate signed changes. Use `x: "step"` for equally spaced steps or `x: "time"` to preserve the spacing of observed times. Evicted changes carry into the opening balance. Set `connectors: true` to draw each gap at the shared balance. |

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

```js
import { mountConnectedScatterplot } from "@semiotic-experiment/static-host"

const connected = mountConnectedScatterplot(element, {
  plot: { width: 120, height: 80 },
  data: [{ id: "A", x: 2, y: 0 }, { id: "B", x: 0, y: 2 }]
})
await connected.push({ id: "C", x: 1, y: 1.5 })
```

A connected scatterplot requires each point's ID. The example visits A, then B to the left, then changes direction toward C. Supply `data`, call `push`, or do both. When `capacity` is set, the line owner's window retains the newest arrivals. A rejected push leaves both the marks and the semantic revision intact. Read `await connected.semanticScene()` for the plotted coordinates, table cells and keyboard neighbors. Its evidence identifies the component as `ConnectedScatterplot`.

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
chart.setConnectors(false)
```

With capacity 2, Dip and Rise remain. The evicted Open change stays in the starting balance, so Dip runs from 26 to 23 and Rise from 23 to 31. The connector crosses their gap at 23. `setConnectors(false)` removes that line and leaves the bars, table rows and hit targets. An empty chart or a single bar draws no connector. `chart.push` reports an invalid batch by throwing. It does not return a rejected promise.

`mountWaterfall` paints this in the browser, including through the framework attachment that calls it. `createTimeChart` returns the same bars and does not paint connectors. Build `@semiotic-experiment/chart-feeds` from this checkout with `npm --prefix packages/layout-feed run build`. The preview packages published at `8cb6f1b` do not include chart-feeds. Custom connector color and width, horizontal time axes and custom tooltip callbacks remain on the v3 chart.

An ordinary unaggregated line or bar retains up to 50,000 rows by default. Setting `capacity` to an integer from 1 to 50,000 retains the newest rows in arrival order. The line mount supplies stable row IDs when they are omitted. The lower-level wire requires explicit IDs. IDs, and categories on bar charts, must be unique within the retained dataset. Null values still occupy a row in the window. A rejected batch leaves the previous rendering and dataset available.

## What gets updated

| Chart profile | Input and push API | Work on an accepted batch |
| --- | --- | --- |
| Scatterplot | `mountScatterplot(element, { data, capacity, ... })`, `chart.push(rowOrRows)` | Rust maintains the retained rows and axis extrema. The browser receives prefix removals and new rows/marks, with changed axes when needed. Surviving table rows keep their DOM identity. Explicit full scene export remains available. |
| Line and bar | `mountLine(element, request)` or `mountChart(element, barRequest)`, `await chart.push(rowOrRows)` | Rust parses the new records and updates its typed dataset. Global geometry and axis labels are calculated once per batch. The host updates table rows at the ends and replaces the SVG. |
| Connected scatterplot | `mountConnectedScatterplot(element, request)`, `await chart.push(rowOrRows)` | The same line owner retains the points and replaces the path and point marks. Setting `capacity` keeps the newest arrivals. |
| Histogram and heatmap | `mountHistogram(element, request)` or `mountHeatmap(element, request)`, `chart.push(rowOrRows)` | Rust retains the bounded observations and updates the bins touched by arrivals and evictions. When fixed-width trailing intervals advance, Rust moves the occupied cell totals. A backward shift can bring earlier retained observations into view. |
| Waterfall | `mountWaterfall(element, request)`, `chart.push(rowOrRows)`, `chart.setConnectors(enabled)` | Rust maintains an opening balance and computes bar geometry from the retained window. With `connectors: true`, the mounted view draws the gap between consecutive bars at their shared balance. Turning connectors off leaves the bars, table rows and hit targets in place. |
| Network | `createNetworkChart(request)`, e.g. `chart.push({ nodes, edges })` | Rust retains the authored graph and validates and solves a batch together. One edge can change positions anywhere in a layout. The result uses the same goal weights and author solver as a fresh graph. |
| Physics | `createPhysicsChart(request)`, e.g. `chart.push({ nodes, links })` for packets | Rust retains the authored recipe, then projects and solves the updated input together. The eleven recipe profiles and the direct frame use their existing layout, validation and size limits. |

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

The browser packages load WASM on demand. A network or physics source can also supply a compiled module. Disposing a chart releases its owner. A fixed chart can still be delivered as native SVG with its table or as a compiled snapshot when the application only needs to display a fixed result. [Delivery profiles](../examples/delivery/README.md)

For a histogram or either heatmap axis, `{step, bins}` anchors boundaries at integer multiples of `step`. The last interval contains the largest eligible coordinate among the retained observations. Each interval includes its lower edge and excludes its upper edge, including for negative timestamps. Older observations outside the visible intervals contribute to `omitted` and can return when the largest coordinate leaves the retained window. Supplying `start` fixes the grid in place. Supplying only `bins` lets the numeric widths adjust to the data.

The mounted histogram and heatmap animate their displayed sums, means and category marks. The headless `createCountChart` projects one animation rectangle per occupied cell by observation count. For a custom headless view, supply `projectAnimation(frame)` in the second argument. It receives a full native snapshot. Use `frame.values` for per-cell sums or means and `frame.groups` for category values, then return animation marks with your layout coordinates, displayed value and stable ID. For trailing intervals, `axis.firstBin + index` identifies the interval as the grid moves. [Animation mark contract](animation.md)

## Performance decisions

There is one supported live computation path for the v4 browser experiment. The TypeScript implementation under `packages/control-ts` is a frozen comparison fixture for the original scatter slice. Generated apps and supported chart packages load Rust/WASM. New chart families add one implementation. The historical M6 timings, including their original transfer sizes, remain available for comparison. [Matched streaming measurements](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/benchmarks/stream-updates.md) · [M6 record](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/benchmarks/m6-decision.md)

For animation and streaming, measure missed presentation deadlines at the target refresh rate. A 60 Hz display has about 16.7 ms per frame and a 120 Hz display about 8.3 ms. For input responsiveness, measure actual click, tap or keyboard latency. The Core Web Vitals “good” INP threshold is 200 ms or less at the 75th percentile of page visits, evaluated separately on mobile and desktop. The append benchmark times code through two animation-frame callbacks. It measures a lab paint opportunity. Field INP requires a user interaction. [Rendering performance](https://web.dev/articles/rendering-performance) · [Interaction to Next Paint](https://web.dev/articles/inp)

Revisit a second implementation only if repeated, matched tests show a user-visible shortfall on representative devices that the alternative resolves, and the improvement justifies maintaining parity across chart families and hosts. For startup, use time to the first usable chart under realistic transfer and cache conditions. For a live chart, use sustained update cadence, missed frames and responsiveness during interaction. Report run-to-run variation. A difference between two point estimates, an isolated serialization timing or a gzip size alone cannot establish that case.

## Review and replay

To run the five-chart comparison offline, run `npm --prefix packages/browser run build`, `npm --prefix packages/static-host run build`, `node scripts/build-chart-feeds.mjs --plots-only` and `node scripts/pack-chart-updates.mjs` from `experiments/semiotic-4`. Open `target/chart-updates/index.html`. The same page ships in the CI streaming-review artifact.

The interactive examples compare a pushed chart with a fresh chart containing the same history. They include missing measurements, eviction, changing domains, graph edges and physical bodies. The proof record states the exact model, packet representation and cases linked to production Rust. [Examples and build commands](../examples/stream-updates/README.md) · [Lean proofs and replay](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/streaming/README.md) · [Measurements and limitations](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/benchmarks/stream-updates.md)
