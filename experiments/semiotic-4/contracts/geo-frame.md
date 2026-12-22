# GeoFrame and geographic charts

A place can be a shape on one map, the endpoint of a route on another and a point on a travel-time diagram. Keep the IDs. Change the projection or the question. Keep the facts behind every reading available to a keyboard, a table and a chart answer.

## One frame for several layers

```js
import { mountGeoFrame } from "@semiotic-experiment/chart-feeds"

const map = await mountGeoFrame(container, {
  title: "Ferry crossings",
  description: "Two piers on opposite sides of the date line",
  plot: { width: 640, height: 360 },
  fitPadding: 0.1,
  zoomable: true,
  pointLabels: true,
  data: {
    points: [
      { id: "west", position: [170, 0], value: 4 },
      { id: "east", position: [-170, 0], value: 16 }
    ],
    lines: [{ id: "trip", from: "west", to: "east", value: 90 }]
  }
})

map.select("trip")
map.push({ points: [{ id: "east", position: [-169, 1], value: 24 }] })
const page = map.semanticScene()
const stop = map.subscribeView(view => console.log(view.center, view.zoom))
// When finished
stop()
map.dispose()
```

The React, Vue and Angular adapters export `GeoFrame` under their `/charts` entries. Pass the same `request` and `data` used by the [ordinary chart components](chart-furniture.md). The Angular selector is `semiotic-geo-frame`. Omit data to start empty. The first populated update fits the map unless a view was supplied or the reader has already moved the camera.

Use `createGeoFrame(request, { source })` for a headless owner. Pass the compiled chart-solvers WebAssembly module or its bytes as `source` in a process without a browser URL loader. It accepts the plot, title, source layers and projection settings. The mounted owner adds Canvas, [theme and intent](chart-furniture.md), navigation, an accessible data table, selection and [answer annotations](chart-communication.md).

## Geographic inputs

Coordinates are [longitude, latitude] in degrees, longitude from −180 to 180 and latitude from −90 to 90. Use a distinct, nonblank string ID for each record across all layers. Labels default to IDs. Measured values must be finite with absolute value at most one trillion.

| Layer | Input | Reading |
| --- | --- | --- |
| `areas` | An array of regions with `rings` for a polygon or `polygons` for a multipolygon. The first ring of each polygon is its exterior. Close each ring by repeating the first coordinate. | A shared value ramp colors measured regions. Unmeasured regions are neutral. Holes use even-odd fill. |
| `points` | Sites with `position` or `lon` and `lat`. | Area is proportional to a nonnegative value. A site without a value gets a fixed dot. |
| `lines` | Routes with `from` and `to`, or `source` and `target`. Endpoints and optional `via` waypoints can be coordinates or site IDs. | Great-circle segments follow the order supplied. Width is proportional to a nonnegative amount. Unweighted routes use a fixed stroke. |

Zero-size symbols and zero-width routes have table rows without painted marks. The endpoints of an antipodal route need a waypoint to choose a path. Supply valid polygon topology. The solver checks closure and longitude bounds, and rejects polar winding. It does not repair invalid polygons.

### Joining GeoJSON

The `areas` layer also accepts a GeoJSON FeatureCollection of Polygon and MultiPolygon features. Use `feature.id` or `properties.id`. Integer IDs become strings. Names and values come from `properties.name` and `properties.value` when present. To join another measure, use the helper below.

```js
import { geoAreas, mountChoropleth } from "@semiotic-experiment/chart-feeds"

const areas = geoAreas(features, [
  { id: "north", value: 0 }, { id: "south", value: 72 }
])
const regions = await mountChoropleth(container, {
  data: areas,
  geo: { zoomable: true, fitPadding: 0.08 }
})
```

A supplied value table replaces feature values. Unmatched features stay unmeasured, duplicate IDs fail, and a measure without a feature fails. The zero in the example stays in the color scale.

## The five map charts

The original [solver mounts](chart-solvers.md) retain their requests and complete-frame updates. Supply a `geo` object to opt into a shared viewport and source-level readings. It can carry `context` with additional layers, the projection, initial view, fit padding, tile settings and `zoomable`. Only supply the primary layer once.

| Public mount | Component | Primary data in geographic mode |
| --- | --- | --- |
| `mountChoropleth` | ChoroplethMap | Areas or GeoJSON |
| `mountProportionalSymbolMap` | ProportionalSymbolMap | Points |
| `mountFlowMap` | FlowMap | Lines. Put named endpoints in `geo.context.points`. |
| `mountTileMap` | TileMap | `{ center, zoom }`. Updates move the camera. |
| `mountDistanceCartogram` | DistanceCartogram | `{ origin, rows }`. Each site’s value is its travel cost. Remount for a new origin. |

A distance cartogram uses the initial bearing to each site and scales radius to the travel cost. Four equally spaced rings reach the maximum cost. Optional links run straight between named sites. Geographic outlines and map tiles have no valid position in this cost space. Pan, geographic projection and inverse lookup are unavailable here.

## Custom geography

`mountGeoCustomChart` and the three adapters’ `GeoCustomChart` let a layout replace the projected geometry. The Baltic example uses stems to show daily boardings. A reader can select either a stem or its dot to follow the same port across views.

