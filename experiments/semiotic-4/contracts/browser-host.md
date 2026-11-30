# Browser scatterplot host

The experimental ESM package loads the Rust scatterplot engine into WebAssembly. It accepts a version 2 request, including optional initial commands. A Rust owner retains the records and computes a canonical semantic scene. The browser can present a native SVG or paint the same geometry on Canvas. Both surfaces have keyboard selection, pointer interaction and an accessible HTML data table. [Wire contract](live-scatter.md) · [Runnable example](../examples/browser-scatter.html)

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

## Canvas and responsive sizing

Pass `{ renderer: "canvas", autoResize: true }` as the fourth argument to `mountScatter`. SVG and fixed plot dimensions are the defaults. The Canvas host requests a semantic scene directly from Rust. It paints the marks inside the clipping rectangle at the device pixel ratio and uses the displayed geometry for hit testing. If marks overlap, the topmost painted mark wins. The HTML table preserves rows with missing coordinates on both rendering surfaces.

With `autoResize` enabled, the host observes the container content width and applies the latest measurement on an animation frame using the opening chart's margins and inner aspect ratio. Deferring DOM updates until after observer delivery avoids resize loops in WebKit. A resize dispatches `resizeViewport` and participates in the same revision protocol as application commands. Use explicit viewport commands when the application controls both dimensions. Disposal disconnects the observer and cancels the pending frame.

The Canvas bitmap is limited to 16,777,216 device pixels and 32,767 pixels per dimension. An unpresentable bitmap follows the frame-error contract. The table updates rows by record handle, retaining cells and focus for records that survive selection, resize, updates, eviction or reordering. A large-window test originally found the host rebuilding the full table on each selection. Regression checks cover surviving row identity and focus, missing data, rejected updates and presentation failures on SVG and Canvas. Both use the same table implementation in main-thread and worker mounts. [Table and interaction regressions](../scripts/check-canvas-host.mjs)

## Dedicated worker

```js
import { mountWorkerScatter } from "@semiotic-experiment/scatter-host"

const chart = mountWorkerScatter(container, request, { renderer: "canvas" })
await chart.ready
const receipt = await chart.dispatch({
  op: "select", id: "trip-04", expectedRevision: chart.committedRevision
})
if ("revision" in receipt) {
  const paint = await chart.presented(receipt.revision)
  console.log(paint.revision, chart.snapshot().selected)
}
chart.dispose()
```

Each mount creates a dedicated module worker. The worker owns the WASM instance and commits commands in order. The browser thread owns DOM, Canvas and input events. Dispatch resolves at commit. The browser can coalesce presentations, and `presented(n)` resolves with the actual displayed revision once it reaches or exceeds `n`. This receipt acknowledges updating the displayed surface. Browser compositing timing is measured separately. `skippedPresentations` counts intervening revisions skipped between published frames. A stale frame cannot update a newer scene, and stale geometry cannot select a current row.

The controller is available immediately. You can dispose it during loading or while a command or presentation is pending. Disposal terminates its worker, detaches the view, and rejects pending operations. A remount gets a new owner. A failed frame preserves the successful data commit and rejects the corresponding presentation waiter. A subsequent command can produce a usable scene. There is a bound of 64 outstanding command requests and 64 presentation waiters. A full command queue returns `queueFull`; a full waiter queue rejects with that diagnostic. The worker option `source` accepts a WASM URL or an already compiled module. Serve the worker entry and its module dependencies with the package, and allow module workers in the page's security policy.

The packed worker suite exercises delayed frames, reversed replies, queue saturation during resize, disposal during initialization and output-limit recovery. Firefox also exposed a case where replacing the hovered SVG under a stationary pointer could reopen a tooltip just dismissed with Escape. The shared input handler keeps keyboard selection and dismissal in effect until the pointer moves. The checks cover both rendering surfaces. Use `SCATTER_BROWSER=firefox` or `SCATTER_BROWSER=webkit` with the packed Canvas and worker checks to replay these cases in another browser. [Worker regressions](../scripts/check-worker-host.mjs)

## Framework consumers

The separate experimental packages export a `Scatterplot` component for React, Vue and Angular. The host package has no framework dependencies. The components accept a version 2 request, renderer, automatic sizing and execution mode. They attach the chart during the client lifecycle and dispose it on unmount or input replacement. The chart-change callback or output supplies the mounted owner for streaming commands. Keep request identity stable while dispatching live mutations. Server rendering produces the framework container; the chart attaches after the client hydrates it.

The external demos exercise the packed packages through their normal framework build tools. [React consumer](../examples/frameworks/react/App.tsx) · [Vue consumer](../examples/frameworks/vue/App.vue) · [Angular consumer](../examples/frameworks/angular/app.ts)

## Bounds and measurement

The browser admits capacities up to 50,000 and returns `capacityLimit` above that bound. The opening request uses the version 2 command and row budgets. After opening, each dispatch gets its own 4 MiB input and 50,000-row budget. The 50,000-entry string-ID dictionary lasts for the owner’s lifetime. A combined serialized scene and SVG, or a scene-only response, can occupy up to 16 MiB. Supply JSON-compatible values. JavaScript nonfinite numbers and non-JSON values such as bigint yield `invalidInput` before serialization can change their meaning.

The browser comparison uses fresh Chromium processes and two implementations of the same bounded scatterplot with the same Canvas renderer and accessible table. It measures cold startup, payload, keyboard response, semantic preparation and repeated disposal. [Measurement protocol](../benchmarks/browser-protocol.md) · [Native/WASM checks](../scripts/check-wasm-parity.mjs) · [Worker checks](../scripts/check-worker-host.mjs)
