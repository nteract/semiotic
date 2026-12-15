# Choosing tick labels in Semiotic 4

The measured axis profile answers an author’s question: which of my requested labels can I show, with my formatting, at this font and width? It returns the winning labels in input order, the chosen presentation and an exact score for the alternatives it considered. The browser review lets you change the width, inspect a selected mark, rotate labels, protect endpoints and switch between formatting against the full axis and formatting against just the visible ticks. [Review](../examples/axis-labels/index.html)

## Set ticks on a mounted chart

On a chart-feeds mount with a numeric axis, such as a bubble or grouped bar chart, pass `axes: { y: { ticks: [0, 25, 50, 75, 100] } }` in the chart request to choose candidate values. Use `ticks: 6` to request a grid of roughly six round values. To print units, supply `format.y` for the bubble chart’s y coordinate or `format.value` for the grouped bar’s measured value. Rust fits the formatted labels to the available space. [Numeric tick requests and example](chart-furniture.md#ticks-a-request-asks-for)

The adapter below is for a host that draws and measures its own axis. Its `tickValues`, endpoint requirements and rotation controls belong to that API.

## Try the two drawings

Open `axis-labels.html` from the `semiotic-4-axis-labels` CI download. The sibling `axis-labels-v3-comparison.html` shows the released Semiotic 3.15.1 LineChart and the selected labels on that same chart. Both run offline. To run the editable review from this experiment directory:

```sh
cargo build --locked --release -p semiotic4-static
cargo build --locked --release --target wasm32-unknown-unknown -p semiotic-static-wasm
npx --no-install vite preview --outDir . --host 127.0.0.1 --port 4182 --strictPort
```

Open `http://127.0.0.1:4182/examples/axis-labels/`. On the comparison fixture, eleven ticks sit 40 pixels apart. The endpoints and the long label at 40 stay in both drawings. The released chart kept three labels. With the original text elements, positions and eight-pixel gap, nine fit, and Lean checks that ten cannot. The check obtains text from the actual released renderer, measures it in Chromium, and replays the selected labels on the original 400-pixel axis. [Comparison script](../scripts/check-axis-v3.mjs)

## Author settings

| Setting | Effect |
| --- | --- |
| `tickValues`, `ticks` / `tickCount`, `extent` | Explicit values take precedence. Otherwise a scale supplies the nice ticks or the host interpolates the requested exact endpoints and interior values. A band scale uses its category centers. The existing count hint, plot-size caps and reversed ranges apply. Rounded bounds come from the constructed scale. |
| `tickFormat`, chart formatter | Numeric, category and Date values retain their types. A horizontal contextual formatter receives its index and the numeric values of the surviving ticks. Vertical formatters receive the value only. Blank formatted strings do not earn coverage. |
| `tickAnchor: "edges"` | Turns horizontal edge labels inward or aligns vertical edge baselines. Automatic survivor formatting measures the first and last labels of each actual proposal. |
| `includeMin`, `includeMax` | Require labels at the domain ends when those candidates are present. On generated continuous axes the host inserts requested endpoints. An explicit `tickValues` array controls which values exist. |
| `autoRotate` | Permits a second presentation on a horizontal axis, +45° at the top or −45° at the bottom. Both the font and the anchor are measured at each permitted angle. |
| `landmarkTicks` | Use the author’s predicate or calendar boundaries. The host can give these labels a larger font or weight and measures that styling before selection. |
| `gap` | Minimum along-axis clearance between two selected label boxes, in logical pixels. Default 4. |
| `landmarkBonus`, `endpointBonus` | Extra points for retaining a landmark or domain endpoint. Defaults 2 and 0. Use a bonus for a preference or an endpoint requirement for a hard constraint. |
| `rotationPenalty` | Price of turning the whole axis, in ordinary label points. Default 1. |
| `formatContext` | `"auto"` accounts for callbacks, landmarks and anchors that can change with surviving ticks. `"fixed"` freezes their presentation on the original candidates. `"survivors"` explicitly requests reformatting on each proposal. |

The objective is **retained weight minus the price of the chosen presentation**. A normal label earns one point. Endpoints and landmarks can earn both bonuses. Ties favor more labels, then the earlier declared plan. An unrotated plan comes first for each grid. If protected labels collide in every admitted plan, the author gets a diagnostic. The solver never silently drops a required label. Text measurement uses the same font, weight, baseline, anchor and rotation as the final drawing. Recompute after font loading, viewport, formatter or scale changes.

The default Rust scatter, line and bar renderers also call the solver. Numeric axes retain their existing endpoint and midpoint candidates, with the established single-minimum fallback on a narrow plot. The fixed bar renderer optimizes the number of categories shown at a ten-pixel gap using its static font-width budget. Every category remains in the data table. This path works during server rendering. Browser measurement gives a separate guarantee for the actual loaded fonts.

## Integrating a measured axis

The adapter takes a constructed scale (linear, time, log or band) or an array of projected ticks. Keep the semantic tick values and projected pixels on the host. Only measured interval endpoints, weights and constraints cross into Rust. The result references the exact text and presentation which were measured.

```js
import { layoutAxisLabels } from "../packages/axis-labels/layout.mjs"
import { svgLabelBounds } from "../packages/axis-labels/measure.mjs"
import { createAxisSolver } from "../packages/axis-labels/solver.mjs"

const bytes = await (await fetch(wasmURL)).arrayBuffer()
const solve = await createAxisSolver(bytes)
await document.fonts.ready

const decision = layoutAxisLabels({
  solve, scale, size: plotWidth,
  axis: { orient: "bottom", tickValues, tickAnchor: "edges", includeMax: true, autoRotate: true },
  gap: 8, landmarkBonus: 2,
  measure(label) {
    // The chart supplies mountTick. Use its regular text painter for both steps.
    const node = mountTick(measurementGroup, label)
    const { left, right } = svgLabelBounds(node, measurementGroup)
    node.remove()
    return { start: left, end: right }
  }
})
for (const label of decision.labels) mountTick(visibleGroup, label)
```

For a vertical axis, take `top` and `bottom` from the measured bounds. Measurements round outwards to 1/64 of a logical pixel, and the minimum gap rounds upwards. Thus a pair that fits the integer model also fits its contained boxes at the requested gap. The profile accepts textual formatter output. Rich React nodes, text strokes, halos, multiple rows, neighboring axes, clipping boundaries and nonuniform 2D intersections require their own measured envelopes or constraints. A static character estimate does not certify a particular installed font. [SVG measurement](../packages/axis-labels/measure.mjs) · [Author adapter](../packages/axis-labels/author.mjs)

## What the optimum covers

With fixed labels, every subset of every supplied plan participates. On an unconfigured continuous nice axis using fixed labels, the high-level adapter can compare the default grid with smaller tick-count hints from the same scale. Explicit values, counts and exact extents stay authoritative. The finite set of positions and the author’s objective define the guarantee. Visually even spacing, nicer number choices beyond those grids, and how fast people read an axis are separate questions. Talbot, Lin and Hanrahan explore a broader scoring system for tick generation, formatting and legibility. [Primary paper](https://justintalbot.com/publication/extension-of-wilkinson/)

A contextual formatter may print a year only on the first surviving date. Removing a different date can change that text and its width. The host therefore reformats, remeasures and scores *complete visible sequences*. Small instances cover every subset respecting the pins (`all-subsets`). For example, five optional candidates and two possible angles yield 64 plans. The host also checks the aggregate measurement budget. Larger inputs consider regular strides and offsets, protected endpoints, and proposals from the fixed-width solver (`regular-subsets`). An optimum in this mode applies to those measured sequences. Each retained label keeps the string and anchor used in its winning sequence. Contextual callbacks must give repeatable results for the same inputs.

For each plan the solver considers labels in order of their interval ends. It can skip the current label or add it to the best earlier selection that leaves the required gap. Hard requirements rank first, then retained weight and count.

When both starts and ends are nondecreasing, each successive label can use at least as many earlier intervals as its predecessor. One forward scan finds the compatible prefixes in O(n) time, even for overlapping labels with different priorities. For irregular intervals the solver sorts by end and uses binary search, taking O(n log n) time. Both paths use O(n) memory and return indices in input order. An already separated axis in either direction takes a linear pass. Equal-weight optional labels can be selected in earliest-finish order.

The Rust wire admits 64 plans, 50,000 labels per plan, 65,536 in total, and 8 MiB of JSON. [Rust solver](../crates/chart-core/src/axis_labels.rs) · [Request schema](axis-labels.schema.json)

Lean proves feasibility and optimality for every finite well-formed sorted input under this model. It also checks how the plans, priorities and tie rules combine. A particular result gets a certificate when replayed against its request. The verifier binds both byte strings by SHA-256, verifies the returned input indices, score and constraints, and runs the proof through Lean and the independent nanoda kernel. One fixture with 64 ticks in reverse order has 2⁶⁴ possible subsets. Its certified best choice keeps 32 labels at a weight of 130. The verifier also rejects fabricated scores, missing pins, overlapping selections, wrong tie winners and false claims of infeasibility. [General theorem](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/axis/AxisLabels.lean) · [Replay bridge](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/axis/check_axis_labels.py)

Use the measured request from the review download as input to the native solver.

```sh
target/release/semiotic4-static axis-labels < axis-measured/request.json
```

For offline replay, prepare the pinned runtime workspace in the math lab and run its checkers. [Lab setup](https://github.com/nteract/semiotic-math-lab#reproduce-the-laboratory) · [check_axis_labels.py](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/axis/check_axis_labels.py)
