# Custom charts and network layouts

Start with the data you already have. A field name reads that exact property. A function receives the row and its zero-based index. Return the value you want to encode. The same rule applies to `id`, `label`, `colorBy`, `radius`, `members`, `x` and `y` on both views. A radius or edge width can also be a constant number of plot pixels.

## React charts for articles and tables

Use `@semiotic-experiment/scatter-react/presentation` with React and the matching
`@semiotic-experiment/host-core` preview. These components render supplied
readings in HTML and SVG. They are separate from the smaller dashboard pilot
and from the imperative chart feeds. The application owns the data and selection.

- [Data Table](../../../docs/src/v4/TableArticle.jsx) sorts on column values.
  Use `TableBar` with a common maximum to compare quantities and `Membership`
  with the same ordered sets in every row to connect shared dots. A column
  summary keeps input order even when readers sort the table.
- [Chart choice](../../../docs/src/v4/examples/ChoiceNetwork.jsx) passes ordered
  sources, targets and positive scored links to `Bipartite`. The selected target
  stays visible while `onPreview` temporarily names a different target.
- [The orchard](../../../docs/src/v4/examples/OrchardChart.jsx) uses `MarkChart`
  and `Mark` with projected readings from `composeMarks`. Give each mark a stable
  ID, description and selection callback. The chart handles focus, inspection
  and highlighting other marks with overlapping member IDs. Supply custom
  shapes and labels in the same coordinate system as the projection.
- [The ferry manifest](../../../docs/src/v4/examples/FerryChart.jsx) passes the
  same icon definition to `IconGrid` and `IconKey`. Its path is expressed inside
  a fixed width and height. Each additional trip gets an identical symbol.
  Use a filled count to distinguish a subset and identify both states in the key.
- [Book returns](../../../docs/src/v4/examples/BookFlow.jsx) uses `StackFlow`.
  Give every link and endpoint a unique ID. The chart sums link values into
  both margins. Pass `compare` to replace ribbons with a bracket and label
  the difference between the cumulative amounts at the named boundaries.
  `StackDifference` also accepts projected endpoints for other chart layers.

See the [presentation exports](../packages/react/src/presentation.ts) for the
public types and the [record table](../../../docs/src/v4/RecordExample.jsx)
for linking a row selection to a record frame.

## Network

Use `layout: "force"`, `"arc"` or `"radial"` with `nodeLabels: true` to place short names beside the built-in disks. A label that would run outside the plot or overlap a previous label can be omitted. The node stays available in the table. A custom `nodeMark` controls its own text. The [adapter gallery](/v4/reference/adapters?sample=arc) lets you try each layout. For native SVG, send the layout name as `kind` with `nodes`, `edges` and `nodeLabels` at the top level.

Supply the graph as `data: { nodes, edges }`. The same object works for the initial request, a framework data prop, `reset` and a `push` batch. Omit either collection when it is empty. Top-level graph fields are rejected.

You can replace the layout, a node, an edge or any combination. For example, reuse the force solver and change just the warehouses.

```js
import { mountNetwork } from "@semiotic-experiment/chart-feeds"

const graph = await mountNetwork(element, {
  data: {
    nodes: [{ code: "M", name: "Mill" }, { code: "S", name: "Shop" }],
    edges: [{ order: "a", from: "M", to: "S", units: 25 }],
  },
  id: "code", label: "name",
  edgeId: "order", source: "from", target: "to", value: "units",
  edgeWidth: shipment => Math.sqrt(shipment.units),
  zoomable: true,
  nodeMark(branch, { base, x, y, label }) {
    return [
      branch.code === "M"
        ? { shape: "rect", x: x - 11, y: y - 9, width: 22, height: 18 }
        : base,
      { shape: "text", x, y: y - 19, text: label }
    ]
  }
}, { renderer: "svg" })

graph.select("link:a")
```

Choose a placement that answers the reader's question.

| Layout | Input and behavior |
| --- | --- |
| `"force"` (default), `"arc"`, `"radial"` | The [network engine](network-families.md) places nodes. Its limits include 64 nodes, 256 links and positive integer weights through 1,000,000. Use `goals` to trade off crossings, clearance or group separation where the layout supports them. |
| `"positioned"` | Read `x` and `y` in plot pixels. Use fields or functions to consume coordinates from an external layout. |
| A function | Receive `{ nodes, edges, plot }` once per layout. Return an array of `{ id, x, y }` in any order with one entry per node. The view joins by ID and ignores extra fields on the result. Positions are relative to the top left of the plot. |

