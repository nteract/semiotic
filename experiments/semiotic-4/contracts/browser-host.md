# Browser scatterplot host

The experimental ESM package loads the Rust scatterplot engine into WebAssembly. It accepts a version 3 request, including optional initial commands. A Rust owner retains the records and computes a canonical semantic scene. The browser can present a native SVG or paint the same geometry on Canvas. Both surfaces have keyboard selection, pointer interaction and an accessible HTML data table. [Wire contract](live-scatter.md) · [Runnable example](../examples/browser-scatter.html)

## Mount and update

The build places the JavaScript, TypeScript declarations and WASM alongside each other in the package. Serve these assets over HTTP. The loader fetches the bundled binary relative to its own module URL. A custom URL or an already compiled `WebAssembly.Module` can also be supplied. Serve the WASM with the `application/wasm` MIME type to allow streaming compilation.

```js
import { loadScatterRuntime, mountScatter } from "@semiotic-experiment/scatter-host"

const runtime = await loadScatterRuntime()
const chart = mountScatter(document.getElementById("trips"), runtime, {
  version: 3,
  capacity: 100,
  idType: "string",
  plot: { width: 460, height: 240 },
  data: [{ id: "trip-01", x: 5.5, y: 26 }]
})
const receipt = chart.push({ id: "trip-02", x: 3, y: 17 })
if ("revision" in receipt) console.log(chart.snapshot().rows)
chart.dispose()
```

The initial `data` array commits a replacement on the same owner that accepts later pushes. Omitting data starts the owner at revision zero. Supplying `data: []` starts an explicitly empty dataset at revision one. Use `chart.push(rows)` for an atomic batch or `chart.setData(rows)` to replace the current dataset. A request with `commands` can still replay a history.

Main-thread scatterplots using the same packaged loader share its compiled engine and instance. Each mount opens an owner of its own in that instance, with its own rows, revision counter and source-ID dictionary, at its own handle: a number below 65,536 that is the first argument of `scatter_call`, `scatter_hit`, `scatter_scene`, `scatter_delta`, `scatter_chrome` and `scatter_semantics` in ABI version 2. `scatter_close(handle)` lets go of the owner, and a module without that export keeps a single chart and is refused as `incompatibleWasm`. A chart given its own `source` URL compiles that URL for itself and holds an instance of its own, so pass one compiled `WebAssembly.Module` to every chart to share it. Mounting and dispatch are synchronous after compilation. A load or initialization failure throws before a chart is attached. A mounted chart owns a private subtree. Disposing it removes its nodes, detaches event handlers and lets go of its rows in the engine, and the next chart mounted takes its place there. Finalization is a best-effort fallback. Call `dispose()` for predictable cleanup. Disposal is idempotent. Calling `dispatch` or `snapshot` on a disposed chart throws `InvalidStateError`.

Charts that share an instance share its faults. When one scatterplot's call stops the engine, the others report `engineFault` with `another chart stopped the engine they shared` on their next call and are mounted again, since their rows went with the instance. A scatterplot mounted afterwards opens in a fresh instance. [What a stopped engine reaches](host-core.md) · [How many charts a page holds](api-boundaries.md#how-many-charts-a-page-holds)

## Commits, presentation and input

`dispatch` returns the Rust receipt. Accepted commands advance `committedRevision`. When Rust can describe an update as prefix eviction plus suffix insertion, it sends only the new rows, marks, omissions and selection. This covers appends, selection, and replacements that preserve a matching suffix of the previous data as their new prefix. When domains move, Rust also sends updated domains, axis ticks and plot bounds. The host projects surviving marks through the Rust WASM projection export. Worker mounts share the compiled module with the presentation thread and instantiate its pure projection on the first domain change. The SVG host refreshes axes from Rust and retains surviving circles. Canvas paints just the new suffix when pixels remain valid, and repaints after drawn marks leave, selection changes, or domains move. Both append and prune table rows in place. Other updates, skipped revisions and older WASM versions use a complete frame. On success, `presentedRevision` catches up and `snapshot()` returns a detached copy of the displayed scene.

If a command commits but its frame exceeds the output limit, the receipt still identifies the committed revision. The previous scene stays visible, `presentationError` identifies the failure and chart interactions are suspended. Submit a correcting command, such as a smaller replacement, using `committedRevision`. The next successful frame restores interaction and clears the error. An ordinary command rejection leaves both revisions unchanged.

