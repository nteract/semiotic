# Measuring stability across layout revisions

For an example of preserving landmarks within a shape budget, see [revisiting a weighted partition](visual-literacy.md).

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