Here is a two-column layout and a route with right-angle bends. Either function can be passed on its own. The layout receives endpoint IDs. The node callback receives `incident`, the placed edges touching that node, including each self-link once. The edge callback receives the placed nodes at those endpoints, including the original rows as `source.datum` and `target.datum`.

```js
function columns({ nodes, plot }) {
  return nodes.map(({ id, datum }, i) => ({
    id,
    x: datum.side === "Sending" ? 60 : plot.width - 60,
    y: (i + 1) * plot.height / (nodes.length + 1)
  }))
}

function elbow(shipment, { base, source, target }) {
  const mid = (source.x + target.x) / 2
  return {
    ...base, curve: "linear",
    points: [[source.x, source.y], [mid, source.y],
      [mid, target.y], [target.x, target.y]]
  }
}
```

Use unique node IDs and reference them in each edge's `source` and `target`. Supply `edgeId` for parallel edges. A single edge without an ID uses the ordered endpoint pair. The default route separates parallel and opposing links and draws a loop for coincident endpoints. The reading IDs are `node:` and `link:` followed by the source ID. A node follows incident edge records, counting a self-link once. An isolated node has no contributors unless you supply `members`. A link follows its own record. Explicit `members` and `edgeMembers` may instead name the source records behind a summary.

Use the `zoomable` option to enable wheel zoom, pointer dragging, + and −, Alt with the arrow keys, and 0 to fit. The handle offers `pan(dx, dy)`, `zoomBy(delta, [x, y])` and `fit()`. One zoom step doubles the scale. Pan and zoom transform the solved paths without invoking the layout. Offscreen records remain in the table. They return to keyboard navigation when a mark comes back into the plot. A linked pin stays on the original contributors while the node is out of view. Call `select(null)` to clear it, even while it is hidden. Call `resize({ width, height })` to lay out at a different logical size.

## Running a force simulation

A browser network can relax any layout that returns node positions. Start from the built-in solver, supplied coordinates or a custom function. Pins stay fixed. The source data and its revision stay unchanged. Custom marks receive the new positions on each step.

```js
const chart = await mountNetwork(element, {
  data, draggable: true,
  simulation: { paused: true, iterations: 120, distance: 70, strength: 0.08, repulsion: 450 }
})
chart.simulation.step(10)
chart.simulation.restart()
chart.simulation.setPaused(true)
chart.unpin()
chart.dispose()
```

Each step attracts linked nodes toward the requested distance in plot pixels and repels node pairs with a softened inverse-square force. The run cools to its iteration limit. `simulation: true` uses the settings above and starts running. Dragging pins a node. Restart begins a new run at the displayed positions, with fresh velocities. A new layout clears the iteration count. Check `simulation.iteration`, `paused` and `error`. Reduced motion stops automatic steps. Manual steps still work.

Choose 1–1,000 iterations, distance above 0 through 16,384, strength from 0 to 1 and repulsion from 0 to 100,000. Simulations allow 256 nodes and 2,048 edges, subject to the chosen layout's own limits. A layout that supplies a complete drawing owns its own motion.

## Following links

Arrow keys read a network in source order. To ask where a link goes, use the letter keys. On `mountNetwork`, `mountSankey` and `mountProcess`, where each link is a reading of its own, they move the cursor onto it.

| Key | From a node | From a link |
| --- | --- | --- |
| L, Shift+L | Go to its next or previous link | Go to the next or previous link of the same node |
| N | Cross back over the link you came in by | Go to the node at the other end |
| Shift+N | Same as N | Return to the node you started from |

A screen reader hears the link and its place, such as "Mill → Shop · 5. Link 1 of 4 at Mill". Links go in both directions, whichever way the arrow points. If you reach a link with the arrow keys, it is read from its source. Enter and Space still select.

The chart keeps your place by record ID, so it survives a new layout, new data, a moved node and a resize. If a correction changes the end of a link, N follows the corrected record. On a `zoomable` network the camera pans to a link or node that is out of view. If the application holds the camera, the chart says the reading is not shown and stays where it is. A record drawn as several marks counts as one link.

`mountChord`, `mountTree`, `mountOrbit` and `mountCirclePack` list nodes only. There the cursor waits on the node while you look at its links:

