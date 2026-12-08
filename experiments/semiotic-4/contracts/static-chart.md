# Static line and bar charts

The version 3 wire profile accepts a single series for a basic line or a categorical bar chart. The native executable and the optional static browser module use the same Rust preparation and SVG painter. The browser mounts paint the resulting marks on Canvas by default. Pass `{ renderer: "svg" }` to `mountChart` for an interactive SVG reference. Native file output uses SVG. The version number identifies the experimental JSON protocol. [Authoring schema](static-chart.schema.json) · [Line example](../examples/line.json) · [Bar example](../examples/bar.json)

## Initial data and push updates

The line and bar owners accept initial data, subsequent pushes, and an optional bounded window. Set `capacity` to an integer from 1 to 50,000 to keep the newest rows. The native `rows` array and the browser's initial `data` array use the same renderer. [Unified chart update contract](chart-updates.md)

A line can also set `eventTime` to reorder observations and `aggregate` to summarize intervals. For example, `"eventTime": {"lateness": 4}` and `"aggregate": {"size": 10, "stat": "sum"}` hold recent observations and draw the sums of the released values in ten-unit windows. A native one-shot render reports the held tail in `scene.ingestion.held`. On a mounted line, call `flush()` to release it. A window row includes its bounds, contributing count, and partial status. [Native input and hand-calculated result](../fixtures/static-breadth-v3.json) · [Ordering and window behavior](line-ingestion.md)

Native JSON uses numbers for `lateness`, `size`, and `hop`, in the units of x. The browser's `mountLine` also accepts duration strings such as `"500ms"` and converts them to milliseconds. Lateness can be zero. Window sizes and hops must be positive. Set `window` to `"hopping"` to choose a hop smaller than the size. Rust checks that the hop fits within the window, that at most 1,000 windows cover an observation, and that the computed endpoints are finite and distinct. [Native line schema](static-chart.schema.json) · [Browser authoring interface](../packages/static-host/src/line.ts)

## Native rendering

From the experiment directory run the following commands. Each reads one JSON request from stdin. A successful command writes its output and a newline to stdout. A rejected request exits with a nonzero status and writes a JSON diagnostic with an `error` string to stderr.

```sh
cargo run --locked -p semiotic4-static -- svg < examples/line.json > line.svg
cargo run --locked -p semiotic4-static -- scene < examples/bar.json
cargo run --locked -p semiotic4-static -- frame < examples/bar.json
```

Supply integer `version` 3, `chart` (`"line"` or `"bar"`), an inner `plot` with positive numeric `width` and `height` up to 16,384 CSS pixels, and a `rows` array. Optional `labels` accepts `title`, `xLabel`, `yLabel` and `seriesLabel`. Optional `theme` and `styleRules` set the chart's appearance and the style of individual records; the measurements and colors described below are those of the built-in theme. [Themes and style rules](theming.md) Optional `intent` says what the chart is for and which readings matter most. A line and a bar chart have no setting an aim chooses: the scene gains an `intent` member that reports each aim as shown or absent, and the drawing is the one the request would have had without it. A malformed intent is refused as `invalidIntent`, and the native diagnostic adds the `code`, `path` and `detail` of the member at fault. [Reader intent](intent.md) All records use named fields. Unknown and duplicate fields are errors.

| Family | Row fields | Default title | Default x and y labels | Default series label |
| --- | --- | --- | --- | --- |
| Line | `id`, optional numeric `x`, `y`, `lowerBounds` and `upperBounds` | Line chart | X and Y | Records |
| Bar | `id`, `category`, optional numeric `value` | Bar chart | Category and Value | Records |

Each row has a unique string ID up to 256 UTF-8 bytes. Each bar category also has a unique string. Repeated categories produce `duplicateCategory`; the caller chooses how to aggregate observations before rendering. Labels and categories accept up to 120 Unicode scalar values. Every string must contain a non-whitespace character and must be free of control characters, unpaired surrogates, U+FFFE and U+FFFF. The SVG painter escapes authored text and attributes.

Missing and null coordinates or bar values both become null in the output rows. Optional envelope bounds are omitted when absent or null. A supplied measure must be a finite binary64 number. The wire budget is 4 MiB of UTF-8 input, 50,000 rows, and 16 MiB of output per command. Input and output limits apply independently to the requested mode. Runtime validation checks wire bytes and identity uniqueness in addition to the authoring schema.

The optional `yExtent: [low, high]` adds those finite limits to the observed y domain and requires `low <= high`. On drawable line rows, supplied uncertainty bounds also extend the domain. A line request can reserve an x-axis forecast horizon with `forecastSteps` from 1 to 256. With at least three drawable observations and a finite horizon, each step spans the observed x range divided by the number of intervals between observations. A mounted forecast annotation selects this horizon automatically. The native scene and SVG share these scales. [Annotation types and placement](annotations.md)

