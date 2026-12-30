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
  axes: { y: { label: "Visits", brush: true } },
  legend: { interaction: "highlight" },
  theme: "semiotic-dark",
  styleRules: [{ when: { field: "value", gt: 40 }, style: { stroke: "#ffffff", strokeWidth: 2 } }],
  intent: { priorities: ["groups", "parts"] }
}, {
  tooltip: reading => reading.cells.join(": "),
  format: { value: count => count + " visits" },
  onChange: state => console.log(state.selected?.id ?? "nothing selected", state.brushed?.y)
})

chart.select(chart.semanticScene(0, 1).table.rows[0].id)
chart.brush({ y: [20, 40] })
await chart.update({ theme: "high-contrast" })
chart.reset({ series: ["Day", "Night"], rows: [{ id: "East", values: [12, 30] }] })
chart.dispose()
```

The 45 furnished mounts of `@semiotic-experiment/chart-feeds` share these members. A [scatterplot matrix](chart-updates.md#scatterplot-matrix) is a composition of linked mounts: it takes the members its panels share and gives them to each one. Five [record views](record-views.md) use responsive, immediate SVG and share themes, per-reading rules, system colors, intent receipts and revision-bound answers. Their axes come from the record schema. The line, bar and connected scatterplot mounts of the static host and the scatterplot mount of the scatter host already drew their own axes and legends and took a theme. They share the state, selection, tooltip and size members described under [the other mounts](#the-other-mounts). [Shared types](../packages/layout-feed/chart-frame.d.mts)

## Request members

| Member | Meaning |
| --- | --- |
| `title` | The chart's name, drawn above the plot. `{ text, draw: false }` names the chart without drawing the title. |
| `axes` | `false` draws no axis. `{ x: false }` or `{ y: false }` leaves one out. Each of `x`, `y` and `y2`, the right-hand axis of a chart that has two, is `false`, `true` or [one object](#one-object-for-each-axis) holding everything said about that axis: its `label`, its `ticks`, its `extent` and its `brush`. A chart with no axes of its own ignores it. |
| `legend` | `false` draws no legend. `{ interaction: "highlight" }` gives [16 categorical charts](#follow-a-series) a button per entry. `{ interaction: "filter" }` gives 14 of them buttons that [take a series out of the drawing](#take-a-series-out). `draw: false` beside an `interaction` keeps the interaction and draws no legend. `true` on a heatmap lists its color scale above the plot: both ends, zero and the values halfway between, each in the color a cell of that value has. On a narrow plot, the scale wraps to keep all five swatches visible. A heatmap has no legend otherwise. |
| `theme` | A theme object or the name of a preset. A refused theme rejects the mount with a `ThemeError` carrying `code`, `path` and `detail`. Without a theme a chart keeps its built-in look. [Themes](theming.md) |
| `styleRules` | Rules that test one record for each reading in the data table: its `id` and `index`, and `value`, `category`, `x` and `y` where the chart has them. [Style rules](theming.md#style-rules) |
| `intent` | What the chart is for and which readings matter most. The handle's `intent` holds the receipt. A malformed intent rejects the mount. [Intent](intent.md) |
| `mode` | `"sparkline"` draws the chart in a 120×24 plot with no axes or legend, inline. Each member it sets gives way to the request's own. Another mode is refused. [Sizes and the sparkline mode](chart-sizes.md#the-sparkline-mode) |
| `inline` | `true` sets the chart inside a line of text: one image named by its title and summary, with no tab stop, summary line or data table, and read-only unless `tooltip` is a function. [Inline](chart-sizes.md#inline) |

### One object for each axis

| Axis member | Meaning |
| --- | --- |
| `label` | The axis title. Hiding an axis hides its title too. |
| `ticks` | [The ticks the axis asks for](#ticks-a-request-asks-for): the values it names, or a count of round ones. |
| `extent` | The two ends of a numeric axis, where the chart lets its request choose them. A band axis takes every category in the order to draw them. |
| `brush` | `true` lets the reader [brush along the axis](interaction.md#brushing-a-chart). `{ step, largeStep, snap, minSpan, extent }` sets the arrow-key steps, whether an edge settles on a step, the least span and the range brushed at first. A brush on both `x` and `y` is one rectangle. The brush is named by the axis's label and words its values with the mount's `format`. A chart whose axis is not a straight numeric one refuses it. |

Functions stay out of the request, which is plain data that any host can read: what the reader brushed arrives through `onChange` and `state()` with everything else the reader did.

An unknown request member still throws. A request with `axes: false`, `legend: false` and no theme, style rules or intent draws the marks alone. It loads only the chart's own module while the plot's short side is at least 96 pixels, below which the drawing module fits its sizes. [Loading](chart-sizes.md#loading)

## Mount options

| Option | Meaning |
| --- | --- |
| `tooltip` | `false` shows no tooltip. The keyboard cursor still moves and the reading is still spoken. A function receives `{ id, cells, columns, text }` and what it returns is shown as text. |
| `format` | Choose the callback by the number being labeled. Bubble and quadrant coordinates use `x` and `y`. A grouped bar uses `value` on its vertical axis, and a Likert chart uses `value` on its horizontal axis. A color ramp also uses `value`. Rust fits the formatted labels. Heatmap categories and waterfall step names can also be formatted. Ranks keep their own text. |
| `onChange` | Called with `state()` after the hovered, focused or selected mark, what is brushed, what the legend hides, or the data, changed. |
| `annotations` | The layer answers are painted with. Without one a chart answers in text only. |
| `viewSource` | The drawing module, when it is not fetched from the package's `dist/rect-view.wasm`. |

## Handle members

For [cross-highlighting](interaction.md#cross-highlighting-by-source-record), pass the chart handle to `linkCharts`. Each mount exposes its plot, table and any custom paths through `highlightSurface()`. The group uses these to follow a record across aggregations without changing the chart's local selection. When a scatterplot has numeric record IDs, its observed marks include the original number in `sourceId` alongside the string `id`. Use `mark.sourceId ?? mark.id` to preserve that distinction in your own listeners.

`state()` returns a frozen record: `generation`, `sourceRevision`, `presentationRevision`, and `hovered`, `focused` and `selected`, each `{ id, cells }` or null. `brushed` holds a pair of numbers for each brushed axis, under the axis's key in the request, and is null when nothing is brushed. `brushing` is true while a reader is still dragging a brush. `hidden` lists the series a [filtering legend](#take-a-series-out) holds out of the drawing. `hoverRun` is `"first"` while the hovered mark is the one that began a run of hovers, and `"continuing"` on each mark the reader moves to next and on a hover that resumes within 300 milliseconds of the last one ending, so a listener can animate the first appearance and follow the rest at once. It is null while nothing is hovered. The tooltip carries the same word as its `data-semiotic-hover-run` attribute. [Tooltip](tooltip.md#a-run-of-hovers) `subscribe(listener)` receives frozen snapshots in revision order and returns the function that stops it. A changed cell counts as a new reading even when the ID stays the same. If a listener changes the chart, other subscribers receive the original snapshot before the resulting change. Read the callback argument for that revision. A separate `state()` call returns the newest state. A listener that throws does not stop the chart: its error is reported the way an event listener's is.

On mounted line and bar charts, the three mark records describe the displayed `sourceRevision`. Their cells refresh even when the ID stays the same. While paused, the displayed reading can lag behind the latest committed [semantic scene](semantic-scene.md). Check `evidence.presentation` on the scene or [answer](chart-communication.md) before associating it with the picture. On resume the host publishes the current cells and revision together. A changed keyboard selection is announced once on resume. Subsequent data pushes retire obsolete status text silently so a busy stream does not speak every update.

A click, Enter or Space selects the mark under the cursor, and the same gesture on the selected mark clears it. `select(id)` selects by source ID and returns whether that mark is drawn. An ID the chart does not draw leaves the selection as it was. `select(null)` clears. The selected mark keeps a ring and the other marks step back by the theme's selection opacity. A linked-selection bus drives `select` from its subscription, and a listener publishes to it when `selected` changes. [Linked selection](interaction.md#linked-selection)

`reset(data)` replaces the data whole. The view, its data table and the reader's place in the page are kept, and `generation` moves on by one so that a listener paging through marks can tell it is reading another chart. A mount backed by the network owner, and the waterfall and treemap, resolve `reset` once the new layout is drawn. The others return the new snapshot at once.

`update(change)` changes the chart in place. Every mount takes `theme` and `styleRules`. A heatmap also takes `showValues` and a waterfall `connectors`. A member left out stays as it is, and `theme` or `styleRules` given as `undefined` returns to the built-in look. It resolves with the theme's diagnostics once the chart is redrawn. A refused look rejects and leaves the one in force. Changes capture their inputs when called and take omitted theme and style fields from the last successful update. Heatmap and waterfall validate their switches before applying a look. Any other member is refused with a `TypeError`, as in "This chart cannot change axes in place": mount the chart again to change what the request says of its axes, legend or title.

`sizes` reports the plot's box, the radius and stroke of everything drawn, the sizes the plot had no room for and the parts the request left out. [The handle's sizes](chart-sizes.md#the-handles-sizes)

`brush(extent)` sets what the chart's brushes hold, keyed as `state().brushed` reports it, and `brush(null)` clears them. An axis left out of the extent is cleared. It throws for a key the chart has no brush on. [Brushing a chart](interaction.md#brushing-a-chart)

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
| bubble, quadrant | x | y | categories, when rows name one |
| candlestick | x | y | none |
| histogram | bin edges | count or value | categories, when the request names a category field |
| heatmap | x bins | y bins | five color stops with `legend: true` |
| waterfall | step labels | running total | none |
| pie, donut, funnel | none | none | parts |
| radar | spoke names beside the spokes | none | rows |
| scatterplot matrix | each field's ticks under the bottom row of panels | each field's ticks beside the left column | one for every panel: categories, when rows name one |
| choropleth | none | none | value ramp |
| gauge, proportional symbol, flow map, tile map, distance cartogram, word cloud, the four atlas charts, tree, chord, sankey, circle pack, orbit, treemap | none | none | none |

A numeric axis is worded at its minimum, a settled midpoint and its maximum, unless its request asks for ticks. Labels along a band axis are centered on the marks of their band and are thinned when they would collide. A static series legend takes up to three rows above the plot. When its entries do not fit, it lists the ones that do and ends with how many it left out. Every series keeps its color. A histogram reserves one row for categories. A heatmap wraps its five color stops as needed. [Limits](limits.md#chart-furniture)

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
| Bubble, quadrant, scatterplot matrix | One [category](chart-updates.md#color-points-by-category) of points. Without categories the toolbar is hidden. A matrix has one legend, and it follows a category in every panel. |

Use `legend: { interaction: "highlight" }` on these charts. It is what a scatterplot matrix's legend does unless the request says otherwise. Hover or focus an entry to preview its marks. Click, tap, Enter or Space toggles a lock on that entry. Lock several entries without holding a modifier. Moving away removes only the preview. Tab enters the toolbar once, arrows move between entries and Escape clears that legend. A pressed button has a solid border and exposes `aria-pressed="true"`.

When the chart participates in [linked legends](interaction.md#linked-legends), its buttons send and receive highlights by source record. In the [clinic example](../../../docs/src/v4/ShiftExample.jsx), lock Night in the counts chart. The matching shifts light up in the share chart. Switch weeks and add Evening from the second legend. Both locks apply to both charts. Each legend owns the locks made there.

### Take a series out

Use `legend: { interaction: "filter" }` to let a reader remove a series from the drawing. The chart is solved again from the series that are left, so the axis fits what is shown, a stack is the total of what is shown, shares are shares of it, and a bump chart ranks the series that remain. Highlighting keeps the scale and the totals. Filtering changes them, and the line under the chart says how many series are out.

```js
const chart = await mountGroupedBar(element, {
  title: "Visits by clinic and shift", legend: { interaction: "filter" },
  data: { series: ["Day", "Evening", "Night"], rows: [{ id: "North", values: [12, 30, 4] }, { id: "South", values: [9, 11, 6] }] }
})
chart.hide(["Evening"])   // ["Evening"]
chart.state().hidden      // ["Evening"]
```

Click, tap, Enter or Space on an entry hides its series, and the same on a hidden entry brings it back. A hidden entry keeps its place in the legend with a hollow swatch and its name struck through, and its button exposes `aria-pressed="false"`. Escape with focus in the legend shows every series. A drawing is never left empty: turning the last series that is shown brings them all back. Each change is said to a screen reader, as in "Evening hidden. 2 of 3 series shown". Tab enters the toolbar once and arrows move between entries.

| Chart | What one button takes out |
| --- | --- |
| Bump, area, stacked area, multi-axis line | One named series. Ranks, stacks and the two axes are worked out again from the rest |
| Grouped bar, stacked bar, Likert, swimlane | One series in every group |
| Pie, donut, funnel | One part or stage. The others share the whole |
| Bubble, quadrant, scatterplot matrix | One [category](chart-updates.md#color-points-by-category) of points. A matrix takes it out of every panel |

`chart.state().hidden` lists the names out of the drawing. `chart.hide(names)` hides exactly those names and returns the list now in force, and `chart.hide(null)` shows every series. A name the data does not have is passed over, so a saved list can be applied to newer data. Hiding every series is refused. A change, from the legend or from `hide`, moves `sourceRevision` on, clears a selected mark that left, and is heard by `subscribe` and `onChange`. `hide` is on the handle of a chart whose legend filters, and on no other. With `legend: { interaction: "filter", draw: false }` there are no buttons and `hide` still works, for a page that draws its own key.

A name keeps its color while it is hidden and comes back in it. What a reader hid stays hidden through `push` and `reset`. A name the new data does not have is forgotten, and a new name arrives shown. `snapshot().data` and a point chart's `snapshot().rows` are the data as given. The marks, the data table, `semanticScene()` and the marks a [linked chart](interaction.md#cross-highlighting-by-source-record) is told about hold what is shown, and the scene's `evidence.scope` says how many series are out.

A difference chart needs both of its series, and a radar, a `Plot`, a `Network` and a process chart take `"highlight"` only. Bars that carry [traces](continuity.md) state each bar's share of its whole group, so a filtered legend refuses them. In Semiotic 3, `legendInteraction: "isolate"` dimmed the other categories and kept the scale, which is what locking entries with `"highlight"` does here. [Checks](../scripts/check-legend-filter.mjs)

`legend: false` and inline mode leave out the built-in controls. The histogram key and choropleth ramp stay static. A separate categorical key can group their readings by an explicit field.

With either kind of legend, a name present in consecutive frames keeps its palette slot through inserts, reordering and a reduction to one series. A new name takes the first free slot after all survivors have been reserved. Removing a name releases the slot and clears its highlight. A name that returns later may get another slot. Colors cycle when slots outnumber the palette. A theme change recolors the slots and a style rule may override individual marks. Independently created charts can start in different orders.

## Ticks a request asks for

```js
import { mountBubble } from "@semiotic-experiment/chart-feeds"