| Key | On a node | With a link outlined |
| --- | --- | --- |
| L, Shift+L | Outline its first or last link and read it | Outline the next or previous link of the same node |
| N | Cross back over the link you came in by | Go to the node at the other end |
| Shift+N | Same as N | Put the link away and read the node again |

One chord ribbon carries every record between two groups, in both directions. L reads each record on its own, such as "bread · Mill → Shop · 5", and N goes to its other group. In a hierarchy the parent comes first and then the children: "Parent: Food · 9", "Child: Pear · 3". From the root, L then N leads down one branch. Your `tooltip` words the node at the other end. A chord record keeps the chart's own words, because `tooltip` receives node readings.

The outlined link follows its record through new data and a resize. If the record is removed, the chart reads the node instead. Moving the cursor, pointing at a mark or pressing Escape puts it away. Selection, `state()`, the table and the evidence still name the node. A treemap draws its leaves and not their parents, so these keys do nothing there.

[Checks](../scripts/check-link-keys.mjs)

## Moving nodes

Set `draggable: true` to let a reader put a node somewhere else.

```js
const saved = JSON.parse(localStorage.getItem("depots") ?? "[]")
const depots = await mountNetwork(element, { data, draggable: true, pins: saved }, {
  onMove: () => localStorage.setItem("depots", JSON.stringify(depots.pins))
})
```

Drag a node with a mouse, pen or finger. On a keyboard, focus the node and press M. The arrow keys then move it by 10 pixels, or by one with Shift. Enter places it, Delete returns it to the layout, and Escape puts it back where it was. Escape also cancels a drag. A screen reader hears each new position. A node cannot be dropped outside the visible plot. A finger that starts elsewhere still scrolls the page, unless the chart is also `zoomable`.

The links follow the node and the other nodes stay still. Moving one does not run the layout again or change the source revision. `edgeMark` and `nodeMark` run on each step with the new coordinates.

A moved node is a pin. `pins` lists them as `{ id, x, y }` in the pixels of the current plot. `pin([{ id, x, y }])` adds or replaces some, and `unpin([id])` returns nodes to the layout. Call `unpin()` for all of them. Offer that as a button, since a reader may not find Delete. A pin stays through new data, and waits if its node is removed. When you resize, it keeps its share of the width and height. With `layout: "positioned"` it keeps its pixels, as the other nodes do.

Use the mount option `onMove(node, input)` to hear when a reader finishes a move. `node.pinned` is false after a return to the layout. Calling `pin` or `unpin` does not fire it. In a framework, read `pins` from the chart handle. A changed `request` mounts a new chart, so include the pins you want to keep. `renderNetwork` accepts `pins` too.

The layout has to return positions. One that returns complete `marks` owns its geometry, and refuses `draggable` and `pins`. [Checks](../scripts/check-node-moves.mjs)

## Perspective

Set `perspective` to lay the network on a tilted floor.

The browser mounts for tree, orbit, circle pack, chord and Sankey also take these named views and expose `setPerspective(view)`. Use a numeric `thickness` or `elevation` for the whole connected layout. Links and ports stay together. Labels face the reader, and hit testing uses the inverse projection. The layout snapshot stays in floor coordinates. A semantic reading reports its projected anchor or bounding box. For individual elevations, upright markers or a custom node drawing, use `mountNetwork`. Static native layouts and the rectangular treemap remain flat.

```js
const services = await mountNetwork(element, {
  data, layout: "force",
  perspective: { type: "isometric", thickness: "load", grid: true }
})
services.setPerspective("flat")
```

| View | What the reader sees |
|---|---|
| `isometric` | Both floor directions and height at the same scale |
| `pixel` | Floor lines that fall one pixel for every two across |
| `dimetric` | A lower angle, which leaves more room for height |
| `military` | The floor turned but not squashed, so circles stay round |
| `cabinet` | The front edge flat and the depth drawn at half length |

Pass the name alone for its usual angles. Every view turns the floor by 45 degrees. Set `rotation` for another angle. `tilt` is the angle between the floor and the line of sight, from 5 to 90 degrees, for the first three views.

`thickness` is how tall each node stands and `elevation` is how far it floats, both in plot pixels up to 1,024. Give a number, a field or a function of the node. A floating node has a shadow and a dashed line down to the floor. Its links run between the bases of their nodes. With `upright: true`, or for some nodes only, a drawing faces the reader at full size, as an icon or a card with writing should. `grid: true` draws a floor grid every 24 plot pixels, or pass the spacing.

