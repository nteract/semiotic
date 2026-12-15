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
    portable={{ idField: "account", plot: { width: 360, height: 180 } }} />
}
```

| Surface | Admitted v3 behavior |
| --- | --- |
| Common props | Flat `data` array, plain-text `title`, field-name accessors. The identity field defaults to `id`. |
| LineChart | Numeric `xAccessor` and `yAccessor` (defaults `x` and `y`), `xLabel`, `yLabel`, `xExtent`, `yExtent`, `curve="linear"`, `gapStrategy="break"`. A missing or null y splits the path. Each x must be finite and each continuous segment must already be in nondecreasing x order. |
| BarChart | `categoryAccessor` and `valueAccessor` (defaults `category` and `value`), `categoryLabel`, `valueLabel`, `valueExtent`, `sort={false}`. Supply one row per string category with a finite signed or zero value. Insertion order determines the axis order. |
| Portable options | `plot` in inner CSS pixels, optional `idField`, optional WASM `source` and server `fallback` frame. |

To carry a scale across snapshots, pass two increasing finite bounds that include every drawable observation. A bar's `valueExtent` must also include zero. The adapter converts it to the static chart's `yExtent`. A partial, clipping or empty-data range raises `V3ProfileError` because an expanding v4 domain would change the comparison.

The v3 renderer sorts each line segment by x. The static engine follows authored row order. A descending x in a continuous segment raises `V3ProfileError` with its field path. Unknown props, functional accessors, duplicate identities, repeated categories, non-numeric values, outer dimensions, callbacks and grouping also raise explicit errors. V4's visual defaults, domain padding, zero marker, margins and tooltip presentation differ from v3. The compatibility test measures line breaks and direction, category order and the signed baseline against the actual 3.15.0 server renderer. [Executable comparison](../scripts/check-v3-profile.mjs)

For server rendering, call `fromV3Chart("BarChart", props, { idField, plot })` from `@semiotic-experiment/scatter-react/v3-profile`. This conversion entry runs independently of React and WASM. Pass the resulting JSON to `semiotic4-static frame` and supply the parsed result as `portable.fallback` with the matching data. The React adapter renders that SVG image and data table on the server, then attaches the interactive view after hydration. Supply a matching frame when replacing the data to keep the fallback current. [Static host and source examples](../README.md)
