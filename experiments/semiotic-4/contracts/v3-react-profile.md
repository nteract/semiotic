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
| LineChart | Numeric `xAccessor` and `yAccessor` (defaults `x` and `y`), `xLabel`, `yLabel`, `xExtent`, `yExtent`, `curve="linear"`, `gapStrategy="break"`. A missing or null y splits the path. Each x must be finite. The adapter requests a stable sort by x within each continuous segment. |
| BarChart | `categoryAccessor` and `valueAccessor` (defaults `category` and `value`), `categoryLabel`, `valueLabel`, `valueExtent`, `orientation` and `sort`. Supply one row per string category with a finite signed or zero value. |
| Portable options | `plot` in inner CSS pixels, optional `idField`, optional WASM `source` and server `fallback` frame. |

To carry a scale across snapshots, pass two increasing finite bounds that include every drawable observation. A bar's `valueExtent` must also include zero. The adapter maps it to `yExtent` for vertical bars and `xExtent` for horizontal bars. The table always reads category first. A partial, clipping or empty-data range raises `V3ProfileError` because an expanding v4 domain would change the comparison.

### Choosing the same order

| v3 input | Portable request | What the reader sees |
| --- | --- | --- |
| LineChart | `sort: "x"` | Order by x inside each run. Ties retain their order. No line crosses a gap |
| BarChart, omitted sort or `false` | Omit sort | Input order |
| BarChart, `"desc"`, `true` or `"auto"` with static data | `sort: "magnitude-desc"` | Biggest absolute change first. A loss of 9 precedes a gain of 4 |
| BarChart, `"asc"` | `sort: "magnitude-asc"` | Smallest absolute change first |
| BarChart, `orientation="horizontal"` | `orientation: "horizontal"` | Categories from top to bottom, losses to the left of zero |

The profile follows the released server renderer. For new v4 charts, use `value-desc` to rank by signed value. For a custom comparator, sort a copy of the rows and set `sort={false}`. For v3 streaming `auto` behavior, keep arrival order and use the v4 mount directly. [Static requests and retention](static-chart.md)

Unknown props, functional accessors, duplicate identities, repeated categories, non-numeric values, outer dimensions, callbacks and grouping also raise explicit errors. V4's visual defaults, domain padding, zero marker, margins and tooltip presentation differ from v3. The compatibility test measures gaps, segment direction, ranked category order and signed baselines against the 3.15.0 server renderer. Run `node scripts/check-v3-profile.mjs --reference ../.. 3.15.2` from the experiment to compare a built v3.15.2 checkout too. [Executable comparison](../scripts/check-v3-profile.mjs)

For server rendering, call `fromV3Chart("BarChart", props, { idField, plot })` from `@semiotic-experiment/scatter-react/v3-profile`. This conversion entry runs independently of React and WASM. Pass the resulting JSON to `semiotic4-static frame` and supply the parsed result as `portable.fallback` with the matching data. The React adapter renders that SVG image and data table on the server, then attaches the interactive view after hydration. Supply a matching frame when replacing the data to keep the fallback current. [Static host and source examples](../README.md)