Do not ask a reader to compare values by height alone. Nearer nodes cover farther ones and there is no scale to read. Put the number in a label too. The table and tooltips carry the values from `value`, not from `thickness`.

The layout, pins, data and record IDs stay flat. `layout`, `nodeMark` and `edgeMark` receive the same coordinates as before, and `background` is drawn on the floor. Text always faces the reader, and the lines of one mark's label keep their spacing. Hover, selection, L and N, dragging and zoom follow the drawing on the screen. Dragging slides a node along the floor at its own height, and `pins` reports where it is in the flat plot. The arrow keys move it across or up the screen.

`setPerspective(view)` draws the same layout from another side. It does not run the layout or change the source revision, and the selection stays. An authored network turns immediately. The connected layout mounts can blend between views when transitions are enabled. `locate([x, y], height)` returns where a layout point is drawn, which places an HTML label in your own overlay. Without a perspective it applies only the zoom. Containers from `layer()` keep plot coordinates, so do not use them for content that has to lie on the floor.

The floor always fits the plot, so a tilted network is smaller than a flat one. Leave room for it, or set `zoomable`. On a drawing of 2,000 nodes and links, each tilted redraw took about 66 ms in our check, against 7 ms flat.

A layout that returns complete `marks` can be tilted too. A mark with a `parent` rests on top of it, whether it is a node's or a link's, and is painted with its parent, so a part never shows through a nearer node. The shadow and the dashed line of a floating node are drawing only. They take no hover, before or after a zoom. Use that to tilt a treemap, a tree or a Sankey layout, since `mountTree`, `mountSankey` and the other dedicated charts stay flat. [Checks](../scripts/check-perspective.mjs)

## Multiple readings per record

Return positions for a conventional graph. Use `layout({ nodes, edges, plot })` returning `{ marks, background?, foreground? }` when the geometry changes what a reader can select. A branch can have a card and two dispatch ports. A region can summarize several records. The same ID, endpoint, value and contributor accessors run before either layout.

```js
function dispatch({ edges }) {
  const marks = edges.flatMap(({ id }, i) => {
    const y = 20 + 28 * i
    const wire = { shape: "outline", d: `M40 ${y} h100 q16 0 20 8 h80`, stroke: "series" }
    return [
      { id: "socket:" + id, edge: id, label: "Dispatch " + id,
        mark: { shape: "point", x: 40, y, radius: 7 } },
      { id: "wire:" + id, edge: id, zIndex: -1,
        mark: { drawing: wire, hitArea: { ...wire, strokeWidth: 14 } } },
    ]
  })
  return { marks }
}
```

Give each reading a stable unique `id`. Use `node` or `edge` to inherit its label, value, series, relationships and contributors. Set `label`, `value` or `members` to override those fields. For a summary without one source, omit both and supply its contributors. The array controls reading order. Set `parent` to another reading ID to group parts. Press Enter on a card to visit its first part, use arrows to move between siblings, Space to select, and Escape to return to the card. Visible parts remain reachable if the camera hides the card. Larger integer `zIndex` values paint later and take pointer precedence. Equal values follow array order. A complete drawing owns its layers and sizes, so omit the separate mark callbacks, `radius`, `edgeWidth`, `background` and `foreground` options.

Try **Dispatch ports** in [the linked example](../../../docs/src/v4/CustomChartsExample.jsx). The socket, wire and matching Plot reading all identify one shipment. The card covers every shipment at the branch. See the [V3 migration exercise](../examples/network-recipes/README.md) for whole-page examples with HTML cards and projected graphics.

## Plot

Numbers form a continuous axis. Strings form equal bands in first-seen order. Put categories on y for a horizontal chart, or on x for a vertical one. Keep at least one numeric axis. Use `axes.x.extent` or `axes.y.extent` for a fixed numeric domain. On a category axis, list every category in the order you want. A category with no rows keeps its band, and a row outside the list is refused.

```js
import { mountPlot } from "@semiotic-experiment/chart-feeds"

const amounts = await mountPlot(element, {
  data: [{ order: "a", route: "Mill to Shop", units: 25 }],
  id: "order", x: "units", y: "route", axes: { x: { extent: [0, 40] } },
  mark(row, { base, x, y, scales }) {
    return [
      { shape: "path", points: [[scales.x(0), y], [x, y]], stroke: "series" },
      { ...base, radius: 6 }
    ]
  }
})
```

