# Source identity, hit testing and binned brushes

The scatter owner resolves a pointer against one painted revision. The chart handle is local to its owner. Join that handle against the scene’s `sourceMap` or use the semantic mark’s source ID before coordinating selection across charts.

## Pointer selection

`semiotic_chart_core::interaction::SpatialIndex` accepts marks in painter order and returns the last covering mark. It builds a balanced bounding-volume hierarchy over points, rectangles and round-capped straight segments. Query coordinates and stroke sizes use inner-plot CSS pixels. The narrow pass checks the actual shape. Empty, nonfinite and zero-area shapes are excluded. The plot owner applies the clip before querying. Dense overlapping shapes can still require a linear pass.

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

Use one `createLinkedSelection(namespace)` from `@semiotic-experiment/stream-primitives/linked` for charts that refer to the same entities. The scope can be a dataset ID or a relationship explicitly defined by an author. Chart adapters publish `{scope, id}` using the authored ID. The bus accepts strings and safe integer IDs. Numeric 1 and string "1" select different records. Publishing another scope is ignored. A subscriber immediately receives the latest selection, receives its subsequent changes in order, and can unsubscribe on unmount. Reentrant selections run after the current delivery. Repeated selection of an identical ID is silent. Publish `null` to clear the group.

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

This portable identity channel handles a single shared selection. V3 LinkedCharts retains its named selection clauses, multi-user resolution modes and shared legend behavior. Namespaces and source IDs let an adapter join those named selections across retained, static and read-only charts without coupling their component lifecycles.

The index oracle runs in `cargo test -p semiotic-chart-core --lib interaction`. Packed Canvas and static-host browser tests cover painter order, native hits, CSS scaling, clipping, brush snapping and a hit after resizing. The linked package test covers reentrant updates across two consumers.