Hover a drawn mark to see its authored ID and labeled x and y values. Clicking it selects its source record. Focus the chart and use arrows, Home, End, Page Up or Page Down to select a mark in semantic navigation order. Escape dismisses the tooltip and clears selection. With focus outside the chart, Escape dismisses a hover tooltip and leaves the selection alone. The chart is one stop in the tab order. [Keys, tab stop and errors in every host](host-core.md) The data table includes every retained record and identifies missing values. Change the inner plot size by dispatching `resizeViewport`.

For non-DOM consumers, `runtime.createOwner(request)` returns an owner exposing `dispatch(command)`, `frame()` and `dispose()`. A frame contains `scene` and `svg` derived from the same revision. Frames returned to JavaScript are detached from Rust memory. Direct owners can inspect a commit before requesting a frame.

## Canvas and responsive sizing

`mountScatter`, `mountWorkerScatter` and `mountScatterplot` use Canvas by default. Set `renderer: "svg"` in the mount options to request SVG, or `autoResize: true` for a responsive plot. Both renderer options are available on the root and `/scatterplot` React, Vue and Angular components. [Canvas-first rendering](rendering.md) The Canvas host requests a semantic scene directly from Rust. It paints the marks inside the clipping rectangle, the plot grown by `markBleed`, at the device pixel ratio and uses the displayed geometry for hit testing. A point on the plot's edge is painted and hit across its whole disk. If marks overlap, the topmost painted mark wins. The HTML table preserves rows with missing coordinates on both rendering surfaces.