The table heads its columns with `axes.x.label` and `axes.y.label` when you set them. `scales.x(value)` and `scales.y(value)` return plot coordinates. Each scale exposes `domain` and `bandwidth`. A numeric scale has bandwidth zero. A callback can read all placed `rows` to add comparisons. To move points as a group, supply `layout({ rows, scales, plot })`. It receives the scaled rows and returns one `{ id, x, y }` per record in plot pixels, just like a network layout. For example, spread coincident points along a band while preserving their values. Use `axes: false` if the new positions no longer match the scales. For a per-group summary, pass a summary row and use `members` to retain its source IDs.

### Calendar

`calendarView` prepares a plot of daily readings by week and weekday. Give it rows and the names of their date and value fields.

```js
import { calendarView, mountPlot } from "@semiotic-experiment/chart-feeds"

const calendar = calendarView({
  data: [{ at: "2028-03-01T04:30:00Z", visits: 12 }, { at: "2028-03-02T15:00:00Z", visits: 0 }],
  date: "at", value: "visits", aggregate: "sum",
  timeZone: "America/New_York", weekStart: 1
})
await mountPlot(element, { ...calendar.request, title: "Visits by day" })
```

The first visit falls on 29 February in New York and 1 March in London, so an instant needs a `timeZone`. A date such as `"2028-03-01"` is already a day and never moves. When a day has several readings, choose `sum`, `mean` or `count`.

A day that measured zero is filled. A day without a reading is outlined, named in the key and listed in `calendar.missing`. Use `from` and `to` to show days outside the rows, and `extent` to compare calendars on one ramp. One calendar covers up to 1,096 days. Use `mountHeatmap` for hours or other bins. [Checks](../scripts/check-calendar.mjs)

### Value

`valueView` prepares a plot of one number: the value with its unit, the change from a comparison, the share of a target reached and a meter.

```js
import { mountPlot, valueView } from "@semiotic-experiment/chart-feeds"

const revenue = {
  value: 1200000, label: "Q3 revenue", format: "compact", prefix: "$",
  comparison: { value: 1000000, label: "last quarter" }, direction: "higher-is-better",
  target: { value: 1500000, label: "Q3 target" }, meter: true,
  thresholds: [{ at: -Infinity, level: "danger" }, { at: 1000000, level: "warning" }, { at: 1500000, level: "success" }]
}
const view = valueView(revenue)
const chart = await mountPlot(element, view.request)
// view.reading.sentence is "Q3 revenue: $1.2M, up $200K (20%) from last quarter, better, 80% of Q3 target ($1.5M)"
chart.reset(valueView({ ...revenue, value: 1600000 }).request.data)
```

The number, the comparison and the target are three readings. Each is a line a pointer or the keyboard reaches and a row of the table. The number's row holds the whole sentence, and the other two state their own values. `view.reading` gives the same words, the level and the change to the application. `format` is `number`, `currency`, `percent`, `compact`, `duration` for milliseconds, or a function. `unit` follows the number and heads its column.

The arrow and the sign follow the change. A change is colored, and called better or worse in the words, only when `direction` says which way is better, so a reader who cannot tell the colors apart reads the same judgment. A change that rounds to nothing is no change, and a small one is written as `<0.1%`. The share of a target is never rounded onto the whole: 99.93% of a goal reads `99.9%`.

The highest threshold at or below the value colors the number with the theme's success, warning, danger or info color, and its `label` joins the words. A value takes up to 32 thresholds. A meter runs from `min`, 0 unless stated, to `max`, the target unless stated. Its ink is clamped and its words are exact. Past `max` the last eighth takes the danger color, and a target inside the span is ticked.

Type follows the width of the plot, so tiles of one width agree whatever each holds: at 280 pixels the number is 44 pixels tall. A plot too short for its lines makes them all smaller. A line too long for its room shrinks alone, and at 6 pixels it is cut with an ellipsis while the table keeps every word. Lines start at the top, and `align: "center"` centers them both ways. Widths are estimated and never measured, so `renderPlot` on a server draws the sizes a browser does.

