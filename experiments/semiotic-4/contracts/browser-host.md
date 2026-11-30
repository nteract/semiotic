# Browser scatterplot host, M3 first slice

The experimental ESM package loads the Rust scatterplot engine into WebAssembly and mounts a chart in a vanilla browser application. It accepts a version 2 request, including optional initial commands. The Rust owner retains the live records across subsequent calls and produces both the native SVG and semantic scene for each presented revision. The host turns the semantic table into HTML and attaches browser interactions to the SVG. [Wire contract](live-scatter.md) · [Runnable example](../examples/browser-scatter.html)

## Mount and update

The build places the JavaScript, TypeScript declarations and WASM alongside each other in the package. Serve these assets over HTTP. The loader fetches the bundled binary relative to its own module URL. A custom URL or an already compiled `WebAssembly.Module` can also be supplied. Serve the WASM with the `application/wasm` MIME type to allow streaming compilation.

```js
import { loadScatterRuntime, mountScatter } from "@semiotic-experiment/scatter-host"

const runtime = await loadScatterRuntime()
const chart = mountScatter(document.getElementById("trips"), runtime, {
  version: 2,
  capacity: 100,
  idType: "string",
  plot: { width: 460, height: 240 },
  commands: []
})
const receipt = chart.dispatch({
  op: "append",
  expectedRevision: chart.committedRevision,
  row: { id: "trip-01", x: 5.5, y: 26 }
})
if ("revision" in receipt) console.log(chart.snapshot().rows)
chart.dispose()
```

Load the runtime once and share the compiled module across mounts. Each mount creates a separate instance with its own memory, revision counter and source-ID dictionary. Mounting and dispatch are synchronous after compilation. A load or initialization failure throws before a chart is attached. A mounted chart owns a private subtree. Disposing it removes its nodes, detaches event handlers and releases references to the WASM instance. Disposal is idempotent. Calling `dispatch` or `snapshot` on a disposed chart throws `InvalidStateError`.

## Commits, presentation and input

`dispatch` returns the Rust receipt. Accepted commands advance `committedRevision`. The host requests one frame containing both the semantic scene and SVG for that revision. It prepares the DOM before replacing the displayed chart. On success, `presentedRevision` catches up and `snapshot()` returns a detached copy of the displayed scene.

If a command commits but its frame exceeds the output limit, the receipt still identifies the committed revision. The previous scene stays visible, `presentationError` identifies the failure and chart interactions are suspended. Submit a correcting command, such as a smaller replacement, using `committedRevision`. The next successful frame restores interaction and clears the error. An ordinary command rejection leaves both revisions unchanged.

Hover a drawn mark to see its authored ID and labeled x and y values. Clicking it selects its source record. Focus the chart and use arrows, Home or End to select a mark in semantic navigation order. Escape dismisses the tooltip and clears selection. The data table includes every retained record and identifies missing values. Change the inner plot size by dispatching `resizeViewport`.

For non-DOM consumers, `runtime.createOwner(request)` returns an owner exposing `dispatch(command)`, `frame()` and `dispose()`. A frame contains `scene` and `svg` derived from the same revision. Frames returned to JavaScript are detached from Rust memory. Direct owners can inspect a commit before requesting a frame.

## Bounds and remaining M3 work

The default host runs synchronously on the browser thread and presents SVG. The browser admits capacities up to 50,000 and returns `capacityLimit` above that bound. The opening request uses the version 2 command and row budgets. After opening, each dispatch gets its own 4 MiB input and 50,000-row budget. The 50,000-entry string-ID dictionary lasts for the owner’s lifetime. A combined serialized scene and SVG can occupy up to 16 MiB. Supply JSON-compatible values. JavaScript nonfinite numbers and non-JSON values such as bigint yield `invalidInput` before serialization can change their meaning.

Remaining M3 work includes the worker and cancellation contract, automatic container measurement, Canvas rendering, React/Vue/Angular integration, and comparable cold-start and lifecycle measurements. The packed-consumer check exercises vanilla ESM, browser events and owner cleanup. The WASM parity check compares complete native and WASM frames across the shared command corpus. [Browser checks](../scripts/check-browser-host.mjs) · [Native/WASM checks](../scripts/check-wasm-parity.mjs)
