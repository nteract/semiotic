# Source identity, hit testing and brushes

When a mark represents several records, [pin its contributors](continuity.md) to follow them through regrouping, eviction and drill-down. A bin can keep its ID while all its contributors change.

The scatter owner resolves a pointer against one painted revision. The chart handle is local to its owner. Join that handle against the scene’s `sourceMap` or use the semantic mark’s source ID before coordinating selection across charts.

## Pointer selection

`semiotic_chart_core::interaction::SpatialIndex` accepts marks in painter order and returns the last covering mark. It builds a balanced bounding-volume hierarchy over points, rectangles and round-capped straight segments. Query coordinates and stroke sizes use inner-plot CSS pixels. The narrow pass checks the actual shape. Empty, nonfinite and zero-area shapes are excluded. The plot owner applies the clip before querying. Dense overlapping shapes can still require a linear pass.

A scatterplot's point is hit within the radius it is drawn at, which follows the plot, so a smaller plot has smaller hit areas. A stated `radius` is used as it is. An inline chart listens for no pointer or key events unless its `tooltip` option is a function. [Inline](chart-sizes.md#inline)

Canvas scatter builds its index lazily on the first hit for a committed revision and reuses it across subsequent pointer events. A change of revision invalidates it, including a change to the selected radius or viewport. `owner.hit(revision, x, y)` returns a numeric handle, `null` for a miss, or `undefined` if that revision is unavailable. When the worker owns the chart, the owner is newer than the painted scene, or marks are animating, Canvas tests the geometry currently displayed. SVG uses the browser’s painted-element hit test. The portable Rust index also supports callers with rectangular or straight-edge scenes.

On mounted line, bar and rectangle charts, moving focus or pressing a navigation key selects the keyboard reading. A layout change beneath a stationary pointer preserves that reading on both Canvas and the SVG reference. Moving or pressing the pointer over a mark returns to pointer inspection. Escape dismisses the reading. [Packed chart interaction checks](../scripts/check-canvas-defaults.mjs)

## Bin-snapping brushes

`loadInteraction()` from `@semiotic-experiment/static-host` loads the static WASM module shared with rendering. Pass the brush’s two coordinates in the same units as the bin edges. An inverted drag is normalized. The lower endpoint snaps down and the upper endpoint snaps up. Ends beyond the domain clamp to its nearest edge. A click exactly on a boundary returns that same edge twice. Edges must be finite, strictly increasing, and contain at least two entries. The native `BinBoundaries` type validates edges once and uses two binary searches per brush.

```ts
const interaction = await loadInteraction()
const [start, end] = interaction.snapBins([0, 1, 4, 10], 7, 2)
// [1, 10]
```

## Brushing a chart

A request asks for a brush on an axis: `axes: { x: { brush: true } }`. A reader drags across the plot to mark part of it out, and the application reads what was marked, in the units of the chart's axes, from `state().brushed`.

```js
import { mountBubble } from "@semiotic-experiment/chart-feeds"
import { createLinkedSelection } from "@semiotic-experiment/stream-primitives/linked"

const linked = createLinkedSelection("orders")
let sent = null
const chart = await mountBubble(host, {
  data: { rows },
  title: "Orders by price and weight",
  axes: { x: { label: "Price", brush: true }, y: { label: "Weight", brush: true } }
}, {
  onChange({ brushed, brushing }) {
    // brushed is { x: [2, 6], y: [3, 7] }, or null when nothing is brushed
    if (brushing || brushed === sent) return
    sent = brushed
    linked.update({ clauses: { brushed: brushed && {
      price: { min: brushed.x[0], max: brushed.x[1] },
      weight: { min: brushed.y[0], max: brushed.y[1] }
    } } })
  }
})
chart.brush({ x: [2, 6], y: [3, 7] })
chart.brush(null)
```