For variable circles, set `points.size` with a [label, domain and radius range](live-scatter.md#sizing-and-coincident-readings). The high-level `mountScatterplot` reads `sizeField` (default `"size"`) on initial data, `push` and `setData`. Direct commands use `row.size`. A missing size stays in the table. The tooltip reports the raw measurement and any exact coincidences. Use the arrow keys or select a table row to read a covered point. The main thread and worker present full frames for this option.

With `autoResize` enabled, the host observes the container content width and applies the latest measurement on an animation frame using the opening chart's margins and inner aspect ratio. Deferring DOM updates until after observer delivery avoids resize loops in WebKit. A resize dispatches `resizeViewport` and participates in the same revision protocol as application commands. If you are reading a point with the keyboard, the tooltip follows it to its new location. A dismissed reading stays closed. Pointer tooltips close when the plot changes under the pointer. Use explicit viewport commands when the application controls both dimensions. Disposal disconnects the observer and cancels the pending frame.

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

Each mount creates a dedicated module worker. The worker owns a WASM instance of its own, which no other chart shares, and commits commands in order. For a page with many scatterplots, compare worker memory and responsiveness with [main-thread sharing](api-boundaries.md#how-many-charts-a-page-holds) on the target device. The browser thread owns DOM, Canvas and input events. Dispatch resolves at commit. The browser can coalesce presentations, and `presented(n)` resolves with the actual displayed revision once it reaches or exceeds `n`. This receipt acknowledges updating the displayed surface. Browser compositing timing is measured separately. `skippedPresentations` counts intervening revisions skipped between published frames. A stale frame cannot update a newer scene, and stale geometry cannot select a current row. A reader can still hover the picture on the screen while a newer one is on its way. The tooltip and `state()` then describe the displayed revision, and the next picture closes a reading of the old one.

The controller is available immediately. You can dispose it during loading or while a command or presentation is pending. Disposal terminates its worker, detaches the view, and rejects pending operations. A remount gets a new owner. A failed frame preserves the successful data commit and rejects the corresponding presentation waiter. A subsequent command can produce a usable scene. There is a bound of 64 outstanding command requests and 64 presentation waiters. A full command queue returns `queueFull`; a full waiter queue rejects with that diagnostic. The worker option `source` accepts a WASM URL or an already compiled module. Serve the worker entry and its module dependencies with the package, and allow module workers in the page's security policy.

The worker reserves a command slot before structured cloning can invoke a getter on the submitted object. Nested dispatches observe the occupied slot. If a getter disposes the chart, the outer receipt and any outstanding presentation promises reject with the disposal error. An already displayed revision resolves immediately even when all presentation slots are occupied. A future revision can stay pending until a frame reaches it, a corresponding failure arrives, or the chart closes. [Worker lifetime proof and reproduction](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/worker/README.md)

Each frame reply refers to a single outstanding request. A delta must extend the displayed base by one revision. If its base or successor is wrong, the host keeps the chart and table visible and requests one full scene. Callers waiting for the affected revision continue waiting during that retry. A second incompatible reply fails that presentation. A later valid commit can still be displayed. While animation is paused, commands can commit and the base scene stays visible until a matching frame is published after resume. [Frame admission and recovery proof](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/worker-frame/README.md)

### When a worker helps

A worker takes the engine's work off the main thread. Drawing and the table stay there. That helps when a change needs a complete frame, and makes little difference to a single appended row.

| One change to 10,000 rows | Sent | Main thread, no worker | Main thread, worker | Until shown, worker |
|---|---:|---:|---:|---:|
| Append a row to a full window | 0.3 KiB | 1.6 ms | 1.6 ms | 1.7 ms |
| Resize the plot | 809 KiB | 9.1 ms | 3.5 ms | 12 ms |
| Replace every row | 900 KiB | 18 ms | 4.8 ms | 23 ms |

**Push rows that arrive together in one call.** A small update can only follow the revision on the screen by one step. If two commits land before the next frame, the worker sends the complete scene. At about 310 rows a second into a 10,000-row window, five separate pushes every 16 ms sent 42 MiB a second and left the picture behind the data two thirds of the time. One `push` of the same five rows sent 37 KiB a second and was behind 10% of the time.

The pointer is tested on the main thread against the picture on the screen. With 10,000 points a move takes 0.1 ms, and it never waits for a busy worker. Without a worker, the Rust index answers in 0.003 ms after about 1.5 ms to rebuild it following each change. Both named the same point at every position tried, through selection, resize, lag and pause.

These are medians from one Apple M5 Max in headless Chromium, and leave out layout and compositing. Expect larger numbers on a phone. Run `node scripts/measure-worker-host.mjs <scatter-host.tgz>` on the device you care about. [Measurement](../scripts/measure-worker-host.mjs) · [This run](../evidence/worker-local-2026-12-23.json)

### Checks

The packed worker suite exercises delayed frames, reversed replies, queue saturation during resize, disposal during initialization and output-limit recovery. Firefox also exposed a case where replacing the hovered SVG under a stationary pointer could reopen a tooltip just dismissed with Escape. The shared input handler keeps keyboard selection and dismissal in effect until the pointer moves. The checks cover both rendering surfaces. Use `SCATTER_BROWSER=firefox` or `SCATTER_BROWSER=webkit` with the packed Canvas and worker checks to replay these cases in another browser. [Worker regressions](../scripts/check-worker-host.mjs)

## Framework consumers

The separate experimental packages export a `Scatterplot` component for React, Vue and Angular. The host package has no framework dependencies. The components accept a version 3 request, renderer, automatic sizing and execution mode. They attach the chart during the client lifecycle. They dispose it on unmount, or when the request, renderer, sizing or execution mode says something different; a request that says the same thing in a new object keeps the mounted chart. [Updating a mounted chart](host-core.md#updating-a-mounted-chart) The chart-change callback or output supplies the mounted owner for `push` and `setData`. With a stable request, a new framework `data` array also replaces the owner’s rows in place. Use explicit commands to check a revision or replay an edit trace. Server rendering produces the framework container; the chart attaches after the client hydrates it.

The external demos exercise the packed packages through their normal framework build tools. [React consumer](../examples/frameworks/react/App.tsx) · [Vue consumer](../examples/frameworks/vue/App.vue) · [Angular consumer](../examples/frameworks/angular/app.ts)

## Bounds and measurement

The browser admits capacities up to 50,000 and returns `capacityLimit` above that bound. The opening request uses the live protocol's command and row budgets. After opening, each dispatch gets its own 4 MiB input and 50,000-row budget. The 50,000-entry string-ID dictionary lasts for the owner’s lifetime. Each serialized WASM response can occupy up to 16 MiB. Supply JSON-compatible values. JavaScript nonfinite numbers and non-JSON values such as bigint yield `invalidInput` before serialization can change their meaning.

The browser comparison uses fresh Chromium processes and two implementations of the same bounded scatterplot with the same Canvas renderer and accessible table. It measures cold startup, payload, keyboard response, semantic preparation and repeated disposal. [Measurement protocol](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/benchmarks/browser-protocol.md) · [Native/WASM checks](../scripts/check-wasm-parity.mjs) · [Worker checks](../scripts/check-worker-host.mjs)


A mounted scatter chart accepts the optional `scatterAnnotations(specs)` factory from `@semiotic-experiment/static-host/scatter-annotations`. Pass the resolved factory as the `annotations` mount option for SVG or Canvas, including worker delivery. [Streaming annotation example and coverage](annotations.md)
