# Native rendering, notebook display and read-only embeds

To try a compiled scatterplot, download the example HTML and open it in your browser. It includes the chart, keyboard navigation and a data table in one offline file. [Download the standalone scatterplot](https://github.com/nteract/semiotic/releases/download/semiotic4-preview-8cb6f1bb95d0f94b9eb48430e917aec165561a7f/semiotic4-snapshot.html)

The public preview built from `8cb6f1b` includes two Rust commands, three JavaScript packages, static WASM, notebook wheels and an MCP container. The native archive and wheel targets are Ubuntu 24.04 x86-64 and macOS 14 or newer on Apple Silicon. Each wheel bundles both commands and requires Python 3.8 or later. Verify the files against the release's `SHA256SUMS` before installing. Build the live scatter host and the React, Vue, Angular, Svelte and Web Components adapters from the v4 checkout. See the [adapter guide](adapters.md). The handbook also describes changes made on that branch after this release. [Preview downloads and checksums](https://github.com/nteract/semiotic/releases/tag/semiotic4-preview-8cb6f1bb95d0f94b9eb48430e917aec165561a7f)

## Install a JavaScript package offline

The earlier preview pinned above contains the first three packages below. For chart answers, select a commit-tagged preview whose assets include `semiotic4-communication.tgz`. The checksums and native archive in that release identify its exact build. [Browse v4 preview releases](https://github.com/nteract/semiotic/releases?q=semiotic4-preview) · [Chart communication](chart-communication.md) The same files are also in `packages/` inside the native archive. After verifying the download checksum, install the file you need in your application. Each tarball includes its JavaScript, TypeScript declarations and license. The static host and retention packages carry their own WASM engines.

| Release asset | Install from an extracted archive | Public entry point |
| --- | --- | --- |
| `semiotic4-snapshot.tgz` | `npm install --offline ./packages/semiotic4-snapshot.tgz` | `@semiotic-experiment/snapshot` exposes `mountSnapshot` and `loadArtifact`. |
| `semiotic4-static-host.tgz` | `npm install --offline ./packages/semiotic4-static-host.tgz ./packages/semiotic4-host-core.tgz` | `@semiotic-experiment/static-host` exposes `mountChart` and `loadStaticEvidenceRenderer`. From the next preview it depends on `host-core`, so install both archives together. |
| `semiotic4-stream-primitives.tgz` | `npm install --offline ./packages/semiotic4-stream-primitives.tgz` | `@semiotic-experiment/stream-primitives/retention` exposes `createRetention`. Sibling subpaths include `transaction`, `linked`, `attachment`, `worker` and `frame`. |
| `semiotic4-communication.tgz` | `npm install --offline ./packages/semiotic4-communication.tgz` | `@semiotic-experiment/communication` exposes grounded questions, conversation, chart suggestions and portable source profiles. Included in communication-enabled previews. |
| `semiotic4-host-core.tgz` | Installed with the static host, as above | `@semiotic-experiment/host-core` holds what the hosts share, with the animation client and its engine. A host imports it. An application does not. Included from the next preview. |

In a browser with a bundler, pass the original artifact bytes to the snapshot player.

```js
import { mountSnapshot } from "@semiotic-experiment/snapshot"

const bytes = new Uint8Array(await (await fetch("/charts/example.json")).arrayBuffer())
await mountSnapshot(document.getElementById("chart"), bytes)
```

The static and retention hosts load their packaged WASM via relative URLs in browsers. In Node, compile a module from the corresponding exported package asset and pass it to the loader.

```js
import { readFile } from "node:fs/promises"
import { loadStaticEvidenceRenderer } from "@semiotic-experiment/static-host"

const bytes = await readFile(new URL(import.meta.resolve("@semiotic-experiment/static-host/engine.wasm")))
const render = await loadStaticEvidenceRenderer(await WebAssembly.compile(bytes))
const result = render({ version: 4, chart: "bar", plot: { width: 320, height: 140 },
  rows: [{ id: "north", category: "North", value: 12 }] })
console.log(result.evidence.markCount)
```

The package manifests retain their experimental names and version. Pin the preview commit and archive checksum to select a particular build. For mounted line and bar charts, query the retained observations through the chart handle. The streaming package can also share selection by source ID, bound retained IDs or apply worker policies independently. [Read the semantic scene](semantic-scene.md) · [Use the streaming primitives](stream-primitives.md) · [Link chart selection](interaction.md#linked-selection)

## Reading a chart from Rust

In this checkout a Rust application can render in process. Choose a path dependency from the workspace. Each crate accepts the same UTF-8 source bytes as its matching executable and returns the same owned `RenderedChart` type.

| Crate | Path under the experiment | Native sources |
| --- | --- | --- |
| `semiotic4-static` | `crates/static` | Line, bar, connected scatterplot, histogram, heatmap, waterfall, the [32 solver charts](chart-solvers.md), both geographic frames all five [record views](record-views.md) and the four data-only recipes below |
| `semiotic4-scatter` | `crates/cli` | Scatterplot |
| `semiotic4-network` | `crates/network` | Tree, treemap, circle pack, orbit, chord, Sankey, force, arc, radial and process |

```rust
use semiotic4_static::{render_chart, semantic_page};

fn main() -> Result<(), String> {
    let source = br#"{
        "version":4, "chart":"bar", "plot":{"width":320,"height":140},
        "rows":[{"id":"s1","category":"North","value":12}]
    }"#;
    let chart = render_chart(source)?;
    println!("{} · {} marks", chart.evidence.aria_label, chart.evidence.mark_count);
    let first = &chart.semantic_scene.table;
    println!("{} of {} readings", first.rows.len(), first.total_rows);
    if let Some(offset) = first.next_offset {
        let more = semantic_page(source, offset, 100)?;
        println!("Next reading starts at {}", more.table.offset);
    }
    Ok(())
}
```

Use `chart.svg` for the standalone image. A reading has an ID, a row index and two cells. Its `attributes` preserve additional fields such as shape, navigation and relationships. The crate accepts native JSON and decodes the renderer's response into typed results. These are local path dependencies in the experiment. They have no published crates.io release.

## Export a bin dashboard

Save the [shared request](chart-updates.md#share-one-revision-across-bins) as JSON. From `experiments/semiotic-4`, run

```sh
cargo run --locked --release -p semiotic4-static --bin semiotic4-static -- bin-trace < orders.json > trace.json
```

The native command emits one JSON object with `scope`, `revision` and `views`. Each named view contains the bin trace, including typed IDs, omissions, intervals and weights. It accepts one snapshot at a time. Keep the scope and revision with the file and check them before joining it to a live dashboard. The export includes individual measures and source IDs.

## A bounded Node server

Build the Node-only `semiotic/server/node` entry point from the v4 checkout to use its native method. Configure the absolute path to a trusted `semiotic4-static`, `semiotic4-scatter` or `semiotic4-network` binary at startup. Share one renderer per engine and send it the matching source format. For a ready-to-run service, use the MCP container below.

```ts
import { createBoundedRenderer } from "semiotic/server/node"

const render = createBoundedRenderer({
  nativeBinary: "/opt/semiotic4/bin/semiotic4-static",
  maxConcurrent: 4, maxInputBytes: 1_048_576,
  maxOutputBytes: 2_097_152, maxMarks: 20_000, timeoutMs: 5_000
})

const source = {
  version: 4, chart: "bar", plot: { width: 480, height: 200 },
  rows: [{ id: "north", category: "North", value: 12 }]
}
const { svg, evidence, semanticScene } = await render.native(JSON.stringify(source))
// For a request with an AbortSignal, pass it as the second argument.
// At service shutdown: await render.close(). It resolves once every process has gone.
```

The callable renderer takes the existing v3 `{component,props,options?}` JSON envelope. Its `.native()` method takes an explicit v4 source. Both share the instance's admission limit. Each native process handles one in-flight request and can serve consecutive independent frames. A process with no request for `nativeIdleMs` (default 30,000) has its input closed, which ends its service loop, and is killed only if it has not left within 250 ms. An idle process does not keep a finished Node script running. Abort, deadline, malformed transport or oversized output kills and reaps the process before the caller's capacity slot is released. A process that exits without a reply rejects with `RENDER_FAILED`. The error's `diagnostic` holds the last 4 KiB of its stderr, or the reason it could not start. A panic names its source line there, so log it on the server and keep it out of replies. A busy renderer rejects immediately. Static and scatter requests have a 4 MiB input ceiling. Network requests have a 512 KiB input ceiling. Native service responses have a 16 MiB serialized output ceiling. These belong to the engines: a larger `maxInputBytes` or `maxOutputBytes` does not raise them. A reply longer than `maxOutputBytes` is refused from its four-byte length, before any of it is stored. `maxHeapMb` applies to the v3 JavaScript worker heap. Container or service memory quotas govern native process RSS.

`semiotic4-static evidence` reads one source from stdin and writes SVG, render evidence and the shared semantic scene together as JSON. `semiotic4-static serve` provides the same operation over a reusable stdin/stdout connection. Prefix each UTF-8 JSON payload and each reply with its unsigned four-byte little-endian length. Rejected complete sources return `{"error":"..."}`. Truncated or oversized transport frames close the connection.

## MCP

Start the Linux x86-64 image and connect your MCP client to `http://127.0.0.1:8080/mcp`. This digest selects the server and both native executables shipped with this preview. The downloads also include the image archive for offline loading. [Container instructions](https://github.com/nteract/semiotic/blob/8cb6f1bb95d0f94b9eb48430e917aec165561a7f/deploy/v4-native/README.md)

```sh
docker run --rm -p 127.0.0.1:8080:8080 ghcr.io/nteract/semiotic-native-mcp@sha256:cefc1b6e40d72e6cb8faf498769cc5cd34d07b04d692a409a495ffd45d30aabd
```

The pinned image configures the native binary path. Its developer-profile `renderChart` tool accepts `nativeSource` for `LineChart` or `BarChart`. The component must match the source's `chart` field. SVG and PNG formats use the same native evidence. The reply includes the semantic scene in `structuredContent.semanticScene`. Passing component props or artifact-transfer options together with `nativeSource` returns an input error.

```json
{"component":"LineChart","nativeSource":{"version":4,"chart":"line","plot":{"width":360,"height":160},"rows":[{"id":"a","x":0,"y":3},{"id":"b","x":1,"y":5}]}}
```

### Choosing a view in a current checkout

Build the developer MCP server and the three executables from the same revision. From `experiments/semiotic-4`, run `cargo build --release --locked -p semiotic4-static -p semiotic4-scatter -p semiotic4-network`. Set `SEMIOTIC_STATIC_BINARY`, `SEMIOTIC_SCATTER_BINARY` and `SEMIOTIC_NETWORK_BINARY` to their absolute paths on the server. These additions postdate the pinned image above.

For example, the same stores can suggest two different pictures. To compare visits and orders, send this to `renderChart`.

```json
{
  "component": "auto",
  "nativeIntent": {
    "intent": "correlation",
    "fields": { "id": "site", "x": "visits", "y": "orders" },
    "rows": [
      { "site": "East", "visits": 18, "orders": 3 },
      { "site": "West", "visits": 24, "orders": 8 }
    ]
  }
}
```

This returns a scatterplot. For a bar chart comparing orders by store, change the intent to `compare-categories` and bind `{"id":"site","category":"site","value":"orders"}`. Use `trend` with numeric x and y for a line. For a connected scatterplot use `change-detection` and add an `order` field that increases strictly in input order. The path may double back along either axis. The chosen path requests a filled white arrow on its latest step. A stroke thinner than 2 pixels leaves the arrow out. Check `structuredContent.evidence.direction` to see whether it fit. Read `choice.reversal.observed` for the two IDs on the latest step. The same dots and lines in reverse would end with `choice.reversal.reversed`.

### Portable gallery requests

In the [adapter gallery](/v4/reference/adapters), choose a native tab and download the input from **Code and data**. These four recipes use `version: 1`, a `chart` key, a `plot` of at least 160 by 100 pixels, `data` and an optional `title`. All render through `semiotic4-static`. The inputs describe these specific views. They cannot run arbitrary browser drawing callbacks.

| Component and chart key | Data |
| --- | --- |
| BigNumber · `big-number` | Three nonnegative `{ id, value }` readings in order, for the current value, comparison and positive goal |
| CalendarHeatmapRecipe · `calendar-heatmap` | Consecutive `{ day, orders }` rows, oldest first. Use YYYY-MM-DD and a nonnegative count or null for a missing report. Weeks start on Monday |
| UnitPileChart · `unit-pile` | An object with positive integer `unitValue` and `rows` of `{ id, value }` with positive integer counts. The final parcel can represent a partial unit |
| Plot · `plot` | A percentage scatterplot with `{ id, x, y }` rows. Both coordinates range from 0 through 100 |

For network snapshots, set `directed: true` on arc, force or radial requests to encode weight by stroke width, draw arrows and show loops. A Sankey request with `routing: {}` uses the circular solver. Set `routing.maxFullLinks` to cap the number of complete returns. A dashed pair stands for one overflow transfer.

### Share a solver chart with a notebook

A change in an area chart can involve several series. This snapshot keeps four readings even though the chart has only two paths. A notebook can inspect each observation directly.

```python
from semiotic_native import render

source = {
    "version": 1, "chart": "stacked-area", "title": "Orders by channel",
    "plot": {"width": 360, "height": 180},
    "data": {
        "series": ["Store", "Online"],
        "rows": [
            {"id": "Monday", "values": [12, 8]},
            {"id": "Tuesday", "values": [9, 16]}
        ]
    }
}
chart = render(source)
assert chart.semantic_scene["table"]["totalRows"] == 4
assert chart.page(3, 1)["table"]["rows"][0]["cells"] == ["Online · Tuesday", 16]
chart
```

Send the same JSON to Rust’s `semiotic4_static::render_chart`, a Node renderer configured for `semiotic4-static`, or the developer MCP tool as `nativeSource` with `component: "StackedAreaChart"`. For a browser mount use `mountStackedArea` with just `data`, `plot` and `title`. The plot is the data rectangle. Axes and the legend increase the outer size.

Open a chart in the [report card](/v4/report-card) and expand **Try the native snapshot** to download the tested JSON or the complete MCP arguments. The checkout exercises default and styled requests for every browser mount (52) and two headless layouts. Select **Use a dark theme** to change the example and both downloads together. See the [solver inputs and limits](chart-solvers.md) and the [runtime comparison](/v4/report-card?group=consumers) for the scope of each check.

### Carry a style into a snapshot

Send the same `theme` and `styleRules` as the mount. For histogram, heatmap and waterfall put these settings in `view`. Set [`view.units`](chart-updates.md#dates-and-currency-on-bins-and-balances) to use the same dates and currency as the browser. A heatmap takes `legend: true` beside `view`. To connect waterfall bars, set `view.connectors` to `true` and give `source.gap` a positive width in pixels. Each line spans the gap at the shared balance. The SVG includes these lines while the evidence and data table count only the bars. For scatter use `theme` and `points` with the version 3 command list. Static sources carry JSON values. Choose a concrete color if the image will travel without the page’s CSS.

A useful test is to switch a weighted matrix to a network. Changing just `chart` to `"weighted-network"` keeps the same pair highlighted, even though the matrix repeats its cell and the network draws one edge.

```json
{
  "version": 1, "chart": "weighted-matrix", "sets": ["Clay", "Print", "Photo"],
  "data": [
    {"id": "Ada", "sets": ["Print", "Clay"], "weight": 4},
    {"id": "Bea", "sets": ["Photo", "Clay"], "weight": 2}
  ],
  "theme": "dark",
  "styleRules": [{"when": {"field": "value", "eq": 4}, "style": {"fill": "#e83571"}}]
}
```

Both views return two readings. The first reports a weight of four from one record. Switch to `"intersections"` to ask how many records have each exact set combination. The same rule now matches neither reading because both counts are one.

### Direction in a downloaded image

A still connected scatterplot can describe either of two opposite journeys. Request `direction: true` on a line or connected path when the last step matters. This example travels left, from 140 to 40. Change `format` to `"svg"` to inspect the two wings.

```json
{
  "component": "ConnectedScatterplot",
  "format": "png",
  "nativeSource": {
    "version": 4, "chart": "connected-scatterplot", "direction": true,
    "plot": { "width": 300, "height": 120 },
    "axes": { "x": { "extent": [0, 180] }, "y": { "extent": [0, 100] } },
    "rows": [{"id":"Monday","x":140,"y":45},{"id":"Tuesday","x":40,"y":60}]
  }
}
```

An export reports `shown` with endpoint IDs and plot-local coordinates, `withheld` with the IDs and reason, or `no-step` when the last two rows have no drawable displacement. Only a visible cue adds one to `annotationCount`. The SVG description preserves the step in words even when its direction marker cannot fit. For browser and Node exports, pass the same `nativeSource` to the function returned by `loadStaticEvidenceRenderer()`. Supply the rows in display order.

The [browser comparison](../scripts/check-chart-answers.mjs) checks the cue on Canvas and SVG against native and WASM output at the same size. The [export comparison](../tooling/check-native-views.mts) decodes actual PNGs with and without the cue. Browser-only annotations and labels can change placement. Native rendering uses the supplied chart request and cannot see a mounted overlay.

Read `structuredContent.choice` for the selected component, reasons, caveats and diagnostics. The browser and server share the same field checks. When default dots overlap, a final step is too short for a direction cue, unequal bar endpoints fall less than a CSS pixel apart, the order is ambiguous, the task is `lookup` or the audience is `screen-reader` or `agent`, expect `view: "table"` and the selected columns in `structuredContent.table`. Even a PNG request can return a table. Omit `nativeAnswer` for a table. Invalid bindings can return an input error.

### Supplying a chart in a current checkout

The automatic choices include interval counts, counts by two categories and cumulative signed steps. See [editable source and field bindings](chart-communication.md#edit-a-generated-chart) for the response shape, an example and table fallback.

For explicit `nativeSource` requests, supply a matching component and omit `nativeIntent`. All three engines accept `svg`, `semantics`, `evidence` and `serve`. The bounded Node renderer also accepts these sources when configured with the corresponding executable.

| Component | Engine | Source |
| --- | --- | --- |
| `LineChart`, `BarChart`, `ConnectedScatterplot` | `semiotic4-static` | Version 4 with `plot`, `rows` and `chart` set to `line`, `bar` or `connected-scatterplot`. A connected path uses finite x/y pairs in arrival order. |
| [GeoFrame and GeoCustomChart](geo-frame.md) | `semiotic4-static` | Version 1 with `chart` set to `geo-frame` or `geo-custom-chart`, `plot` and geographic `data`. Custom maps require `layout`. |
| [Record views](record-views.md) | `semiotic4-static` | Version 1 with `chart`, `data`, and `sets`, `dimensions` or `stages`. Omit `plot` as the schema and group count determine the SVG size. |
| [32 solver charts](chart-solvers.md) | `semiotic4-static` | Version 1 with the solver key as `chart`, the mount’s `data`, a numeric `plot` and an optional accessible `title`. |
| `Scatterplot` | `semiotic4-scatter` | Version 3 with `plot`, `capacity`, `idType` and `commands`. |
| `Histogram`, `Heatmap`, `WaterfallChart` | `semiotic4-static` | A snapshot with matching `source.chart` and `view.chart` set to `histogram`, `heatmap` or `waterfall`. Include `source.data` and `view.plot`. MCP accepts up to 20,000 grid cells and excludes replay pushes. |
| `TreeDiagram`, `CirclePack`, `OrbitDiagram`, `Treemap` | `semiotic4-network` | `nodes` with unique IDs. Set `kind` to `tree` (also accepts `cluster`), `circlepack`, `orbit` or `treemap`. Omit `parent` on the root and `value` on branches. Enable `nodeLabels` or `colorByDepth` on all four. Trees and clusters also accept `orientation`, `branchPlacement` and `edgeStyle`. |
| `ChordDiagram`, `SankeyDiagram` | `semiotic4-network` | `kind` is `chord` or `sankey`. Supply `nodes` and `edges` with IDs. An edge has a source, a target and a positive integer value. Use `nodeLabels` on either diagram. Chords accept `padAngle` and `groupWidth`. Sankeys accept `orientation`, [`nodeAlign`](network-author.md#aligning-flows), `edgeColorBy` (source, target or gradient), [`edgeStyleBy`](theming.md#style-sankey-flows-by-endpoint) and `routing`. |
| `Network` | `semiotic4-network` | Use `kind` of `arc`, `radial` or `force` with nodes and edges. The first two accept an optional `plot` and preserve the layout proportions. Set `nodeLabels` to `true` to draw names where they fit. See the [arc example](/v4/reference/adapters?sample=arc&runtime=rust). |
| `ForceDirectedGraph` | `semiotic4-network` | Supply `kind: "force"`, nodes and edges. Uses the solver's dimensions and exposes layout coordinates. |
| `ProcessSankey` | `semiotic4-network` | Supply `kind: "process"`, nodes and edges. Each edge has integer `startTime` before `endTime`. Set `orientation` to `vertical` for time down the page. `taper` removes a fraction from 0 to 1 of each transfer width by arrival. An optional `plot` sizes the marks with axis labels outside the plot. The SVG draws stock and transfers. The table retains node anchors and adds [inventory levels](network-author.md#following-transfers-through-time) and timed link details. |

```json
{
  "component": "Histogram",
  "nativeSource": {
    "source": { "chart": "histogram", "x": { "start": 0, "step": 2, "bins": 3 }, "data": [{ "x": 4 }, { "x": 1 }, { "x": 3 }] },
    "view": { "chart": "histogram", "plot": { "width": 280, "height": 120 }, "x": { "start": 0, "step": 2, "bins": 3 } }
  }
}
```

A histogram lookup cites a bin, a heatmap lookup cites a cell and a waterfall lookup cites a step. Use the IDs from the returned semantic table. A grounded question uses the first page of up to 100 readings. For larger questions, the communication CLI can page the same source.

### What survives a change of layout

This request looks up one leaf. Its parent and its sibling do not enter the total twice.

```json
{
  "component": "Treemap",
  "nativeSource": {
    "kind": "treemap",
    "plot": { "width": 360, "height": 230 },
    "nodes": [
      { "id": "All" },
      { "id": "East", "parent": "All" },
      { "id": "Library", "parent": "East", "value": 7 },
      { "id": "Parks", "parent": "East", "value": 3 }
    ]
  },
  "nativeAnswer": { "sourceId": "budget", "question": { "kind": "lookup", "id": "Library" } }
}
```

Change the component to `TreeDiagram` and the kind to `tree`. The leaf changes from a rectangle to a point. Both citations carry `relationships.ancestors` equal to `["All", "East"]`. Treemaps read only weighted leaves. The tree also has rows for the branches with their computed totals. If a leaf changes parent but keeps its value, the path in the new citation changes.

For a chord, force, arc, radial or process node, look up its ID to read incident links. A Sankey has two sorts of marks. Use `node:East` for the node and `link:transfer-1` for a specific flow. Link records preserve source and target IDs, direction, weight and any process interval. Force, arc, radial and process rows measure layout X and Y. Their coordinates describe placement. Read the link records to find actual transfers.

Network snapshots accept up to 512 KiB. Tree, treemap, circle pack, orbit and chord layouts allow 64 nodes, while Sankey and process layouts allow 128. Force, arc and radial allow 64. All accept up to 256 edges. The optional `plot` for all families except force has sides from 1 to 8,192 pixels with at most 16,777,216 pixels in total. Supply a `title` to name the native SVG. Use `theme` and `styleRules` to style a network snapshot. Chord ribbons, Sankey links and grouped process transfers use their source node’s palette slot. Process transfers use `link:` followed by their ID in style rules. Process nodes keep their table IDs. A rule on a Sankey link can change its color while its width continues to encode flow. The [chart communication guide](chart-communication.md) shows how field bindings choose the view.

## Local nteract and Jupyter notebooks

A wheel built from this checkout bundles all three commands. Pass just the object inside `nativeSource` to `render`. The Python wrapper selects the renderer. The pinned preview above predates the network command.

Install the wheel matching the notebook kernel's platform with `pip install --no-index /path/to/semiotic_native-…whl`. The SDK has no runtime Python dependencies. Its notebook display uses the standard SVG MIME type. The associated semantic data is available as JSON.

```python
from semiotic_native import render

chart = render({
    "version": 4, "chart": "bar", "plot": {"width": 320, "height": 140},
    "rows": [{"id": "s1", "category": "North", "value": 12}],
})
chart.evidence["markCount"]
chart  # displays an SVG in the notebook
```

`chart.semantic_scene` contains the first 100 observations at most. A chart may draw more. Before reporting a maximum or comparing the whole dataset, follow the page offsets until the renderer returns `None`.

```python
table = chart.semantic_scene["table"]
while True:
    for row in table["rows"]:
        print(row["id"], row["cells"])
    if table["nextOffset"] is None:
        break
    table = chart.page(table["nextOffset"])["table"]
```

`chart.page(offset, limit=100)` accepts a nonnegative integer offset and a limit from 1 through 512. The chart retains the serialized input and executable path so later notebook edits to the input cannot change the saved reading. Each page reruns the native engine without drawing a new SVG. Set `timeout` in seconds per call. To use a separately installed compiler, set `SEMIOTIC_STATIC_BINARY`, `SEMIOTIC_SCATTER_BINARY` or `SEMIOTIC_NETWORK_BINARY` before rendering.

`compile_snapshot(request)` accepts the scatter compilation envelope and returns its original UTF-8 bytes. Use `Path("chart.json").write_bytes(compile_snapshot(request))` to preserve the compiled content digest.

## What the consumer tests cover

In the [chart report card](/v4/report-card?group=consumers), select **Native agreement** to see where a source has been compared across interfaces. The tests compare IDs, cells, row order, geometry and relationships in the semantic table. In particular, two stores can share a label but still belong to different branches. A connected scatterplot can double back without losing its sequence.

The JavaScript, React, Vue and Angular checks mount the actual packages, inspect readings, select a mark by keyboard and release the chart. The native tests compare a Rust application, an installed notebook wheel and the bounded Node renderer with the archive. The developer MCP test also asks for grounded answers and checks rasterized images. Force and process keep node anchors in the native table. The interactive `mountProcess` lists the individual transfers as well. Its stock levels and plotted transfers are compared with native output at two sizes.

These checks leave separate questions about styling, accessible interaction in notebooks, hydration and visual fidelity. A matching table establishes the reading represented by the chart. It cannot establish what a reader noticed or how easily they understood it.

## Portable compiled embeds

In the extracted archive, open `snapshot/example.html` directly or host it as a static file. It contains a precompiled scatter artifact, its validating player and an accessible table. It works offline with a supported browser and requires no chart compiler, WASM fetch or framework on the reading side. Generate another file from a compile request using Node and the packaged executable.

```sh
bin/semiotic4-scatter compile < request.json > chart.json
node bin/embed-snapshot.mjs chart.json chart.html
```

A site with a restrictive script CSP can install the snapshot package and import `mountSnapshot` from its own external script instead. Snapshot contents always pass the player's size, structure and digest checks before mount.

## Measure a native service request

One local run on Apple M3 Pro, macOS 26.6.2, arm64, Node 22.23.2 used the release binary and the published CommonJS Node entry point. It timed 256 sequential requests after 16 warm-ups, validating the full response to the five-row line fixture. Each reply contains four points, two connecting paths, one omitted row, SVG and the semantic scene. Latency includes admission, pipe transport, rendering and Node JSON parsing. A newly opened renderer also includes native process startup.

| Process lifecycle | p50 request | p99 request | Sequential requests/s |
| --- | ---: | ---: | ---: |
| Reuse one renderer | 0.056 ms | 0.074 ms | 17,152 |
| Open and close a renderer per request | 1.380 ms | 1.559 ms | 719 |

These figures characterize one small fixture and local machine. Throughput measures wall time for the full sequential loop. Payload size, concurrency and deployment hardware affect the result. To reproduce, build the repository's Node distribution and run the following from `experiments/semiotic-4`.

```sh
cargo build --release --locked -p semiotic4-static
node - <<'JS'
const { createBoundedRenderer } = require("../../dist/semiotic-server-node.min.js")
const { resolve } = require("node:path")
const { readFileSync } = require("node:fs")
const source = readFileSync("examples/line.json", "utf8")
const open = () => createBoundedRenderer({nativeBinary: resolve("target/release/semiotic4-static"), maxConcurrent: 1})
async function measure(reuse) {
  const shared = reuse && open(), elapsed = []
  let started
  try {
    for (let i = 0; i < 272; i++) {
      if (i === 16) started = performance.now()
      const start = performance.now()
      const pool = shared || open()
      const { evidence } = await pool.native(source)
      const ms = performance.now() - start
      if (!reuse) pool.close()
      if (evidence.markCount !== 6 || evidence.omittedRowCount !== 1) throw Error("Unexpected chart")
      if (i >= 16) elapsed.push(ms)
    }
  } finally { if (shared) shared.close() }
  const total = performance.now() - started
  elapsed.sort((a,b) => a-b)
  console.log(reuse ? "persistent" : "fresh", {
    p50ms: elapsed[127], p99ms: elapsed[253],
    sequentialRequestsPerSecond: 256000 / total
  })
}
measure(true).then(() => measure(false))
JS
```
