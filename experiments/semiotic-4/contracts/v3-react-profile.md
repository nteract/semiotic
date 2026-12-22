# Moving a v3 React chart to the experimental adapter

The `@semiotic-experiment/scatter-react/v3` entry exports `LineChart` and `BarChart`. Each takes a subset of the v3 high-level chart props and an optional `portable` object. Identify each source record with a stable string. The native engine lays out its own margins, axes, ticks and labels around that plot.

```tsx
import { BarChart } from "@semiotic-experiment/scatter-react/v3"

const data = [
  { account: "North", change: -3 },
  { account: "West", change: 0 },
  { account: "East", change: 7 }
]

export function RegionalChange() {
  return <BarChart data={data} title="Regional change"
    categoryAccessor="account" valueAccessor="change"
    categoryLabel="Region" valueLabel="Change" valueExtent={[-5, 10]}
    orientation="horizontal" sort="desc"
    portable={{ idField: "account", fitWidth: true }} />
}
```

| Surface | Admitted v3 behavior |
| --- | --- |
| Common props | Flat `data` array, plain-text `title`, field-name accessors, `width`, `height`, `margin` and `showLegend`. The identity field defaults to `id`. A line can use `pointIdAccessor`. It must agree with `options.idField` if both are present. |
| LineChart | Numeric or Date `xAccessor` and `yAccessor` (defaults `x` and `y`), `xLabel`, `yLabel`, `xExtent`, `yExtent`, `curve="linear"`, `gapStrategy="break"`. A missing or null y splits the path. Each x must be finite. The adapter requests a stable sort by x within each continuous segment. |
| BarChart | `categoryAccessor` and `valueAccessor` (defaults `category` and `value`), `categoryLabel`, `valueLabel`, `valueExtent`, `orientation` and `sort`. Supply one row per string category with a finite signed or zero value. |
| Scatterplot | Use the converter for x/y fields and labels, categorical `colorBy`, `pointOpacity` and either `pointRadius` or a numeric field named by `sizeBy` with optional `sizeRange`. Both coordinates must be present. |
| GroupedBarChart and StackedBarChart | Use the converter with category and value fields, `groupBy` or `stackBy`, orientation and optional stack normalization. |
| Portable options | Optional `plot` in inner CSS pixels, optional `idField`, optional WASM `source` and server `fallback` frame. The React wrappers also take `fitWidth` and a `tooltip` callback here. Both stay on the host. |

To carry a scale across snapshots, pass two increasing finite bounds that include every drawable observation. A bar's `valueExtent` must also include zero. The adapter maps it to `yExtent` for vertical bars and `xExtent` for horizontal bars. The table always reads category first. A partial, clipping or empty-data range raises `V3ProfileError` because an expanding v4 domain would change the comparison.

### Moving a narrow plot

Omit `options.plot` to convert the outer size on all five profiles. The released default is 600 by 400, with margins of 50 above, 40 right, 60 below and 70 left. Without a legend that gives a 490 by 290 plot. Omit `margin`, use `"auto"`, give one number for every side or override individual sides. The title reserves at least 36 pixels above and a bottom axis label reserves at least 40 pixels below. The converter accounts for the default right legend, including multiple columns and the overflow summary. Set `showLegend: false` to reclaim that space.

