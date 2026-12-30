# Static line and bar charts

The version 4 wire profile accepts one or more line series or a categorical bar chart. The native executable and the optional static browser module use the same Rust preparation and SVG painter. The browser mounts paint the resulting marks on Canvas by default. Pass `{ renderer: "svg" }` to `mountChart` for an interactive SVG reference. Use `chart.focusMark(sourceId)` to focus a displayed reading and open its tooltip from a citation or another control. It returns a boolean so a caller can handle a missing or evicted reading. Native file output uses SVG. The version number identifies the experimental JSON protocol. [Authoring schema](static-chart.schema.json) · [Line example](../examples/line.json) · [Bar example](../examples/bar.json)

## Initial data and push updates

The line and bar owners accept initial data, subsequent pushes, and an optional bounded window. Set `capacity` to an integer from 1 to 50,000 to keep the newest rows. The native `rows` array and the browser's initial `data` array use the same renderer. [Unified chart update contract](chart-updates.md)

A line can also set `eventTime` to reorder observations and `aggregate` to summarize intervals. For example, `"eventTime": {"lateness": 4}` and `"aggregate": {"size": 10, "stat": "sum"}` hold recent observations and draw the sums of the released values in ten-unit windows. A native one-shot render reports the held tail in `scene.ingestion.held`. On a mounted line, call `flush()` to release it. A window row includes its bounds, contributing count, and partial status. [Native input and hand-calculated result](../fixtures/static-breadth-v4.json) · [Ordering and window behavior](line-ingestion.md)

Native JSON uses numbers for `lateness`, `size`, and `hop`, in the units of x. The browser's `mountLine` also accepts duration strings such as `"500ms"` and converts them to milliseconds. Lateness can be zero. Window sizes and hops must be positive. Set `window` to `"hopping"` to choose a hop smaller than the size. Rust checks that the hop fits within the window, that at most 1,000 windows cover an observation, and that the computed endpoints are finite and distinct. [Native line schema](static-chart.schema.json) · [Browser authoring interface](../packages/static-host/src/line.ts)

