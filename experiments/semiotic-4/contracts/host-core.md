# Shared browser host behaviour

The shared authoring API separates a mark’s evidence from its geometry and role. [Compose readings, annotate them and partition sums](visual-literacy.md).

The scatter host, the line and bar host, the snapshot player and the view that draws histograms, heatmaps and waterfalls are built on one TypeScript core, `packages/host-core`. The core holds what a reader meets in every chart: the keys, the tab stop, the tooltip, the data table, the error type and the WebAssembly loader. A behaviour stated on this page holds in all four and in the React, Vue and Angular adapters that mount them. In the tables below, "rectangle" means the histogram, heatmap and waterfall view.

| Core module | What it holds | Used by |
| --- | --- | --- |
| `marks`, `partition` | definitions, signed contributions, bindings and proportional cuts | scatter host, static host and chart feeds |
| `continuity`, `readings` | [follow records or a question](continuity.md#follow-a-question-across-views) | static host reader over mounted or declared evidence for any frame |
| `errors` | `HostError`, the one failure type | scatter, line and bar, snapshot, rectangle |
| `loader` | fetch, compile and version-check an engine; encode a request; read a reply | scatter, line and bar |
| `keyboard` | the chart keys, the cursor over marks and the single tab stop | scatter, line and bar, snapshot, rectangle |
| `tooltip` | the tooltip element, its placement, its theme, Escape and its place in a run of hovers | scatter, line and bar, snapshot, rectangle |
| `hover-run` | whether a hover started a run of hovers or continues one, for the tooltip and for `state()` | every host that shows the tooltip or keeps `state()` |
| `keyed-table` | the accessible data table, paged at 100 rows | line and bar, rectangle |
| `scatter-table`, `scatter-canvas` | the scatter data table and the Canvas painter | scatter, snapshot |
| `svg-admission` | the allowlist every engine-written SVG passes before it reaches the page | scatter, line and bar, rectangle |
| `status` | the status region and the fallback shown before a chart loads | scatter, line and bar, snapshot |
| `theme` | theme types, validation and paint | scatter, line and bar, rectangle |
| `observations` | the frozen `state()` record of the hovered, focused and selected marks, the hover's place in its run, what is brushed and what a legend hides, its listeners and `onChange` | scatter, line and bar, rectangle, and the Canvas view the other chart-feeds mounts share |
| `display` | the watcher for a new pixel ratio and for forced colors, and the system colors a bitmap paints with while they are forced | line and bar, rectangle, the shared Canvas view |
| `furniture-request` | the readers for a request's `title`, `axes` and `legend`, the refusal for each wrong member, and the brushes a request asks for | scatter, line and bar, chart feeds |
| `brush` | a [brush](interaction.md#brushing-a-chart): the drag, the keys, the sliders, snapping to bins and what `state().brushed` reports | scatter, line and bar, chart feeds |
| `brush-surface` | the element kept over the plot, the numeric axes and the notice of each draw that a brush reads | scatter, line and bar |
| `link-charts`, `highlight-layer` | [linked charts](interaction.md#linked-selection): the join between views, pins, legends, linked brushes, and the Canvas drawn over each view | line and bar, chart feeds |
| `linked-dashboard` | a container of linked charts that are added, removed and resumed | line and bar, chart feeds |
| `record-index` | the reader that joins views by record through a compiled engine | chart feeds |
| `beside`, `clip-hit`, `semantic` | tooltip geometry, clipped hit testing and scene types | scatter, line and bar, snapshot, rectangle |

## Keys

Every host reads a key with `navigationIntent`. The same key asks for the same thing in each of them.

| Key | What it does |
| --- | --- |
| Right or Down arrow | Next mark in reading order |
| Left or Up arrow | Previous mark in reading order |
| Shift and an arrow | The next mark along that screen axis, by mark centre |
| Home, End | First mark, last mark |
| Page Down, Page Up | Ten marks forward, ten marks back |
| Escape | Dismiss the tooltip. With focus in the chart it also clears the selection or the inspected mark |

Movement stops at either end. With nothing selected, a forward key starts at the first mark and a backward key at the last. A key pressed with Alt, Control or Meta belongs to the browser or to assistive technology, and the chart ignores it.

Escape dismisses a hover tooltip wherever focus is. The tooltip listens on the document only while it is showing. A reader who hovers a mark and then presses Escape with focus in a text field, or with no focus at all, sees the tooltip go; the selection is left alone and the key still reaches the page. A pointer that has not moved does not reopen the tooltip.

## One tab stop

A chart is one stop in the page's tab order. Tab enters it once and leaves it once; the arrow keys move inside it. A [brush](interaction.md#brushing-a-chart) a request asks for on an axis is a control of its own, and its ends are further stops after the plot.

Canvas mounts give the plot one tab stop and move a cursor over the displayed marks. Source IDs carry the reading through a push. An explicitly mounted SVG line, bar or rectangle chart gives one mark a roving tab stop. The standalone SVG exporter keeps every drawn point or bar focusable for readers opening the document without a script. [Canvas-first rendering](rendering.md)

### Reading the table

After the plot, Tab reaches the controls for the data table. If the table is
collapsed, open its disclosure first. A chart in a column header is a button.
Press Enter to open its values and Escape to return. Tab past the summaries to
reach the rows, then use Up and Down within the rows. The rows share one stop.

Summaries cover the current page. A numeric column shows a histogram by
default. A single series in the line host shows the measure in observation
order, leaving a gap for a missing value. Repeated categories show frequencies.
The detail table reports the readings at the time you opened it.

Use `[data-semiotic-disclosure] summary` and `[data-semiotic-table]` in CSS.
The controls inherit `--semiotic-table-text`, `--semiotic-table-background`
and `--semiotic-table-accent` from the parent.

## Errors

Every host throws a `HostError`. `error.code` is a stable string to branch on, `error.diagnostic` is the complete record behind it and `error.message` is a sentence for a reader. `ScatterError`, `ThemeError` and `ArtifactError` extend `HostError` and keep their names, so `instanceof` checks written against them still hold.

```js
import { mountChart, HostError } from "@semiotic-experiment/static-host"

try {
  await mountChart(element, request).ready
} catch (error) {
  if (error instanceof HostError && error.code === "wasmLoadFailed") retryLater(error.diagnostic.status)
  else throw error
}
```

| Code | Meaning |
| --- | --- |
| `wasmUnavailable` | The browser has no WebAssembly |
| `wasmLoadFailed` | The engine could not be fetched. `diagnostic.status` is the HTTP status when there was a response |
| `incompatibleWasm` | The engine's ABI or version is not the one this host speaks, or its reply is out of bounds |
| `invalidInput` | The request holds a value JSON cannot carry, such as a nonfinite number or a bigint |
| `inputTooLarge` | The encoded request is larger than the engine admits |
| `unsupportedEngine` | A custom engine lacks the export an operation needs. `diagnostic.feature` names it |
| `engineFault` | An engine stopped inside a call, by a trap such as an exhausted memory. Nothing was decided. The owner lets go of that engine and reports this code from then on without entering it again, so mount the chart again. Every host that keeps an engine does this: the scatterplot, static charts and their readers, the chart feeds with their rect and furniture presentation, retention, animation, and the axis-label and network solvers. The scatterplot, static and presentation hosts throw their error class. The feeds, retention, animation and the two solvers throw a plain `Error` that carries the code. Charts drawn from one module share one instance of it, in every package, so a stop reaches every chart that was using it, and that instance is not entered again by any of them. A chart that keeps nothing in the engine between calls carries on in a fresh instance: the chart solvers and network placement, the static renderer, theme, annotation and interaction readers, the scatterplot's projection, the furniture presentation, which opens again from its last request and look, the record index of a linked group, which indexes its last rows again, and the animation player, which opens again from its last marks without a transition. A chart that keeps its data in the engine reports this code as well, with `another chart stopped the engine they shared`, and is mounted again: line and bar charts, scatterplots, the count and time owners, the layout and physics feeds, and the rect presentation. If restoring a chart fails, that owner reports `engineFault` and needs remounting. A refused restore releases its new handle. A trap during restore retires the affected instance. A scatterplot in a worker has an instance of its own and is reached by no other chart's stop |

A refusal by the engine itself keeps the engine's own code: `capacityLimit` for a scatter capacity past its bound, for example, or `invalidTheme` for a refused theme. [Size limits](limits.md) · [Themes and style rules](theming.md)

The line and bar host and the scatterplot host import these classes from one package, `@semiotic-experiment/host-core`, so `HostError` is one class for both and `instanceof` holds whichever of them exported it. The snapshot player carries a copy of its own: test its errors against the class the snapshot package exports. Anywhere else, and for a histogram, heatmap or waterfall, whose package exports no error class, branch on `error.name` and `error.code`.

A chart that is disposed while it loads, or while an update is pending, rejects what was pending with a `DOMException` named `AbortError`. Nobody is waiting for that answer, and the framework adapters do not report it.

## Updating a mounted chart

A framework re-renders with new objects that say the same thing. A mounted chart is kept across those renders, with its plot, its table, the focused mark and an open tooltip.

`chart.update(change)` on a line, bar or connected scatterplot takes the request members to change. A change of `theme` or `styleRules` alone restyles the chart in place and keeps its rows, pushed ones too. Updates capture the values supplied at the call. Writes run in order. Each patch applies to the last accepted request, even if the previous call rejected while this patch was waiting. Any other member reopens the chart from the request’s own data if the resulting request differs.

| The changed request | What happens |
| --- | --- |
| Says the same thing | An equal full request leaves the drawing alone. On `mountChart`, consecutive identical patches share one promise, including a refusal |
| Supplies only `theme` or `styleRules` | The chart is restyled in place. Its rows, pushed ones too, stay as they are |
| Differs | The engine reopens in place and the result is presented through the push path. The plot element, the table element, unchanged rows and the focused mark are the same DOM nodes afterwards |
| Is refused by the engine | The promise rejects with a `HostError`. The chart keeps showing the last good request |
| Names another chart type, or changes `inline` | The promise rejects with a `TypeError`. Mount a new chart to change either |
| Arrives after disposal | The promise rejects with an `AbortError` |

A mounted line also has `setData(rows)`, and a connected scatterplot has `setData(points)`. Both replace the rows through the same path. A mounted histogram, heatmap or waterfall has `reset(rows)`, which keeps the drawing and its table. A waterfall's `reset` returns a promise, because it opens a new owner; a disposal that overtakes it rejects with an `AbortError`.

The `onChartError` mount option is called once when a mount fails while the chart is still wanted. It is not called for a disposal.

```js
const chart = mountChart(element, request, { onChartError: error => report(error.code) })
await chart.update({ rows: nextRows })
```

## Framework adapters

The React, Vue and Angular components follow one rule: mount once, then update in place.

| Component | Mounts again when | Otherwise |
| --- | --- | --- |
| `StaticChart`, and the version 3 `LineChart` and `BarChart` built on it | `source` or the chart type changes | A changed request goes to `update`. An equal request in a new object does nothing |
| The 51 components of the `charts` entry, `Line` from `line`, `Scatterplot` from `scatterplot` | The request, `source`, `viewSource`, `animation` or `animationSource` says something different, `tooltip` or a `format` member changes between a function, `false` and nothing, or `annotations` is another layer | New `data` goes to the chart's `reset` or `setData`. A chart with neither is mounted again. A `tooltip`, `format` or state function that is a new function on each render is called through the mounted chart, which is not mounted again for it |
| `Scatterplot` from the package root | The request says something different, or `runtime`, `source`, `execution`, `renderer`, `autoResize` or `annotations` changes | A new `data` array replaces the rows in place |

Two requests "say the same thing" when they serialize to the same JSON. An inline object literal in JSX or a template therefore costs nothing.

The hovered, focused and selected marks reach `onChartState` in React, the `chart-state` event in Vue and the `chartState` output in Angular, as the record the handle's `state()` returns. [Chart state](chart-furniture.md#handle-members)

A failure reaches `onChartError` in React, the `chart-error` event in Vue and the `chartError` output in Angular. A refused request is reported once, however many times the component renders with it. A chart whose mount failed is tried again when its request or its data changes.

[React re-render check](../scripts/check-adapter-rerender.mjs) · [Framework example, React](../examples/frameworks/feeds/react/App.tsx) · [Vue](../examples/frameworks/feeds/vue/App.vue) · [Angular](../examples/frameworks/feeds/angular/app.ts) · [Framework check](../scripts/check-framework-chart-feeds.mjs)

## How the core ships

`@semiotic-experiment/host-core` is a package of its own. The line and bar host, the scatterplot host and the chart feeds depend on it and import it by name, so an install holds one copy, a page that mixes them runs it once and a bundler carries it once. Beside the core it ships the animation client and the animation engine, `semiotic_motion.wasm`, so those ship once too. It depends on nothing. `@semiotic-experiment/host-core/motion.wasm` and `@semiotic-experiment/host-core/animation.schema.json` name the engine and the animation schema.

Install it with a host. The experiment publishes nothing, so name both tarballs, and npm finds the dependency among them:

```sh
npm install ./semiotic-experiment-static-host-0.0.0-experiment.tgz ./semiotic-experiment-host-core-0.0.0-experiment.tgz
```

A bundler needs nothing more. A page with no bundler adds one line to its import map: the package name, as a prefix, for its `dist` folder.

```html
<script type="importmap">{ "imports": {
  "@semiotic-experiment/static-host": "/node_modules/@semiotic-experiment/static-host/dist/index.js",
  "@semiotic-experiment/host-core/": "/node_modules/@semiotic-experiment/host-core/dist/"
} }</script>
```

A worker reads no import map. The scatterplot's worker entry is therefore one file that carries everything the worker runs, and `mountWorkerScatter` needs nothing more on such a page.

The snapshot player stays sealed: it copies the core modules its code reaches into its own `dist` and depends on nothing. The standalone `@semiotic-experiment/animation` package ships the animation client by itself.

Each package builds with TypeScript alone, and the scatterplot host's build then bundles its worker entry. The experiment installs nothing, so a build makes one link, `node_modules/@semiotic-experiment/host-core`, to `packages/host-core`: the place an installed tarball would sit. Compilers, Node, bundlers and the documentation site resolve the hosts' imports through it. The link is build output and is not committed.

[Example page with no bundler](../examples/browser-scatter.html) · [How the checks install a host](../scripts/packed-dependencies.mjs)

The committed tree holds no symbolic links. A file that two packages need byte for byte, such as the adapter attachment modules, is a real copy. `node tooling/shared-copies.mjs` writes the copies. `node tooling/check-wall.mts` fails when a copy is missing, has drifted from its owner or has been replaced by a link.

Three modules fetch and compile WebAssembly. The core loader serves the scatter host and the line and bar host. The chart-feed engine keeps its own: it speaks the `feed_*` exports, the stream-primitives package ships a copy of that file, and the certification replay builds it as it stands. The rectangle view's module is compiled through it. The animation client keeps its own because it also ships by itself, in the standalone animation package: a page that holds both shares one compiled engine, keyed by the hash of the bytes they shipped. The axis-label solver compiles bytes it is handed and fetches nothing.

## Checks

| What | Where |
| --- | --- |
| Keys, cursor, tab stop, tooltip, table, admission, loader and error unit tests | [core tests](../packages/host-core/test/core.test.mjs) · [DOM tests](../packages/host-core/test/dom.test.mjs) |
| Escape without focus, on SVG and Canvas | [scatter](../scripts/check-browser-host.mjs) · [Canvas](../scripts/check-canvas-host.mjs) · [line and bar](../scripts/check-static-host.mjs) · [snapshot](../scripts/check-snapshot-player.mjs) |
| One tab stop, the key sequence, in-place requests, refusals, `onChartError` and `AbortError` | [line and bar](../scripts/check-static-host.mjs) |
| Histogram, heatmap and waterfall: one tab stop, the key sequence, Shift and an arrow, a table past 100 rows, the themed tooltip, Escape without focus, a reset overtaken by disposal | [count charts](../scripts/check-mounted-counts.mjs) · [waterfall](../scripts/check-packed-chart-feeds.mjs) |
| Equal requests keep the chart, data is replaced in place, inline tooltip and state functions stay live, failures are reported once | [React re-render check](../scripts/check-adapter-rerender.mjs) |
| The component registry, the mounts and the three adapters' components name the same 51 mounts | [adapter registry test](../tooling/adapter-charts.test.mts) |
| State and listeners, a throwing listener, pixel ratio and forced colors | [core tests](../packages/host-core/test/core.test.mjs) · [DOM tests](../packages/host-core/test/dom.test.mjs) · [every chart-feeds mount](../scripts/check-chart-furniture.mjs) |
| Shared copies equal their owners and are regular files | [toolchain boundary](../tooling/check-wall.mts) · [copy list](../tooling/shared-copies.mjs) |
