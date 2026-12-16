# Moving a v3 React chart to the experimental adapter

The `@semiotic-experiment/scatter-react/v3` entry exports `LineChart` and `BarChart`. Each takes a subset of the v3 high-level chart props plus a required `portable` option. Choose an inner plotting width and height, and identify each source record with a stable string. The native engine lays out its own margins, axes, ticks and labels around that plot.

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
    portable={{ idField: "account", plot: { width: 360, height: 180 } }} />
}
```

| Surface | Admitted v3 behavior |
| --- | --- |
| Common props | Flat `data` array, plain-text `title`, field-name accessors. The identity field defaults to `id`. |
| LineChart | Numeric or Date `xAccessor` and `yAccessor` (defaults `x` and `y`), `xLabel`, `yLabel`, `xExtent`, `yExtent`, `curve="linear"`, `gapStrategy="break"`. A missing or null y splits the path. Each x must be finite. The adapter requests a stable sort by x within each continuous segment. |
| BarChart | `categoryAccessor` and `valueAccessor` (defaults `category` and `value`), `categoryLabel`, `valueLabel`, `valueExtent`, `orientation` and `sort`. Supply one row per string category with a finite signed or zero value. |
| Scatterplot | Use the converter for x/y fields and labels, categorical `colorBy`, constant `pointRadius` and `pointOpacity`. Both coordinates must be present. |
| GroupedBarChart and StackedBarChart | Use the converter with category and value fields, `groupBy` or `stackBy`, orientation and optional stack normalization. |
| Portable options | `plot` in inner CSS pixels, optional `idField`, optional WASM `source` and server `fallback` frame. |

To carry a scale across snapshots, pass two increasing finite bounds that include every drawable observation. A bar's `valueExtent` must also include zero. The adapter maps it to `yExtent` for vertical bars and `xExtent` for horizontal bars. The table always reads category first. A partial, clipping or empty-data range raises `V3ProfileError` because an expanding v4 domain would change the comparison.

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

### Choosing the same order

| v3 input | Portable request | What the reader sees |
| --- | --- | --- |
| LineChart | `sort: "x"` | Order by x inside each run. Ties retain their order. No line crosses a gap |
| BarChart, omitted sort or `false` | Omit sort | Input order |
| BarChart, `"desc"`, `true` or `"auto"` with static data | `sort: "magnitude-desc"` | Biggest absolute change first. A loss of 9 precedes a gain of 4 |
| BarChart, `"asc"` | `sort: "magnitude-asc"` | Smallest absolute change first |
| BarChart, `orientation="horizontal"` | `orientation: "horizontal"` | Categories from top to bottom, losses to the left of zero |

The profile follows the released server renderer. For new v4 charts, use `value-desc` to rank by signed value. For a custom comparator, sort a copy of the rows and set `sort={false}`. For v3 streaming `auto` behavior, keep arrival order and use the v4 mount directly. [Static requests and retention](static-chart.md)

Unknown props, functional accessors, duplicate identities, unresolved repeated categories, non-numeric measures, outer dimensions and callbacks also raise explicit errors. V4's visual defaults, domain padding, zero marker, margins and tooltip presentation differ from v3. The compatibility test measures gaps, segment direction, ranked category order and signed baselines against the 3.15.0 server renderer. Run `node scripts/check-v3-profile.mjs --reference ../.. 3.15.2` from the experiment to compare a built v3.15.2 checkout too. [Executable comparison](../scripts/check-v3-profile.mjs)

For server rendering, call `fromV3Chart("BarChart", props, { idField, plot })` from `@semiotic-experiment/scatter-react/v3-profile`. This conversion entry runs independently of React and WASM. Pass the resulting JSON to `semiotic4-static frame` and supply the parsed result as `portable.fallback` with the matching data. The React adapter renders that SVG image and data table on the server, then attaches the interactive view after hydration. Supply a matching frame when replacing the data to keep the fallback current. [Static host and source examples](../README.md)
