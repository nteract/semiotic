# Annotations on network and physics scenes

The [motion annotation reader](motion-annotations.md) shares this layer. Pass `frame.routeObstacles` from `networkAnnotationFrame` as `obstacles` to protect link strokes without reserving a second copy of the node anchors. A network layout change describes the movement of a drawing. Only a measured trace can describe the motion of an object.

```js
import { loadInteraction, mountMotionAnnotations } from "@semiotic-experiment/static-host"
import { physicsMotionRequest } from "@semiotic-experiment/static-host/frame-annotations"

const reader = await loadInteraction()
const request = physicsMotionRequest(snapshot, {
  source: board, tick: 3, tickMs: 500, kind: "velocity", history: 4
})
const motion = reader.motionAnnotations(request)
const overlay = await mountMotionAnnotations(plot, motion, { motion: "none" })
```

Supply the simulated duration per tick. A body advancing six units to the right every half second has a velocity of twelve units per second to the right. The adapter reads the recorded trace up to the chosen tick and reserves the body radii. It does not treat an optimized final layout as a timed sample. A projected recipe carries its board. Direct simulations require `source`.

Import the frame adapter when painting a network or physics chart. It accepts snapshots from the Rust feed and returns the same measured-annotation input that the line, bar and scatter hosts use. Attach the layer to the connected plot SVG. Its viewBox origin is (0, 0) and its axes use the scene's plot units.

```js
import { createNetworkChart } from "@semiotic-experiment/chart-feeds"
import { mountAnnotationLayer, networkAnnotationFrame } from "@semiotic-experiment/static-host/frame-annotations"

const feed = await createNetworkChart({
  kind: "arc",
  nodes: [{id: "writer"}, {id: "editor"}],
  edges: [{id: "draft", source: "writer", target: "editor", value: 1}]
})
const notes = [{type: "callout", id: "handoff", edgeId: "draft", label: "First draft"}]
const frame = snapshot => networkAnnotationFrame(plot, snapshot, notes)
const layer = await mountAnnotationLayer(plot, frame(feed.snapshot()))

const snapshot = feed.push({edges: [{id: "edits", source: "editor", target: "writer", value: 2}]})
// Paint the latest graph in plot, then update the layer from the same snapshot.
layer.update(frame(snapshot))
```

The application paints the graph and sets the viewBox to the selected scene's dimensions. Optimal graph profiles need `includeScene: true`. On disposal call `layer.dispose()` and `feed.dispose()`. Use a stable annotation `id` so side preferences carry from one update to the next.

- **Network nodes.** `nodeId` and the v3 spelling `pointId` locate the node's projected center. The resolver handles native circle, rectangle and arc nodes.
- **Network links.** `edgeId` accepts a rendered link ID or a contributing source record's ID for an aggregate cell or ribbon. A stroke anchor lies halfway along its SVG path in path-local units. A filled mark uses its bounding-box center when that point is inside the fill. Otherwise the anchor lies on the painted boundary. The projection applies the native SVG transform. For a fading circular return set `part: "in"` or `"out"`. The default chooses the first matching segment in scene order. An absent source hides its note.
- **Protected marks.** Disk and rectangular node bounds, filled-path bounding boxes and short sections of stroked routes become obstacles in the shared Rust placement computation. A bounding box can include the hollow center of a ring or empty space around a ribbon. The proof describes the supplied boxes. Measure custom furniture or guides separately and append their rectangles to `frame.obstacles` when they also need protection.
- **Moving physics bodies.** `bodyId` and `pointId` follow the same disk across snapshots. Each disk's bounding square is an obstacle. Recipe snapshots include their board and body list. A direct `StreamPhysicsFrame` report stores positions in source order. Supply its current board dimensions and ordered body IDs/radii via `source`. A stale list with the wrong body count is rejected. Use `tick` to annotate a sampled simulation state. Omitting it uses the optimized placement.

```js
import { mountAnnotationLayer, physicsAnnotationFrame } from "@semiotic-experiment/static-host/frame-annotations"

const notes = [{id: "moving", bodyId: "probe", label: "Sensor A"}]
const at = tick => physicsAnnotationFrame(plot, feed.snapshot(), notes, {source: board, tick})
const layer = await mountAnnotationLayer(plot, at(0))
layer.update(at(3))
```

Both adapters accept the shared label, text, callout, frame text, widget, enclosure, highlight, bracket, threshold and band shapes. Coordinate fields are plot units, with y increasing downward. Keep one optional `sticky` map per chart instance when using the sticky anchor mode. A `GeoFrame` can supply the shared layer with points and obstacles from the application's own geographic projection. The native projection, glyph geometry and map navigation in the v3 geographic frame still require v3. The mounted v4 bar profile resolves vertical category/value anchors. The horizontal, radial and custom ordinal projections still require v3. Physics barriers and sensors affect simulation contacts in v3. The v4 annotation adapter rejects these roles. V3 React SVG rule callbacks and browser-generated glyphs need an application adapter. [V3 geographic anchor collector](../../../src/components/stream/geoAnnotationAnchors.ts) · [V3 ordinal overlay](../../../src/components/stream/OrdinalSVGOverlay.tsx) · [V3 physics annotation and collider rules](../../../src/components/stream/physics/PhysicsAnnotations.ts) · [Packed browser verification](../scripts/check-frame-annotations.mjs)
