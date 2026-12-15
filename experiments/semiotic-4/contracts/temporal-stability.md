# Measuring stability across layout revisions

Follow a subject across checkpoints or a series of observations in one snapshot with [motion annotations](motion-annotations.md).

For an example of preserving landmarks within a shape budget, see [revisiting a weighted partition](visual-literacy.md).

## Compare two readings of a mounted chart

Did the reader’s landmarks move, did the data change, or did the chart get a new dataset? All 52 interactive mounts expose the same measurement through the static host. Keep the interaction reader and take two checkpoints of the same chart.

```js
import { loadInteraction } from "@semiotic-experiment/static-host"

const reader = await loadInteraction()
const before = await reader.captureLayout(chart)
await chart.push(nextReading)
const after = await reader.captureLayout(chart)
const change = reader.layoutStability(before, after)
console.log(change.matched, change.unchanged, change.maxDisplacement)
console.log(after.coincident, after.firstCoincidence)
```

Use the update method supported by your chart. A checkpoint can also bracket a resize or a theme change without a new data revision. Compare `plotChanged` alongside the distances. Measurements use the plot’s own coordinates and exclude the outer margins. A circle contributes its bounding square. A path can expose a representative point, a network a node anchor and a matrix one reading for two mirrored cells. This measures the geometry the chart declares for navigation. It does not sample every painted pixel or intermediate animation frame.

- `plotted` counts readings with geometry. `omitted` counts rows without it. `coincident` counts extra readings sharing an exact center. Three readings there contribute two. Inspect the first pair of IDs in `firstCoincidence`. A shared center can be meaningful, for instance when two journeys begin together. Distinct centers can still overlap.
- `unchanged` counts identical boxes among matched IDs. A change of value inside a fixed cell can leave the geometry unchanged. To follow people across groups or charts, use [record continuity](continuity.md).
- `reset` means the dataset generation changed. All previous marks exit and all current marks enter, including IDs with the same spelling. Numeric and text IDs are distinct.
- `captureLayout(chart, { pageSize: 100, signal })` accepts pages of 1–512 readings. It rejects duplicate IDs, broken pagination, a changing revision or plot, and a presentation held on an earlier revision. A restyle during capture also invalidates it. A new font can move words without changing the data or plot. Hover and focus alone leave a capture valid. If you wrap a chart, forward its live `geometryRevision` getter along with `state()` and `semanticScene()`. Wait for a stable presentation and capture again. Checkpoints belong to their reader and chart instance.

Capture is opt-in. The reader indexes the two sets by ID and sends only changed pairs to Rust in bounded batches. Retaining a checkpoint retains its boxes. Release checkpoints when you finish comparing them.

## Compare native layouts or supplied footprints

Load the shared API with `const interaction = await loadInteraction()`, then call `interaction.networkStability(previous.scene, next.scene)` for network and treemap outputs containing rectangular or circular nodes. Pass the selected candidate’s scene for ranked layouts. Node IDs must be unique in each scene. The adapter converts a rectangle’s top-left, dimensions or a circle’s center and radius into a bounding box. Both reports must use the same coordinate system for distances to be comparable.

The shared Rust operation also accepts arbitrary mark footprints through `stability(before, after)`. A footprint is `{ id, x, y, width?, height? }` with a top-left origin. A point has zero width and height. Numeric IDs in this wire format are unsigned 32-bit integers. A text ID with the same spelling is distinct. Dimensions must be nonnegative. Duplicate IDs, invalid geometry and nonfinite results reject the observation.

| Field | Meaning |
| --- | --- |
| `matched`, `entered`, `exited` | Counts from the intersection and two differences of the source ID sets |
| `totalDisplacement` | Sum of Euclidean center movement over matched marks, in chart units |
| `maxDisplacement` | Largest individual center movement, zero for an empty intersection |
| `totalAreaChange` | Sum of absolute changes in bounding-box area over matched marks, in square chart units |

A stationary leaf that changes size can have zero displacement and positive area change. A leaf added by a streaming update contributes to `entered`. An animation frame may be compared with another sampled frame if both supply their displayed footprints. The metric can also be applied to committed before/after geometry to avoid counting intermediate interpolation.

The fixed graduation corpus retains its stricter identity, legibility, quality and p99 criteria. A small displacement alone cannot certify a legible or optimal layout. `packages/static-host/interaction.test.mjs` computes authored-to-optimized displacement independently from the network and treemap fixture centers, then compares the result with the compiled Rust operation.