await mountBubble(element, {
  title: "Capacity used and average wait",
  data: { rows: [
    { id: "North", x: 0, y: 5, size: 12 },
    { id: "Central", x: 50, y: 15, size: 20 },
    { id: "South", x: 100, y: 30, size: 8 }
  ] },
  axes: {
    x: { label: "Capacity used", ticks: [0, 25, 50, 75, 100] },
    y: { label: "Wait (minutes)", ticks: 6 }
  }
}, { format: { x: value => value + "%", y: value => value + " min" } })
```

`ticks` on an axis is a list of values or a count. Without it nothing about an axis changes.

| `ticks` | What is drawn |
| --- | --- |
| A list of 1–256 finite numbers | Rust sorts and deduplicates the in-domain values and keeps the largest number of labels that fit. Among equally large sets it prefers the one with more domain endpoints. Three interior labels can therefore win over two long endpoint labels. |
| A whole number from 1 to 256 | The count is a hint. Rust generates a grid at multiples of 1, 2 or 5 times a power of ten and considers coarser steps. It draws the densest complete grid that fits the formatted labels. |

Each label is measured in the theme's tick font as it will be drawn, with the words `format` gives it. Labels along an axis keep 8 pixels between them and labels down an axis keep 6. A label that stands at either end of a horizontal axis reads into the plot and takes no room beside it. One that stands near an end may reach past it, and the margin grows to hold it. The [axis-label solver](axis-labels.md#what-the-optimum-covers) chooses among the candidates, as it does for the three ticks of an axis that asks for none. A native build and a WASM build choose the same values to the bit: a step below one is held as its reciprocal, so a tick reads `0.6` and never `0.6000000000000001`.

The mount throws a `RangeError` above either limit and a `TypeError` for an empty or sparse list, a nonfinite value or an invalid count. At the Rust boundary the corresponding errors are `frameLimit` and `invalidAxis`. An in-domain filter that removes every value leaves the axis with no tick labels. A count on a degenerate domain or outside the supported step range falls back to the default endpoint and midpoint candidates.

Band axes always use their category labels. Histogram, heatmap and waterfall use their built-in tick positions and reject a tick request. Use [units](chart-updates.md#dates-and-currency-on-bins-and-balances) to show dates and currency on their numeric scales. The scatter, line, bar and connected scatterplot hosts place their own ticks and refuse a tick request too. For landmark labels, rotation or a formatter that depends on which ticks survive, use the [measured axis adapter](axis-labels.md#integrating-a-measured-axis).

## Theme and intent

Under a theme, named series start in legend order and keep their categorical slots during updates, a value ramp takes its sequential scheme, and the ink a chart draws for itself (text, grid, neutral tracks, the cursor and the selection ring) takes the theme's roles. A waterfall and a candlestick draw rises and falls in the theme's success and danger colors. Style rules are applied after the theme, record by record.

Each chart reports every aim of a stated intent as `fixed`, when its layers already serve the aim, or `absent`. One aim moves a setting: a stated `parts` aim draws a stacked area, a stacked bar or a likert chart as shares of each row's whole when the data does not set `normalize` itself. The receipt says `set`, or `overridden` when the data does. Tree, chord, sankey, circle pack, orbit and treemap hand the intent to the network owner, which answers it in `snapshot().intent`. [Intent receipts](intent.md)

## Reading a chart without sight of it

Each mount keeps one polite status line. It speaks the reading under the keyboard cursor and says when a mark is selected or the selection is cleared. Open **Chart data** after the plot to read the same observations as a table.

The visible table can carry more context than the two cells in a chart-feeds reading. For example, a radar row lists every spoke, a candlestick lists all four prices, and a scatterplot matrix row lists every field. The [semantic scene](semantic-scene.md) and callbacks keep their existing pairs of values.

The first column has one Tab stop per page. Move between readings with Up and Down, jump with Home and End, and press Enter or Space to choose or clear a mark. Selecting from the plot or calling `select` updates the same button. A dotted outline follows the plot cursor. Reading a mark leaves the table’s page and keyboard focus alone. If a row stays on the page, its button follows its ID when the order changes. Paging moves focus to the first reading on the new page.

A reading can exist without visible ink. The table keeps missing values and [locations outside the current map](geo-frame.md) readable with unavailable buttons. When a line or bar value goes missing its selection clears. When a map pans away from a selected location, the selection can return on panning back. The [five record views](record-views.md) can also show a partial match when the selected records split across marks.

A bitmap follows neither the pixel ratio nor forced colors by itself, so each mount watches both. It redraws its bitmap when the ratio changes, as when a window moves between screens or the page is zoomed. While the system forces its colors, the cursor and the selection ring are drawn in the system's highlight color and the chart's own text and outlines in its text color. Data marks keep the colors that tell them apart.

## The other mounts

`mountLine`, `mountChart` and `mountConnectedScatterplot` from the static host, and `mountScatterplot` from the scatter host, take the `tooltip` and `onChange` options and have `state()`, `subscribe(listener)`, `select(id)` and `sizes`. Their requests take `title`, `axes`, `legend`, `seriesLabel`, `mode` and `inline`. Each axis is a boolean or one object: the static host takes `label`, `extent`, `draw` and `brush`, and the scatter host `label`, `draw` and `brush`. Neither takes `ticks` or a `y2` axis, and their `legend` is a boolean. `title: { text, draw: false }` keeps the title as the chart's name without drawing it above the plot. They have `brush(extent)` too. The static host's charts have `update(change)`, which takes any member of the request: a change of `theme` or `styleRules` alone restyles the chart in place, and any other member shows the request again with that member changed. [Updating a mounted chart](host-core.md#updating-a-mounted-chart) The scatterplot has no `update`. [Line, bar, connected scatterplot and scatterplot](chart-sizes.md#line-bar-connected-scatterplot-and-scatterplot) `mountConnectedScatterplot` also takes `theme`, `styleRules` and `intent`, and answers the intent as the line it is drawn as.

On the scatterplot the keyboard cursor is the engine's selection, so `selected` follows the arrow keys. `select(id)` sends the request to the engine and returns whether it was sent: false for an unknown point and while the chart is paused. Its `generation` stays zero, because its data is replaced through commands that the revision already counts.

A histogram, heatmap or waterfall takes [browser tick formatters](chart-updates.md#custom-browser-tick-labels) for `x` and `y`. They receive the raw number, category or step name. Use `units` to word portable ticks and the heatmap’s value legend.

## Framework components

[Build a framework adapter](adapters.md) covers the Svelte action, the Web Components registration helper and the lifecycle for adding another host. Both helpers accept a mount directly.

The React, Vue and Angular adapters export all 51 chart-feeds components from `./charts`. These include [Network and Plot](custom-charts.md) alongside familiar Semiotic 3 names such as `BumpChart`, `GroupedBarChart`, `SankeyDiagram` and `Treemap`. `frameworkCharts` from `@semiotic-experiment/chart-feeds/framework` lists each kind with its mount and component. Each component hands its own mount to `attachFeedChart(element, mount, inputs, changed, failed)`, so an application [carries only the charts it imports](api-boundaries.md#what-a-page-carries).

Network components that support [custom names](network-author.md#naming-nodes) take `nodeLabel`. The current callback names each new batch or replacement.

A component takes `request`, `data`, `tooltip`, `format` and `annotations` as inputs, beside the sources it took before. It reports the chart's state through `onChartState` in React, the `chart-state` event in Vue and the `chartState` output in Angular. A `tooltip`, `format` or state function written inline is a new function on every render. The chart is not mounted again for it: the mounted chart calls whichever function the latest render gave. Changing between a function, `false` and nothing does mount the chart again, as does another `annotations` layer. New `data` goes to the mounted chart's `reset`.

```jsx
import { GroupedBarChart } from "@semiotic-experiment/scatter-react/charts"