## Geometry and semantics

For a line, each pair of present coordinates contributes to the numeric domains. Input order determines path order, including descending or repeated x values. A missing coordinate ends the current run. The scene retains singleton runs as individual points. Incomplete rows stay in the table projection and omissions with their missing field names. Empty domains are null. A singleton numeric domain projects its value to the middle of its axis.

Bar categories retain input order, including the band for a missing value. The y domain includes zero and all measured values. All-zero series have a centered baseline. A series with no measurements has a null y domain and baseline. Each bar fills 80% of its equal-width band with a 10% inset on either side, unless a theme sets `marks.bar.bandPadding`. The measured value and zero baseline determine its vertical extent. A measured zero has a bar with height zero, a navigation entry and one pixel of ink in SVG when the plot permits. A missing value produces an omission and an empty band.

`scene` includes the chart family, labels, inner plot, outer viewport, margin offset in `plotRect`, both domains, categorical names, ticks, baseline, line `segments`, `bars`, normalized `rows`, `omissions` and `navigation`. Tick pixels, geometry and baseline are relative to the inner plot's top-left corner. For limited space, numeric axes select among endpoint and midpoint ticks. The category axis maximizes the number of labels that fit its static width model and ten-pixel clearance. [Axis labeling model](axis-labels.md) The table projection and source order stay complete. Each SVG source mark carries its authored `data-source-id`. The painter clips the marks to the inner plot grown by the widest mark overhang: a point's radius plus half its outline, or half a line's width. A point on a domain extreme is drawn whole. The mark layer keeps plot coordinates, so its `x`, `y` and `viewBox` origin are the negative overhang. A bar chart without outlines has no overhang and its layer is exactly the plot. `frame` contains the same scene and SVG returned by the individual rendering modes.

Category selection reserves a 10-pixel gap between adjacent label envelopes. The native exporter estimates widths for its 11-pixel axis font and scales the estimate with a theme's `typography.tickSize`. It budgets 12 pixels for each `M`, `W`, `@` and `%`, 10 for other ASCII capitals and `m`, `w`, `&`, 8 for the remaining ASCII characters, and 16 per non-ASCII Unicode scalar. The same widths establish the left and right margins. This budget leaves the font’s natural shaping intact and can overestimate combining sequences. A browser host with access to its actual font and transforms can supply measured projections to the axis solver. [Painted glyph regressions](../scripts/check-axis-static-ink.mjs)

## Browser module

`mountChart(element, request, options?)` returns the chart at once; `chart.ready` settles when it is drawn. `chart.setRequest(request)` updates the mounted chart in place and keeps its plot, table and focused mark. Object key order is immaterial. Replacing data advances the mounted source revision, so pending answers from the previous dataset expire. An equal request preserves streamed rows, a refused one rejects and leaves the last good chart showing, and a different chart type rejects with a `TypeError`. The `onChartError` option reports a failed mount once. Failures are `HostError`s with a stable `code`; disposal rejects pending work with an `AbortError`. The marks are one stop in the tab order, and the arrow keys, Home, End, Page Up and Page Down move among them. [Keys, errors and updates in every host](host-core.md)

Charts returned by `mountChart` and `attachStaticChart` expose `await chart.semanticFrames()`. The report names the frames and mark layers supported by the currently retained rows. For example, two numeric points in a contiguous line segment support Sequences. A failed push preserves the previous evidence. The additive `static_semantic_frames()` export reads from the same WASM instance as `static_open()` and `static_push()`. An older custom engine can still render and reports an unsupported operation when queried for frames. [Frame readings and queries](semantic-frames.md)

`semiotic_static_wasm.wasm` is a separate optional artifact. ABI version 1 exposes `memory`, `static_abi_version()`, `static_input(length)`, `static_render()`, `static_output_ptr()` and `static_output_len()`. The host reserves a positive input length, copies request bytes to the returned linear-memory offset and calls render. A zero offset signals rejected input length. On status 0 the output bytes contain a UTF-8 JSON frame. On failure the bytes contain a JSON diagnostic. Read the current exported memory after each call that may grow it. Each instance owns its buffers and accepts successive independent requests.

The contract checks cover hand-calculated paths, domain extremes, signed baselines, missing and zero bars, admission limits, XML round trips and byte-for-byte native/WASM frame parity. [Fixture cases](../fixtures/static-breadth-v3.json) · [Native tests](../crates/static/tests/contract.rs) · [Parity check](../scripts/check-static-parity.mjs)