When the number changes, build a new view and pass its `request.data` to `reset`. Every word a row shows is written into the row, so the first view's request draws the later rows. In a framework component pass a view's `data` apart from the rest of its request, as for any plot. The title and description stay as mounted, so keep numbers out of `description`. Without a value the view has no rows: the plot keeps its name beside a dash and reports itself empty. A value that is not finite is refused. Embedded charts, counting up, staleness and a card's border and background stay with the application. Mount a trend in [`layer()`](#targets-and-host-artwork). [Checks](../scripts/check-value-view.mjs)

### Range

`rangeView` prepares two plots of one set of readings: an overview of all of them, and a detail of the ones inside a range. A control on the overview sets the range with a pointer or with keys.

```js
import { mountPlot, rangeView } from "@semiotic-experiment/chart-feeds"

const day = value => "day " + value
const view = rangeView({
  data: orders, // [{ day: 1, region: "North", orders: 338 }, ...]
  x: "day", y: "orders", series: "region",
  range: [40, 75], step: 1, snap: true, format: day
})
const words = { format: { x: day } }
const detail = await mountPlot(above, { ...view.detail, title: "Orders in the days shown" }, words)
const overview = await mountPlot(below, { ...view.request, title: "Orders, every day" }, words)
const control = view.control(overview, {
  label: "Days shown",
  onChange(range) { detail.reset(view.rows(range)) }
})
```

The range is two numbers in the units of `x`, both ends included, so the control, the detail and the application mean the same thing by it. Give an instant in milliseconds. `view.rows(range)` returns the readings inside a range. The detail holds exactly those and its axes fit them. To keep its vertical scale still, set `axes.y.extent` on the detail's request to cover every reading. A range between two readings is empty. The detail says so, and no line is drawn in from outside the range. A reading whose `y` is null was not taken: it is left out and the line stops there. Each reading has the same identity in both plots, taken from `id` when you name that field. Without `series` every reading is on one line. A view takes up to 5,000 readings.

**Setting the range.** Drag an end, drag the range to move it, or drag across the rest of the overview to draw a new one. A click outside the range brings the range to the click, and a double click shows everything. The control is a group of three sliders that Tab reaches in order: the start, both ends, and the end. An arrow key moves by `step`, a twentieth of the overview unless stated. Shift with an arrow, Page Up and Page Down move by `largeStep`, a fifth. Home and End go to the limits. On the middle slider, plus and minus narrow and widen the range. Escape shows everything. Each slider reads its value in the words `format` returns, and the middle one adds how many readings are in range. `snap: true` keeps the ends a reader sets on multiples of `step`. An end stops `minSpan` short of the other, and never closer than one pixel of the overview. An end is 24 pixels wide to a pointer however small the overview is drawn.

**Following the range.** `onChange` hears every change a reader makes. `onChangeEnd` hears once when a drag, a click or a key press ends on a different range. Both receive the range and `{ source, whole, atStart, atEnd }`. `control.set(range)` sets the range from the application, with `null` for every reading, and calls neither. `control.range` reads it. A range that covers every reading keeps covering them when more arrive. A narrower one stays where it is, is brought inside the readings that remain, and lets go when they have left it behind.

When the data changes, build a new view. Reset the overview with its `request.data` and the detail with its `rows(control.range)`. The control stays on the overview. Pass `accent` and `surface` colors to match a dark page. The control needs the mounted overview. A framework's `Plot` component hands it over through `onChartChange` in React, the `chart-change` event in Vue and the `chartChange` output in Angular. The detail can be any chart: filter your own rows by `control.range`. Leave a finger's width between the control and the page's other controls. A range along `y`, custom handles and labels on the ends are not provided. For a brush on one chart, along either axis or both, set [`brush` on its axes](interaction.md#brushing-a-chart). [Checks](../scripts/check-range-view.mjs)

## Drawing and interaction

The first argument of `mark`, `nodeMark` or `edgeMark` is the source row, even if that row has a field called `data`. The second includes `base`, the shape the chart would have drawn. Return a shape or an array. The whole array shares one keyboard stop, table reading and selection. The view paints edges first, then nodes. Text is decorative. Every reading needs at least one geometric target.

| Shape | Required fields |
| --- | --- |
| `point` | Center `x`, `y` and `radius` |
| `rect` | Top left `x`, `y`, `width` and `height` |
| `path` | `points` as pairs of numbers. Set `closed` for a filled polygon. Choose `curve: "quadratic"` for start, control and end or `"cubic"` for two controls. |
| `outline` | SVG path data in `d`. Optional `x` and `y` translate local coordinates. Set `fill: "none"` for a stroked route. |
| `text` | `x`, `y` and `text`. Optional `fontSize` and `anchor` of `start`, `middle` or `end`. |