<GroupedBarChart request={{ title: "Visits by clinic and shift", theme: "semiotic-dark" }} data={visits}
  tooltip={reading => reading.cells.join(": ")} onChartState={state => setSelected(state.selected?.id)} />
```

The line, connected scatterplot, scatterplot and static components take `tooltip` and the same state event.

Import `ConnectedScatterplot` alongside `Line` from the `./line` entry of each adapter. Angular uses `<semiotic-connected-scatterplot>`. Each component keeps [the order in which points arrive](chart-updates.md), including paths that double back. The [framework fixtures](../examples/frameworks/feeds) exercise updates, pointer readings and switching renderers.

## Loading, empty and failed

A container is blank while its chart loads, and it stays blank when the mount is refused. `chartPlaceholder` from `@semiotic-experiment/chart-feeds` stands in the container until the chart does. It says which of three things is true: the chart is loading, there is nothing to show, or the chart could not be shown.

```js
import { chartPlaceholder, mountPlot } from "@semiotic-experiment/chart-feeds"

const placeholder = chartPlaceholder(container, { title: "Orders by day", size: { width: 600, height: 490 } })
const chart = await placeholder.until(async () => {
  const rows = await loadOrders()
  return rows.length ? mountPlot(container, { data: rows, title: "Orders by day" }) : null
})
```

`until(work)` says loading until the work settles. The placeholder makes way as soon as the chart's elements arrive. A result of `null` leaves "No data". A failure leaves "Could not be shown" with the error's message beneath, and is thrown on to the caller. Work that returns nothing is taken to have mounted its chart.

The same statements can be made directly with `loading(words)`, `empty(words)`, `failed(error)` and `hide()`, and `state` reads which one stands. A statement made while `until` is waiting outranks its result. `dispose()` removes the placeholder, and a statement made afterward is ignored, so an answer that arrives late does no harm.

| Option | Meaning |
|---|---|
| `title` | What the chart is called. Required. It is shown and read out with each statement |
| `size` | The room to hold, in CSS pixels. The default is 600 by 400. It narrows with its container and keeps its shape |
| `state` | What to say first: `"loading"` (the default), `"empty"` or `"hidden"` |
| `words` | Other words for `loading`, `empty` and `failed`, for another language or tone |

Give `size` the room the mounted chart takes, so the page does not move when the chart arrives. That is more than the plot: a plot of 600 by 400 with its title, axes and data disclosure stands about 490 pixels tall. A room under 120 pixels wide or 48 tall is drawn as an outline and its words are kept for assistive technology, which suits a sparkline. The loading bars are drawn from 120 pixels tall, and they hold still for a reader who asked for reduced motion.

Loading and empty are written to a `status` region and a failure to an `alert` region, so a failure interrupts a screen reader and a wait does not. Both regions stay in the page while the placeholder is out of sight, so a later statement is announced. The placeholder is drawn in the page's own text color and font, so it follows a dark page with no option. A reason is written as text and cut at [240 characters](limits.md). Pass `failed` a sentence of your own when an error's message is not written for readers.

A placeholder does not cover a chart that is already mounted. When new readings fail to arrive, either leave the chart and say so beside it, or dispose the chart first.

A framework component already writes a refused mount's message into its own element as an alert. Give the placeholder an element of its own beside the component, and use it for the wait: show it until `onChartChange` hands over the chart, and hide it on `onChartError`. In Vue those are the `chart-change` and `chart-error` events, and in Angular the `chartChange` and `chartError` outputs.

```jsx
const stand = useRef(null), placeholder = useRef(null)
useEffect(() => {
  placeholder.current = chartPlaceholder(stand.current, { title: "Orders by day", size: { width: 600, height: 490 } })
  return () => placeholder.current.dispose()
}, [])