To preserve a measured inner plot directly, pass the width and height from `evidence.plot` as `options.plot` and leave off the outer dimensions and margins. V4 lays out its own labels around the resulting plot. Use [`fitWidth`](static-chart.md#fitting-the-container) on supported browser charts to adapt to later container changes. Configure motion separately on the host.

On both 3.15.2 and 3.15.3, the [two-series reference](../scripts/check-v3-profile.mjs) at 320 by 210 reserves 113 pixels on the right. Both an omitted margin and `"auto"` leave 137 by 100 for the plot. With `margin: 18`, the same key leaves 189 by 174. At 180 by 210 with default margins the legend leaves an 8-pixel plot. The converter limits the extra legend space while preserving the original margins. If the margins themselves consume the available space, each inner dimension has a one-pixel minimum. Outer dimensions must be positive. On treemaps the reference checks both `nodeIdAccessor` and `nodeIDAccessor` against the same three node names. For v4 map the chosen key to each node’s `id` and to its children’s `parent`.

## Testing a staged upgrade

Use the [regional orders dashboard](../examples/regional-upgrade/App.tsx) to rehearse replacing two charts while keeping the rest of a React app on v3. The [upgrade check](../scripts/check-v3-upgrade.mjs) keeps one app, React 19.3.1 and an npm lockfile across these steps.

1. Install Semiotic 3.15.2 and upgrade to 3.15.3. Run the [same report](../examples/regional-upgrade/report.mjs) through each released server renderer. Compare the daily series, formatted axes, ranked bars and their relative lengths before and after the refund correction.
2. Install the three experimental tarballs alongside 3.15.3. Recheck the v3 renderer. [Convert the report](../examples/regional-upgrade/convert.mjs), type-check the app, render it on the server and hydrate it in Chromium.
3. Remove `semiotic` and run `npm ci`. Confirm the v3 package no longer resolves. Rebuild the report and repeat the browser exercise in a fresh process.

The v3 app formats numeric timestamps and amounts with callbacks. The converter rejects `xFormat`, `yFormat` and `valueFormat` by field name. Remove these callbacks and supply `units.x.time` as `"utc"` and `units.y.currency` or `units.value.currency` as `"USD"` on the converted requests. Keep the daily rollup. Give `prepareV3Bars` the original orders with `aggregate: "sum"` to retain each total’s contributors. A missing amount stays out of the sums. A zero-dollar gift still contributes an ID.

Run the [generated consumer build](../README.md#generate-editable-react-vue-and-angular-source) first to produce the three tarballs. From the experiment directory with Playwright Chromium installed, run the following. Omit `--out` to run only the check. The preview needs a new output directory.

```sh
export PATH="$PWD/target/debug:$PATH"
packages=target/generated-demos/packages
node scripts/check-v3-upgrade.mjs "$packages"/semiotic-experiment-scatter-react-*.tgz \
  "$packages"/semiotic-experiment-static-host-*.tgz "$packages"/semiotic-experiment-scatter-host-*.tgz \
  --out target/regional-upgrade
npx --no-install vite preview --outDir target/regional-upgrade --host 127.0.0.1 --port 4176 --strictPort
```

Open the [local dashboard](http://127.0.0.1:4176/). At 360 CSS pixels wide, inspect March 2, select South with Enter and choose **Correct refund**. March 2 rises from USD 58 to USD 63. March 3 falls from USD 60 to USD 53. South stays selected as it drops from first to second. North now leads USD 155 to USD 147. Save the SVG and undo the correction. The download should retain the eight-dollar lead and a single refund of −7 in South. The example deliberately publishes source IDs in the exported SVG. Only enable contributor publication for data you can share.

Run `npm ls --all` after installing the adapter and hosts. An optional peer can be missing even when installation succeeds, so also build and exercise the imported charts. The check installs a deliberately misversioned copy of the static host in a separate temporary app and verifies npm identifies the adapter’s invalid peer. This tests package metadata. Compatibility between independently released v4 binaries remains open. The [conversion-only install](../scripts/check-profile-install.mjs) covers the separate case of importing the profile without React.

## Carrying a label through server rendering

`LineChart` and `BarChart` accept a small subset of `annotations`. Use `type: "label"`, string `label`, optional unique `id` and optional numeric offsets. Pick a stable string `pointId` or supply both coordinates. A line takes numeric `x` and `y`. A bar takes `category` and `value`. Complete coordinates take precedence when both forms are present in a v3 input. A line's optional `pointIdAccessor` must name the same field as `options.idField` (default `id`). After `prepareV3Bars` aggregates rows, a single bar's ID is its category.

```ts
const request = fromV3Chart("BarChart", {
  title: "Regional totals", orientation: "horizontal", sort: "desc",
  data: [{ id: "North", category: "North", value: 155 }, { id: "South", category: "South", value: 147 }],
  annotations: [{ type: "label", id: "lead", pointId: "North", label: "Lead $8", dx: -86, dy: -12 }]
}, { plot: { width: 360, height: 180 } })
```

The converter produces [fixed single-line labels](annotations.md#fixed-labels-in-svg-exports). An unsupported option raises `V3ProfileError` with the field path and a remedy. For example, `annotations[0].color` can be removed for export or kept on the mounted host. Missing point IDs leave the note out of the image and its alternative text.

The [released comparison](../scripts/check-v3-profile.mjs) checks the same regional ranking in 3.15.2 and 3.15.3. Both draw the line's coordinate control on the server and omit its ID-only note. The v4 converter resolves both. The [packed React check](../scripts/check-regional-export.mjs) follows the [order ledger](../examples/regional-orders.mjs) from a server image and table to resized SVG and Canvas charts. It checks the label against the actual bar endpoint, including a replacement source whose ledger revision repeats.

### From a converted line to a live feed

Use one converted request for `mountChart` or `mountLine`. The latter adds observation fields, `setData` and [replay](line-ingestion.md#recovering-a-connection). Neither entry needs React at runtime. The converter lives under the adapter's `v3-profile` export. Install the static host for drawing and for its TypeScript declarations.

```ts
import { fromV3Chart } from "@semiotic-experiment/scatter-react/v3-profile"
import { mountLine, createLineReplay } from "@semiotic-experiment/static-host"

const request = fromV3Chart("LineChart", {
  data: [{ key: "a", day: new Date("2026-03-08T07:30:00Z"), usd: 42 }],
  xAccessor: "day", yAccessor: "usd", xLabel: "Time", yLabel: "USD"
}, { idField: "key", plot: { width: 380, height: 170 } })
const time = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Chicago", hour: "numeric", minute: "numeric"
})
const dollars = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" })
const line = mountLine(element, request, {
  tooltip: ({ cells }) => time.format(Number(cells[1])) + " · " + dollars.format(Number(cells[2]))
})
const reader = await createLineReplay(line, "sales:1")
await reader.apply({ stream: reader.stream, offset: 1, op: "push",
  rows: [{ id: "b", x: new Date("2026-03-08T08:30:00Z"), y: 15 }] })
```

The converter has already mapped the input fields. Supply normalized `id`, `x`, `y` and, for multiple lines, `series` on subsequent deliveries. A second data array alongside a portable request is ambiguous and refused. A single-series tooltip receives the ID followed by x and y. A multi-series reading includes the series after the ID. The callback only changes the tooltip and its spoken reading. In this example the axes, tables and exports keep the engine's numbers.

To show UTC and dollars throughout, use `mountLine(element, { ...request, units: { x: { time: "utc" }, y: { currency: "USD" } } })` with the default tooltip. [Portable units](static-chart.md#dates-and-currency) make `cells` display strings such as `USD 42.00`. The custom callback above expects numeric strings, so use the raw record by ID if you combine the two techniques.

The [clean install exercise](../scripts/check-profile-install.mjs) compiles the public imports, compares both initial tables, keeps an omitted sale visible as missing, follows a price correction and reads both sides of a daylight saving change after resize.

### Comparing regions from one table

```ts
import { fromV3Chart, prepareV3Bars } from "@semiotic-experiment/scatter-react/v3-profile"

const data = [
  { id: "n1", day: 1, region: "North", value: 7 },
  { id: "s2", day: 2, region: "South", value: 6 },
  { id: "n2", day: 2, region: "North", value: 4 },
  { id: "s1", day: 1, region: "South", value: -2 }
]
const options = { plot: { width: 420, height: 180 }, series: ["North", "South"] }
const xy = { data, xAccessor: "day", yAccessor: "value" }
const lines = fromV3Chart("LineChart", { ...xy, lineBy: "region" }, options)
const dots = fromV3Chart("Scatterplot", { ...xy, colorBy: "region" }, options)
const { request, sources } = prepareV3Bars("StackedBarChart", {
  data: data.map(row => ({ ...row, category: String(row.day) })),
  stackBy: "region", orientation: "horizontal"
}, { ...options, aggregate: "sum" })
```

The first day contains a sale and a refund. The bars extend in opposite directions. Find the mark in `sources` by its semantic row ID (`markId`) to recover the amount and the exact `sourceIds`. Recompute from the filtered rows after a change. A reduced bar uses the category as its stable ID. For a group or stack the ID includes both category and series.

* Use `lineBy` to group lines. A matching `colorBy` is optional. In v3 a color change alone keeps the path connected. The converter refuses color-only lines until it can preserve that styling. Dates become epoch milliseconds. Use the same ordered `options.series` for all three charts so a region keeps its palette position after filtering. Otherwise first appearance sets the order.
* `prepareV3Bars` takes `aggregate` of `"sum"`, `"mean"` or `"count"`. Count includes each source row without requiring a value. For simple BarChart aggregation, supply this option and omit `series`. The ordinary BarChart converter requires unique categories. A repeated matrix cell requires a reducer. An absent cell raises an error unless you explicitly set `emptyCell: "zero"`. A filled zero has no source IDs.
* With `normalize: true`, the stack divides by the sum of the absolute reduced values for each category. A zero total stays zero. The source record keeps the reduced value and denominator. These are v4 choices to make the calculation inspectable.
* Pass `dots` as the `request` prop to the existing React `Scatterplot` from `@semiotic-experiment/scatter-react`. For a browser stack pass `{ data: request.data, plot: request.plot, theme: request.theme }` to `mountStackedBar`. The native commands are `semiotic4-scatter evidence` for dots and `semiotic4-static evidence` for lines and bars. Send the full converted request as JSON on standard input. Keep the separate source record for drill-down.

### Tracing a correction

Which orders still count toward North's total after a refund moves to South? Keep the complete source snapshot and pass the current filter as `trace.includeIds`. The converter returns the portable chart request and a separate JSON record for inspecting the calculation.

```ts
const orders = [
  { id: "sale", region: "North", day: 1, items: 3, amount: 25 },
  { id: "gift", region: "North", day: 1, items: 3, amount: 0 },
  { id: "refund", region: "North", day: 2, items: 1, amount: -5 },
  { id: "pending", region: "North", day: 3, items: 4, amount: null },
  { id: "later", region: "South", day: 4, items: 2, amount: 20 }
]
const plot = { width: 410, height: 200 }
function report(data: typeof orders, revision: number) {
  const includeIds = data.filter(d => d.day <= 3).map(d => d.id)
  return prepareV3Bars("BarChart", {
    data, categoryAccessor: "region", valueAccessor: "amount"
  }, { plot, aggregate: "sum", trace: { revision, unit: "USD", includeIds } })
}
const before = report(orders, 1)
const revised = orders.map(d => d.id === "refund"
  ? { ...d, region: "South", amount: -7 } : d)
const after = report(revised, 2)
const refund = after.trace?.inputs.find(row => row.sourceId === "refund")
const contributors = after.trace?.groups.find(g => g.markId === refund?.markId)?.sourceIds
```

North goes from $20 to $25. South now includes the $7 refund. The gift counts as a real zero. The pending order has omission `missingValue`, and the later order has omission `filtered`. Omitting `includeIds` includes all IDs. Passing an empty list includes none. Duplicate and unknown IDs fail. The filter takes precedence when both reasons apply.

* Assign a nonnegative integer `revision` and the measure's `unit`. Recompute after each change and keep the returned trace with that revision. It includes excluded inputs and their values, so share it only with readers who may see that data. It stays separate from the renderer request.
* For a mean, `meanDivisor` counts contributing values, including measured zeros. For a normalized stack, `denominator` is the sum of absolute cell values after reduction. Count uses a contribution of one per included row even when a measure is missing. Each explicitly filled empty matrix cell has no contributor IDs. A matrix with no reduction uses `aggregate: "identity"`.
* Without `trace`, sum and mean still require numeric measures. With tracing, missing values are omitted and reported. A category with no contributions has no bar. The same trace option works for grouped and stacked bars. Without `options.series`, these charts infer series from the contributing rows. If every input is excluded, they retain the original series in first-appearance order and return an empty chart with the omission trace.

Use the same IDs to inspect the observations. Here the order amount controls area and the signed amount remains in the trace. For an alternative to overlapping points, [trace the orders in a heatmap bin](chart-updates.md#tracing-a-bin).

```ts
const included = new Set(after.trace?.inputs.filter(row => row.omission !== "filtered").map(row => row.sourceId))
const points = fromV3Chart("Scatterplot", {
  data: revised.filter(d => included.has(d.id)).map(d => ({
    ...d, magnitude: d.amount === null ? null : Math.abs(d.amount)
  })),
  xAccessor: "day", yAccessor: "items", colorBy: "region",
  sizeBy: "magnitude", sizeRange: [2, 14]
}, { plot, series: ["North", "South"], sizeDomain: [0, 100],
  sizeLabel: "Absolute amount (USD)", sizeScale: "area" })
```

By default the converter matches the released server's linear radius interpolation over the observed numeric range, with default radii `[3, 15]` and the midpoint radius for a constant value. Pin `sizeDomain` across filters, or when every size is missing. Supply a field name for `sizeBy`. Materialize callback results first. This profile admits finite nonnegative sizes and increasing radii from 0.5 through 32. Missing sizes remain in the table and have no circle. [Size scale and overlap rules](live-scatter.md#sizing-and-coincident-readings)

### Publishing a filtered total

Set `trace.publishContributors` on `BarChart`, `GroupedBarChart` or `StackedBarChart` to include participating IDs and values with each bar. The [live chart and native SVG](static-chart.md#publishing-bar-contributors) then carry enough information to recompute the reading. Anyone with the request or SVG can read these records. Publication defaults to off.

```ts
const { request } = prepareV3Bars("BarChart", {
  data: revised, categoryAccessor: "region", valueAccessor: "amount"
}, {
  plot, aggregate: "sum",
  trace: { revision: 2, unit: "USD", includeIds: ["sale", "gift", "refund", "pending"], publishContributors: true }
})
```

North publishes the $25 sale and the zero gift. South publishes the −$7 refund. The missing order and the excluded order stay out of the request. Use the full local trace to explain omissions. The [linked dashboard](../../../docs/src/v4/RegionalComparison.jsx) uses the published records for cross-highlighting. Its **Save totals as SVG** button strips them unless you select **Include order IDs and amounts in SVG**.

For groups and stacks, the adapter puts one [trace per cell](chart-solvers.md#publishing-grouped-and-stacked-bars) in `request.data.barTraces`. Pass `request.data` to the matching mount or the full request to the native renderer. Two payments of $12 and −$15 for one channel yield −$3. If the other channel contributes $2, both traces give a denominator of 5. The normalized stack draws −60% and +40%. A lookup still gives −$3 or $2.

```ts
const { request } = prepareV3Bars("StackedBarChart", {
  data: payments, categoryAccessor: "region", valueAccessor: "amount",
  stackBy: "channel", normalize: true
}, {
  plot, aggregate: "sum", series: ["Store", "Web"], emptyCell: "zero",
  trace: { revision: 2, unit: "USD", publishContributors: true }
})
```

The [clinic example](../../../docs/src/v4/ShiftExample.jsx) uses the same visit IDs in grouped counts and normalized stacks. Try it with the Night legend locked when switching weeks.

### Choosing the same order

| v3 input | Portable request | What the reader sees |
| --- | --- | --- |
| LineChart | `sort: "x"` | Order by x inside each run. Ties retain their order. No line crosses a gap |
| BarChart, omitted sort or `false` | Omit sort | Input order |
| BarChart, `"desc"`, `true` or `"auto"` with static data | `sort: "magnitude-desc"` | Biggest absolute change first. A loss of 9 precedes a gain of 4 |
| BarChart, `"asc"` | `sort: "magnitude-asc"` | Smallest absolute change first |
| BarChart, `orientation="horizontal"` | `orientation: "horizontal"` | Categories from top to bottom, losses to the left of zero |

The profile follows the released server renderer. For new v4 charts, use `value-desc` to rank by signed value. For a custom comparator, sort a copy of the rows and set `sort={false}`. For v3 streaming `auto` behavior, keep arrival order and use the v4 mount directly. [Static requests and retention](static-chart.md)

Unknown props, functional accessors, duplicate identities, unresolved repeated categories, non-numeric measures, conflicting dimensions and callbacks also raise explicit errors. V4's visual defaults, domain padding, zero marker, margins and tooltip presentation differ from v3. The compatibility test measures point radii, gaps, segment direction, ranked category order and signed baselines against the 3.15.0 server renderer. Run `node scripts/check-v3-profile.mjs --reference ../.. 3.15.2` from the experiment to compare a built v3.15.2 checkout too. [Executable comparison](../scripts/check-v3-profile.mjs)

For server rendering, call `fromV3Chart("BarChart", props, { idField, plot })` from `@semiotic-experiment/scatter-react/v3-profile`. This conversion entry runs independently of React and WASM. Pass the resulting JSON to `semiotic4-static frame` and supply the parsed result as `portable.fallback` with the matching data. The React adapter renders that SVG image and data table on the server, then attaches the interactive view after hydration. Supply a matching frame when replacing the data to keep the fallback current. [Static host and source examples](../README.md)
