# What the PhysicsFrame certificates establish

Every chart-source setting has a chart certificate and a frame certificate. The chart source certificate starts with the measured recipe and checks the observations attached to its bodies. The frame certificate starts with the resulting integer PhysicsFrame request, reconstructs every tick, and checks the terminal placement against the selected objective. The request digest links the two. You can also certify a raw `StreamPhysicsFrame` request directly. The mechanical Galton example has a separate certificate for the seed, turns and bins. [Seeded Galton sampler](galton-sampler.md) [Frame model](PhysicsFrame.lean) · [Chart source model](ChartSource.lean)

## Motion and geometry

The model uses integer coordinates, disk radii and velocity increments per tick. Each center starts inside an axis-aligned region inset by its radius. A mobile axis adds gravity to its velocity, advances, and clamps to the inset region. An outward velocity at a wall becomes zero. A fixed disk keeps its center. The initial frame and every subsequent frame in the Rust result must exactly match the independent Lean trace.

For any number of ticks and any initially admitted set of bodies, Lean proves that every disk remains enclosed in its region and that the number of bodies stays equal to the input count. If the regions are inside the chart, the full disks stay on the board. Identity is the request’s unique ID at each ordered vector index. Wall stops can dissipate energy.

In observation mode disks can pass through one another. In exchange mode each projected tick visits unordered pairs in input order. Disks touching or overlapping respond if their velocities approach along the dominant separation axis. A tie selects the horizontal axis. Two mobile disks exchange that component. A mobile disk reflects against a fixed disk. Lean proves that an isolated pair impulse preserves the sum of squared speeds. Multiple impulses use the velocities left by earlier pairs. The guarantee concerns this discrete equal-mass rule. It excludes continuous collision detection, arbitrary shapes, rotational dynamics, velocity-dependent restitution, optional engine adapters, and equivalence of animated paths with other simulators.

## Terminal placement

Each body can occupy its last simulated center or one of its permitted, deduplicated alternatives. The authored stage is the terminal trace. Another placement is a candidate for displaying the settled chart. The optimization makes no claim that motion would reach that placement.

| Measure | Exact definition |
| --- | --- |
| Overlaps | Number of unordered disk pairs whose squared center distance is strictly below the squared sum of radii |
| Penetration | Sum of the positive deficits between those two squared quantities, in squared chart units |
| Displacement | Sum of squared distances from displayed centers to their target centers |

The separation rule minimizes overlaps, then penetration, then displacement. The fidelity rule minimizes displacement, then overlaps, then penetration. A later measure decides a tie. The squared penetration deficit is a geometric proxy. The zero-overlap theorem proves that a zero count is equivalent to pairwise separation of every complete pair of disks at its chosen center. Tangency counts as separation.

The Cartesian enumeration theorem proves membership exactly when one admissible center was chosen for each body. The count theorem verifies the product of the numbers of choices, including for a bounded search. For an exhaustive run Lean certifies both the best placement with at most one body moved from the authored position and a global minimum over the full domain. For a bounded run Lean checks feasibility, reported scores, the one-body restriction at the local stage, and that the last stage scores at least as well as both earlier ones. A primary value of zero also earns a primary minimum certificate under a bounded budget, because the measures are natural numbers. The separate lower-bound checker can certify global optimality without enumerating the product when a feasible placement simultaneously separates all disks and gives each disk the smallest displacement in its domain. Summing those per-body bounds and the zero overlap penalty proves a lower bound that the candidate attains. [Separable lower-bound proof](SeparableOptimum.lean)

## Chart source coverage

The source checker translates the authored input and the projected observations separately into typed Lean records. The following are the source-level observations covered. Every observed row must correspond to the same ID as the projected physics body.

| Chart | Checked from authored inputs |
| --- | --- |
| UnitPile | Full and remainder units for each row, emitted ID and category, amount, physical category column. The quotient–remainder theorem proves per-row amount conservation. |
| GaltonBoard | Input ID/value, clamped equal-width bin, and the physical bin column. Both boundary conventions have universal proofs. |
| EventDrop | Event ID/time, half-open time window, late classification from the watermark **at arrival**, and the corresponding window or late column. A general theorem places each timestamp inside its own half-open window. |
| CollisionSwarm | Input group and measurement, scaled x target, and the two inset x bounds that hold the disk on the measured coordinate. |
| ProcessFlow | Measured work, exact named stage and the physical column for that stage in the authored sequence. |
| PacketFlow | Each counted packet's ID, route and endpoint IDs, link quantity, quantized packet count and axial midpoint target. |
| ChainReaction | Prerequisite list, lane, dependency depth by repeated relaxation, readiness from the source completion states, and physical depth column. |
| Gauntlet | The inventory remaining after each named removal consumes the last matching attachment, the viability score and the terminal column. |
| Crucible | Unconsumed ingredient and product IDs, amounts, cumulative loss and source/product columns. A theorem proves active mass plus cumulative loss is conserved through any sequence accepted by the combine rule. |
| FlowCircuit | Each module's measured queue or absent reading, fixed gauge radius and module column. |
| PhysicsCustom | Body identity, radius, fixed flag, authored position and velocity, gravity, target and supplied alternative centers. |

These apply to the experimental measured recipe formats. The dynamic lifecycle, rendering primitives, chart chrome, text layout, scripted callbacks and arbitrary JavaScript controllers from released Semiotic have their own behavior. Visual comparisons and published-reference conformance tests supply separate evidence. Source certificates only claim the chart-specific fields above. A digest binds the complete projection for review, including contextual drawing values outside the mathematical claim.

## Replay

From `experiments/semiotic-4`, build the separate PhysicsFrame crate, then source the repository’s pinned Lean environment. Lean 4.36.0, `leanexport` and nanoda come from the same setup used by the existing verification workflow. [Pinned Lean setup](../lean-environment.md)

```sh
cargo build --release --locked --manifest-path crates/physics/Cargo.toml
physics=crates/physics/target/release/semiotic4-physics
"$physics" project < source.json > projection.json
"$physics" chart < source.json > request.json
"$physics" < request.json > result.json
python3 verification/physics/check_source.py source.json projection.json --cache /tmp/physics-models
python3 verification/physics/check.py request.json result.json --cache /tmp/physics-models
python3 verification/physics/test_replay.py "$physics"
python3 verification/physics/test_lower_bound.py "$physics"
```

`--work NEW_DIRECTORY` saves the concrete Lean statements and JSON receipt. Use a cache you control. Both checkers compile the statement with warnings treated as errors, audit its axiom dependencies, export the theorem roots and recheck them using the independent nanoda kernel. The allowed foundational axioms are `propext`, `Classical.choice` and `Quot.sound`. The kernel must reduce the relevant equalities. Rust’s loop implementation, serde, the Python-to-Lean translation, the parser, and the browser are outside a verified compiler chain. Numeric observations, state trajectories and optimality claims are checked on the actual supplied bytes and bound into the receipts. Exact replay cost grows with the number of candidate assignments.