<div ref={stand} />
<Plot request={request} data={orders} onChartChange={chart => chart ? placeholder.current.hide() : placeholder.current.loading()}
  onChartError={() => placeholder.current.hide()} />
```

| Semiotic 3 | Here |
|---|---|
| `loading` | `chartPlaceholder(container, { title })`, or `loading()` on one that exists |
| `loadingLabel` | `words.loading`, or `loading("Fetching orders")` |
| `emptyContent` as text | `words.empty`, or `empty("No orders in these days")` |
| The error boundary's message | `failed(error)`, or `until(work)` |
| `loadingContent`, `emptyContent` as elements | Your own elements in the container. Hide the placeholder, or leave it out |

[Checks](../scripts/check-placeholder.mjs)

## Outside this contract

Motion on the 36 Canvas mounts that share one view, zoom and export are not part of it. A brush is asked for on an axis here, and what a reader does with it is described under [Brushing a chart](interaction.md#brushing-a-chart). Nor is a filtering legend on a radar, a `Plot`, a `Network` or a process chart, or one shared between charts an application links itself. A linked legend highlights. The legend of a scatterplot matrix is the one that filters across linked panels. Nor are ticks asked of the line, bar, connected scatterplot and scatterplot mounts, which keep the two ends and the middle, ticks on a logarithmic or time scale, or labels reworded for the ticks that survive. The [measured axis profile](axis-labels.md) chooses among those for an axis its host draws.

## Checks

`scripts/check-chart-sizes.mjs` checks the sizes and the sparkline mode of all 49 fixed-plot mounts. `scripts/check-chart-furniture.mjs` asks all 45 furnished mounts for their ticks and legend, the ticks a request names and a count of round ones, a theme and a refused one, a refused intent, the tooltip and format options, selection from the keyboard, table and `select`, categorical highlighting, palette retention, a painted answer, a replacement, a new pixel ratio and forced colors, and audits each against WCAG 2.2 AA. `cargo test -p semiotic4-static --test frame --test rect` covers ticks, requested ticks, margins, legends, rules and receipts in Rust. `scripts/check-legend-filter.mjs` takes a series out of each of the 14 charts that filter and brings it back, and covers the axis, colors, keys, the handle, new data, a theme and refusals. `scripts/check-placeholder.mjs` stands a placeholder in a container through a mount, a refused mount and an empty result, and beside the attachment the framework components mount through. `scripts/check-adapter-rerender.mjs` re-renders the React components with new functions, and `tooling/adapter-charts.test.mts` keeps the registry, the mounts and the three adapters' components in step. `scripts/check-brush.mjs` covers the brushes a request's axes ask for, and `scripts/check-scatterplot-matrix.mjs` the matrix's linked panels, its one legend and table, its brushes and its updates.
