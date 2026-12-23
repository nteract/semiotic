# Axes, legends, themes and chart state on every mount

Every chart mount reads the same members beside its own data, and every handle answers the same questions about what its reader is doing. A chart draws its axes and its legend unless the request turns them off. Rust fits the axes and static legend and resolves theme colors. The live view remembers each category’s palette position. The mount says which of its scales are axes and which names are legend entries.

```js
import { mountGroupedBar } from "@semiotic-experiment/chart-feeds"

const chart = await mountGroupedBar(element, {
  title: "Visits by clinic and shift",
  plot: { width: 420, height: 220 },
  data: { series: ["Day", "Night"], rows: [
    { id: "North", values: [42, 17] },
    { id: "South", values: [31, 24] }
  ] },
  labels: { yLabel: "Visits" },
  legendInteraction: "highlight",
  theme: "semiotic-dark",
  styleRules: [{ when: { field: "value", gt: 40 }, style: { stroke: "#ffffff", strokeWidth: 2 } }],
  intent: { priorities: ["groups", "parts"] }
}, {
  tooltip: reading => reading.cells.join(": "),
  format: { value: count => count + " visits" },
  onChange: state => console.log(state.selected?.id ?? "nothing selected")
})

chart.select(chart.semanticScene(0, 1).table.rows[0].id)
await chart.setTheme("high-contrast")
chart.reset({ series: ["Day", "Night"], rows: [{ id: "East", values: [12, 30] }] })
chart.dispose()
```

