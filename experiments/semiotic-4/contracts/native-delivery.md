# Native rendering, notebook display and read-only embeds

To try a compiled scatterplot, download the example HTML and open it in your browser. It includes the chart, keyboard navigation and a data table in one offline file. [Download the standalone scatterplot](https://github.com/nteract/semiotic/releases/download/semiotic4-preview-8cb6f1bb95d0f94b9eb48430e917aec165561a7f/semiotic4-snapshot.html)

The public preview built from `8cb6f1b` includes two Rust commands, three JavaScript packages, static WASM, notebook wheels and an MCP container. The native archive and wheel targets are Ubuntu 24.04 x86-64 and macOS 14 or newer on Apple Silicon. Each wheel bundles both commands and requires Python 3.8 or later. Verify the files against the release's `SHA256SUMS` before installing. Build the live scatter host and the React, Vue and Angular adapters from the v4 checkout. The handbook also describes changes made on that branch after this release. [Preview downloads and checksums](https://github.com/nteract/semiotic/releases/tag/semiotic4-preview-8cb6f1bb95d0f94b9eb48430e917aec165561a7f)

## Install a JavaScript package offline

The earlier preview pinned above contains the first three packages below. For chart answers, select a commit-tagged preview whose assets include `semiotic4-communication.tgz`. The checksums and native archive in that release identify its exact build. [Browse v4 preview releases](https://github.com/nteract/semiotic/releases?q=semiotic4-preview) · [Chart communication](chart-communication.md) The same files are also in `packages/` inside the native archive. After verifying the download checksum, install the file you need in your application. Each tarball includes its JavaScript, TypeScript declarations and license. The static host and retention packages carry their own WASM engines.

| Release asset | Install from an extracted archive | Public entry point |
| --- | --- | --- |
| `semiotic4-snapshot.tgz` | `npm install --offline ./packages/semiotic4-snapshot.tgz` | `@semiotic-experiment/snapshot` exposes `mountSnapshot` and `loadArtifact`. |
| `semiotic4-static-host.tgz` | `npm install --offline ./packages/semiotic4-static-host.tgz` | `@semiotic-experiment/static-host` exposes `mountChart` and `loadStaticEvidenceRenderer`. |
| `semiotic4-stream-primitives.tgz` | `npm install --offline ./packages/semiotic4-stream-primitives.tgz` | `@semiotic-experiment/stream-primitives/retention` exposes `createRetention`. Sibling subpaths include `transaction`, `linked`, `attachment`, `worker` and `frame`. |
| `semiotic4-communication.tgz` | `npm install --offline ./packages/semiotic4-communication.tgz` | `@semiotic-experiment/communication` exposes grounded questions, conversation, chart suggestions and portable source profiles. Included in communication-enabled previews. |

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
const result = render({ version: 3, chart: "bar", plot: { width: 320, height: 140 },
  rows: [{ id: "north", category: "North", value: 12 }] })
console.log(result.evidence.markCount)
```

The package manifests retain their experimental names and version. Pin the preview commit and archive checksum to select a particular build. For mounted line and bar charts, query the retained observations through the chart handle. The streaming package can also share selection by source ID, bound retained IDs or apply worker policies independently. [Read the semantic scene](semantic-scene.md) · [Use the streaming primitives](stream-primitives.md) · [Link chart selection](interaction.md#linked-selection)

## A bounded Node server

Build the Node-only `semiotic/server/node` entry point from the v4 checkout to use its native method. Configure the absolute path to the released `semiotic4-static` binary at startup. A typical handler uses one renderer shared by all requests. For a ready-to-run service, use the MCP container below.

```ts
import { createBoundedRenderer } from "semiotic/server/node"

const render = createBoundedRenderer({
  nativeBinary: "/opt/semiotic4/bin/semiotic4-static",
  maxConcurrent: 4, maxInputBytes: 1_048_576,
  maxOutputBytes: 2_097_152, maxMarks: 20_000, timeoutMs: 5_000
})

const source = {
  version: 3, chart: "bar", plot: { width: 480, height: 200 },
  rows: [{ id: "north", category: "North", value: 12 }]
}
const { svg, evidence, semanticScene } = await render.native(JSON.stringify(source))
// For a request with an AbortSignal, pass it as the second argument.
// At service shutdown: render.close()
```

The callable renderer takes the existing v3 `{component,props,options?}` JSON envelope. Its `.native()` method takes an explicit v4 source. Both share the instance's admission limit. Each native process handles one in-flight request, can serve consecutive independent frames, and exits after one idle second. Abort, deadline, malformed transport or oversized output kills and reaps the process before the caller's capacity slot is released. A busy renderer rejects immediately. Static and scatter requests have a 4 MiB input ceiling. Network requests have a 512 KiB input ceiling. Native service responses have a 16 MiB serialized output ceiling. `maxHeapMb` applies to the v3 JavaScript worker heap. Container or service memory quotas govern native process RSS.

`semiotic4-static evidence` reads one source from stdin and writes SVG, render evidence and the shared semantic scene together as JSON. `semiotic4-static serve` provides the same operation over a reusable stdin/stdout connection. Prefix each UTF-8 JSON payload and each reply with its unsigned four-byte little-endian length. Rejected complete sources return `{"error":"..."}`. Truncated or oversized transport frames close the connection.

## MCP

Start the Linux x86-64 image and connect your MCP client to `http://127.0.0.1:8080/mcp`. This digest selects the server and both native executables shipped with this preview. The downloads also include the image archive for offline loading. [Container instructions](https://github.com/nteract/semiotic/blob/8cb6f1bb95d0f94b9eb48430e917aec165561a7f/deploy/v4-native/README.md)

```sh
docker run --rm -p 127.0.0.1:8080:8080 ghcr.io/nteract/semiotic-native-mcp@sha256:cefc1b6e40d72e6cb8faf498769cc5cd34d07b04d692a409a495ffd45d30aabd
```

The pinned image configures the native binary path. Its developer-profile `renderChart` tool accepts `nativeSource` for `LineChart` or `BarChart`. The component must match the source's `chart` field. SVG and PNG formats use the same native evidence. The reply includes the semantic scene in `structuredContent.semanticScene`. Passing component props or artifact-transfer options together with `nativeSource` returns an input error.

```json
{"component":"LineChart","nativeSource":{"version":3,"chart":"line","plot":{"width":360,"height":160},"rows":[{"id":"a","x":0,"y":3},{"id":"b","x":1,"y":5}]}}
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

This returns a scatterplot. For a bar chart comparing orders by store, change the intent to `compare-categories` and bind `{"id":"site","category":"site","value":"orders"}`. Use `trend` with numeric x and y for a line. For a connected scatterplot use `change-detection` and add an `order` field that increases strictly in input order. The path may double back along either axis. A native image draws that path without a direction cue. Read `choice.reversal.observed` for the two IDs on the latest step. The same dots and lines in reverse would end with `choice.reversal.reversed`.

**Open parity work for image export.** The line and connected scatterplot browser hosts support `direction: true`. The native SVG and PNG outputs currently omit that overlay. To close the report card gap, compare both image formats with the Canvas and SVG hosts at the same plot size. Check a clear step, its reverse, a gap in a line and a crowded or retraced step. Match the marked endpoints, direction and suppression decisions. Verify the rasterized pixels as well as the SVG geometry. A separate answer in MCP cannot recover a missing cue for someone reading a downloaded image.

Read `structuredContent.choice` for the selected component, reasons, caveats and diagnostics. The browser and server share the same field checks. When default dots overlap, a final step is too short for a direction cue, unequal bar endpoints fall less than a CSS pixel apart, the order is ambiguous, the task is `lookup` or the audience is `screen-reader` or `agent`, expect `view: "table"` and the selected columns in `structuredContent.table`. Even a PNG request can return a table. Omit `nativeAnswer` for a table. Invalid bindings can return an input error.

### Supplying a chart in a current checkout

For explicit `nativeSource` requests, supply a matching component and omit `nativeIntent`. All three engines accept `svg`, `semantics`, `evidence` and `serve`. The bounded Node renderer also accepts these sources when configured with the corresponding executable.

| Component | Engine | Source |
| --- | --- | --- |
| `LineChart`, `BarChart`, `ConnectedScatterplot` | `semiotic4-static` | Version 3 with `plot`, `rows` and `chart` set to `line`, `bar` or `connected-scatterplot`. A connected path uses finite x/y pairs in arrival order. |
| `Scatterplot` | `semiotic4-scatter` | Version 2 with `plot`, `capacity`, `idType` and `commands`. |
| `Histogram`, `Heatmap`, `WaterfallChart` | `semiotic4-static` | A snapshot with matching `source.chart` and `view.chart` set to `histogram`, `heatmap` or `waterfall`. Include `source.data` and `view.plot`. MCP accepts up to 20,000 grid cells and excludes replay pushes. |
| `TreeDiagram`, `CirclePack`, `OrbitDiagram`, `Treemap` | `semiotic4-network` | `nodes` with unique IDs. Set `kind` to `tree` (also accepts `cluster`), `circlepack`, `orbit` or `treemap`. Omit `parent` on the root and `value` on branches. |
| `ChordDiagram`, `SankeyDiagram` | `semiotic4-network` | `kind` is `chord` or `sankey`. Supply `nodes` and `edges` with IDs. An edge has a source, a target and a positive integer value. |
| `ForceDirectedGraph`, `ProcessSankey` | `semiotic4-network` | `kind` is `force` or `process`. Supply nodes and edges. Process edges include integer `startTime` and `endTime` with start before end. These two use the solver's dimensions and expose headless layout coordinates. |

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

For a chord, force or process node, look up its ID to read incident links. A Sankey has two sorts of marks. Use `node:East` for the node and `link:transfer-1` for a specific flow. Link records preserve source and target IDs, direction, weight and any process interval. Force and process rows measure layout X and Y. Their coordinates describe placement. Read the link records to find actual transfers.

Network snapshots accept up to 512 KiB. Tree, treemap, circle pack, orbit and chord layouts allow 64 nodes, while Sankey and process layouts allow 128. Force allows 64. All accept up to 256 edges. The optional `plot` for the six mounted families has sides from 1 to 8,192 pixels with at most 16,777,216 pixels in total. Supply a `title` to name the native SVG. These snapshots use the default mark styles. The [chart communication guide](chart-communication.md) shows how field bindings choose the view.

## Local nteract and Jupyter notebooks

A wheel built from this checkout bundles all three commands. Pass just the object inside `nativeSource` to `render`. The Python wrapper selects the renderer. The pinned preview above predates the network command.

Install the wheel matching the notebook kernel's platform with `pip install --no-index /path/to/semiotic_native-…whl`. The SDK has no runtime Python dependencies. Its notebook display uses the standard SVG MIME type. The associated semantic data is available as JSON.

```python
from semiotic_native import render

chart = render({
    "version": 3, "chart": "bar", "plot": {"width": 320, "height": 140},
    "rows": [{"id": "s1", "category": "North", "value": 12}],
})
chart.evidence["markCount"]
chart  # displays an SVG in the notebook
```

`chart.semantic_scene` contains the navigable observations. Set `timeout` in seconds per call. `compile_snapshot(request)` accepts the scatter compilation envelope and returns its original UTF-8 bytes. Use `Path("chart.json").write_bytes(compile_snapshot(request))` to preserve the compiled content digest. To use a separately installed compiler, set `SEMIOTIC_STATIC_BINARY` or `SEMIOTIC_SCATTER_BINARY` in the kernel environment.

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
