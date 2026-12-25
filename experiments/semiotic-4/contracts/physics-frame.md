# PhysicsFrame integer-disk profile

Measured recipes may contain up to 4,096 UnitPile data rows or PacketFlow routes, including zero-valued records. Each recipe must produce 1–64 bodies. Other chart-specific bounds still apply, including the limit of eight category columns.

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
| `ProcessFlowChart` | Plot | Work by stage, including stages with none |
| `GauntletChart` | Plot | Attachments that remain or were removed, with each viability on the axis |
| `CollisionSwarmChart` | Swarm, or a dot plot | Every reading at its measured position |
| `PacketFlowChart` | Network | Throughput as width on the authored positions |
| `CrucibleChart` | Sankey | Amounts through each combine, to what remains and what was lost |
| `ChainReactionChart` | Network | Tasks by dependency depth, marked done, ready or waiting |
| `FlowCircuitChart` | Network | Modules in order, sized by queue length, with each pipe drawn once. An unmeasured queue is a hollow ring |

A view takes up to 4,096 records and has no limit of 64 bodies or eight columns. It can be empty, and stages or columns with nothing in them yet keep their axis. It is made for the data it is given, so build a new one when the data changes. The scales of a stack do not grow with a push. A measured value outside a Galton board's `extent` is refused, where the simulation would stop it at the wall.

Two views are smaller than their recipe may be, and say so before a mount would. A Crucible view is a Sankey of at most 128 ingredients, products and balance columns, 256 flows and 1,000,000 in one flow, and a larger balance is refused with `Settled view limit exceeded`. A swarm view gives each group the room its closest readings need. Where that would be taller than 1,600 pixels it uses smaller disks, and where readings still cannot stand apart it draws each at its measured place on its group's line, as a dot plot. `view.mount` and `view.kind` name the one it chose.

`PhysicsCustomChart` has no still reading of its own, since its author decides what a position means. Playback stays with the application: V4 ships no shared player for recorded intervals, and a recipe is read through its still view. [The check](../scripts/check-settled-views.mjs) compares each view with the Rust projection of the same recipe.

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
