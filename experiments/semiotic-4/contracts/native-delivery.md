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

The callable renderer takes the existing v3 `{component,props,options?}` JSON envelope. Its `.native()` method takes an explicit v4 source. Both share the instance's admission limit. Each native process handles one in-flight request, can serve consecutive independent frames, and exits after one idle second. Abort, deadline, malformed transport or oversized output kills and reaps the process before the caller's capacity slot is released. A busy renderer rejects immediately. Each Rust request also has a 4 MiB input ceiling and a 16 MiB serialized output ceiling. `maxHeapMb` applies to the v3 JavaScript worker heap. Container or service memory quotas govern native process RSS.

`semiotic4-static evidence` reads one source from stdin and writes SVG, render evidence and the shared semantic scene together as JSON. `semiotic4-static serve` provides the same operation over a reusable stdin/stdout connection. Prefix each UTF-8 JSON payload and each reply with its unsigned four-byte little-endian length. Rejected complete sources return `{"error":"..."}`. Truncated or oversized transport frames close the connection.

## MCP

Start the Linux x86-64 image and connect your MCP client to `http://127.0.0.1:8080/mcp`. This digest selects the server and both native executables shipped with this preview. The downloads also include the image archive for offline loading. [Container instructions](https://github.com/nteract/semiotic/blob/8cb6f1bb95d0f94b9eb48430e917aec165561a7f/deploy/v4-native/README.md)

```sh
docker run --rm -p 127.0.0.1:8080:8080 ghcr.io/nteract/semiotic-native-mcp@sha256:cefc1b6e40d72e6cb8faf498769cc5cd34d07b04d692a409a495ffd45d30aabd
```

The image configures the native binary path. When starting the server from a checkout, set `SEMIOTIC_STATIC_BINARY` to the executable's absolute path. The developer-profile `renderChart` tool accepts `nativeSource` for `LineChart` or `BarChart`. The component must match the source's `chart` field. SVG and PNG formats use the same native evidence. The reply includes the semantic scene in `structuredContent.semanticScene`. Passing component props or artifact-transfer options together with `nativeSource` returns an input error.

```json
{"component":"LineChart","nativeSource":{"version":3,"chart":"line","plot":{"width":360,"height":160},"rows":[{"id":"a","x":0,"y":3},{"id":"b","x":1,"y":5}]}}
```

## Local nteract and Jupyter notebooks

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
