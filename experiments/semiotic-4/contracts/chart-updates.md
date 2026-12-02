# Ordinary charts with initial data and push updates

Static rows and pushes share the same `animation` option. Marks use stable source identities across updates. [Animation and streaming encodings](animation.md)

Semiotic 4 uses Rust as the source of chart state and geometry. The browser runs the relevant Rust module through WASM. TypeScript connects it to the DOM, Canvas, workers and framework lifecycles. Static initial data and subsequent pushes use the same chart owner. Once a chart is displayed, work starts when its source changes. The consumer controls the arrival rate.

## Choosing how to supply records

A regular scatter, line or bar can start with `data`, start empty, or accept pushes after its initial data. The scatter host also accepts `setData(rows)` for declarative replacements. The existing scatter command interface and the line/bar `rows` wire format remain supported. React and Vue expose the mounted chart through a callback or event, and Angular exposes an output. [Framework examples](../examples/frameworks/README.md)

Use `await chart.semanticFrames()` on a mounted line or bar to find out which readings its current marks support. For example, evicting one of two adjacent observations can leave a single point and remove the line’s Sequences witness. [Semantic frames](semantic-frames.md)

```js
import { mountChart } from "@semiotic-experiment/static-host"

const chart = mountChart(element, {
  version: 3, chart: "line", plot: { width: 540, height: 240 },
  capacity: 120, data: [{ id: "09:00", x: 0, y: 21 }]
})
await chart.push([{ id: "09:01", x: 1, y: 22 }, { id: "09:02", x: 2, y: null }])
```

A line or bar retains all accepted rows up to its existing 50,000-row limit by default. Setting `capacity` to an integer from 1 to 50,000 retains the newest rows in arrival order. Every offered record must have a valid shape and ID. IDs, and categories on bar charts, must be unique within the retained dataset. Null values still occupy a row in the window. A rejected batch leaves the previous rendering and dataset available.

## What gets updated

| Chart profile | Input and push API | Work on an accepted batch |
| --- | --- | --- |
| Scatter | `mountScatter(..., { data, capacity, ... })`, `chart.push(rowOrRows)` | Rust maintains the retained rows and axis extrema. The browser receives prefix removals and new rows/marks, with changed axes when needed. Surviving table rows keep their DOM identity. Explicit full scene export remains available. |
| Line and bar | `mountChart(element, request)`, `await chart.push(rowOrRows)` | Rust parses the new records and updates its typed dataset. Global geometry and axis labels are calculated once per batch. The host updates table rows at the ends and replaces the SVG. |
| Histogram and heatmap | `createCountChart(request)`, `chart.push(rowOrRows)` | A bounded Rust queue stores each sample’s bin, including omissions. Counters receive the contributions of arriving and evicted rows. A push returns the final values of cells whose counts changed. |
| Waterfall and swarm | `createTimeChart(request)`, `chart.push(rowOrRows)` | The retained time/value dataset drives ordinary waterfall bars or category-colored swarm points. Waterfall carries the cumulative value of evicted records. Deriving a full scene reads the visible window. |
| Network | `createNetworkChart(request)`, e.g. `chart.push({ nodes, edges })` | Rust retains the authored graph and validates and solves a batch together. One edge can change positions anywhere in a layout. The result uses the same goal weights and author solver as a fresh graph. |
| Physics | `createPhysicsChart(request)`, e.g. `chart.push({ nodes, links })` for packets | Rust retains the authored recipe, then projects and solves the updated input together. The eleven recipe profiles and the direct frame use their existing layout, validation and size limits. |

Network and physics accept their existing native request forms as well as initial `data` for the primary collection. Use named batches when adding related collections together. Queries return an independent snapshot. A valid source still waiting for its primary data returns `null`. A push to an already populated chart returns the new report. Graph and physics feeds retain the whole authored history up to the family’s input limits. Evicting a graph node automatically would require a policy for its incident edges.

```js
import { createCountChart, createNetworkChart } from "@semiotic-experiment/chart-feeds"

const histogram = await createCountChart({
  chart: "histogram", capacity: 120,
  x: { start: 0, step: 10, bins: 6 }, data: [{ x: 15 }]
})
const update = histogram.push([{ x: 25 }, { x: 27 }])
// update.changes is [[2, 2]]. The first bin has index zero.

const graph = await createNetworkChart({ kind: "force" })
const report = graph.push({ nodes: [{ id: "a" }, { id: "b" }], edges: [{ id: "a-b", source: "a", target: "b", value: 1 }] })
```

The browser packages load WASM on demand. A network or physics source can also supply a compiled module. Disposing a chart releases its owner. A fixed chart can still be delivered as native SVG with its table or as a compiled snapshot when the application only needs to display a fixed result. [Delivery profiles](../examples/delivery/README.md)

## Performance decisions

There is one supported live computation path for the v4 browser experiment. The TypeScript implementation under `packages/control-ts` is a frozen comparison fixture for the original scatter slice. Generated apps and supported chart packages load Rust/WASM. New chart families add one implementation. The historical M6 timings, including their original transfer sizes, remain available for comparison. [Matched streaming measurements](../benchmarks/stream-updates.md) · [M6 record](../benchmarks/m6-decision.md)

For animation and streaming, measure missed presentation deadlines at the target refresh rate. A 60 Hz display has about 16.7 ms per frame and a 120 Hz display about 8.3 ms. For input responsiveness, measure actual click, tap or keyboard latency. The Core Web Vitals “good” INP threshold is 200 ms or less at the 75th percentile of page visits, evaluated separately on mobile and desktop. The append benchmark times code through two animation-frame callbacks. It measures a lab paint opportunity. Field INP requires a user interaction. [Rendering performance](https://web.dev/articles/rendering-performance) · [Interaction to Next Paint](https://web.dev/articles/inp)

Revisit a second implementation only if repeated, matched tests show a user-visible shortfall on representative devices that the alternative resolves, and the improvement justifies maintaining parity across chart families and hosts. For startup, use time to the first usable chart under realistic transfer and cache conditions. For a live chart, use sustained update cadence, missed frames and responsiveness during interaction. Report run-to-run variation. A difference between two point estimates, an isolated serialization timing or a gzip size alone cannot establish that case.

## Review and replay

The interactive examples compare a pushed chart with a fresh chart containing the same history. They include missing measurements, eviction, changing domains, graph edges and physical bodies. The proof record states the exact model, packet representation and cases linked to production Rust. [Examples and build commands](../examples/stream-updates/README.md) · [Lean proofs and replay](../verification/streaming/README.md) · [Measurements and limitations](../benchmarks/stream-updates.md)
