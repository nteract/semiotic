# Source identity, hit testing and binned brushes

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
* Use plain objects for clauses and numeric timestamps for dates. The v3 selection store also handles Date objects and aggregate coverage metadata. V4 accepts source rows directly. For multi-entry highlighting that leaves the rows intact, see [linked legends](#linked-legends).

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

* Omit `members` for a chart that [retains contributor IDs](continuity.md#which-records-follow-a-mark). For a bar without a published trace, you can keep the IDs in a private map and pass `members: row => byRegion.get(row.id)!`. Use `"id"` when each mark ID identifies one original record. For other views, return an array of IDs for each drawn `LinkRow`. The callback receives the mark ID, row index, cells, shape and any reading details. Return `[]` to exclude a mark. Hovering an excluded mark leaves a pin visible. Missing mappings fail explicitly. Numeric and string IDs stay distinct. For a statistic, use the actual contributors to that reading, including ties. Sankey and chord use incident transfer IDs by default. Supply a mapping to follow a different unit such as trips inside an aggregated transfer.
* Hover and keyboard focus preview a mark. Selection pins its current records. A preview temporarily takes precedence. Pass `selection: false` for application-controlled pins. Use `pin(origin)` and `preview(origin)` with a view name and mark ID, or pass `null` to clear either one. Highlighting leaves local selection, hit testing, chart styles and totals intact.
* Read `links.state()` or supply `onChange` for the source, kind, original members and matches. Each match includes the target view, mark ID, relation and distinct counts (`shared`, `total`, `sourceTotal`). For design systems, override any combination of stroke, strokeWidth, dash, opacity and halo by relation or supply a function of the match. For example, `links.setStyles(mark => ({ strokeWidth: mark.view === "orders" ? 4 : 2 }))` changes emphasis by view. Use concrete Canvas colors for stroke and halo. Resolve CSS variables to color values before passing them in. Call `links.setStyles({})` to restore defaults. Independent attachments keep their own outlines and table descriptions until cleared or disposed.
* Hovering and selection reuse the index. Automatic updates reuse unchanged views. A pin keeps its original records if a bin gains members, while a preview reads the new bin. Replacing the source generation retires its pin. A paused chart keeps its displayed readings until it presents the replacement.
* For coordinated changes call `links.suspend()`, update the charts and mappings, then `await links.refresh()`. An explicit refresh rereads the mappings. If another chart changes during the read, the promise follows the latest attempt through publication or failure. Reapply an application pin to follow a changing category. A pin can be captured during a sibling refresh. If the source itself has changed, wait for `refresh()` before calling `pin()` so its displayed records are indexed. An awaited refresh rejects on failure. Supply `onError` for automatic refresh failures without an awaiting caller.

The [packed browser checks](../scripts/check-cross-highlights.mjs) link every mounted chart type in both directions. Headless layouts have no interactive surface. The overlay follows committed geometry and does not interpolate intermediate animation frames.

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

### Linked legends

On the [regional dashboard](../../../docs/src/v4/RegionalComparison.jsx), hover North to see its orders in all five charts. Click North to lock those highlights. Preview South, then click to add it. Correct the refund with only North locked. North now highlights six orders and the refund belongs to South. Clicking a locked entry releases it. Touch and keyboard work too.

The [13 categorical chart legends](chart-furniture.md#follow-a-series) join automatically with `legendInteraction: "highlight"` and `linkCharts`. For any linked chart without an interactive key, give one view a separate `legend`. A shared key needs just one container. Give it the categories and map each reading to the appropriate label.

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
* In `links.state()`, `locks` lists locked origins and `legendMatches` reports relationships separately from chart `matches`. A legend origin or match has `legend: true` and its `id` is the key label. A matching button exposes `data-link-relation` and an accessible description. Only a local lock presses it. The same `styles` overrides apply to its underline and linked marks.
* `links.dispose()` removes the separate toolbar and detaches listeners and linked styles from built-in keys. Dispose the linked group before its charts.

The index oracle runs in `cargo test -p semiotic-chart-core --lib interaction`. Packed Canvas and static-host browser tests cover painter order, native hits, CSS scaling, clipping, brush snapping and a hit after resizing. The [linked package tests](../packages/stream-primitives/primitives.test.mjs) cover reentrant updates and the installed JavaScript entry. The [ledger replay](../../../docs/src/v4/regionalOrders.test.js) compares the 3.x predicate with the same orders used by the [browser checks](../../../scripts/lib/check-v4-transactions.mjs).
