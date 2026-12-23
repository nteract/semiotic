# Custom charts and network layouts

Start with the data you already have. A field name reads that exact property. A function receives the row and its zero-based index. Return the value you want to encode. The same rule applies to `id`, `label`, `colorBy`, `radius`, `members`, `x` and `y` on both views. A radius or edge width can also be a constant number of plot pixels.

## Network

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

Numbers form a continuous axis. Strings form equal bands in first-seen order. Put categories on y for a horizontal chart, or on x for a vertical one. Keep at least one numeric axis. Use `xExtent` or `yExtent` for a fixed numeric domain.

```js
import { mountPlot } from "@semiotic-experiment/chart-feeds"

const amounts = await mountPlot(element, {
  data: [{ order: "a", route: "Mill to Shop", units: 25 }],
  id: "order", x: "units", y: "route", xExtent: [0, 40],
  mark(row, { base, x, y, scales }) {
    return [
      { shape: "path", points: [[scales.x(0), y], [x, y]], stroke: "series" },
      { ...base, radius: 6 }
    ]
  }
})
```

`scales.x(value)` and `scales.y(value)` return plot coordinates. Each scale exposes `domain` and `bandwidth`. A numeric scale has bandwidth zero. A callback can read all placed `rows` to add comparisons. To move points as a group, supply `layout({ rows, scales, plot })`. It receives the scaled rows and returns one `{ id, x, y }` per record in plot pixels, just like a network layout. For example, spread coincident points along a band while preserving their values. Use `axes: false` if the new positions no longer match the scales. For a per-group summary, pass a summary row and use `members` to retain its source IDs.

## Drawing and interaction

The first argument of `mark`, `nodeMark` or `edgeMark` is the source row, even if that row has a field called `data`. The second includes `base`, the shape the chart would have drawn. Return a shape or an array. The whole array shares one keyboard stop, table reading and selection. The view paints edges first, then nodes. Text is decorative. Every reading needs at least one geometric target.

| Shape | Required fields |
| --- | --- |
| `point` | Center `x`, `y` and `radius` |
| `rect` | Top left `x`, `y`, `width` and `height` |
| `path` | `points` as pairs of numbers. Set `closed` for a filled polygon. Choose `curve: "quadratic"` for start, control and end or `"cubic"` for two controls. |
| `outline` | SVG path data in `d`. Optional `x` and `y` translate local coordinates. Set `fill: "none"` for a stroked route. |
| `text` | `x`, `y` and `text`. Optional `fontSize` and `anchor` of `start`, `middle` or `end`. |

Set `strokeWidth`, `dash`, `opacity`, `fill` or `stroke` on a shape. Use the roles `series`, `text`, `muted`, `surface`, `edge`, `rise` or `fall`, a hex color or `none`. Use `background` or `foreground` for a decorative layer. Each receives the placed rows or graph and the plot. A shape can describe a line or a card without reading the chart's theme. The [usual theme and style rules](chart-furniture.md) resolve at paint time. A Plot rule on a numeric `x` or `y` compares the input value, even after a layout moves the mark. In a network, `value` is the link weight or the incident link count for a node. Selection, keyboard focus and legend changes repaint existing geometry.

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

Set `colorBy` and `legendInteraction: "highlight"` to preview a series or lock multiple entries. Nodes use their own series and edges use their source's series. Dispose the link group and then both charts when removing the views.

## Moving from Semiotic 3

| V3 workflow | Semiotic 4 destination | Boundary |
| --- | --- | --- |
| ForceDirectedGraph or a NetworkCustomChart | `mountNetwork` or `Network`. Map `nodeIDAccessor`, `sourceAccessor` and `targetAccessor` to `id`, `source` and `target`. | Use the V3 simulation for force tuning and draggable nodes. A view pan moves all nodes. |
| XYCustomChart or OrdinalCustomChart | `mountPlot` or `Plot`. Map the horizontal field to `x` and the vertical field to `y`. | Use the dedicated distribution mounts for summaries or radial projection. |
| GeoCustomChart | [Projected geographic marks](geo-frame.md#custom-geography) | Projection, clipping and repeated worlds stay with the map. |
| PhysicsCustomChart | [Headless physics](chart-updates.md) | The application still owns the simulation view. |
| Layout configuration, overlays and restyling | Close over typed options in a function. Use a decorative layer or the chart's annotations, styles and linked selections. | Mount HTML controls and React portals in `layer()`. Keep V3 perspective and transition controllers in the application. |

In React, Vue or Angular use the usual `/charts` entry. Put the chart settings in `request`. Keep layout and accessor functions stable and pass changing rows separately as `data`. Use `NetworkRequest<Branch, Route>` or `PlotRequest<Sale>` from chart-feeds to type your callbacks. The `/framework` entry also exports `FeedChartInputs<"network", Branch, Route>` and `FeedChartInputs<"plot", Sale>` for the full set of component inputs. Use `format.x` and `format.y` for numeric plot coordinates and `format.value` for link weights. You can replace a number formatter without running your layout again. The next reading, newly opened table and exported SVG use the current formatter. Semantic cells and snapshots retain the original values. In JavaScript, `push` appends an array or a graph batch. Use `reset` to correct or remove existing records. Call `relayout()` when a layout or mark depends on an external setting. It preserves the data revision, selection and camera. These views retain all rows and update immediately. They support up to 65,536 rows per collection, 131,072 shapes and 262,144 path vertices. The native layouts have the smaller limits above. A malformed layout or mark rejects the proposed frame before replacing the table or selection.

The default renderer is Canvas. Use `{ renderer: "svg" }` for interactive SVG. Call `toSVG()` for a standalone drawing. The JavaScript functions `renderNetwork` and `renderPlot` return SVG, a semantic page and a snapshot without mounting. In Node pass the chart-feeds `dist/rect-view.wasm` bytes as `viewSource` for axes or styling and `dist/network-author.wasm` as `source` for built-in graph layouts. Callbacks run in the host. Native CLI and serialized MCP requests cannot execute them.

[Interactive example](../../../docs/src/v4/CustomChartsExample.jsx) · [Public types](../packages/layout-feed/author-view.d.mts) · [Packed interaction checks](../scripts/check-custom-charts.mjs)