For lines, `curve` accepts `"linear"` (default), `"step"`, `"stepBefore"`, `"stepAfter"`, `"monotoneX"`, `"monotoneY"`, `"basis"`, `"cardinal"` and `"catmullRom"`. The [step timing example](line-ingestion.md#when-a-value-changes) compares step timing. [Smooth curves, areas, endpoint labels and local times](line-ingestion.md#smooth-curves-and-direct-labels) also work in exported frames. A stepped scene includes `curve` and keeps only the observed points in `segments`. Direction arrows require linear paths. Bars and connected scatterplots refuse `curve`.

## Fitting the container

On the browser mount, set `fitWidth: true` to treat the requested plot width as an upper bound. The line, connected scatter and bar hosts subtract padding and measured axis margins from the space available. They measure the title, axis labels and legend in the chosen fonts. When labels alone need more space, the whole drawing can still scale down. A resize updates the geometry while keeping the source revision, held observations, windows and current selection. A paused chart keeps its displayed width until animation resumes, is replaced or is turned off. The chart then fits the latest available width.

```js
const chart = mountLine(element, {
  plot: { width: 620, height: 210 }, fitWidth: true,
  data: receipts, xField: "date", yField: "total",
  units: { x: { time: "utc" }, y: { currency: "USD" } }
})
```

Use a fixed plot for native export and the server fallback. Add `fitWidth` to the browser request when mounting it.

## Dates and currency

Use `units` when an axis, the table, tooltips and an exported SVG need the same wording. For example, this sale appears as **2026-03-08T07:30Z** and **USD 42.00**.

```js
const receipts = {
  version: 4, chart: "line", plot: { width: 380, height: 170 },
  units: { x: { time: "utc" }, y: { currency: "USD" } },
  rows: [{ id: "sale", x: Date.UTC(2026, 2, 8, 7, 30), y: 42 }]
}
```

- On a line, set either column or both. Use epoch milliseconds for x. Midnight shows just the date. Other times include the UTC suffix and as much precision as needed. Submillisecond values and dates outside years 0001–9999 show milliseconds. This changes tick text and fitting. It keeps the numeric scale and tick positions.
- For bars use `units: { value: { currency: "USD" } }` in either orientation. A published trace must use the same code and a sum or mean. Currency labels on counted bars with a trace or on line windows that count rows are refused.
- Supply three uppercase ASCII letters. The renderer has no exchange rates or currency registry. Set `minimumFractionDigits` from 0 through 6 (default 2) to pad ordinary amounts. A charge of 0.125 keeps all three digits. Extreme magnitudes use the compact numeric label. Use an application callback for local wording such as Chicago time.
- The optional `scene.displayCells` pairs follow the display order of `scene.rows`. Null cells use the original value or missing-value wording. Custom tooltip callbacks and selected readings get the displayed strings. Use the original rows or semantic cells for arithmetic and linking. Omit `units` to retain the original number strings throughout.

## One scale, several lines

Set `series` to an ordered list of 1–32 distinct names and supply a matching `series` on each row, including gaps. Omit both for a single unnamed line. Declare the same names when filtering or refreshing. Their positions determine the palette and legend, including entries without observations. Palettes can cycle. The table, tooltip, SVG label and semantic row (`details.category`) identify the series independently of color.

Each line breaks at its own missing observations. The domain and arrival capacity are shared across the chart. Sorting by x happens within a continuous run of one series, after retention. A tie preserves arrival order. The feed rejects an unknown key before it evicts old rows. See the [browser example](line-ingestion.md) and [portable conversion](v3-react-profile.md).

## Display order and orientation

A purchase of 4 and a refund of 9 answer two different ranking questions. Use `"sort": "value-desc"` to put the largest gain first. Use `"sort": "magnitude-desc"` to put the largest change first, including losses. Each bar keeps its sign and source ID.

```json
{
  "version": 4,
  "chart": "bar",
  "orientation": "horizontal",
  "sort": "magnitude-desc",
  "plot": { "width": 360, "height": 160 },
  "title": "Regional change",
  "axes": { "x": { "label": "Change", "extent": [-10, 10] }, "y": { "label": "Region" } },
  "rows": [
    { "id": "n", "category": "North", "value": 4 },
    { "id": "s", "category": "South", "value": -9 },
    { "id": "w", "category": "West", "value": 0 }
  ]
}
```

The first row in the picture and table is South. Its bar extends left from zero. With `capacity: 3`, the next arrival evicts North, the oldest input. The same request works with `mountChart`, the framework static charts and the native renderer.

* Bars default to vertical and input order. Choose `value-asc`, `value-desc`, `magnitude-asc` or `magnitude-desc` for a ranking. Equal keys retain their order. Missing measurements come last in either direction. Horizontal bars run top to bottom.
* A line defaults to input order. Set `"sort": "x"` for a stable ascending sort within each series. A missing `y` sorts by its own x and splits the path there. A row with no x stays where it is and readings do not move across it. The direction cue follows the final displayed step. With `mountLine`, choose either this option or a distinct `orderField`. Connected scatterplots keep their own sequence contract.
* Sorting happens after ingestion and retention. The scene reports the requested sort and orientation when supplied. The SVG description and the accessible table caption share the scene’s `sortDescription`, so readers can tell whether a ranking uses magnitude or signed value. Rows, keyboard order, style-rule indices, semantic pages and annotations share the displayed order. On nonempty sorted charts, `lastRetainedId` identifies the latest retained row before sorting. Retain source IDs across updates. A rank can change.

## Publishing bar contributors

A bar can publish the observations that produced its value. For example, this row records a sale and a refund in ledger revision 7.

```json
{
  "id": "North", "category": "North", "value": 20,
  "barTrace": {
    "revision": 7, "unit": "USD", "aggregate": "sum",
    "inputs": [{"sourceId": "sale", "value": 25}, {"sourceId": "refund", "value": -5}]
  }
}
```

Supply a trace on every retained bar or leave it off every bar. All traces share one nonnegative safe integer revision, unit and reduction. Use printable units of up to 120 characters and distinct source IDs of up to 256 UTF-8 bytes. Each bar needs at least one contributor and a numeric value. The chart admits up to 50,000 retained contributions within the usual byte limits.

* For `sum`, add the inputs in their original order with compensated summation. For `mean`, divide that sum by the input count. For `count`, supply a value of one per record. The [v3 adapter](v3-react-profile.md#publishing-a-filtered-total) prepares these rows.
* A mismatched total, repeated source ID or inconsistent snapshot fails with `invalidBarTrace`. A refused push leaves the previous chart and revision intact. Capacity evicts whole bars in arrival order. Use `update({ rows })` to replace a snapshot after a correction.
* The scene carries `row.barTrace`. Semantic and chart-answer table rows carry `row.details.barTrace`. The ledger revision belongs to the source. The owner's `sourceRevision` counts its own commits.
* Each SVG bar has a `data-source-id`, an exact `data-value` and a JSON `data-bar-trace` attribute. Read the latter with `JSON.parse(rect.getAttribute("data-bar-trace"))` after parsing the SVG. Anyone with the file can recover the records. Omit `barTrace` from every row to share totals alone. Raster images do not carry these attributes.

For [grouped and stacked bars](chart-solvers.md#publishing-grouped-and-stacked-bars), supply `data.barTraces` on the solver request. Read the same three attributes from each `g[data-role="bar"]`. The value is the signed cell reading before normalization. Remove `data.barTraces` to share only the totals. These solver requests follow the solver's own input and size errors.

## Native rendering

From the experiment directory run the following commands. Each reads one JSON request from stdin. A successful command writes its output and a newline to stdout. A rejected request exits with a nonzero status and writes a JSON diagnostic with an `error` string to stderr.

```sh
cargo run --locked -p semiotic4-static -- svg < examples/line.json > line.svg
cargo run --locked -p semiotic4-static -- scene < examples/bar.json
cargo run --locked -p semiotic4-static -- frame < examples/bar.json
```

Supply integer `version` 4, `chart` (`"line"` or `"bar"`), an inner `plot` with positive numeric `width` and `height` up to 16,384 CSS pixels, and a `rows` array. Optional `title` is the chart's name, or `{ text, draw }`; `draw: false` names the chart without drawing the name. Optional `axes` is a boolean for both axes, or `{ x, y }`, where each axis is a boolean or `{ label, extent, draw, brush }`. Optional `seriesLabel` names the series and optional `legend: false` leaves the legend out. A `brush` is a reader's control that a browser mount draws; the engine checks it and draws nothing for it. [Brushing a chart](interaction.md#brushing-a-chart) Optional `theme` and `styleRules` set the chart's appearance and the style of individual records; the measurements and colors described below are those of the built-in theme. [Themes and style rules](theming.md) Optional `intent` says what the chart is for and which readings matter most. A line and a bar chart have no setting an aim chooses: the scene gains an `intent` member that reports each aim as shown or absent, and the drawing is the one the request would have had without it. A malformed intent is refused as `invalidIntent`, and the native diagnostic adds the `code`, `path` and `detail` of the member at fault. [Reader intent](intent.md) All records use named fields. Unknown and duplicate fields are errors.

| Family | Row fields | Default title | Default x and y labels | Default series label |
| --- | --- | --- | --- | --- |
| Line | `id`, optional numeric `x`, `y`, `lowerBounds` and `upperBounds` | Line chart | X and Y | Records |
| Bar | `id`, `category`, optional numeric `value`, optional `barTrace` | Bar chart | Category and Value vertically, Value and Category horizontally | Records |

Each row has a unique string ID up to 256 UTF-8 bytes. Each bar category also has a unique string. Repeated categories produce `duplicateCategory`; the caller chooses how to aggregate observations before rendering. Labels and categories accept up to 120 Unicode scalar values. Every string must contain a non-whitespace character and must be free of control characters, unpaired surrogates, U+FFFE and U+FFFF. The SVG painter escapes authored text and attributes.

Line and bar requests accept at most 32 [portable notes](annotations.md#portable-annotations-in-svg-exports) in `annotations`. Each needs a unique string `id`, printable `label`, `type` (`label`, `text`, `callout`, `callout-circle` or `callout-rect`), `noWrap: true` and a single anchor. Automatic placement is the default. Set `placement: "fixed"` for exact offsets. Optional finite offsets are bounded by ±16,384 pixels. Use `pointId` for a row, `x` and `y` for a line coordinate or `category` and `value` for a bar coordinate. Connected scatterplots omit this option. Unknown fields or malformed objects produce `invalidInput`. Ambiguous anchors, duplicate IDs and unsupported settings produce `invalidAnnotation`.

`scene.annotations` contains resolved labels only and is omitted if none resolve. Each entry includes the text, optional point ID, plot-local anchor (`x`, `y`), box origin (`left`, `top`) and width. The box is 24 pixels high. SVG descriptions include the text. Export evidence counts resolved labels alongside any drawn direction cue. A mounted chart renders its own overlay and reports it through `annotationScene()`.

Missing and null coordinates or bar values both become null in the output rows. Optional envelope bounds are omitted when absent or null. A supplied measure must be a finite binary64 number. The wire budget is 4 MiB of UTF-8 input, 50,000 rows, and 16 MiB of output per command. Input and output limits apply independently to the requested mode. Runtime validation checks wire bytes and identity uniqueness in addition to the authoring schema.

The optional `axes.y.extent: [low, high]` adds those finite limits to the observed y domain and requires `low <= high`. Line and connected paths also accept `axes.x.extent`. Horizontal bars take `axes.x.extent` alone. A bar request with a range on the categorical axis is refused. These ranges expand to include the observations. They never clip a new extreme or invent a domain for empty data. A forecast uses the observed interval before the x extent is applied. On drawable line rows, supplied uncertainty bounds also extend the domain. A line request can reserve an x-axis forecast horizon with `forecastSteps` from 1 to 256. With at least three drawable observations and a finite horizon, each step spans the observed x range divided by the number of intervals between observations. A mounted forecast annotation selects this horizon automatically. The native scene and SVG share these scales. [Annotation types and placement](annotations.md)

With `direction: true` a line or connected path also asks for one [direction cue](motion-annotations.md). The [stateless evidence renderer](static-evidence.schema.json) accepts `chart: "connected-scatterplot"` for a sequence of complete, ordered x/y pairs. Use `chart: "line"` for missing observations, event-time aggregation or a forecast.

## Geometry and semantics

For a line, each pair of present coordinates contributes to the numeric domains. Input order determines path order by default, including descending or repeated x values. A missing coordinate ends the current run. The scene retains singleton runs as individual points. Incomplete rows stay in the table projection and omissions with their missing field names. Empty domains are null. A singleton numeric domain projects its value to the middle of its axis.

Each bar category gets a band, even with a missing value. The numeric domain includes zero and all measured values. All-zero series have a centered baseline. A series with no measurements has a null numeric domain and baseline. Each bar fills 80% of its equal-width band with a 10% inset on either side, unless a theme sets `marks.bar.bandPadding`. The measured value and zero baseline determine its length. A measured zero has a bar with length zero, a navigation entry and one pixel of ink in SVG when the plot permits. A missing value produces an omission and an empty band.

`scene` includes the chart family, labels, inner plot, outer viewport, margin offset in `plotRect`, both domains, categorical names, ticks, baseline, line `segments`, `bars`, normalized `rows`, `omissions` and `navigation`. Tick pixels, geometry and baseline are relative to the inner plot's top-left corner. For limited space, numeric axes select among endpoint and midpoint ticks. The category axis maximizes the number of labels that fit its static width model and ten-pixel clearance. [Axis labeling model](axis-labels.md) The table keeps every retained row in display order. Each SVG source mark carries its authored `data-source-id`. The painter clips the marks to the inner plot grown by the widest mark overhang: a point's radius plus half its outline, or half a line's width. A point on a domain extreme is drawn whole. The mark layer keeps plot coordinates, so its `x`, `y` and `viewBox` origin are the negative overhang. A bar chart without outlines has no overhang and its layer is exactly the plot. `frame` contains the same scene and SVG returned by the individual rendering modes.

Category selection reserves a 10-pixel gap between adjacent label envelopes. For horizontal bars, selection uses tick height and the widest selected label determines the left margin. The native exporter estimates widths for its 11-pixel axis font and scales the estimate with a theme's `typography.tickSize`. It budgets 12 pixels for each `M`, `W`, `@` and `%`, 10 for other ASCII capitals and `m`, `w`, `&`, 8 for the remaining ASCII characters, and 16 per non-ASCII Unicode scalar. The same widths establish the left and right margins. This budget leaves the font’s natural shaping intact and can overestimate combining sequences. A browser host with access to its actual font and transforms can supply measured projections to the axis solver. [Painted glyph regressions](../scripts/check-axis-static-ink.mjs)

## Browser module

`mountChart(element, request, options?)` returns the chart at once; `chart.ready` settles when it is drawn. `chart.update(change)` takes the request members to change, updates the mounted chart in place and keeps its plot, table and focused mark. Object key order is immaterial. A change of `theme` or `styleRules` alone restyles the chart and keeps its rows. Any other member shows the request again with that member changed. Replacing data advances the mounted source revision, so pending answers from the previous dataset expire. A change that leaves the request as it was preserves streamed rows, a refused one rejects and leaves the last good chart showing, and a different chart type rejects with a `TypeError`. The `onChartError` option reports a failed mount once. Failures are `HostError`s with a stable `code`; disposal rejects pending work with an `AbortError`. The marks are one stop in the tab order, and the arrow keys, Home, End, Page Up and Page Down move among them. [Keys, errors and updates in every host](host-core.md)

Charts returned by `mountChart` expose `await chart.semanticFrames()`. The report names the frames and mark layers supported by the currently retained rows. For example, two numeric points in a contiguous line segment support Sequences. A failed push preserves the previous evidence. The additive `static_semantic_frames(handle)` export reads the rows that `static_open(handle)` and `static_push(handle)` keep for that chart. An older custom engine can still render and reports an unsupported operation when queried for frames. [Frame readings and queries](semantic-frames.md)

`semiotic_static_wasm.wasm` is a separate optional artifact. ABI version 2 exposes `memory`, `static_abi_version()`, `static_input(length)`, `static_render()`, `static_output_ptr()` and `static_output_len()`. The host reserves a positive input length, copies request bytes to the returned linear-memory offset and calls render. A zero offset signals rejected input length. On status 0 the output bytes contain a UTF-8 JSON frame. On failure the bytes contain a JSON diagnostic. Read the current exported memory after each call that may grow it. An instance owns its buffers and accepts successive independent requests.

Charts using the same packaged loader and compiled module share an instance. A chart that keeps rows in the engine keeps them at its own handle, a number below 65,536 that is the first argument of `static_open`, `static_push`, `static_restyle`, `static_horizontal_margin`, `static_resize_width`, `static_semantics` and `static_semantic_frames`. `static_close(handle)` lets go of the rows. A linked group keeps its record index the same way, behind `static_index_members(handle)`, `static_trace_members(handle)` and `static_index_close(handle)`. The two close exports are how the host recognises a module that keeps more than one chart, and it refuses a module without them as `incompatibleWasm` where a chart or a reader would keep state in it. Disposing a chart gives its handle back, and so does the `dispose()` of the reader that `loadContinuity` returns. Finalization is a best-effort fallback. Call `dispose()` for predictable cleanup. [How many charts a page holds](api-boundaries.md#how-many-charts-a-page-holds)

A chart given its own `source` URL compiles that URL for itself and holds an instance of its own. Pass one compiled `WebAssembly.Module` to every chart to share it.

The crate's `render` feature, on by default, is the whole engine. Built with `--no-default-features` the module keeps `static_abi_version()`, the input and output buffers and the four record-index operations (`static_index_members()`, `static_trace_members()`, `static_plan_filter()` and `static_interaction()`), and nothing that draws. Chart feeds ships that build as the record index its linked charts read.

The contract checks cover hand-calculated paths, domain extremes, signed baselines, missing and zero bars, admission limits, XML round trips and byte-for-byte native/WASM frame parity. [Fixture cases](../fixtures/static-breadth-v4.json) · [Native tests](../crates/static/tests/contract.rs) · [Parity check](../scripts/check-static-parity.mjs)
