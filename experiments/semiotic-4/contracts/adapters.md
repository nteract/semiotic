# Build a framework adapter

Use **Chart sample** above to compare a chart across environments. The **Review samples** group opens with three layouts of the same delivery routes. **Show update** switches to a second dataset. The gallery opens a new chart, so zoom and selection start over. Delivery routes, trading sessions, intervals, order counts and AreaChart demonstrate motion. Reduced motion skips these transitions. Switching environments keeps the dataset. **Record feedback** keeps separate notes for each view, environment and dataset. Download the Markdown file before leaving the gallery.

Use **Replay batch** for Crucible’s four phases, **Before review** for Gauntlet’s initial attachments and **Simulate peg turns** to switch from measured yields to a seeded Galton sample. Try **Replay arrivals** or **Step** for units, binned values, watermarks and custom drops. **Code and data** includes the preparation step for the browser. All twelve comparisons, the unit pile, swarm and crucible have native snapshots. Native Plot, the calendar, the unit pile and the order count accept data-only requests. Browser callbacks stay in the browser. A browser-only recipe lists the six browser environments. On native tabs, **Read the values** lists the readings for the review samples. For a network it lists the directed shipments, since coordinates alone cannot tell you which way a link goes.

Start with the [runtime dashboard](/v4/examples/runtime-dashboard). Choose an environment, press **Step** and open **Code and data** below a chart. The browser examples run the actual chart components. The handbook owns the controls and the feed. The native examples replay SVGs built from the same inputs. See [native delivery](native-delivery.md) for the CLI, notebooks, Node.js and MCP.

## Build from this checkout

These packages are experimental. Run the following from the root of the Semiotic repository after installing the handbook prerequisites.

```sh
npm ci
cd experiments/semiotic-4
npm --prefix packages/layout-feed run build
npm --prefix packages/dom-adapters run build
```

For a separate app, run `npm pack` in each of `packages/host-core`, `packages/layout-feed` and `packages/dom-adapters`. Install all three local tarballs together. Use a bundler that serves the WASM assets referenced by the packages. Supply Svelte from your application for the Svelte example. For the line, bar and scatter samples, the matching hosts live in `packages/static-host` and `packages/browser`.

## Svelte

Create the action once for each chart type. Svelte calls it with a real DOM node, passes changes to its update function and calls destroy when the node goes away.

```svelte
<script>
  import { chartAction } from "@semiotic-experiment/dom-adapters/svelte"
  import { mountHistogram } from "@semiotic-experiment/chart-feeds"

  const histogram = chartAction(mountHistogram)
  const request = { x: { start: 0, step: 20, bins: 4 }, xField: "x", idField: "id" }
  let data = $state([{ id: "a", x: 12 }, { id: "b", x: 38 }])
</script>

<div use:histogram={{ request, data }}></div>
<button onclick={() => data = [...data, { id: String(data.length), x: 55 }]}>Add batch</button>
```

The options include `onChartChange` for the handle and its release, `onChartState` for user interaction and `onChartError` for refusals. TypeScript infers the request and handle from the mount. Pass an empty request object for an initially empty chart.

## Web Components

Define a tag once in the browser. Assign the configuration as a property so functions and typed data survive. The element uses light DOM. It releases its chart on disconnect and uses its latest configuration on reconnect.

```js
import { defineChartElement } from "@semiotic-experiment/dom-adapters/web-components"
import { mountHistogram } from "@semiotic-experiment/chart-feeds"

defineChartElement("orders-histogram", mountHistogram)
const element = document.createElement("orders-histogram")
element.addEventListener("chart-change", event => console.log(event.detail))
element.addEventListener("chart-error", event => console.error(event.detail))
element.config = {
  request: { x: { start: 0, step: 20, bins: 4 }, xField: "x", idField: "id" },
  data: [{ id: "a", x: 12 }, { id: "b", x: 38 }]
}
document.body.append(element)
```

Read `element.chart` after the change event. Listen for `chart-state` to observe focus, hover, selection and brushing. Replace `element.config` with a fresh object to update it. Assign null to release the chart.

## Connect three charts

The dashboard gives each transfer the same ID in the process edges, histogram records and bubble points. Batch size uses the histogram's stacked bars. Each record carries an ID, the number of books and the source station, for example `{ id: "Run 102", x: 32, station: "Press" }`. Set `categoryField: "station"` and `categoryLayout: "stacked"` to split each 20-book range by source. Use `idField: "id"`, `xField: "x"` and `axes: { x: { brush: true } }` to link individual segments and brush whole bars. Download all three requests from the dashboard for the complete example. Once your adapter has published the handles, the linking code is the same in every browser framework.

```js
import { linkCharts } from "@semiotic-experiment/chart-feeds/linked"

export async function connect(process, histogram, bubble) {
  const link = await linkCharts("bindery", {
    process: { chart: process },
    histogram: { chart: histogram },
    bubble: { chart: bubble }
  }, {
    onChange: state => console.log(state.passing, state.highlight?.members)
  })
  histogram.brush({ x: [20, 60] })
  return () => link.dispose()
}
```

Call `histogram.brush(null)` to clear the range. For an incoming transfer, push its edge to the process chart, its ID, book count and source station to the histogram, and the updated point set to the bubble chart. Then call `await link.refresh()`. The four native tabs display a saved SVG for each time and snapped range. The handbook supplies playback and the range control.

## Another framework

Use the chart’s existing mount. The registry `frameworkCharts` in `@semiotic-experiment/chart-feeds/framework` pairs each kind with a mount and component name. A host with a mount, update and teardown hook can use the same small lifecycle object as Svelte.

```js
import { chartAction } from "@semiotic-experiment/dom-adapters/svelte"
import { mountProcess } from "@semiotic-experiment/chart-feeds"

const attach = chartAction(mountProcess)
const binding = attach(node, { request, onChartChange, onChartError })
binding.update({ request: nextRequest, onChartChange, onChartError })
binding.destroy()
```

For a framework with its own reconciliation, use the lower level attachment directly.

```js
import { attachFeedChart, mountProcess } from "@semiotic-experiment/chart-feeds/framework"

const detach = attachFeedChart(node, mountProcess,
  { request, onChange: onChartState }, onChartChange, onChartError)
// In the framework cleanup hook
detach()
```

1. Give each instance an empty element after hydration. Let the chart own its canvas, table, focus and tooltip. Keep registration and DOM access out of server evaluation.
2. Publish a handle after readiness. On teardown, detach even if loading is pending. The attachment releases a late handle and sends null when a published handle goes away.
3. Keep equal requests mounted. Pass a fresh `data` value separately for an in-place replacement where supported. Change the request to reconfigure. Use the handle’s [push contract](chart-updates.md) for streaming. A process push adds transfers while a bubble push supplies the whole point set.
4. Keep the same source IDs across views. Call `linkCharts` from `@semiotic-experiment/chart-feeds/linked` after all handles are ready. Dispose the link before releasing the charts.
5. Test immediate teardown, rejected loads, reconnection, equal inputs and data arriving during loading. Exercise keyboard focus, the accessible table, actual mark and edge tooltips after resize, and brush clearing. Compare source IDs and table rows after a push.

A host that can only display static results can start with the native SVG, its semantic scene and a text description. State which interactions the client supplies and which require a new render.
