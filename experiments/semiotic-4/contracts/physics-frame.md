# Physics charts

Use motion to explain how an observation joined a group, how a late event changed a window, or where an ingredient went. Start with the question you want a reader to answer while the chart is at rest.

- Use [Gauntlet](/charts/gauntlet-chart) to see how each gate removes one matching attachment from each project. Repeated risks need repeated gates. Viability starts at 75 and drops eight points per remaining attachment, to a minimum of zero.
- Choose [Crucible](/v4/reference/adapters?sample=crucible) to account for ingredients, products and loss. In the bronze example, nine units of copper plus four of tin produce twelve units of bronze and one unit of loss. The three units of stock remain separate. Pass the same recipe to `crucibleView` to replay one combine of up to six positive ingredient lots and 64 units with `mountPlot`. Use `frame(0)` for the initial charge and `frame(1)` through `frame(4)` for the vessel phases. Product and loss come from the supplied ledger. A bead is one unit, with no attribution of lost material to a specific input.
- Use [Unit Pile](/v4/reference/adapters?sample=pile) to show full and partial units. Use [Galton Board](/v4/reference/adapters?sample=galton) to stack measured observations in equal bins. An observation on the upper endpoint goes into the final bin. These arrivals replay data. Choose **Simulate peg turns** for a separate seeded sample. `galtonView` replays the turns from Rust’s `galton-sample` with one fewer peg row than bins. This simulates independent decisions at the pegs, without modeling contact forces.
- Use [Event Drop](/v4/reference/adapters?sample=events) when event time and arrival order differ. The fourth reading occurred at tick 9. Its window covers ticks 0 through 9. At arrival the watermark had reached 10, so the window was already closed. The replay counts that late reading in its original window. The motion model can separate late arrivals into a holding area. Both preserve the event ID, its window and its late status.
- Choose [Collision Swarm](/v4/reference/adapters?sample=swarm) to separate coincident measurements while keeping their measured x positions. Vertical separation in a group has no quantitative meaning.
- Use [custom drops](#custom-drops) when a row has a destination you can name. Use [constrained placement](#constrained-placement) when the admissible positions depend on the observation.

## Custom drops

[Try the library returns](/v4/reference/adapters?sample=custom). One bag makes one mark. The height is the number of books inside. The North slot stays visible even though nobody used it.

```js
import { dropView, mountPlot } from "@semiotic-experiment/chart-feeds"

const view = dropView({
  columns: ["Lobby", "North", "South"],
  yLabel: "Books returned",
  data: [
    { id: "bag-1", column: "Lobby", amount: 2 },
    { id: "bag-2", column: "South", amount: 1 },
    { id: "bag-3", column: "Lobby", amount: 3 }
  ]
})
const chart = await mountPlot(element, { ...view.request, title: "Library returns" })
chart.reset(view.frame(2))   // Show the first two bags.
chart.reset(view.frame(2.5)) // The third is a quarter of the way down.
chart.reset(view.frame(3))   // The final table and drawing agree.
```

Give each observation a unique string `id`, a `column` from the ordered list and optionally a `label`. Amounts are nonnegative safe integers and default to one. A measured zero draws a line. Each column total must also be a safe integer. You can supply up to 4,096 rows and 4,096 distinct column names. For your own symbols, use the [Plot mark callback](custom-charts.md#plot) on the request. Keep the hit area aligned with the drawing.

`frame(n)` works on custom drops and on the unit pile, binned observations and event windows returned by `settledView`. An integer reveals the first n items in order. A fractional step moves only the next item. Drops travel under constant acceleration. Parcels rebound once on landing. The scales use the full batch. The moving item already has a table row and counts toward its destination. Call `reset` with another frame to seek, and `dispose` when finished. The chart opens complete. The gallery offers a scrubber and a step button and skips falling motion when reduced motion is requested.

## Constrained placement

A custom placement starts with a measurement, a target position and a small set of allowed alternatives. For instance, two instruments may report the same minute. Keep x fixed at that minute and let each instrument move above or below its target. Keep reporting the original minute even if the optimizer chooses another offset.

```js
import { createPhysicsChart, mountPlot } from "@semiotic-experiment/chart-feeds"

const readings = [{ id: "North", minute: 12 }, { id: "South", minute: 12 }]
const data = readings.map(({ id, minute }) => {
  const x = 20 + 10 * minute
  return { id, radius: 8, start: { x, y: 90 }, target: { x, y: 90 },
    sites: [{ x, y: 70 }, { x, y: 110 }], velocity: { x: 0, y: 0 }, fixed: false }
})
const owner = await createPhysicsChart({
  version: 1, priority: "separation", budget: 100,
  recipe: { chart: "PhysicsCustomChart", spec: { gravity: { x: 0, y: 0 }, data } }
})
const { report } = owner.snapshot()
owner.dispose()
const centers = new Map(data.map(({ id }, i) => [id, report.optimized.positions[i]]))
const chart = await mountPlot(element, {
  data: readings, label: "id", x: "minute", y: () => "Arrival",
  axes: { x: { extent: [0, 28], label: "Minute" } },
  layout: ({ rows, plot }) => rows.map(({ id, x }) =>
    ({ id, x, y: centers.get(id).y * plot.height / 180 }))
})
```

The custom recipe uses a 320 by 180 board. Keep the complete disk within its board at the start and at every site. Inspect the score before relying on a separation. A crowded board can still overlap. The plot uses the original readings for hover, keyboard navigation and the data table. The drawing alone uses the vertical offsets. Recheck spacing at the actual display size.

## Design sources

[Visual Sedimentation](https://romain.vuillemot.net/publis/infovis13-visual-sedimentation.pdf) motivates linking each arriving token to its aggregate. [Atom](https://www.microsoft.com/en-us/research/publication/atom-a-grammar-for-unit-visualizations/) describes composing layouts over individual data items. Here an identified unit, its placement and its drawing can be changed separately. [Watermarks in Stream Processing Systems](https://www.vldb.org/pvldb/vol14/p3135-begoli.pdf) describes progress in event time. The example explicitly chooses the window end as the cutoff and retains late readings. These papers inform the examples. They do not establish that animation improves any particular reading task.

## Integer disk model

Measured recipes may contain up to 4,096 Unit Pile data rows, including zero-valued records. Each simulation must produce 1–64 bodies. Other chart-specific bounds still apply, including the limit of eight category columns.

The Rust frame maps identified disks to an integer board, advances a deterministic trajectory, then searches for legible presentation positions. The two stages are independently inspectable. Scrubbing the trajectory shows the physical model. Selecting a placement shows a possible presentation of the same disks and their chart targets.

Build it from `experiments/semiotic-4` with `cargo build --release --locked -p semiotic4-physics`. The binary is `target/release/semiotic4-physics`. It reads one request from stdin. Its default mode runs a canonical frame. The `chart` mode compiles supported chart rows into that frame and `project` also emits chart-specific context and semantics. Body order is stable across the canonical request, every tick and every placement.

## A reading without motion

Motion can explain how something came about. To compare amounts afterwards, open the same recipe as a still chart. `settledView` takes the request you give `createPhysicsChart` and returns the name of a mount and its request.

```js
import * as feeds from "@semiotic-experiment/chart-feeds"

const view = feeds.settledView({ chart: "UnitPileChart", spec: {
  unitValue: 4,
  data: [{ id: "parcel", category: "Shipping", value: 5 }, { id: "sample", category: "Quality", value: 4 }]
} })
const chart = await feeds[view.mount](element, { ...view.request, title: "Orders packed" })
```

In React, Vue or Angular, `view.kind` names the component to use. Add a `plot`, `theme` or title to the request as you would for any chart.

| Recipe | Still chart | What it states |
| --- | --- | --- |
| `UnitPileChart` | Plot | Units and a remainder, stacked to the total of each category |
| `GaltonBoardChart` | Plot | Observations by bin, one unit each |
| `EventDropChart` | Plot | Events in the window they belong to. Late ones are colored and named. |
| `CollisionSwarmChart` | Swarm, or a dot plot | Every reading at its measured position |
| `GauntletChart` | Plot | Attachments that remain or were removed, with each viability on the axis |
| `CrucibleChart` | Sankey | Amounts through each combine, to what remains and what was lost |

A view takes up to 4,096 records and has no limit of 64 bodies or eight columns. It can be empty, and columns with nothing in them yet keep their axis. It is made for the data it is given, so build a new one when the data changes. The scales of a stack do not grow with a push. A measured value outside a Galton board's `extent` is refused, where the simulation would stop it at the wall.

Two views are smaller than their recipe may be, and say so before a mount would. A Crucible view is a Sankey of at most 128 ingredients, products and balance columns, 256 flows and 1,000,000 in one flow, and a larger balance is refused with `Settled view limit exceeded`. A swarm view gives each group the room its closest readings need. Where that would be taller than 1,600 pixels it uses smaller disks, and where readings still cannot stand apart it draws each at its measured place on its group's line, as a dot plot. `view.mount` and `view.kind` name the one it chose.

An author decides what a custom board means and supplies its own plot. [The check](../scripts/check-settled-views.mjs) compares each view with the Rust projection of the same recipe.

## Canonical input

| Field | Meaning |
| --- | --- |
| `version`, `chart` | Version 1. Use `StreamPhysicsFrame` or an admitted chart name from the native chart compiler. |
| `width`, `height` | Board extents from 2 to 4,096 integer grid units per axis. Increasing y moves down. |
| `gravity`, `ticks` | Acceleration vector in grid units per tick squared, each component between −256 and 256. Tick count from 0 to 120. |
| `contacts` | Optional. `observe` runs independent trajectories. `exchange` additionally applies disk contact impulses. Defaults to `observe`. |
| `priority`, `budget` | `separation` or `fidelity`. Budget of 1 to 100,000 full-position evaluations. |
| `bodies` | Between 1 and 64 identified disks in deterministic traversal order. |

Each body has a unique nonblank string `id` (at most 128 UTF-8 bytes and no control characters), positive integer `radius`, `position`, `velocity`, `target`, and an `alternatives` array. A point or vector uses named integer `x` and `y`. Initial velocity components are bounded by 4,096 in absolute value. The optional `region` is an axis-aligned compartment with `left`, `top`, `right`, and `bottom` board coordinates. The default compartment is the board. The entire closed disk at its initial position and at every alternative must fit inside its compartment. The target can be anywhere on the board, including a location the disk cannot occupy. A fixed body uses `fixed: true`, zero velocity and an empty list of alternatives. The reader rejects malformed records, including unknown and repeated fields. The CLI limits input to 512 KiB.

## Discrete motion

For each tick, add acceleration to each mobile velocity component and add the new velocity to the previous center. Clip the proposed center to the body's radius-inset compartment. A component moving toward a wall stops upon reaching or passing it. The orthogonal component is independent. A fixed body retains its exact center.

Contact exchange runs after wall projection, using the resulting disk centers. Visit unordered pairs in lexicographic order of input indices. On touching or overlapping disks, use the axis with the greater absolute center separation (x wins ties). A coincident pair uses the positive x direction. For an approaching pair of mobile disks, exchange their velocity components on this axis. A fixed disk reflects the mobile component. This equal-mass impulse preserves the sum of squared speeds in the pair. Gravity and wall stops have their own effects on speed. The trace records tick zero and all subsequent centers and velocities, before any placement optimization.

This profile models discrete sampled disk contacts and an axis-aligned normal. Continuous collision detection, oblique normals, mass differences, friction, penetration projection and arbitrary-shape collisions belong to the larger Semiotic physics surface. A fast disk can pass another between sampled ticks. A pair touching at a sample can respond in Rust while the published engine responds after positive penetration. The parity check compares complete free-flight and pinned trajectories with the published Semiotic 3.15 adapter under matching units and forces, and compares a head-on equal-mass impulse plus the positional correction difference. [Published-adapter parity test](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/scripts/check-physics-kernel-parity.mjs)

## Placement search

Each body's finite domain starts at its last simulated center, followed by up to 16 authored alternatives. It drops duplicates in input order. Legal layouts are the Cartesian product of these domains. Overlap can be unavoidable when the selected compartments and permitted alternatives are crowded.

| Score | Exact integer definition |
| --- | --- |
| Overlaps | Number of unordered pairs whose squared center distance is strictly less than their squared sum of radii. Tangent disks contribute zero. |
| Penetration | Sum over pairs of the positive part of squared sum of radii minus squared center distance. Units are squared grid units. This gives greater cost to deeper overlaps without a square root. |
| Displacement | Sum over bodies of squared distance from center to data target. This measures fidelity to encoded values, groups or chart locations according to the chart adapter. |

Separation-first compares overlap count, then penetration, then displacement. Fidelity-first starts with displacement, then compares overlaps and penetration. Each successive metric breaks ties in the preceding ones. Every body, including a fixed obstacle, participates in the sums.

The report gives the authored terminal positions, the best tested single-body move, and the final positions, each with its score. If the full product fits the evaluation and work limits, mixed-radix enumeration checks every assignment and every one-body move. Ties retain the first minimum. In bounded mode the solver first tests the joint assignment of independently nearest target positions if it changes at least two disks and a second evaluation fits. It then tests single-body moves from the authored layout, and descends from the best tested layout by strictly improving one-body moves. The report’s `localEvaluated` includes the input itself and each tested alternative in that initial one-body neighborhood. A value of one means the input was its sole examined member. It keeps the best examined layout. One-body scoring updates the moved body's displacement and the affected pairs. For a conservative resource limit, each evaluation is charged as a full scan of one plus the number of bodies plus the number of unordered body pairs. The total limit is 10 million such terms. The reported product size uses a JSON integer through 2⁵³−1 and `null` above that.

## Optional global proof for bounded search

On sufficiently separated assignments, no Cartesian enumeration is necessary. Each body can contribute at least the squared error of its nearest permitted center, so their sum is a lower bound on displacement in every legal assignment. If a result simultaneously achieves that bound, zero overlaps and zero penetration, it is a global optimum under both priorities. The proof checker independently recomputes trace, permitted centers and score, verifies that each selected center is individually nearest, then applies this theorem. Its result is a separate receipt bound to the same request and report bytes. A bounded search can yield a global certificate this way even with strictly positive target error. [Lean theorem](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/physics/SeparableOptimum.lean)

The twelve-body witness offers three choices per disk. There are 531,441 possible joint placements. Two evaluations find zero overlaps with a minimum total target error of 108. Each nearest feasible center is three grid units away from its target. Build the physics CLI in release mode and run the request from `experiments/semiotic-4`.

```sh
target/release/semiotic4-physics < fixtures/physics/lower-bound.json > /tmp/physics-lower-result.json
```

For offline replay, prepare the pinned runtime workspace in the math lab and run its checkers. [Lab setup](https://github.com/nteract/semiotic-math-lab#reproduce-the-laboratory) · [check_lower_bound.py](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/physics/check_lower_bound.py)

The native `galton-sample` mode additionally exposes mechanical Galton decisions, including the published chart’s seeded Bernoulli stream and generated encoded-bin source. The checker verifies all turn bits, counts, side labels and bin indices for a given seed. [Sampling contract and replay](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/physics/galton-sampler.md)
