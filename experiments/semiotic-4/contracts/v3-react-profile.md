# Moving a v3 dashboard to JavaScript or React

## Dashboard package names

These are the fixed import paths for the dashboard pilot. Install the local `4.0.0-preview.1` tarballs. They remain private and unpublished. Use the converter only while translating old props. New charts start with V4 requests.

| Import | What it provides | Install alongside it |
| --- | --- | --- |
| `@semiotic/migrate/v3` | `fromV3Chart`, `prepareV3Bars` and `V3ProfileError` | None. Includes TypeScript declarations and no WASM |
| `@semiotic/static-host` | `mountChart`, `mountLine`, `staticFallback` and the static engine | `@semiotic/host-core` |
| `@semiotic/scatter-host` | `mountScatterplot` and the scatter engine | `@semiotic/host-core` |
| `@semiotic/host-core` | What both hosts share, with the animation client and its engine. The hosts import it. An application does not | None |
| `@semiotic/react/static` | `StaticChart` for line and bar | React and `@semiotic/static-host` |
| `@semiotic/react/scatter` | `Scatterplot` with a request and replaceable data | React and `@semiotic/scatter-host` |

The [manifest](../packages/dashboard/react/package.json) accepts React `^19.3.0` and preview peers in `>=4.0.0-preview.1 <4.0.0`. Each renderer is optional until its entry is imported. Keep its JavaScript and WASM together. The [plain JavaScript build](../examples/regional-upgrade/plain-server.mjs) resolves each package entry and copies its module tree intact. The [isolated import tests](../scripts/dashboard-imports.mjs) compile and load the converter alone and each React renderer with only its own host.

## Dashboard candidate scope

Keep the initial migration recommendation to the following paths. Expanding a row requires a clean consumer upgrade and an exercise of the same task before and after an update.

| Path | Evidence to preserve | Boundary |
| --- | --- | --- |
| Line, bar and scatter in JavaScript and React | Server image and table, live Canvas and SVG, keyboard and hover, correction, retry, download and removal of v3 | React hydration and direct JavaScript mounting are distinct. The [delivery rehearsal](../examples/frameworks/shipments/README.md) covers a different task in Vue, Angular, Svelte and Web Components. |
| Connected scatterplot, histogram and heatmap | Packed Canvas and SVG, native SVG and raster, readings, geometry and tooltip | Experimental browser paths. No hydration or clean framework migration claim. |
| Grouped and stacked bars | Packed Canvas, both orientations, signed cells, native SVG and raster | Live marks are Canvas. The SVG layer supplies axes and keys. |
| Box and violin plots | Sample counts, quartiles, whiskers, density ink, hover and native SVG and PNG | Live Canvas only. Neither distribution has a hydrated chart here. |
| Contributor traces and model answers | Evidence can disclose records. Keep publication opt-in and citations verifiable. | No automated answer guarantee. Preserve a path to inspect the records. |

The [family comparison](../scripts/check-family-rendering.mjs) checks seven experimental families at 230 and 440 plot pixels in light and dark, at 1× and 2×. The [dashboard checks](../scripts/check-dashboard-rendering.mjs) cover the three candidate families at those same sizes and densities. The connected path changes direction, the histogram has unequal counts, and the two bar views contain a negative cell. The [shared probes](../scripts/rendering-probes.mjs) sample just outside each visible rectangle edge, including adjacent bins or series. A deliberately enlarged rectangle must fail that comparison while the reported geometry stays unchanged. From the experiment, with a release static binary and packed experiment hosts, run `node scripts/check-family-rendering.mjs <static-host.tgz> <chart-feeds.tgz>`. Set `SCATTER_BROWSER` to chromium, firefox or webkit.

See the [paired dashboard measurements](migration-measurements.md) for the cost of an initial download, memory after disposal and time to read a new observation.

## Convert at the data boundary

Translate existing props once per data or settings change. Pass the result to the same `StaticChart` that receives a native request. JavaScript callers can give it to `mountChart`. React has no migration entry or migration peer dependency. Applications using the earlier preview wrappers should replace `LineChart` and `BarChart` with this pattern.