Set `strokeWidth`, `dash`, `opacity`, `fill` or `stroke` on a shape. Use the roles `series`, `text`, `muted`, `surface`, `edge`, `rise`, `fall`, `caution` or `note`, a hex color or `none`. Under a theme `rise`, `fall`, `caution` and `note` are its success, danger, warning and info colors. Use `background` or `foreground` for a decorative layer. Each receives the placed rows or graph and the plot. A shape can describe a line or a card without reading the chart's theme. The [usual theme and style rules](chart-furniture.md) resolve at paint time. A Plot rule on a numeric `x` or `y` compares the input value, even after a layout moves the mark. In a network, `value` is the link weight or the incident link count for a node. Selection, keyboard focus and legend changes repaint existing geometry.

### Targets and host artwork

Network and Plot accept `{ drawing, hitArea }` wherever a mark callback returns a drawing. Supply another drawing for a larger or differently shaped target. Use `hitArea: false` for a drawing that lets the pointer reach a mark below it. It remains keyboard accessible. A target alone can describe a control drawn by the application. Interactive focus outlines that region. A standalone SVG contains only drawn shapes. The compiler checks path commands, numbers, arc flags and lengths before replacing the chart. It accepts up to 1,048,576 characters per outline and 8,388,608 total, within the vertex budget.

Use the mount option `onActivate(reading, input)` to handle direct actions. The input identifies `touch`, `pointer`, `keyboard` or `table`. A blank area gives `null`, even if selection was already empty. Activating a selected mark still reports the mark. Programmatic selection and camera changes do not fire this callback. Use `onChange` when you want the resulting state.

Use `chart.layer()` for a retained foreground element or `chart.layer("background")` behind the surface. These containers follow the plot origin, clipping, CSS size and network camera. Position children in plot pixels. Set `pointer-events: auto` on a control that should receive input. Keep application controls accessible and remove their event handlers or unmount portals when disposing. The chart removes both containers on disposal. Passing `embedded: true` in the mount options leaves the summary and accessible table to the surrounding component and retains keyboard navigation and live readings.

A controlled network camera can call `setView({ zoom, x, y })`. Use `Math.log2(scale)` for zoom. Both controlled and interactive cameras accept scales from 0.1 to 64. Translation applies after scaling, in plot pixels. Reading `view` returns a copy. Panning a network leaves its layout and mounted controls intact. When the application reveals the focused reading with its own camera, pass `keyboardScope: "all"` in the Network mount options. Home, End and sequential navigation then follow the complete reading order through camera changes. The default `"visible"` skips clipped targets. Pointer picking and programmatic selection still require a visible target.