```js
import { mountGeoCustomChart } from "@semiotic-experiment/chart-feeds"

const ports = await mountGeoCustomChart(container, {
  data: { points: [{ id: "Tallinn", lon: 24.75, lat: 59.44, value: 430 }] },
  layoutConfig: { pixelsPerPassenger: 0.05 },
  layout({ points, scales, config }) {
    return { nodes: points.flatMap(({ id, position, value }) => {
      const [x, y] = scales.project(position)
      const top = y - value * config.pixelsPerPassenger
      return [
        { id, shape: "path", points: [[x, y], [x, top]], stroke: 3 },
        { id, shape: "point", x, y: top, radius: 5 }
      ]
    }) }
  }
})
```

The synchronous function receives copies of the normalized `points`, `areas`, `lines`, visible `nodes`, `dimensions`, `view` and `config`. The `scales` object provides `project` and `invert`. Return points, paths or polygons with `rings` in logical plot pixels. Each node must name a source ID. A path for a route gets a direction arrow. Other paths act as leaders. Geometry is clipped to the plot. The frame calls the function again on data, view and size changes. An invalid result rejects the update. Use `layout: "identity"` for the standard projections. The callback runs locally and cannot be serialized. Raw SVG overlays and selection-specific style callbacks from v3 are outside this API.

## Native snapshots

Use `version: 1`, `chart: "geo-frame"`, a `plot` and the same geographic `data`. A camera `view` freezes a pan or zoom. Omit it to fit the data. The renderer supports Mercator and equirectangular projections, route arrows, distance cartograms, point labels and the offline tile grid. It never requests remote imagery. Native point labels use bounded text widths, so a browser with different fonts can choose a different free space.

For `chart: "geo-custom-chart"`, pass `layout: "identity"` or a fixed `layout` such as the one below. This form also works in the browser.

```json
{
  "version": 1, "chart": "geo-custom-chart", "plot": {"width": 320, "height": 180},
  "data": {"points": [{"id": "pier", "position": [8, 30], "value": 4}]},
  "layout": {"nodes": [
    {"id": "pier", "shape": "path", "points": [[140, 130], [140, 80]], "stroke": 3},
    {"id": "pier", "shape": "point", "x": 140, "y": 80, "radius": 9}
  ]}
}
```

The stem and dot share one reading. Node coordinates are plot pixels and remain fixed when the camera changes. For a moving map, use a browser callback and send its returned `{ nodes }` for the chosen snapshot. Each node must refer to a source ID. The renderer clips geometry and rejects unknown IDs, invalid coordinates and raw SVG.

## Navigation and tiles

Use `pointLabels: true` to draw names beside the symbols and travel costs beside cartogram sites. The frame tries positions clear of symbols, labels and route lines. It skips labels without room, on plots narrower or shorter than 100 pixels, or with more than 256 visible symbols. The source table keeps every name.

Choose `mercator` (default) or `equirectangular`. Mercator clamps near ±85.05113°. The equirectangular projection accepts polar points and ordinary closed areas. Its great-circle routes must remain within the solver’s Mercator latitude range. A map starts fitted across the smallest longitude interval covering its pieces. `fitPadding` is a fraction in [0, 0.5). To set the camera explicitly, pass `view: { center: [20, 58], zoom: 5 }`. The world width is 256 × 2 raised to zoom in logical pixels. Zoom can be fractional from −8 to 22.

- Call `project([lon, lat])` and `invert([x, y])` in logical plot pixels. Longitude wraps. `setView(view)`, `pan(dx, dy)`, `zoomBy(delta, anchor?)`, `fit()` and `resize({ width, height })` change the presentation while preserving the source revision.
- When `zoomable` is true, drag to pan, use the wheel to zoom at the pointer or press plus and minus to zoom at the center. Alt and the arrow keys pan. Zero fits every record. Arrow keys traverse visible records, Enter or Space selects one, and Escape dismisses a tooltip.
- Use `tiles: true` for an offline XYZ grid. For images, supply a trusted `tileURL` template with `{z}`, `{x}` and `{y}` and a `tileAttribution` string. The provider receives requests only when configured. A wrapped tile has one image across world copies. Failed images leave the grid visible. Tiles require Mercator.

## Streaming and evidence

`GeoFrame.push` upserts by ID and accepts `remove: ["id"]` alongside the layers. Retire a point and its dependent routes together. Invalid coordinates, duplicate updates or unresolved links reject the batch before replacing the accepted source. `reset` replaces the full source. Named chart mounts keep their complete-update convention. A map retains the current camera as measurements arrive. Use `fit()` when a new extent should become the focus.

A split route or archipelago has one row and one selection across all painted pieces. `semanticScene(offset, limit)` reports geographic records, including records outside the view with null shapes. Visible points expose centers and radii. A line or region exposes a bounding rectangle for a visible piece. Route bounds include the stroke and stop at the plot edges, so horizontal and vertical routes remain available to the continuity reader. Pointer tests use the actual paths. Distinct measured layers receive layer labels in the combined table to avoid comparing unrelated units as a single measure. The table, focused cells and tooltips use `format.value` for measured values, including zero. Layer labels stay in the table and focused cells. The original numeric values stay in `snapshot().rows`.

`semanticFrames()` describes facts common to the records in each populated layer. `readingMarks()` gives [continuity](continuity.md) the visible IDs, member IDs, geographic references and applicable measurement and route bindings. The communication registry includes the frame with `chartCapabilities({ includeFrames: true })`.

The frame retains at most 2 MiB of normalized source data. Each [Rust solver](chart-solvers.md) also applies its own bounds, including 4,096 sites and 1,024 route segments. Viewport expansion is bounded to 65,536 marks and 262,144 projected vertices. Updates draw immediately. Globe rotation, additional v3 projections and particle motion remain outside this implementation.
