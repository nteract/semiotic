# Choosing a Semiotic 4 API

Start with the data you have and the change the chart needs to survive. For example, if a shipment moves to a different destination, keep its ID and update its endpoints. The link, tooltip and selected mark can still refer to the same shipment. The layout and artwork can change independently.

| Task | Start here | Reason |
| --- | --- | --- |
| Render a complete line or bar request | [`mountChart`](static-chart.md) or `StaticChart` | The same request works for a native frame, server fallback and live browser view. |
| Keep receiving observations | [`mountLine`](line-ingestion.md) or [`mountScatterplot`](browser-host.md) | They own ingestion, replacements and recovery. Use the stable observation IDs when correcting a value. |
| Draw a custom graph or plot | [`mountNetwork` or `mountPlot`](custom-charts.md) | Start with the standard layout and change one mark or supply a layout. A field name reads an own property. A callback receives the datum and index. |
| Show a total beside its records | [Bar contributors](chart-solvers.md#publishing-grouped-and-stacked-bars) | Keep input identities with the reduction. A category label and a row ID can be different. Publish contributors only when the reader should have access to them. |
| Match a design system | [Use a preset or a versioned theme](theming.md) | Colors, patterns, selection and typography have independent settings. The renderer can identify an invalid field. |
| Reuse existing V3 props | [Convert them once when the input changes](v3-react-profile.md) | The optional converter produces a request for the regular renderer. It needs neither React nor WASM. |

## Where settings belong

* Keep the transferable request serializable. Use the chart's schema version. For example, `version: 4` on a static line request identifies the wire format. It says nothing about the version of the React library.
* Put browser callbacks, engine source and fallback frames on the host. JavaScript accessors and layout functions execute at the authoring boundary. They do not travel inside JSON.
* In React, Vue and Angular, keep a mounted chart when the request still means the same thing. Feed data through one input. Framework integration earns its place by handling updates, cleanup, focus and hydration.
* Keep domain-specific drawing in a mark or layout function. Use the ordinary chart for navigation, readings, export, linked selection and interaction. Check the rendered marks, including edges, when porting an example. Reproducing a screenshot alone leaves those behaviors untested.

## What a page carries

Import the charts a page draws by name. `@semiotic-experiment/chart-feeds` states that importing it has no side effects, and each mount is made on its own, so a bundler leaves out every chart the page does not import. A React or Vue component names the mount that draws it, so the same holds for `./charts` in those adapters. An Angular component names its mount too, and the Angular compiler decides what an application keeps.

Three kinds of code come only with the charts that use them. The map code comes with the five map charts and the two geo mounts. Node moving, perspective and the network layout come with `mountNetwork` and not with `mountPlot`. Panning and zooming come with a map or a network.

Two kinds of code are fetched only when a request asks for them, as chunks of their own in a bundler that splits what `import()` names. The brush (12 KB minified) is fetched the first time a request states one on an axis. The animation player (14 KB, and 5 KB more for its SVG painter) is fetched the first time a chart animates. A histogram, heatmap, waterfall and treemap animate unless told not to, so they fetch the player as they mount; `animation: false` leaves it out. `paintAnimationOverlay` paints a frame from a chart that animates, so by the time a frame exists the player is there, and the call stays an ordinary one.

For example, one `mountBump` brings 83 KB of minified JavaScript with it, one `mountHistogram` 66 KB and one React `Heatmap` 71 KB, where the whole package is 442 KB (166 KB at gzip). A bundler that keeps everything in one file adds the brush and the player to each: 96 KB for `mountBump` (37 KB at gzip). The WebAssembly a chart needs is fetched when the chart first mounts and is not in these numbers.

A page that mixes the chart feeds with the line and bar host or the scatterplot host carries what they share once. All three import it from `@semiotic-experiment/host-core`, which is installed beside them. A bump chart with a line chart is 163 KB of minified JavaScript on first load, and with a scatterplot as well 211 KB: what each brings, less what they share. [Installing it, and the import-map line a page with no bundler needs](host-core.md#how-the-core-ships)

`scripts/check-chart-imports.mjs` bundles one import at a time and reads back the modules that reached the bundle. It bundles each a second time in chunks, and fails if the brush or the player arrives with a chart.

## How many charts a page holds

Capacity depends on the browser, device and workload. An [earlier Chromium run](https://github.com/nteract/semiotic/blob/6f23b4771445a627aef20c4c078a6daad3aff8d5/experiments/semiotic-4/BURNDOWN.md#api-review) ran out of instance memory after 65 mixed charts. Today, mounts using the same compiled module and loader in one JavaScript realm share a [WebAssembly instance](https://developer.mozilla.org/en-US/docs/WebAssembly/Reference/JavaScript_interface/Instance). Each chart keeps its state under a separate handle. That holds for the charts of `@semiotic-experiment/chart-feeds`, the line and bar charts of `@semiotic-experiment/static-host`, the scatterplots of `@semiotic-experiment/scatter-host`, the record index that a group of linked charts reads, and the animation engine in every package. A second chart of a kind makes no instance, a second linked group makes none, and `scripts/check-chart-capacity.mjs` stands 324 charts of twelve kinds on one page.

Two things still hold an instance each. A scatterplot mounted in a worker keeps its engine in that worker. And a line, bar or scatterplot chart given its own `source` URL compiles that URL for itself, so pass one compiled `WebAssembly.Module` to every such chart to share it.

A chart lets go of its place in the engine when it is disposed, and the next chart takes it. So does the reader that `loadContinuity` returns, through its own `dispose()`, and a linked group lets go of its record index when it is disposed. Call `dispose()` on each owner. The browser may delay or skip [finalization](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/FinalizationRegistry), and event listeners can keep a mount reachable.

Sharing has two costs. The memory a shared instance has grown to stays with the page, though the room of a disposed chart is used by the next one. And charts that share an instance share its faults: when one chart's call stops the engine, the others either carry on in a fresh instance or must be mounted again, by the rule under [`engineFault`](host-core.md). One instance holds at most 65,536 charts of its module. [Size limits](limits.md)

## Moving from an earlier preview

| Earlier use | Current use |
| --- | --- |
| `attachStaticChart(element, request, options)` | `mountChart(element, request, options)`. Ship a host and its matching WASM together. The host propagates a rejected direction cue without silently stripping it and retrying. |
| `mountNetwork(element, { nodes, edges, layout })` | `mountNetwork(element, { data: { nodes, edges }, layout })`. Pass the graph itself to `push` or `reset`. The same request works for `renderNetwork`. |
| Unversioned theme | Use `"classic"` for the old palette or `{ version: 1, extends: "classic", colors: { … } }` for explicit overrides. See the [theme fields](theming.md). |
| Hatch in `fill` or grid in `fillPattern` | Use a color in `fill` and a texture in `pattern`. Use `cell: "dot"` for round grid marks. Set `pattern: "none"` to clear a previous rule’s pattern while keeping the color. |
| A host tarball installed by itself | Install the `host-core` tarball with it. Each host depends on that one package and imports it by name. On a page with no bundler, add `"@semiotic-experiment/host-core/"` to the import map. The animation engine and schema are its exports, `/motion.wasm` and `/animation.schema.json`, and no longer a host's. [How the core ships](host-core.md#how-the-core-ships) |
| `@semiotic/react/v3` and nested `portable` settings | Convert props with `@semiotic/migrate/v3`, then pass `request` to `@semiotic/react/static`. For a new chart omit the converter entirely. |

The private preview packages cover a dashboard subset. The [custom chart examples](custom-charts.md) still use the experimental chart feeds. The [migration guide](v3-react-profile.md) lists the five converted profiles, supported fields and refusals. The [remaining work](../BURNDOWN.md) tracks release evidence separately.