Use [linkCharts](interaction.md#cross-highlighting-by-source-record) to connect the two examples on separate elements. The shared order ID establishes membership even though the views use different fields.

```js
import { linkCharts } from "@semiotic-experiment/static-host"

const links = await linkCharts("shipments", {
  branches: { chart: graph },
  routes: { chart: amounts }
})
```

Set `colorBy` and `legend: { interaction: "highlight" }` to preview a series or lock multiple entries. Nodes use their own series and edges use their source's series. Dispose the link group and then both charts when removing the views.

## Open an annotated trend

Use `trendView` when one custom mark needs a full chart on demand. Keep the parent mounted. The [dock example](../examples/annotated-trend.mjs) draws a diamond at the start of the second shift in both views.

```js
import { mountPlot, renderPlot, trendView } from "@semiotic-experiment/chart-feeds"

const trend = trendView({
  id: "dock", label: "Dock throughput", xLabel: "Hour", unit: "crates",
  data: [8, 11, 7, 16, 13, 20].map((y, x) => ({ id: "h" + x, x, y })),
  note: { id: "h3", text: "Second shift" }
})
const parent = await mountPlot(summaryElement, {
  plot: { width: 280, height: 88 }, axes: false, label: "label", members: "members",
  data: [{ id: trend.id, x: 5, y: 20, label: trend.label, members: trend.members }],
  mark: (_, { x, y }) => trend.mark({ x, y, width: 242, height: 68 })
})
parent.select(trend.id)
const detail = await trend.open(detailElement, parent)
const svg = (await renderPlot(trend.request())).svg
// On the return action
const restored = detail.back()
```

Supply at least two distinct sample IDs with finite values and strictly increasing x coordinates. The note names one of those IDs. Use `symbol(row, { x, y, small, annotated })` to draw custom glyphs. The whole compact rectangle accepts hits. The large chart has a target per sample, focuses the note and includes it in accessible text and SVG. Returning disposes the detail and focuses the original mark without redrawing it. If the parent data has changed or the parent has been unmounted since opening, `back()` returns false and leaves focus recovery to the application.

## Moving from Semiotic 3

| V3 workflow | Semiotic 4 destination | Boundary |
| --- | --- | --- |
| ForceDirectedGraph or a NetworkCustomChart | `mountNetwork` or `Network`. Map `nodeIDAccessor`, `sourceAccessor` and `targetAccessor` to `id`, `source` and `target`. | Tune the [simulation](#running-a-force-simulation) on a layout that supplies positions. In V3 Enter follows an edge. Here Enter selects, and [L and N](#following-links) follow links. V3 has no option to drag a node. Here, set [`draggable`](#moving-nodes). |
| XYCustomChart or OrdinalCustomChart | `mountPlot` or `Plot`. Map the horizontal field to `x` and the vertical field to `y`. | Use the dedicated distribution mounts for summaries or radial projection. |
| BigNumber | [`valueView`](#value) with `mountPlot` or `Plot`. The options keep their V3 names. | State `direction` to color a change, and write a comparison label without "vs". Slots, counting up, staleness and card styling stay with the application. |
| MinimapChart | [`rangeView`](#range) with two `mountPlot` calls and `view.control`. `brushExtent` becomes `range`, `onBrush` and `onBrushEnd` become `onChange` and `onChangeEnd`, and `minimap.minSpan` becomes `minSpan`. | The detail holds the readings in range and does not clip a line at the range's edge. An emptied brush was `null`. Here it is the whole range, with `whole` set. A brush along `y`, `renderHandle`, extent labels and brush styles beyond two colors stay with the application. |
| GeoCustomChart | [Projected geographic marks](geo-frame.md#custom-geography) | Projection, clipping and repeated worlds stay with the map. |
| PhysicsCustomChart | [Custom drops and constrained placement](physics-frame.md#custom-drops) | Prepare columns with `dropView` or map measured data to candidate sites and draw the chosen positions with Plot. |
| Layout configuration, overlays and restyling | Close over typed options in a function. Use a decorative layer or the chart's annotations, styles and linked selections. | Mount HTML controls and React portals in `layer()`. Replace V3's `perspective` prop with the [request option](#perspective). Keep transition controllers in the application. |

In React, Vue or Angular use the usual `/charts` entry. Put the chart settings in `request`. Keep layout and accessor functions stable and pass changing rows separately as `data`. Use `NetworkRequest<Branch, Route>` or `PlotRequest<Sale>` from chart-feeds to type your callbacks. The `/framework` entry also exports `FeedChartInputs<"network", Branch, Route>` and `FeedChartInputs<"plot", Sale>` for the full set of component inputs. Use `format.x` and `format.y` for numeric plot coordinates and `format.value` for link weights. You can replace a number formatter without running your layout again. The next reading, newly opened table and exported SVG use the current formatter. Semantic cells and snapshots retain the original values. In JavaScript, `push` appends an array or a graph batch. Use `reset` to correct or remove existing records. Call `relayout()` when a layout or mark depends on an external setting. It preserves the data revision, selection and camera. These views retain all rows and update immediately. They support up to 65,536 rows per collection, 131,072 shapes and 262,144 path vertices. The native layouts have the smaller limits above. A malformed layout or mark rejects the proposed frame before replacing the table or selection.

The default renderer is Canvas. Use `{ renderer: "svg" }` for interactive SVG. Call `toSVG()` for a standalone drawing. The JavaScript functions `renderNetwork` and `renderPlot` return SVG, a semantic page and a snapshot without mounting. In Node pass the chart-feeds `dist/rect-view.wasm` bytes as `viewSource` for axes or styling and `dist/network-author.wasm` as `source` for built-in graph layouts. Callbacks run in the host. Native CLI and serialized MCP requests cannot execute them.

[Interactive example](../../../docs/src/v4/CustomChartsExample.jsx) · [Public types](../packages/layout-feed/author-view.d.mts) · [Packed interaction checks](../scripts/check-custom-charts.mjs)