`brushed` holds one pair of numbers for each brushed axis, the smaller first, under the axis's key in the request. It is `null` when nothing is brushed. `brushing` is true while a reader is still dragging. `onChange` and `subscribe` hear a brush with everything else the reader does. A pair is the interval a [linked clause](#filter-several-views-together) takes, so the other views filter their own rows with it. A brush on one chart draws nothing on the chart's Canvas and does not dim or remove a mark. [Linked charts](#linked-brushes) wash out what their brushes leave out.

| Charts | Axes that take `brush` |
| --- | --- |
| `mountBubble`, `mountQuadrant`, `mountCandlestick`, `mountPlot` | `x` and `y`. A plot takes a brush on whichever of its axes is numeric. |
| `mountHeatmap` | Each axis that is binned by number. |
| `mountHistogram`, `mountProcess` | `x`. |
| `mountLikert`, `mountSwimlane` | The value axis, which is `x`. |
| `mountGroupedBar`, `mountStackedBar`, `mountDot`, `mountSwarm`, `mountBox`, `mountViolin` | The value axis: `y`, or `x` when the chart runs sideways. |
| `mountArea`, `mountStackedArea`, `mountDifference`, `mountMultiAxisLine`, `mountBump` | `x` when every row has a numeric `x`, and `y`. A bump chart's y is its places, with first at the top. A multi-axis line takes `y` for its left axis and `y2` for its right. |
| `mountWaterfall` | The running total, which is `y`, and `x` when its steps are times. |
| `mountParallelCoordinates` | `y`, which gives every measure a brush of its own. |
| `mountIntersections` | The counts, which are `x`. |
| `mountScatterplotMatrix` | None on an axis. The matrix takes `brush` as a member of its request and brushes every panel. [Linked brushes](#linked-brushes) |
| `mountLine`, `mountConnectedScatterplot` and a line from `mountChart`, in `@semiotic-experiment/static-host` | `x` and `y`. |
| Bars from `mountChart`, in `@semiotic-experiment/static-host` | The value axis: `y`, or `x` when the bars lie sideways. |
| `mountScatterplot`, in `@semiotic-experiment/scatter-host` | `x` and `y`. |

A brush on both `x` and `y` is one rectangle, and its two pairs are set and cleared together. A chart refuses a brush on an axis that is not a straight numeric one, such as an axis of names or the rays of a radial chart. A chart that answers no pointer refuses any brush.

**Several axes along one direction.** A multi-axis line has a left and a right axis. `axes.y.brush` and `axes.y2.brush` are two brushes, reported as `y` and `y2`. Parallel coordinates have an axis for each measure, and `axes: { y: { brush: true } }` gives each one a brush, reported under the measure's name:

```js
const view = await mountParallelCoordinates(host, { dimensions, data, axes: { y: { brush: true } } })
view.subscribe(({ brushed }) => {
  // { Hours: [2, 6], Pieces: [5, 20] }
  show(rows.filter(row => dimensions.every(({ name }, i) =>
    !brushed?.[name] || (row.values[i] >= brushed[name][0] && row.values[i] <= brushed[name][1]))))
})
view.brush({ Hours: [2, 6] })
```

Each measure has its own units, so parallel coordinates refuse `brush.extent` in the request. Set a first span with `brush()`. A keyboard reaches every measure's brush in turn.

**Lines, bars and scatterplots.** These charts come from their own packages and take the same member. A line over time is usually brushed along x alone:

```js
import { mountLine } from "@semiotic-experiment/static-host"

const line = mountLine(host, { data, title: "Visits a day", axes: { x: { label: "Day", brush: true } } }, {
  format: { x: day => new Date(day).toLocaleDateString() },
  onChange: ({ brushed, brushing }) => { if (!brushing) showDays(brushed?.x) }
})
await line.ready
line.brush({ x: [firstDay, lastDay] })
```

`mountLine`, `mountChart` and `mountConnectedScatterplot` return before the chart is drawn. The brush opens when the chart is, and `brush()` throws until `ready` resolves. They name their axes before they have a reading, so a line that is fed as it goes takes its brush while it is empty. The brush is hidden until a push gives it an axis to run along. These charts hear their pointer on their title and axes as well as on the plot. A press there draws nothing, and a double-click there clears nothing. The static hosts take `label`, `extent`, `draw` and `brush` on an axis. The scatter host takes `label`, `draw` and `brush`.

**Drawing it.** A drag across the plot draws the brush, a drag inside it moves it at its size, and a drag on an edge or a corner resizes it. A double-click clears it. The pointer shows which of these a press would do. An edge is 24 pixels wide to a pointer however small the chart is drawn, and most of that lies outside the brush. A press that travels less than three pixels is a click: the mark under it is selected as before, inside the brush or out. A pointer over the brush still reads the marks under it. A gesture the browser takes away leaves the brush where it began. On a touch screen a brush along x leaves vertical scrolling to the page, one along y leaves horizontal scrolling, and one along both takes every drag that starts on the plot.

**Keys.** Each end is a slider that Tab reaches after the plot. A key the brush acts on goes no further, so it moves no mark in the chart the brush lies on. Along one axis they are the start, both ends, and the end. Along two they are the start and end of x and then of y. An arrow key moves an end by `step`, a twentieth of the axis unless stated. Shift with an arrow, Page Up and Page Down move by `largeStep`, a fifth. Home and End go to the limits. On the middle slider of a brush along one axis, plus and minus narrow and widen it. Escape clears the brush, and an Escape that changes nothing is left to the page. With nothing brushed the sliders stand at the ends of the axes and are shown only while one has focus, so moving one inward starts a brush. Each slider reads its value in the words the mount's `format` gives that axis.

`brush: true` takes the defaults. An object sets any of these for its axis:

| Member of `brush` | Meaning |
| --- | --- |
| `extent` | What is brushed to begin with, as `[low, high]` in the units of the axis. |
| `minSpan` | The narrowest brush a reader can set. It is never under one pixel of the plot. |
| `step`, `largeStep` | How far the keys move an end. |
| `snap` | `true` keeps the ends on multiples of `step`. On an axis of bins `false` lets the ends stand between edges. |

An unknown member is refused. The brush is named for assistive technology by its axis: `Price brush` for an axis labelled Price, `Right axis brush` for an unlabelled `y2`, and `Brush` otherwise and for a rectangle. Its color is the ink the chart marks its selection with, which follows the theme. Functions stay out of the request, so the words for a brush's values come from the mount's `format` option.

**Bins.** On a histogram or a heatmap the ends keep to the edges of the bins, and a drawn brush takes every bin it touches. An arrow key moves an end by one bin. `snap: false` lets the ends stand between edges. An axis of names is not brushed.

**From the application.** `state().brushed` reads what is brushed. `chart.brush(extent)` sets it, keyed as `brushed` is, and `chart.brush(null)` clears it. An axis left out of the extent is cleared, and the two axes of a rectangle are given together. A stated span is brought inside the axis and made at least the narrowest brush wide. One that covers every axis whole is no brush, and one that misses an axis altogether is refused. `brush()` throws for a key the chart has no brush on, which is every key on a chart whose request asked for none. Disposing the chart disposes its brushes.

**New data.** What is brushed stays what it was, in the units of the axes, when the chart's data, size or theme changes, and the brush is drawn where those units now stand. Readings that have left it behind do not move it. While an axis has no span, as with a single reading, the brush is hidden and waits.

A framework component takes the same `axes` in its request. What is brushed arrives with the rest of the chart's state, through `onChartState` in React, the `chart-state` event in Vue and the `chartState` output in Angular. To set a brush, take the mounted chart from `onChartChange` in React, the `chart-change` event in Vue or the `chartChange` output in Angular and call its `brush()`.

| Semiotic 3 | Here |
| --- | --- |
| `brush` on `Scatterplot` and `BubbleChart` | `axes: { x: { brush: true }, y: { brush: true } }` on `mountScatterplot`, `mountBubble`, `mountQuadrant` or `mountPlot`. `brushed` keeps the shape `{ x, y }`. |
| `brush` on `LineChart` and `StackedAreaChart` | `axes: { x: { brush: true } }` on `mountLine`, or on `mountArea` and `mountStackedArea` when every row has a numeric `x`. `brushed` is `{ x: [min, max] }`. |
| `brush` on `BarChart`, `StackedBarChart`, `GroupedBarChart`, `SwarmPlot`, `ViolinPlot` and `SwimlaneChart`, whose extent was `{ r: [min, max] }` | `brush: true` on the value axis of bars from `mountChart`, or of `mountStackedBar`, `mountGroupedBar`, `mountSwarm`, `mountViolin` or `mountSwimlane`. `brushed` is `{ y: [min, max] }`, or `{ x: [min, max] }` for a chart that runs sideways. |
| `brush` on `Histogram` | `axes: { x: { brush: true } }`. `brushed` is `{ x: [min, max] }` on the edges of the bins. |
| `brushExtent` | `brush: { extent: [min, max] }` on the axis, then `chart.brush(extent)`. `null` clears. |
| `onBrush`, `onBrushEnd` | `onChange`, which hears `state()` after each change. `brushing` is true through a drag and false once it is let go. Compare the span with the ends of your own axis where `atDomainStart` and `atDomainEnd` were read. |
| `linkedBrush`, `useBrushSelection` | [`linkCharts`](#linked-brushes), which washes out in every view what the brushes leave out. Or pass `brushed` to `linked.update({ clauses })` as above, and each view filters its rows with `state.matches`. |
| `brushMode` on `ScatterplotMatrix` | `brush` on the matrix's request: `"crossfilter"`, `"intersect"` or `"union"`. Every panel takes a brush, and the other panels wash out the rows it leaves out. |
| `MinimapChart`, `LinearBrush` | [`rangeView`](custom-charts.md#range), which prepares the overview and the detail. |

A radar chart and a gauge measure along rays and an arc, and a brush is a rectangle along straight axes, so neither takes one. A brush around a circle is not provided. Nor is a lasso. A brush on a chart that is not linked dims nothing: the application passes `brushed` on and restyles what it chooses. [Checks](../scripts/check-brush.mjs)

## Linked selection

Use one `createLinkedSelection(namespace)` from `@semiotic-experiment/stream-primitives/linked` for charts that refer to the same entities. The scope can be a dataset ID or a relationship explicitly defined by an author. Chart adapters publish `{scope, id}` using the authored ID. The bus accepts strings and safe integer IDs. Numeric 1 and string "1" select different records. Publishing another scope is ignored. A subscriber immediately receives the latest selection, receives its subsequent changes in order, and can unsubscribe on unmount. Reentrant selections run after the current delivery. Repeated selection of an identical ID is silent. Call `select(null)` to clear the pin.

```ts
const group = createLinkedSelection("airports")
const detach = group.subscribe(selection => {
  const id = selection?.id ?? null
  if (id === null || arrivals.snapshot().sourceMap.some(([, source]) => source === id)) {
    arrivals.dispatch({ op: "select", id, expectedRevision: arrivals.committedRevision })
  }
})
// A departures inspector opens the row whose authored airport ID is "ORD".
group.select({ scope: "airports", id: "ORD" })
detach()
```

Every chart-feeds mount, and the line, bar and scatterplot mounts, also answer `select(id)` and report the selected mark through `onChange` and `subscribe`, so one chart can follow another without reading its scene. `select` returns false for an ID the chart does not draw and leaves its selection as it was, which is the test the example above writes by hand. A listener hears hover and focus as well, so publish only when the selected ID changes.

```ts
const detach = group.subscribe(selection => bars.select(selection?.id ?? null))
let published = null
const stop = bars.subscribe(state => {
  const id = state.selected?.id ?? null
  if (id === published) return
  published = id
  group.select(id === null ? null : { scope: "airports", id })
})
```

Publishing the selection the group already holds is silent, so the pair does not loop. [Handle members](chart-furniture.md#handle-members)

### Pin, preview and filter together

In the [regional orders example](../../../docs/src/v4/RegionalComparison.jsx), pin North, hover South and correct the refund. North moves from second place to first. A bar identifies a region, while a point identifies one day in a region. The adapter maps both marks to the same region ID. A pin follows that region's selected day if it survives, or its latest visible day otherwise. If the region leaves the filter, the dashboard announces the absence and keeps the pin for when the region returns.

```ts
import { createLinkedSelection } from "@semiotic-experiment/stream-primitives/linked"

const regions = createLinkedSelection("regions")
const detach = regions.subscribeState(state => {
  const visible = orders.filter(state.matches)
  draw(visible, state.pin?.id, state.hover?.id)
})
regions.update({
  pin: { scope: "regions", id: "North" },
  filters: { day: { min: 2, max: 3 }, region: { values: ["North"] } }
})
regions.update({ hover: { scope: "regions", id: "South" } })
regions.update({ hover: null, filters: { day: null } }) // North stays pinned and filtered.
detach()
```

* `state()` returns an immutable snapshot. Each changed `update` delivers one revision to `subscribeState`. Omitted fields survive. A `null` pin, hover or individual filter clears just that field. A different identity scope rejects the entire update. Invalid IDs or ranges throw before publication.
* `filters` intersects the named row fields. Both endpoints of a finite numeric interval count. Missing values and numeric strings fail that interval. Membership uses strings and safe integers with their types intact. An empty list matches nothing. A predicate stays bound to its snapshot. Pin and hover changes preserve it.
* `select`, `snapshot` and `subscribe` expose just the pin. Reentrant patches queue behind the current delivery. Passing a snapshot back to `update(state)` is silent, even after another update or across scopes. Explicit patches apply in order, including a change back to the original value. A failed listener does not prevent the others receiving the revision.
* A selection revision counts interaction changes. The dashboard separately numbers the ledger and filter revisions shared by the charts. Hovering or pinning alone leaves the data revision unchanged. The comparison announces a pending redraw until both chart requests settle.

### Filter several views together

On the [linked dashboard](/features/linked-charts), correct the refund, brush days 2–3 and choose South using the button with a dollar total. The five views now use South's orders in that interval. The region buttons still offer North ($75) as well as South ($41). The brush still shows South's counts on **all five days**, including one order on day 1 and none on day 5. A zero-dollar order counts. A missing amount does not.

Give each control a client ID. Put the fields it owns together in one clause. Use `matches` for the charts and `predicateFor` to compute the choices each control can still offer.

```ts
import { createLinkedSelection } from "@semiotic-experiment/stream-primitives/linked"

const linked = createLinkedSelection("orders")
linked.update({
  resolution: "crossfilter",
  clauses: {
    dates: { day: { min: 2, max: 3 } },
    regions: { region: { values: ["South"] } }
  }
})
const state = linked.state()
const visible = orders.filter(state.matches)
const forRegionButtons = orders.filter(state.predicateFor("regions"))
const forDateBrush = orders.filter(state.predicateFor("dates"))
linked.update({ clauses: { dates: null } }) // South stays selected.
```

| Resolution | Which rows pass? | What does a control see? |
| --- | --- | --- |
| `intersect` (default) | Every client accepts the row | The full intersection |
| `union` | At least one client accepts the row | The full union |
| `crossfilter` | Every client accepts the row | The intersection of all other clients |

* Shared `filters` apply in all modes, including union. Without active clients only those filters apply. A client that has no clause sees the same rows as `matches`.
* Each client supplies a nonempty object of field filters. All its fields must match **one source row**. Filter before aggregating. To check whether a group has a matching member, use `group.rows.some(state.matches)`. Testing each field on a different member could match a South order on day 1 and a North order on day 2 even though South has no order on day 2.
* An update replaces each named client's complete clause and preserves the others. Pass `null` for the client to clear it. Change any combination of clauses, resolution, shared fields, hover and pin in one revision. Invalid clauses reject the entire update.
* Use plain objects for clauses. A Date bound is stored as epoch milliseconds, and an interval accepts Date and numeric rows alike. A list of values keeps Dates apart from numbers and strings, and matches a Date row at the same instant. Invalid Dates reject the update. These are the v3 rules. The v3 selection store also handles aggregate coverage metadata. V4 accepts source rows directly. For multi-entry highlighting that leaves the rows intact, see [linked legends](#linked-legends).

### Cross-highlighting by source record

On the [linked charts page](../../../docs/src/v4/RegionalComparison.jsx), choose **Refund −$5** and then **Correct refund**. The refund moves to South. Its outlier and scatter point represent exactly the same order. The day, region and heatmap cell each include other orders too. Hover the cell to see its two orders together. Pin North before the correction to find a cell that crosses regions.

Use `linkCharts` with mounted v4 charts. Give each view a name and use the same source record IDs across views. This example uses an order scatterplot and heatmap both built with `idField: "id"` and a regional bar chart prepared with [`trace.publishContributors`](v3-react-profile.md#publishing-a-filtered-total). Both aggregates supply their own record IDs. The [clinic example](../../../docs/src/v4/ShiftExample.jsx) uses the same option for grouped and normalized stacked bars. Lock Night and Evening in week two to highlight 65 visits across both views. A measured zero keeps its records, including a sale and refund that cancel out. A zero fill contributes no records.

```ts
import { linkCharts } from "@semiotic-experiment/static-host"

const links = await linkCharts("orders", {
  orders: { chart: scatter },
  cells: { chart: heatmap },
  regions: { chart: bars },
}, {
  styles: {
    shared: { stroke: "#005bad", strokeWidth: 4 },
    "part-of": { stroke: "#852259", dash: [9, 4] },
  },
})
links.pin({ view: "orders", id: "Refund" })
// When unmounting the dashboard, call links.dispose() before disposing the charts.
```

| Relation | Distinct source records | Default outline |
| --- | --- | --- |
| `shared` | The two sets are equal, even if the measures differ | Solid purple |
| `part-of` | One set is a strict subset of the other | Dashed orange |
| `overlap` | The intersection is nonempty and each set has additional records | Dotted teal |

Disjoint marks keep their usual appearance. Each match compares directly with the source. A cell that also contains Retail cannot cause Retail to light up when tracing Refund. The accessible table describes the direction and counts. For example, `shared === total` on a `part-of` match means the target is contained in the source.

* Omit `members` for a chart that [retains contributor IDs](continuity.md#which-records-follow-a-mark). For a bar without a published trace, you can keep the IDs in a private map and pass `members: row => byRegion.get(row.id)!`. Use `"id"` when each mark ID identifies one original record. For other views, return an array of IDs for each drawn `LinkRow`. The callback receives the mark ID, row index, cells, shape and any reading details. Return `[]` to exclude a mark. Hovering an excluded mark leaves a pin visible. Missing mappings fail explicitly. Numeric and string IDs stay distinct. For a statistic, use the actual contributors to that reading, including ties. Sankey and chord use incident transfer IDs by default. Add [`records`](continuity.md#following-a-total-to-its-records) to follow each row of a chart to the records it sums, such as the trips inside an aggregated transfer.
* Hover and keyboard focus preview a mark. Selection pins its current records. A preview temporarily takes precedence. Pass `selection: false` for application-controlled pins. Use `pin(origin)` and `preview(origin)` with a view name and mark ID, or pass `null` to clear either one. Highlighting leaves local selection, hit testing, chart styles and totals intact.
* Read `links.state().highlight` or supply `onChange` for the source, kind, original members and matches. It is `null` while nothing is highlighted. Each match includes the target view, mark ID, relation and distinct counts (`shared`, `total`, `sourceTotal`). For design systems, override any combination of stroke, strokeWidth, dash, opacity and halo by relation or supply a function of the match. For example, `links.setStyles(mark => ({ strokeWidth: mark.view === "orders" ? 4 : 2 }))` changes emphasis by view. Use concrete Canvas colors for stroke and halo. Resolve CSS variables to color values before passing them in. Call `links.setStyles({})` to restore defaults. Independent attachments keep their own outlines and table descriptions until cleared or disposed.
* Hovering and selection reuse the index. Automatic updates reuse unchanged views. A pin keeps its original records if a bin gains members, while a preview reads the new bin. Replacing the source generation retires its pin. A paused chart keeps its displayed readings until it presents the replacement.
* For coordinated changes call `links.suspend()`, update the charts and mappings, then `await links.refresh()`. An explicit refresh rereads the mappings. If another chart changes during the read, the promise follows the latest attempt through publication or failure. Reapply an application pin to follow a changing category. A pin can be captured during a sibling refresh. If the source itself has changed, wait for `refresh()` before calling `pin()` so its displayed records are indexed. An awaited refresh rejects on failure. Supply `onError` for automatic refresh failures without an awaiting caller.

The [packed browser checks](../scripts/check-cross-highlights.mjs) link every mounted chart type in both directions. Headless layouts have no interactive surface. The overlay follows committed geometry and does not interpolate intermediate animation frames.

### Reading several views together

Each link stays attached to the charts and legends supplied when it was created. Calling `refresh()` rereads the contributor mappings. To switch mounts, create a new link or [replace the dashboard](#replacing-a-linked-dashboard).

Call `links.reading()` after the group has refreshed. It returns `null` during suspension, refresh or disposal. Otherwise it gives the current `scope` and three methods.

| Method | Result |
| --- | --- |
| `await reading.page(view, offset, limit)` | A semantic page from that view's displayed generation and revision, or `null` if the group changed or the supplied rows are ahead of the drawing |
| `reading.members(view, markId)` | Distinct typed source IDs from the highlight index, or `undefined` for an unindexed mark or expired reading |
| `reading.isCurrent()` | Whether all the displayed sources and their shared index are still current |

Hover, focus, style and legend previews can reuse a reading. A new publication, source revision, generation or geometry retires it. A successful dashboard replacement retires the old reading even if every chart reuses its counters. A failed staged replacement leaves the visible group available.

Use [`observeLinkedAnswers`](chart-communication.md#read-a-linked-dashboard) for questions and citations. The group checks the views on screen. To apply a single business revision across views, suspend before the first write and refresh after the last successful write. Use [dashboard replacement](#replacing-a-linked-dashboard) when a failed update must preserve the old display.

### Linked brushes

`linkCharts` joins the brushes of its views as it joins their highlights. A view joins when its request put a [brush](#brushing-a-chart) on an axis. Each view keeps the marks whose records the brushes leave in and washes out the rest.

```ts
import { linkCharts } from "@semiotic-experiment/chart-feeds/linked"

const links = await linkCharts("orders", {
  prices: { chart: bubble, members: "id" },
  days: { chart: histogram },
}, {
  brush: "crossfilter",
  veil: { opacity: 0.8 },
  onChange({ brushed, brushing, passing }) {
    // brushed: { prices: { x: [2, 6], y: [3, 7] } }
    if (!brushing) list(passing)
  },
})
```

| `brush` | What the views show |
| --- | --- |
| `"intersect"`, the default | The records inside every brush. |
| `"union"` | The records inside any brush. |
| `"crossfilter"` | In each view, the records inside every other view's brush. A view's own brush hides none of its own marks. |
| `false` | Nothing is joined. Each brush stays with its own chart. |

* A mark is inside a brush that holds its centre. A bar that stands on zero is inside a brush that holds its value end, so a brush along a value axis picks bars by value.
* A mark that draws several records, such as a bin, is washed out by the share of its records that do not pass. `veil` sets the wash: `opacity` from 0 to 1, 0.72 unless stated, and `fill`, which is the color behind the chart unless stated. The wash lies under the highlight outlines, so a hovered mark still reads through it.
* `links.state()` is a frozen record of `highlight`, `brushed`, `brushing` and `passing`. `brushed` names each brushed view and, under it, each axis. `passing` lists the records the brushes leave in, and both are `null` when no view is brushed. Under `"crossfilter"`, `passing` holds the records inside every brush.
* Once a drag is let go, the table row of a mark that passes reads "In the brush", or "In the brush · 2 of 5 records" for a mark that passes in part.
* `links.checkpoint()` saves what each view's brush held as `brushed`, and `resume` sets it again on views of the same names. A view that cannot be brushed rejects the attachment.
* A view whose brushes do not mark out part of its plot keeps its brush to itself. Parallel coordinates and intersections, whose brushes run along their own strips, do not join.
* `@semiotic-experiment/static-host` and `@semiotic-experiment/chart-feeds/linked` both export `linkCharts` and `createLinkedDashboard`. The chart-feeds entry fetches its record index, `dist/record-index.wasm`, when charts are first linked. It is the static chart engine built without its drawing, about 260 KB. Pass `source` to supply it yourself.

A [scatterplot matrix](chart-updates.md#scatterplot-matrix) is this link, shipped: a plot for each pair of fields and a histogram for each field, with `brush` as a member of its request. [Linked brush checks](../scripts/check-cross-highlights.mjs) · [Matrix check](../scripts/check-scatterplot-matrix.mjs)

### Reopening linked charts

A record pin follows the IDs the reader originally chose. A legend lock follows a label and uses its current records. If the sender on a delivery changes while the dashboard is closed, the old sender’s lock loses that delivery. Clearing the lock still reveals the original pin. The [four-view browser test](../scripts/check-linked-recovery.mjs) interrupts an HTTP correction and checks both behaviors with a line, grouped bars, a Sankey and a chord diagram.

```ts
import { linkCharts } from "@semiotic-experiment/static-host"

const scope = "shipments:west:2026"
const links = await linkCharts(scope, { routes: { chart: sankey }, ports: { chart: chord } })
links.pin({ view: "routes", id: "node:North" })
const saved = links.checkpoint()
links.dispose()

// Recreate the views from a complete delivery log or an authoritative edition.
const next = await linkCharts(scope, {
  routes: { chart: rebuiltSankey }, ports: { chart: rebuiltChord }
}, { resume: saved })
```

- Save after all writes settle. A suspended or stale group rejects a checkpoint. Wait for `refresh()` to finish. Keep the same view names and give unrelated datasets different scopes.
- Suspending links pauses highlighting. It leaves in-place chart writes visible. For [expired history](line-ingestion.md#when-the-log-has-expired) or any replacement where readers need one complete comparison, stage fresh mounts together.
- The versioned checkpoint contains source IDs, so handle it like the underlying data. It survives a JSON round trip. It excludes data rows, hover, focus, geometry and styles. Save filters, local chart selections and the source edition separately. For a live line, [replay the log](line-ingestion.md#recovering-a-connection) before connecting the views.
- Restoring uses the first complete index. A mismatched scope, unknown view, duplicate records in a pin or a lock without a restorable legend rejects the attachment. A label that left a surviving legend drops out. A later whole-generation reset of the pin’s source still retires the pin.
- On the [regional dashboard](../../../docs/src/v4/RegionalComparison.jsx), choose an order and lock a region. Bookmark the comparison, change the dates and reopen the bookmark. The example rebuilds all five views with the saved ledger, dates, region, pin, locks, table visibility and highlight style. It keeps one bookmark in page memory. Reloading clears it.

### Replacing a linked dashboard

Use a dedicated container when a rejected chart should leave the last complete comparison usable. Create the dashboard once. Call `replace` for the first load and each complete replacement. In this example each transfer has a stable string ID, time in milliseconds and dollar value.

```js
import { createLinkedDashboard, createLineReplay, mountLine } from "@semiotic-experiment/static-host"
import { mountSankey } from "@semiotic-experiment/chart-feeds"

status.tabIndex = -1
const dashboard = createLinkedDashboard(container, { maxMountedCharts: 4, focusFallback: status })
function show({ stream, nodes, edges }) {
  return dashboard.replace(stream, async (root, keep) => {
    if (keep.remaining < 2) throw RangeError("Need room for two more charts")
    const trend = keep(mountLine(root, {
      data: edges.map(({ id, time, value }) => ({ id, x: time, y: value })),
      units: { x: { time: "utc" }, y: { currency: "USD" } }
    }))
    const log = await createLineReplay(trend, stream)
    const flow = keep(await mountSankey(root, {
      nodes, edges: edges.map(({ id, source, target, value }) => ({ id, source, target, value }))
    }))
    return { trend: { chart: trend, log }, flow: { chart: flow } }
  })
}

let active = await show(initial)
try {
  active = await show(snapshot)
  status.textContent = "New stream. Choose a transfer."
} catch {
  status.textContent = "Update failed. Showing the previous comparison."
}
// Save active.views.trend.log.checkpoint() and active.links.checkpoint() together.
// Call dashboard.dispose() when leaving the page.
```

The builder gets a detached root. Register each new mount with `keep` as soon as it exists, including async mounts as they resolve. Put any external legends under this root. Use explicit plot sizes when a mount needs dimensions before attachment. Keep status messages outside the container. The host holds both sets of charts during preparation. It waits for readiness and linking before replacing the container contents and publishing the new highlight. Failure disposes the staged mounts. Reader focus, pins, legend locks and the old replay cursor survive. Retry with corrected input. Await one attempt before starting another.

The optional third argument takes the same options as `linkCharts`. Resume a checkpoint only for the same source scope. A new stream starts without the previous choices. The caller owns stream identity, the delivery log and any external side effects. Stop writing to a retired group.

**Keyboard focus.** The dashboard checks focus just before the swap. If the reader moved elsewhere while the charts loaded, focus stays there. Within one scope it looks for the same named view and the same legend label, displayed table row or plotted mark. Numeric and string IDs are distinct. Restoring focus can preview the new reading without selecting it or changing legend locks. The first published highlight includes that preview. Escape dismisses a reading. Replacing a focused legend button or SVG mark keeps its preview closed. Line, bar and rectangle charts also keep the keyboard position when switching between SVG and Canvas, so the next arrow continues from the dismissed reading. A new stream, a missing item or a row outside the displayed page sends focus to `focusFallback` or the new root. Give the fallback a stable name and keep it outside the replaced content.

**Mount budget.** By default `keep.remaining` is unlimited. Set `maxMountedCharts` to a positive safe integer to count distinct registered charts across both groups. Check capacity **before** creating mounts, especially before parallel work. A chart passed to `keep` after the budget runs out is immediately disposed and the call throws. Registration happens after construction, so a limit cannot prevent that initial allocation or bound memory per chart. The [packed recovery check](../scripts/check-linked-recovery.mjs) stages four views alongside four live ones, refuses a ninth registration and retries two interrupted HTTP corrections.

### Responsive small multiples

Use `replaceGrid` when each panel has one chart. Give the panels stable IDs
and put them in reading order. The grid creates a figure and text caption for
each one. The builder receives an empty slot and the panel, including any
data you supplied. Return a linked view containing a fresh, disposable chart.
Both dashboard packages support this method.

```js
import { createLinkedDashboard, mountChart } from "@semiotic-experiment/static-host"

const board = createLinkedDashboard(container, { maxMountedCharts: 8, focusFallback: status })
const depots = [
  { id: "east", label: "East", amounts: [42, 53] },
  { id: "north", label: "North", amounts: [61, 77] },
  { id: "south", label: "South", amounts: [58, 61] },
  { id: "west", label: "West", amounts: [31, 47] },
]
function draw(slot, depot) {
  const rows = ["Mon", "Tue"].map((day, i) => ({
    id: day, category: day, value: depot.amounts[i],
  }))
  return {
    chart: mountChart(slot, {
      version: 4, chart: "bar", rows, fitWidth: true, legend: false,
      title: { text: depot.label + " orders", draw: false },
      plot: { width: 400, height: 140 },
      axes: { y: { extent: [0, 100], label: "Orders" } },
    }),
    members: "id",
  }
}
const first = await board.replaceGrid("days", depots, draw, { minWidth: 300 })
const second = await board.replaceGrid("days", [...depots].reverse(), draw, {
  minWidth: 300, resume: first.links.checkpoint(),
})
// When the dashboard leaves the page, call board.dispose().
```

The shared IDs here mean days. To trace individual orders instead, supply
their IDs through `members`. Use the same numeric extent for comparable panels.
A panel with `fullWidth: true` takes a whole row, useful for an overview. The
grid defaults to a minimum column width of 260 CSS pixels and a gap of 16.
In narrower containers the column shrinks with its parent.

To keep one chart beside the others, name its panel in `context`.

```js
await board.replaceGrid("days", [overview, ...depots], draw, {
  minWidth: 330, gap: 12,
  context: { panel: overview.id, width: 310, side: "end", narrow: "above" }
})
```

Here the overview stays 310 CSS pixels wide at the inline end. When the
container has less than 652 pixels (310 + 12 + 330), the overview wraps
above the main grid and shrinks if necessary. Choose `start` (default) or
`end` independently of `above` (default) or `below`. The narrow choice
puts the overview first or last in reading and tab order at every size.
The remaining panels keep array order and `fullWidth` spans their grid.
Resizing reflows the same elements, preserving keyboard focus and pins.

One replacement publishes the group together. Budget for the displayed and
staged panels. Invalid panel names, duplicate IDs and insufficient capacity
are rejected before the first chart mounts. A failed mount leaves the old
grid usable. Focus follows the panel ID and the mark or table row ID.
A checkpoint restores linked choices. The application decides when to forget
a pin and how to announce a missing day. The [depot example](../../../docs/src/v4/SmallMultiples.jsx)
keeps a pin across sorting, restores its local selection and clears it when
a filter removes its day.

### Linked legends

On the [regional dashboard](../../../docs/src/v4/RegionalComparison.jsx), hover North to see its orders in all five charts. Click North to lock those highlights. Preview South, then click to add it. Correct the refund with only North locked. North now highlights six orders and the refund belongs to South. Clicking a locked entry releases it. Touch and keyboard work too.

The [16 categorical chart legends](chart-furniture.md#follow-a-series) join automatically with `legend: { interaction: "highlight" }` and `linkCharts`. For any linked chart without an interactive key, give one view a separate `legend`. A shared key needs just one container. Give it the categories and map each reading to the appropriate label.

```ts
const links = await linkCharts("orders", {
  regions: {
    chart: bars,
    members: row => byRegion.get(row.id)!,
    legend: {
      container: document.getElementById("region-key")!,
      title: "Regional totals",
      entries: [{ label: "North", fill: "#196783" }, { label: "South", fill: "#b84919" }],
      series: row => String(row.id),
    },
  },
  orders: { chart: scatter, members: "id" },
  cells: { chart: heatmap },
})
```

* A key represents the distinct contributor IDs of its drawn readings. Return `undefined` from `series` for ungrouped readings. Labels must be unique within the legend. Labels and colors never determine a join across charts.
* Pointer movement and keyboard focus preview the union of the inspected records and any locks. Click, tap, Enter or Space toggles a lock. Overlapping records count once. This changes emphasis only. Data, scales, filters, and the current mark selection stay intact.
* Locks follow series names through refreshes. A built-in key releases a name that disappears. A separately declared key keeps its buttons through filtering and contributes only currently displayed members. A previous mark pin returns when the last lock and preview clear. Escape clears the focused legend. `links.clearLegends()` clears all the legends in the group.
* In `links.state().highlight`, `locks` lists locked origins and `legendMatches` reports relationships separately from chart `matches`. A legend origin or match has `legend: true` and its `id` is the key label. A matching button exposes `data-link-relation` and an accessible description. Only a local lock presses it. The same `styles` overrides apply to its underline and linked marks.
* `links.dispose()` removes the separate toolbar, detaches listeners and linked styles from built-in keys and lets go of the group's record index. Dispose the linked group before its charts.

The index oracle runs in `cargo test -p semiotic-chart-core --lib interaction`. Packed Canvas and static-host browser tests cover painter order, native hits, CSS scaling, clipping, brush snapping and a hit after resizing. `scripts/check-brush.mjs` draws, moves, resizes and clears the brush a request's axes ask for, with a pointer and with keys, on charts of points, bars, areas, plots, bins and cells. It reads the marks under the brush, sets it with `brush()`, checks each refusal and asks every chart-feeds mount which axes a request can brush. It brushes lines, bars, a connected scatterplot and a scatterplot from the other two hosts, the right axis of a multi-axis line, each measure of parallel coordinates and the counts of intersections. `scripts/check-cross-highlights.mjs` covers linked brushes, `scripts/check-linked-recovery.mjs` a checkpoint that carries them, and `scripts/check-scatterplot-matrix.mjs` the matrix. The [linked package tests](../packages/stream-primitives/primitives.test.mjs) cover reentrant updates and the installed JavaScript entry. The [ledger replay](../../../docs/src/v4/regionalOrders.test.js) compares the 3.x predicate with the same orders used by the [browser checks](../../../scripts/lib/check-v4-transactions.mjs).