The 43 furnished mounts of `@semiotic-experiment/chart-feeds` share these members. Five [record views](record-views.md) use responsive, immediate SVG and share themes, per-reading rules, system colors, intent receipts and revision-bound answers. Their axes come from the record schema. The line, bar and connected scatterplot mounts of the static host and the scatterplot mount of the scatter host already drew their own axes and legends and took a theme. They share the state, selection, tooltip and size members described under [the other mounts](#the-other-mounts). [Shared types](../packages/layout-feed/chart-frame.d.mts)

## Request members

| Member | Meaning |
| --- | --- |
| `axes` | `false` draws no axis. `{ x: false }` or `{ y: false }` leaves one out. `{ x: { ticks } }` or `{ y: { ticks } }` draws that axis with [the ticks it asks for](#ticks-a-request-asks-for). A chart with no axes of its own ignores it. |
| `legend` | `false` draws no legend. |
| `legendInteraction` | `"highlight"` gives [13 categorical charts](#follow-a-series) a button per entry. Leave it out for the static legend. |
| `labels` | `xLabel` and `yLabel` title the axes. `y2Label` titles the right-hand axis of a multi-axis line chart. A histogram, heatmap or waterfall refuses it. On the other charts a title for an axis that is not drawn is left out. |
| `theme` | A theme object or the name of a preset. A refused theme rejects the mount with a `ThemeError` carrying `code`, `path` and `detail`. Without a theme a chart keeps its built-in look. [Themes](theming.md) |
| `styleRules` | Rules that test one record for each reading in the data table: its `id` and `index`, and `value`, `category`, `x` and `y` where the chart has them. [Style rules](theming.md#style-rules) |
| `intent` | What the chart is for and which readings matter most. The handle's `intent` holds the receipt. A malformed intent rejects the mount. [Intent](intent.md) |
| `mode` | `"sparkline"` draws the chart in a 120×24 plot with no axes or legend, inline. Each member it sets gives way to the request's own. Another mode is refused. [Sizes and the sparkline mode](chart-sizes.md#the-sparkline-mode) |
| `inline` | `true` sets the chart inside a line of text: one image named by its title and summary, with no tab stop, summary line or data table, and read-only unless `tooltip` is a function. [Inline](chart-sizes.md#inline) |

An unknown request member still throws. A request with `axes: false`, `legend: false` and no theme, style rules or intent draws the marks alone. It loads only the chart's own module while the plot's short side is at least 96 pixels, below which the drawing module fits its sizes. [Loading](chart-sizes.md#loading)

## Mount options

| Option | Meaning |
| --- | --- |
| `tooltip` | `false` shows no tooltip. The keyboard cursor still moves and the reading is still spoken. A function receives `{ id, cells, columns, text }` and what it returns is shown as text. |
| `format` | Choose the callback by the number being labeled. Bubble and quadrant coordinates use `x` and `y`. A grouped bar uses `value` on its vertical axis, and a Likert chart uses `value` on its horizontal axis. A color ramp also uses `value`. Rust fits the formatted labels. Categories and ranks keep their own text. |
| `onChange` | Called with `state()` after the hovered, focused or selected mark, or the data, changed. |
| `annotations` | The layer answers are painted with. Without one a chart answers in text only. |
| `viewSource` | The drawing module, when it is not fetched from the package's `dist/rect-view.wasm`. |

## Handle members

For [cross-highlighting](interaction.md#cross-highlighting-by-source-record), pass the chart handle to `linkCharts`. Each mount exposes its plot, table and any custom paths through `highlightSurface()`. The group uses these to follow a record across aggregations without changing the chart's local selection. When a scatterplot has numeric record IDs, its observed marks include the original number in `sourceId` alongside the string `id`. Use `mark.sourceId ?? mark.id` to preserve that distinction in your own listeners.

`state()` returns a frozen record: `generation`, `sourceRevision`, `presentationRevision`, and `hovered`, `focused` and `selected`, each `{ id, cells }` or null. `hoverRun` is `"first"` while the hovered mark is the one that began a run of hovers, and `"continuing"` on each mark the reader moves to next and on a hover that resumes within 300 milliseconds of the last one ending, so a listener can animate the first appearance and follow the rest at once. It is null while nothing is hovered. The tooltip carries the same word as its `data-semiotic-hover-run` attribute. [Tooltip](tooltip.md#a-run-of-hovers) `subscribe(listener)` hears each later change and returns the function that stops it. A listener that throws does not stop the chart: its error is reported the way an event listener's is.

On mounted line and bar charts, the three mark records describe the displayed `sourceRevision`. Their cells refresh even when the ID stays the same. While paused, the displayed reading can lag behind the latest committed [semantic scene](semantic-scene.md). Check `evidence.presentation` on the scene or [answer](chart-communication.md) before associating it with the picture. On resume the host publishes the current cells and revision together. A changed keyboard selection is announced once on resume. Subsequent data pushes retire obsolete status text silently so a busy stream does not speak every update.

A click, Enter or Space selects the mark under the cursor, and the same gesture on the selected mark clears it. `select(id)` selects by source ID and returns whether that mark is drawn. An ID the chart does not draw leaves the selection as it was. `select(null)` clears. The selected mark keeps a ring and the other marks step back by the theme's selection opacity. A linked-selection bus drives `select` from its subscription, and a listener publishes to it when `selected` changes. [Linked selection](interaction.md#linked-selection)

`reset(data)` replaces the data whole. The view, its data table and the reader's place in the page are kept, and `generation` moves on by one so that a listener paging through marks can tell it is reading another chart. A mount backed by the network owner, and the waterfall and treemap, resolve `reset` once the new layout is drawn. The others return the new snapshot at once.

`setTheme(theme, styleRules)` replaces the look. It resolves with the theme's diagnostics once the chart is redrawn. A refused look rejects and leaves the one in force. Called with no arguments it returns the chart to its built-in look.

`sizes` reports the plot's box, the radius and stroke of everything drawn, the sizes the plot had no room for and the parts the request left out. [The handle's sizes](chart-sizes.md#the-handles-sizes)

`setAnswerAnnotations(notes, expectedRevision)` paints up to two callouts beside the readings they name, and `annotationScene()` reports where each was placed. A chart mounted without an `annotations` layer resolves false, as does a call whose revision the chart has moved on from. `readingAnnotations()` from `@semiotic-experiment/static-host/reading-annotations` builds the layer. [Painted answers](annotations.md)

## What each chart draws

| Charts | Bottom | Left | Legend |
| --- | --- | --- | --- |
| bump | row labels | rank 1 to n | series |
| area, stacked area, difference | numeric x when rows carry `x`, otherwise row labels | value | series |
| multi-axis line | as above | first series, with the second on the right | series |
| grouped bar, stacked bar | row labels | value | series |
| likert, swimlane | value | row labels | series |
| dot, swarm, box, violin | group labels | value | none |
| bubble, quadrant, candlestick | x | y | none |
| histogram | bin edges | count or value | categories, when the request names a category field |
| heatmap | x bins | y bins | none |
| waterfall | step labels | running total | none |
| pie, donut, funnel | none | none | parts |
| radar | spoke names beside the spokes | none | rows |
| scatterplot matrix | dimension names along the bottom and left edges | | none |
| choropleth | none | none | value ramp |
| gauge, proportional symbol, flow map, tile map, distance cartogram, word cloud, the four atlas charts, tree, chord, sankey, circle pack, orbit, treemap | none | none | none |

A numeric axis is worded at its minimum, a settled midpoint and its maximum, unless its request asks for ticks. Labels along a band axis are centered on the marks of their band and are thinned when they would collide. A static legend takes up to three rows above the plot. When its entries do not fit, it lists the ones that do and ends with how many it left out. Every series keeps its color. On a histogram, heatmap or waterfall the legend takes one row. [Limits](limits.md#chart-furniture)

The Canvas is exactly the plot rectangle. Axes, titles and the static legend are an SVG drawn under it, hidden from assistive technology because the data table carries the same words. `semanticScene().evidence.plot` gives the plot's place inside the whole drawing, so a shape in a reading can be placed on the page. The tooltip stays inside the frame of the plot and its furniture.

## Follow a series

### Fitting the available width

Set `fitWidth: true` on area, stacked area, difference, bump, multi-axis line, grouped bar, stacked bar, Likert, swimlane, box, violin and dot plots. The mount measures the axes and legend, then solves the geometry again within the available width. The stated plot width caps expansion. A resize preserves the source revision, selection and locked series. Swarms keep a fixed packing width because narrower bands can make the points impossible to place. [Line, connected scatter and bar](static-chart.md#fitting-the-container) use the same option.

Use the host's `format.y` for numeric readings on paths and `format.value` for ordinal measures. For example, `{ format: { value: n => money.format(n) } }` formats sample values, whisker endpoints and quartiles. For a violin it formats the range and leaves the sample count alone. Bubble and quadrant tables use `x` and `y` for coordinates, candles use `y` for prices and radar uses `value` for each spoke. A callback affects the displayed words. If a framework supplies a new formatter while keeping the same chart, subsequent tooltip and cursor readings use that formatter. The table and axes use it the next time the frame is presented. Raw semantic cells stay available for calculations.

### Fitting grouped and stacked bars

Set `fitWidth: true` on a grouped or stacked bar request to shrink the inner plot as the host narrows. The requested plot width is the upper bound. The host measures the actual tick and legend margins, then asks for new bar geometry. The plot recovers its width when space returns. At very narrow widths the entire drawing can still scale down. An interactive legend wraps outside the drawing. Long unbroken series names wrap inside buttons and keep their full accessible names.

Pass `{ format: { value: n => currency.format(n) } }` as a mount option with an `Intl.NumberFormat` instance for the currency. This words numeric value ticks, table cells and default tooltips. Use the raw values in `semanticScene()` for calculations. Host callbacks do not travel in a native export. Include the unit in the export label. For normalized stacks the formatter applies to the share axis only. The table and tooltip keep the underlying quantity, so a share of 38% can still read 19 visits out of 50.

**Choose the comparison first.** Grouped bars make the counts easy to compare. A normalized stack shows how much of each clinic’s work happens at night. Both can use the same clinic and shift IDs. Choose a shift in the legend to dim its peers. The baseline, totals, shares, selected mark and readings available to a screen reader or an AI question stay the same. Activate the button again or press Escape with focus in the legend to clear the emphasis.

| Chart | What one button follows |
| --- | --- |
| Bump, area, stacked area, multi-axis line | One named series across positions, including changes in rank |
| Difference | Spans where the named series leads. A crossing changes the leader. |
| Grouped bar, stacked bar, Likert, swimlane | One series across all groups. A share still uses the whole group as its denominator. |
| Pie, donut, funnel | One named part or stage in the original order |
| Radar | One row across all spokes |

Use `legendInteraction: "highlight"` on these charts. Hover or focus an entry to preview its marks. Click, tap, Enter or Space toggles a lock on that entry. Lock several entries without holding a modifier. Moving away removes only the preview. Tab enters the toolbar once, arrows move between entries and Escape clears that legend. A pressed button has a solid border and exposes `aria-pressed="true"`.

When the chart participates in [linked legends](interaction.md#linked-legends), its buttons send and receive highlights by source record. In the [clinic example](../../../docs/src/v4/ShiftExample.jsx), lock Night in the counts chart. The matching shifts light up in the share chart. Switch weeks and add Evening from the second legend. Both locks apply to both charts. Each legend owns the locks made there.

`legend: false` and inline mode leave out the built-in controls. The histogram key and choropleth ramp stay static. A separate categorical key can group their readings by an explicit field.

With either kind of legend, a name present in consecutive frames keeps its palette slot through inserts, reordering and a reduction to one series. A new name takes the first free slot after all survivors have been reserved. Removing a name releases the slot and clears its highlight. A name that returns later may get another slot. Colors cycle when slots outnumber the palette. A theme change recolors the slots and a style rule may override individual marks. Independently created charts can start in different orders.

## Ticks a request asks for

```js
import { mountBubble } from "@semiotic-experiment/chart-feeds"

await mountBubble(element, {
  title: "Capacity used and average wait",
  labels: { xLabel: "Capacity used", yLabel: "Wait (minutes)" },
  data: { rows: [
    { id: "North", x: 0, y: 5, size: 12 },
    { id: "Central", x: 50, y: 15, size: 20 },
    { id: "South", x: 100, y: 30, size: 8 }
  ] },
  axes: { x: { ticks: [0, 25, 50, 75, 100] }, y: { ticks: 6 } }
}, { format: { x: value => value + "%", y: value => value + " min" } })
```

`ticks` on a dimension is a list of values or a count. Without it nothing about an axis changes.

| `ticks` | What is drawn |
| --- | --- |
| A list of 1–256 finite numbers | Rust sorts and deduplicates the in-domain values and keeps the largest number of labels that fit. Among equally large sets it prefers the one with more domain endpoints. Three interior labels can therefore win over two long endpoint labels. |
| A whole number from 1 to 256 | The count is a hint. Rust generates a grid at multiples of 1, 2 or 5 times a power of ten and considers coarser steps. It draws the densest complete grid that fits the formatted labels. |

Each label is measured in the theme's tick font as it will be drawn, with the words `format` gives it. Labels along an axis keep 8 pixels between them and labels down an axis keep 6. A label that stands at either end of a horizontal axis reads into the plot and takes no room beside it. One that stands near an end may reach past it, and the margin grows to hold it. The [axis-label solver](axis-labels.md#what-the-optimum-covers) chooses among the candidates, as it does for the three ticks of an axis that asks for none. A native build and a WASM build choose the same values to the bit: a step below one is held as its reciprocal, so a tick reads `0.6` and never `0.6000000000000001`.

The mount throws a `RangeError` above either limit and a `TypeError` for an empty or sparse list, a nonfinite value or an invalid count. At the Rust boundary the corresponding errors are `frameLimit` and `invalidAxis`. An in-domain filter that removes every value leaves the axis with no tick labels. A count on a degenerate domain or outside the supported step range falls back to the default endpoint and midpoint candidates.

Band axes always use their category labels. Histogram, heatmap and waterfall use their built-in ticks and reject a tick request. The scatter, line, bar and connected scatterplot hosts accept axis visibility settings only. For landmark labels, rotation or a formatter that depends on which ticks survive, use the [measured axis adapter](axis-labels.md#integrating-a-measured-axis).

## Theme and intent

Under a theme, named series start in legend order and keep their categorical slots during updates, a value ramp takes its sequential scheme, and the ink a chart draws for itself (text, grid, neutral tracks, the cursor and the selection ring) takes the theme's roles. A waterfall and a candlestick draw rises and falls in the theme's success and danger colors. Style rules are applied after the theme, record by record.

Each chart reports every aim of a stated intent as `fixed`, when its layers already serve the aim, or `absent`. One aim moves a setting: a stated `parts` aim draws a stacked area, a stacked bar or a likert chart as shares of each row's whole when the data does not set `normalize` itself. The receipt says `set`, or `overridden` when the data does. Tree, chord, sankey, circle pack, orbit and treemap hand the intent to the network owner, which answers it in `snapshot().intent`. [Intent receipts](intent.md)

## Reading a chart without sight of it

Each mount keeps one polite status line. It speaks the reading under the keyboard cursor and says when a mark is selected or the selection is cleared. Open **Chart data** after the plot to read the same observations as a table.

The visible table can carry more context than the two cells in a chart-feeds reading. For example, a radar row lists every spoke, a candlestick lists all four prices, and a matrix point names both fields. The [semantic scene](semantic-scene.md) and callbacks keep their existing pairs of values.

The first column has one Tab stop per page. Move between readings with Up and Down, jump with Home and End, and press Enter or Space to choose or clear a mark. Selecting from the plot or calling `select` updates the same button. A dotted outline follows the plot cursor. Reading a mark leaves the table’s page and keyboard focus alone. If a row stays on the page, its button follows its ID when the order changes. Paging moves focus to the first reading on the new page.

A reading can exist without visible ink. The table keeps missing values and [locations outside the current map](geo-frame.md) readable with unavailable buttons. When a line or bar value goes missing its selection clears. When a map pans away from a selected location, the selection can return on panning back. The [five record views](record-views.md) can also show a partial match when the selected records split across marks.

A bitmap follows neither the pixel ratio nor forced colors by itself, so each mount watches both. It redraws its bitmap when the ratio changes, as when a window moves between screens or the page is zoomed. While the system forces its colors, the cursor and the selection ring are drawn in the system's highlight color and the chart's own text and outlines in its text color. Data marks keep the colors that tell them apart.

## The other mounts

`mountLine`, `mountChart` and `mountConnectedScatterplot` from the static host, and `mountScatterplot` from the scatter host, take the `tooltip` and `onChange` options and have `state()`, `subscribe(listener)`, `select(id)` and `sizes`. Their requests take `axes`, `legend`, `drawTitle`, `mode` and `inline`: `axes` turns each axis on or off and takes no `ticks`, and `drawTitle: false` keeps the title as the chart's name without drawing it above the plot. [Line, bar, connected scatterplot and scatterplot](chart-sizes.md#line-bar-connected-scatterplot-and-scatterplot) `mountConnectedScatterplot` also takes `theme`, `styleRules` and `intent`, and answers the intent as the line it is drawn as.

On the scatterplot the keyboard cursor is the engine's selection, so `selected` follows the arrow keys. `select(id)` sends the request to the engine and returns whether it was sent: false for an unknown point and while the chart is paused. Its `generation` stays zero, because its data is replaced through commands that the revision already counts.

A histogram, heatmap or waterfall does not take `format`. Its ticks are worded where its bins are. A heatmap has no value-ramp legend.

## Framework components

The React, Vue and Angular adapters export one component for each of the 50 chart-feeds mounts, including [Network and Plot](custom-charts.md) from their `./charts` entry, including the familiar Semiotic 3 names `BumpChart`, `GroupedBarChart`, `SankeyDiagram`, `Treemap` and the rest. `frameworkCharts` from `@semiotic-experiment/chart-feeds/framework` lists each kind with its mount and component.

A component takes `request`, `data`, `tooltip`, `format` and `annotations` as inputs, beside the sources it took before. It reports the chart's state through `onChartState` in React, the `chart-state` event in Vue and the `chartState` output in Angular. A `tooltip`, `format` or state function written inline is a new function on every render. The chart is not mounted again for it: the mounted chart calls whichever function the latest render gave. Changing between a function, `false` and nothing does mount the chart again, as does another `annotations` layer. New `data` goes to the mounted chart's `reset`.

```jsx
import { GroupedBarChart } from "@semiotic-experiment/scatter-react/charts"

<GroupedBarChart request={{ title: "Visits by clinic and shift", theme: "semiotic-dark" }} data={visits}
  tooltip={reading => reading.cells.join(": ")} onChartState={state => setSelected(state.selected?.id)} />
```

The line, connected scatterplot, scatterplot and static components take `tooltip` and the same state event.

Import `ConnectedScatterplot` alongside `Line` from the `./line` entry of each adapter. Angular uses `<semiotic-connected-scatterplot>`. Each component keeps [the order in which points arrive](chart-updates.md), including paths that double back. The [framework fixtures](../examples/frameworks/feeds) exercise updates, pointer readings and switching renderers.

## Outside this contract

Motion on the 37 Canvas mounts that share one view, a legend a reader can filter with, zoom, brushing and export are not part of it. Nor are ticks asked of the line, bar, connected scatterplot and scatterplot mounts, which keep the two ends and the middle, ticks on a logarithmic or time scale, or labels reworded for the ticks that survive. The [measured axis profile](axis-labels.md) chooses among those for an axis its host draws.

## Checks

`scripts/check-chart-sizes.mjs` checks the sizes and the sparkline mode of all 49 fixed-plot mounts. `scripts/check-chart-furniture.mjs` asks every chart-feeds mount for its ticks and legend, the ticks a request names and a count of round ones, a theme and a refused one, a refused intent, the tooltip and format options, selection from the keyboard, table and `select`, categorical highlighting, palette retention, a painted answer, a replacement, a new pixel ratio and forced colors, and audits each against WCAG 2.2 AA. `cargo test -p semiotic4-static --test frame --test rect` covers ticks, requested ticks, margins, legends, rules and receipts in Rust. `scripts/check-adapter-rerender.mjs` re-renders the React components with new functions, and `tooling/adapter-charts.test.mts` keeps the registry, the mounts and the three adapters' components in step.