```tsx
import { fromV3Chart } from "@semiotic/migrate/v3"
import { StaticChart } from "@semiotic/react/static"

const data = [
  { account: "North", change: -3 },
  { account: "West", change: 0 },
  { account: "East", change: 7 }
]

const request = fromV3Chart("BarChart", {
  data, title: "Regional change",
  categoryAccessor: "account", valueAccessor: "change",
  categoryLabel: "Region", valueLabel: "Change", valueExtent: [-5, 10],
  orientation: "horizontal", sort: "desc"
}, { idField: "account" })

export function RegionalChange() {
  return <StaticChart request={{ ...request, fitWidth: true }} />
}
```

| Surface | Admitted v3 behavior |
| --- | --- |
| Common props | Flat `data` array, plain-text `title`, field-name accessors, `width`, `height`, `margin` and `showLegend`. The identity field defaults to `id`. A line can use `pointIdAccessor`. It must agree with `options.idField` if both are present. |
| LineChart | Numeric or Date `xAccessor` and `yAccessor` (defaults `x` and `y`), `xLabel`, `yLabel`, `xExtent`, `yExtent`, `curve` (all nine V3 choices), `directLabel`, `fillArea`, `areaOpacity`, `gapStrategy` (`break`, `interpolate`, `zero`). Each x must be finite. The adapter requests a stable sort by x within each continuous segment. |
| BarChart | `categoryAccessor` and `valueAccessor` (defaults `category` and `value`), `categoryLabel`, `valueLabel`, `valueExtent`, `orientation` and `sort`. Supply one row per string category with a finite signed or zero value. |
| Scatterplot | Use the converter for x/y fields and labels, categorical `colorBy`, field-based `symbolBy` with an optional named `symbolMap`, `pointOpacity` and either `pointRadius` or a numeric field named by `sizeBy` with optional `sizeRange`. Both coordinates must be present. Pass the released regression setting separately to [scatterAnnotations](live-scatter.md#symbols-and-fits) on the host. |
| GroupedBarChart and StackedBarChart | Use the converter with category and value fields, `groupBy` or `stackBy`, orientation and optional stack normalization. |
| Conversion settings | Optional `plot` in inner CSS pixels and `idField` for stable identity. |
| Rendering settings | Put `fitWidth` on the request. Pass `tooltip`, WASM `source` and server `fallback` directly to `StaticChart`. |

Lines default to a straight path with a break at a missing or null y. The [smooth curves, endpoint labels and area options](line-ingestion.md#smooth-curves-and-direct-labels) work on the converted request. The [step modes](line-ingestion.md#when-a-value-changes) control when the line changes height. The adapter applies the gap strategy before sorting or checking extents. With `interpolate`, it leaves missing rows out of the converted request and table, joining the remaining readings within each series. With `zero`, it keeps the ID and substitutes a numeric zero in the chart and table. Use that option only when a missing value means zero. Neither option changes the original data. For incremental pushes, apply the same conversion to incoming rows or convert the full snapshot again.

To carry a scale across snapshots, pass two increasing finite bounds that include every drawable observation. A bar's `valueExtent` must also include zero. The adapter maps it to `axes.y.extent` for vertical bars and `axes.x.extent` for horizontal bars. The table always reads category first. A partial, clipping or empty-data range raises `V3ProfileError` because an expanding v4 domain would change the comparison.

### Converting other families

Use `fromV3Chart` for a static snapshot. The converter returns a native request, so it works before any browser engine loads. Run `semiotic4-static evidence` on the result to inspect the image and rows. Keep the original records alongside it. Reconvert when the data changes, particularly if the new values change a bin edge. For a live ref, take a snapshot with `getData()` or use the corresponding v4 feed for continuing updates.

| Task | Input and result |
| --- | --- |
| Compare categories or account for a total | Use `GroupedBarChart` or `StackedBarChart`. Specify the reducer for a repeated cell and decide whether a missing cell means zero. Use `prepareV3Bars` to keep a contributor trace. |
| Follow a path that doubles back | Use `ConnectedScatterplot` with numeric x and y. Input order is preserved. `orderAccessor` names a numeric or Date field for a stable ascending sort. In the browser pass the converted `rows` as `data` to `mountConnectedScatterplot` along with the plot and title. |
| Inspect quartiles or compare densities | Use `BoxPlot` or `ViolinPlot` with string categories and numeric samples. Set `categoryAccessor`, `valueAccessor`, `orientation` or a complete `valueExtent` if needed. The result groups samples by first category appearance and preserves their IDs. Pass the data, plot and title to `mountBox` or `mountViolin`. V4 computes the summaries and density from the samples. |
| Keep a histogram’s classes | Give `Histogram` ungrouped raw values and optional `valueAccessor` and `bins` (default 25). The converter assigns each ID to a named interval, including the maximum in the last interval. For a fresh numeric stream choose v4 bin edges explicitly. Grouped, normalized and pre-binned data require an author decision. |
| Keep measured cells, including zero | Give `Heatmap` unique, regularly spaced numeric coordinates and numeric values. Field names default to `x`, `y` and `value`. The axes are ordered categories. A duplicate cell requires a reduction before conversion. Empty cells stay absent. |

For example, the following histogram has counts 1, 2 and 1.

```ts
import { fromV3Chart } from "@semiotic/migrate/v3"
import { mountHistogram } from "@semiotic-experiment/chart-feeds"

const data = [0, 1, 1.5, 3].map((value, i) => ({ id: "trial-" + i, value }))
const { source, view } = fromV3Chart("Histogram", { data, bins: 3 })
const chart = await mountHistogram(element, {
  plot: view.plot, x: view.x, data: source.data, idField: source.idField
})
```

The chart-feeds mounts use the separate experimental packages. For a heatmap pass both axes, aggregation, value field, ID field and data. The [released checks](../scripts/check-migration-families.mjs) exercise omitted and incomplete rows, default sizes, clipping, ref pushes and clearing in 3.15.2 and 3.15.3. The converter reports the offending field for missing or duplicate IDs, incomplete readings, callbacks and unsupported clipping. The tests establish what carries over. Which tasks independent authors need most remains a question for the [author session](../BURNDOWN.md#dashboard-candidate).

### Moving a narrow plot

Omit `options.plot` to convert the outer size across the profiles. The released default is 600 by 400, with margins of 50 above, 40 right, 60 below and 70 left. Without a legend that gives a 490 by 290 plot. Omit `margin`, use `"auto"`, give one number for every side or override individual sides. The title reserves at least 36 pixels above and a bottom axis label reserves at least 40 pixels below. The converter accounts for the default right legend, including multiple columns and the overflow summary. Set `showLegend: false` to reclaim that space.

With `lineBy`, `directLabel: true` replaces the default legend and reserves space on the right for the longest visible series name. Use `position: "start"` to reserve space on the left, or set `showLegend: true` to keep the legend too. An explicit margin on the label side overrides the label estimate. In the 320 by 210 example, “Nord-Ouest” at the default 11 pixels leaves 168.5 by 100 for the plot. A series with only missing values takes no label space unless `gapStrategy: "zero"` gives it an endpoint.

To preserve a measured inner plot directly, pass the width and height from `evidence.plot` as `options.plot` and leave off the outer dimensions and margins. V4 lays out its own labels around the resulting plot. Use [`fitWidth`](static-chart.md#fitting-the-container) on supported browser charts to adapt to later container changes. Configure motion separately on the host.

On both 3.15.2 and 3.15.3, the [two-series reference](../scripts/check-v3-profile.mjs) at 320 by 210 reserves 113 pixels on the right. Both an omitted margin and `"auto"` leave 137 by 100 for the plot. With `margin: 18`, the same key leaves 189 by 174. At 180 by 210 with default margins the legend leaves an 8-pixel plot. The converter limits the extra legend space while preserving the original margins. If the margins themselves consume the available space, each inner dimension has a one-pixel minimum. Outer dimensions must be positive. On treemaps the reference checks both `nodeIdAccessor` and `nodeIDAccessor` against the same three node names. For v4 map the chosen key to each node’s `id` and to its children’s `parent`.

### Options that arrived in 3.15.3

Charts that leave these options out draw the same SVG in 3.15.2 and 3.15.3. The older release ignores the ones it does not know, so remove them before rolling back.

| v3 option | 3.15.2 | 3.15.3 | In v4 |
| --- | --- | --- | --- |
| `animate.travelDuration` | Ignored | Sets the duration from how far marks move. The settled frame is unchanged | The converter refuses `animate`. Set [`transition.travel`](animation.md) on the host. Its steps take `durationMs`. A function has no equivalent |
| `edgePortGap` on force and orbit charts | Ignored | Values above zero spread the link ends around each node. Zero changes nothing | No equivalent option |
| `paddingTop` on treemaps | A number of pixels | A number, or a function of each container and its depth | No equivalent option. The v4 mount paints leaf rectangles without parent strips |

[Checked on both releases](../scripts/check-v3-profile.mjs)

## Testing a staged upgrade

Run the same regional report in [React](../examples/regional-upgrade/App.tsx) and [plain JavaScript](../examples/regional-upgrade/plain.mjs). The [upgrade check](../scripts/check-v3-upgrade.mjs) keeps each app and its npm lockfile across these steps.

1. Install Semiotic 3.15.2 and upgrade to 3.15.3. Render the [report](../examples/regional-upgrade/report.mjs) on each released server. Check formatted axes, line and point counts and relative bar lengths before and after a refund correction.
2. Install the converter and two hosts alongside 3.15.3. Only the React dashboard adds the adapter. Recheck the v3 renderer, [convert the ledger](../examples/regional-upgrade/convert.mjs) and inspect the three images and tables with JavaScript disabled. In Chromium, hydrate React or mount the JavaScript charts directly.
3. Remove `semiotic` and run `npm ci`. Confirm the plain app no longer resolves React, React DOM or the adapter. Rebuild both dashboards and repeat the exercise.

The v3 app formats numeric timestamps and amounts with callbacks. The converter rejects `xFormat`, `yFormat` and `valueFormat` by field name. Remove these callbacks and supply `units.x.time` as `"utc"` and `units.y.currency` or `units.value.currency` as `"USD"` on the converted requests. Keep the daily rollup. Give `prepareV3Bars` the original orders with `aggregate: "sum"` to retain each total’s contributors. A missing amount stays out of the sums. A zero-dollar gift still contributes an ID.

The scatterplot uses the 11 posted orders. Its native request contains a replace command. Separate the rows from that command before passing them to the React `data` prop or to `mountScatterplot` with `idField: "id"`. Set the next rows with `setData`. Keep the chart mounted so the selection follows the order when its date and amount change.

### Keeping the report consistent

The page includes the two native snapshots. Serve `original.json` and `corrected.json` beside it for the live rows. With JavaScript disabled, the initial images, tables and SVG download work and **Correct refund** stays disabled. While loading a report, the three interactive views are inert and the last complete snapshot stays visible.

[Both clients](../examples/regional-upgrade/live.mjs) link the daily totals to order IDs by day, read the regional contributors from the bar traces and use each point’s own ID. Hover or focus Refund to follow it from March 2 and North to March 3 and South. Each chart retains its own selection. Before showing new totals, the clients read the three displayed tables together and compare IDs, raw values, regions, trace revisions and contributors with the snapshot. The tables fit in one page in this example.

If a load fails, a chart refuses rows or the readings disagree, the app closes all three charts. **Retry interactive report** reloads the last complete report and clears local selections. Keyboard focus follows the available action unless the reader has moved to the download. A rejected correction still needs a fresh **Correct refund** action. A failed undo leaves the corrected report and its SVG available.

The [browser check](../scripts/check-upgrade-dashboard.mjs) delays each engine until a sibling mounts, sends invalid WASM, refuses duplicate IDs and tries well-formed rows with the wrong date, region or zero-dollar contributor. It checks the tables, keyboard retry, real tooltips, cross-highlights and the downloaded SVG. Set `UPGRADE_BROWSER=firefox` or `UPGRADE_BROWSER=webkit` to run the staged upgrade in another installed Playwright browser. The default is Chromium.

### Dashboard defaults and errors

These are the compatibility commitments for the three-chart pilot. Keep the visible report usable even when the interactive upgrade fails.

| Choice | Behavior to preserve |
| --- | --- |
| Browser drawing | Omit the renderer for Canvas on line, bar and scatter. The two upgrade clients explicitly choose SVG and turn animation off. Keep UTC and USD explicit. |
| Input | A missing amount contributes no order. Zero contributes its identity. Reject formatter callbacks in the converter. Name a repeated category's aggregate explicitly. Contributor publication defaults to off. |
| Correction | Preserve a selected order by ID and a selected region by name through the reorder. Replace the download and all three readings together. |
| Refusal or stale data | Keep the last complete images, tables and SVG. Offer a keyboard retry, discard partial views and clear selections on retry. No automatic correction on retry. |

The [packed comparison](../scripts/check-dashboard-rendering.mjs) renders both ledger states with 440 and 230 pixel plots in light and dark themes. With the two native debug binaries and Sharp installed, run `node scripts/check-dashboard-rendering.mjs target/regional-upgrade`. It compares all semantic rows, including shapes and trace inputs, checks mark centers against the native SVG rasterized by the MCP image path, tests label bounds and ink including the lead, and hovers and dismisses a reading in each view. Each of Chromium, Firefox and WebKit passed 48 comparisons locally. These samples cannot establish identical glyphs, clipping at arbitrary widths or parity in every framework.

### Memory during replacement

The [device exercise](../REGIONAL-SESSION.md#device-profile) runs the same [workload](../examples/regional-upgrade/profile.mjs) in a separate page at the device's own display density. The workflow verifies all 15 stages at double density. Only an external device profiler supplies a physical peak.

Run `node scripts/measure-dashboard-memory.mjs target/regional-upgrade target/dashboard-memory.json` on macOS or Linux with Chromium. The runtime workflow saves the samples in `semiotic-4-dashboard-memory`. At 1× pixel density each complete report has three 640 × 280 plots, 10,000 orders, 365 daily totals and 12 traced regional sums. Each of six replacements mounts a second complete report, verifies a current linked reading and then retires the old one. Chromium collects garbage before live and disposed samples. Staging samples include uncollected allocations.

Three fresh runs on an M3 Pro with Chromium 156.0.8078.4 gave these ranges in MiB. The resident column sums browser process RSS, which double counts shared pages. The other columns overlap with it. Do not add them.

| Sample | Resident | JS heap used | WASM linear memories | Canvas RGBA estimate |
| --- | ---: | ---: | ---: | ---: |
| Before mounting | 295.48–296.11 | 0.87 | 0 | 0 |
| Largest sample for each measure | 438.38–438.59 | 22.36–22.55 | 31.19 | 4.90 |
| After disposal | 397.64–398.77 | 2.14 | 31.19 | 0 |

The two engines keep their grown memories for reuse. The check allows 36 MiB of linear memory and 6 MiB of Canvas RGBA pixels across both reports, with room above those measured allocations. Disposal must return the DOM listener count to baseline and leave no chart canvases. Process and heap samples are diagnostic. This misses spikes between samples, GPU allocations and device-specific pressure. Measure on the target phone before choosing a device budget.

The [dashboard rehearsal](../RELEASE-CANDIDATE.md) now also selects the first region with Enter after each replacement. `selectionMs` measures keydown through the second animation frame, when selection and focus must still be present. `stageMs` times the call from the driver through the new linked reading. `disposeMs` times synchronous teardown in the page. Garbage collection takes place outside these intervals.

For a **separate** run, append `--graphics` to the memory command. This requests detailed Chromium memory dumps and records the GPU process's `gpu` allocator in bytes, or null when unavailable. Dump collection adds substantial overhead. Keep ordinary resident measurements separate from traced runs. Allocator size, canvas bytes and process RSS overlap.

### Running the upgrade

To replay an existing build, extract `semiotic-4-regional-upgrade` from the runtime workflow into `target/regional-upgrade` in the experiment. With Playwright and the browser installed, run the following from the experiment. The check serves the archive locally and exercises both `/` and `/plain/` without rebuilding them.

```sh
node scripts/check-upgrade-dashboard.mjs --artifact target/regional-upgrade
```

To make a new build, run the [generated consumer build](../README.md#generate-editable-react-vue-and-angular-source) first. From the experiment with the native commands, TypeScript and Playwright Chromium available, choose new output directories.

```sh
export PATH="$PWD/target/debug:$PATH"
src=target/generated-demos/packages
p=target/dashboard-packages
node scripts/pack-dashboard.mjs "$src"/semiotic-experiment-scatter-react-*.tgz \
  "$src"/semiotic-experiment-static-host-*.tgz "$src"/semiotic-experiment-scatter-host-*.tgz "$p"
node scripts/check-v3-upgrade.mjs --packages "$p"/semiotic-react-*.tgz "$p"/semiotic-migrate-*.tgz \
  "$p"/semiotic-static-host-*.tgz "$p"/semiotic-scatter-host-*.tgz --out target/regional-upgrade
node scripts/check-released-hosts.mjs "$p"/semiotic-migrate-*.tgz "$p"/semiotic-static-host-*.tgz
npx --no-install vite preview --outDir target/regional-upgrade --host 127.0.0.1 --port 4176 --strictPort
```

Open [React](http://127.0.0.1:4176/) or [plain JavaScript](http://127.0.0.1:4176/plain/). At 360 CSS pixels wide, select Refund in the orders table with Enter, select South in the regional chart and choose **Correct refund**. The selected point moves from March 2 at −5 to March 3 at −7. March 2 rises from USD 58 to USD 63. March 3 falls from USD 60 to USD 53. South stays selected as it drops from first to second. North leads USD 155 to USD 147. Save the SVG and undo the correction. The download retains the eight-dollar lead and a single refund of −7 in South. Only enable contributor publication for data you can share.

## Compatibility across releases

After the ordinary upgrade, run `node scripts/check-dashboard-candidate.mjs target/regional-upgrade/packages` with the same npm cache and native commands. The [offline rehearsal](../scripts/check-dashboard-candidate.mjs) checks the five packed names, private status, entry paths, version, host dependency and optional peer declarations. It repacks temporary copies with staggered preview numbers and runs the two consumers through the older and newer package sets. Both hosts move to the same core. A successful rehearsal cannot establish compatibility between independently shipped versions. Keep each new package private until a separate release decision.

For a private two-build rehearsal, append `--from` and the older React, migrate, static and scatter archives in the same order as `--packages`, before `--out`. Keep each set beside its own core archive. Use trusted archives. The check installs the older set alongside v3, runs both clients, then upgrades in place. For a known older core without linked readings, use `--from-legacy` in place of `--from`. This requires an explicit version warning, a complete fallback and working download before upgrade. All destination checks remain mandatory. It compares lockfile integrity, installed package bytes and the single shared core with the selected builds, including after the clean install. It exercises the current dashboard on the destination packages.

Locally the [33c23e685 archive](https://github.com/nteract/semiotic/actions/runs/51751497317) upgraded to packages built from `b9533c076` with the same private version, `4.0.0-preview.1`. A second rehearsal used temporary destination copies with distinct preview suffixes 2 through 6 for core, static, scatter, React and migrate respectively. Both hosts required core preview 2. Both rehearsals passed in React and plain JavaScript. The different versions were test data. No package version in the repository changed.

To combine distinct implementations with staggered package versions, extract two trusted regional upgrade archives into separate directories. Run `node scripts/check-dashboard-candidate.mjs next/packages --from-legacy prior/packages` for a prior host without linked readings, or use `--from` when both support them. This compares the actual JavaScript and WASM in the tarballs and refuses identical runtimes. The [older core](https://github.com/nteract/semiotic/actions/runs/51751497317) predates linked readings. Both clients detected the mismatch and kept the server report. Upgrading to the [later core](https://github.com/nteract/semiotic/actions/runs/51843587578) restored the interactive report. Chromium, Firefox and WebKit passed both installs, the correction and clean removal of v3. The new app needs the packages upgraded together even when their private version labels match.

To test independent builds, pass the four tarball paths directly after `--packages` in the order shown, with the `host-core` tarball in the same folder as the hosts'. The check installs those bytes without rebuilding. Omit `--out` for tests alone. Run `npm ls --all` as well as the live tests. Optional peers can be absent after a successful installation. A separate metadata test installs deliberately incompatible peers to verify npm reports each mismatch.

The [release replay](../scripts/check-released-hosts.mjs) downloads the static hosts from [8cb6f1b](https://github.com/nteract/semiotic/releases/tag/semiotic4-preview-8cb6f1bb95d0f94b9eb48430e917aec165561a7f) and [2e1b5e3](https://github.com/nteract/semiotic/releases/tag/semiotic4-preview-2e1b5e30b77e2e7d9762f98214b8b7b430ca4605). Both report `0.0.0-experiment`. The check pins each SHA-256 digest, installs each archive offline and loads its own WASM. For an offline replay append the two downloaded host files in that order.

Both released hosts read version 3 of the wire alone. They refuse what the converter writes today, which is version 4, and they reject step curves and currency units. **Upgrade the host before converting.** The test replays the recorded version 3 requests on the released host, sends the same members as version 4 to the new host and compares the readings with the converted inputs. The test repeats the comparison after removing the old host. Neither release shipped the dashboard adapter, converter or scatter host. Their first independent public release pairs still need verification.

## Carrying a label through server rendering

`LineChart` and `BarChart` accept a small subset of `annotations`. Use `type: "label"`, string `label`, optional unique `id` and optional numeric offsets. Pick a stable string `pointId` or supply both coordinates. A line takes numeric `x` and `y`. A bar takes `category` and `value`. Complete coordinates take precedence when both forms are present in a v3 input. A line's optional `pointIdAccessor` must name the same field as `options.idField` (default `id`). After `prepareV3Bars` aggregates rows, a single bar's ID is its category.

```ts
const request = fromV3Chart("BarChart", {
  title: "Regional totals", orientation: "horizontal", sort: "desc",
  data: [{ id: "North", category: "North", value: 155 }, { id: "South", category: "South", value: 147 }],
  annotations: [{ type: "label", id: "lead", pointId: "North", label: "Lead $8", dx: -86, dy: -12 }]
}, { plot: { width: 360, height: 180 } })
```

The converter produces [fixed single-line labels](annotations.md#portable-annotations-in-svg-exports). Attach automatic notes and callouts to the converted v4 request when needed. An unsupported option raises `V3ProfileError` with the field path and a remedy. For example, `annotations[0].color` can be removed for export or kept on the mounted host. Missing point IDs leave the note out of the image and its alternative text.

The [released comparison](../scripts/check-v3-profile.mjs) checks the same regional ranking in 3.15.2 and 3.15.3. Both draw the line's coordinate control on the server and omit its ID-only note. The v4 converter resolves both. The [packed React check](../scripts/check-regional-export.mjs) follows the [order ledger](../examples/regional-orders.mjs) from a server image and table to resized SVG and Canvas charts. It checks the label against the actual bar endpoint, including a replacement source whose ledger revision repeats.

### From a converted line to a live feed

Use one converted request for `mountChart` or `mountLine`. The latter adds observation fields, `setData` and [replay](line-ingestion.md#recovering-a-connection). Neither entry needs React at runtime. The converter lives under the adapter's `v3-profile` export. Install the static host for drawing and for its TypeScript declarations.

```ts
import { fromV3Chart } from "@semiotic/migrate/v3"
import { mountLine, createLineReplay } from "@semiotic/static-host"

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
import { fromV3Chart, prepareV3Bars } from "@semiotic/migrate/v3"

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
* Pass `dots` as the `request` prop to the existing React `Scatterplot` from `@semiotic/react/scatter`. For a browser stack pass `{ data: request.data, plot: request.plot, theme: request.theme }` to `mountStackedBar`. The native commands are `semiotic4-scatter evidence` for dots and `semiotic4-static evidence` for lines and bars. Send the full converted request as JSON on standard input. Keep the separate source record for drill-down.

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
| LineChart | `sort: "x"` | Order by x. Ties retain their order. No line crosses a gap |
| LineChart with a reading that arrives after a later gap | Rows in the v3 order, without `sort` | The late reading stays after the gap, as in v3. Set `sort: "x"` on the request to place it in time |
| BarChart, omitted sort or `false` | Omit sort | Input order |
| BarChart, `"desc"`, `true` or `"auto"` with static data | `sort: "magnitude-desc"` | Biggest absolute change first. A loss of 9 precedes a gain of 4 |
| BarChart, `"asc"` | `sort: "magnitude-asc"` | Smallest absolute change first |
| BarChart, `orientation="horizontal"` | `orientation: "horizontal"` | Categories from top to bottom, losses to the left of zero |

The profile follows the released server renderer. For new v4 charts, use `value-desc` to rank by signed value. For a custom comparator, sort a copy of the rows and set `sort={false}`. For v3 streaming `auto` behavior, keep arrival order and use the v4 mount directly. [Static requests and retention](static-chart.md)

Unknown props, functional accessors, duplicate identities, unresolved repeated categories, non-numeric measures, conflicting dimensions and callbacks also raise explicit errors. V4's visual defaults, domain padding, zero marker, margins and tooltip presentation differ from v3. The compatibility test measures point radii, gaps, segment direction, ranked category order and signed baselines against the 3.15.0 server renderer. Run `node scripts/check-v3-profile.mjs --reference ../.. 3.15.2` from the experiment to compare a built v3.15.2 checkout too. [Executable comparison](../scripts/check-v3-profile.mjs)

For server rendering, call `fromV3Chart("BarChart", props, { idField, plot })` from `@semiotic/migrate/v3`. This conversion entry runs independently of React and WASM. Pass the resulting JSON to `semiotic4-static frame` and supply the parsed result as `fallback` on `StaticChart` with the matching data. The React adapter renders that SVG image and data table on the server, then attaches the interactive view after hydration. Supply a matching frame when replacing the data to keep the fallback current. [Static host and source examples](../README.md)
