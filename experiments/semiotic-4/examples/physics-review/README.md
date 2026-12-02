# PhysicsFrame review

The gallery plays a Rust trajectory one tick at a time and lets you compare ways of placing its final disks. Each chart also has a static rendering from the published Semiotic 3.15.0 package. The checked-in gallery includes the native input, complete trajectory, placement scores, chart observations and proof receipts for each example.

From `experiments/semiotic-4`, run the following command and open [the review](http://127.0.0.1:4180/). The Physics CI artifact `semiotic-4-physics-review` contains the same review in a single HTML file you can open offline.

```sh
python3 -m http.server 4180 --bind 127.0.0.1 --directory examples/physics-review
```

## Examples to try

| Example | What to look for |
| --- | --- |
| [CollisionSwarm](http://127.0.0.1:4180/?example=swarm) | Two readings share an x coordinate and a group. Prioritizing separation moves one disk vertically by 18 units and removes the overlap. Prioritizing fidelity leaves both disks on target. Toggle **Show targets** and follow either reading to see that its measured x stays fixed. |
| [Mechanical Galton board](http://127.0.0.1:4180/?example=galton-sample) | Seed 11 gives the four balls 4, 3, 3 and 2 right turns. Two balls land in the fourth bin (index 3 in the JSON). The seed determines the readings before the placement optimizer sees them. |
| [Custom motion](http://127.0.0.1:4180/?example=custom&view=motion) | Play or scrub the two carts. Use **Previous tick** and inspect the velocities to see contact exchange and reflection at the fixed stop. |
| [Twelve separated readings](http://127.0.0.1:4180/?example=lower-bound) | The authored disks have 66 overlapping pairs. Two evaluations achieve zero overlaps and the smallest possible squared target error, 108, over all 531,441 permitted placements. Each disk stops three units from its target at the closest site available to it. |
| [Crowded unit pile](http://127.0.0.1:4180/?example=bounded) | With a budget of 48 evaluations, the separation policy reduces 16 overlapping pairs to 9. The checker confirms the improvement. Global optimality remains open for that setting. |
| [FlowCircuit](http://127.0.0.1:4180/?example=circuit&comparison=reference) | Compare the released circuit with the module gauges. Inspect the individual readings to distinguish a measured queue of zero from missing telemetry. |

Choose **Released chart** for the published chart and **Settled placement** for the comparison between terminal and optimized positions on the same native board. Hover a disk for its source record, or click to follow it across panes. The legend and keyboard controls let you reach a body hidden beneath another. **What was checked** describes the result for the selected policy. The table lists the measured quantities and units.

## Native profiles

| Chart | Input represented by the experiment |
| --- | --- |
| UnitPile | Integer amounts, categories, unit size and final partial units |
| GaltonBoard | Observed values within an explicit binning extent, or seeded Bernoulli turns for a mechanical sample |
| EventDrop | Event timestamps, half-open fixed windows and the watermark recorded at arrival |
| CollisionSwarm | Measured x and group, with vertical movement inside the group |
| PacketFlow | Link quantity, packet count, horizontal or vertical route and packet midpoint |
| ProcessFlow | Item, current stage and work in a snapshot |
| ChainReaction | Acyclic prerequisites, lane and completion state |
| Gauntlet | Negative property inventory and a gate that removes named occurrences |
| Crucible | Ingredient amounts, combine events and declared process losses |
| FlowCircuit | Fixed module gauges, pipes and observed or missing queue readings |
| PhysicsCustom | Declarative disks, fixed obstacles, initial velocities, gravity and allowed terminal centers |

The native motion model uses integer disks, fixed ticks, compartment walls and optional equal-mass contact exchange. The optimality statement applies to the declared terminal centers and the selected ordering of overlap count, penetration and squared target error. Dynamic stage controllers, arbitrary JavaScript callbacks, and the full collision behavior of optional physics backends remain part of the released implementation. [Native frame contract](../../contracts/physics-frame.md) · [Lean claims by chart](../../verification/physics/README.md)

## Reproduce a result

Run from `experiments/semiotic-4`. The independent Rust crate consumes JSON on standard input. Here the mechanical sample supplies ordinary chart rows that can also be authored directly.

```sh
cargo build --release --locked --manifest-path crates/physics/Cargo.toml
native=crates/physics/target/release/semiotic4-physics
mkdir -p target
"$native" galton-sample < fixtures/physics/galton-sample.json > target/sample.json
jq .source target/sample.json > target/source.json
"$native" chart < target/source.json > target/request.json
"$native" < target/request.json > target/result.json
jq '{status, evaluated, authored: .authored.score, optimized: .optimized.score}' target/result.json
```

The checked-in recipes supply inputs for all eleven high-level chart types. Edit target positions, candidate sites or the evaluation budget on a canonical request to test different placements. The digest checks tie proof receipts to the specific inputs and results they cover. [Chart examples](../../fixtures/physics/review.json) · [Large placement input](../../fixtures/physics/lower-bound.json)

To regenerate the entire reviewed gallery on Apple Silicon, use the pinned Rust toolchain, the repository's Node version and the pinned proof tools. The CI workflow runs the same regeneration and checks the gallery byte for byte.

```sh
bash verification/setup-lean.sh /tmp/semiotic-physics-lean --kernel-only
. /tmp/semiotic-physics-lean/kernel-env.sh
npm install --prefix /tmp/semiotic-physics-reference --ignore-scripts --no-audit --no-fund semiotic@3.15.0 react@19.3.0 react-dom@19.3.0
node scripts/build-physics-review.mjs "$native" /tmp/semiotic-physics-reference target/replayed.gallery.json --verify
cmp examples/physics-review/verified.gallery.json target/replayed.gallery.json
```
