# Semantic frame verification

## Frame membership

A layer declares facts about the relationships its marks represent. Each frame names the facts it requires. A layer witnesses a frame when it has every required fact. The witness carries the layer's ID, so a reader can trace a match back to the marks that supply it.

Lean proves the following for arbitrary finite requirements, layer declarations and frame registries. [Membership model](FrameMembership.lean)

- The classifier reports precisely the matching frames and the IDs of all their matching layers.
- A narrower frame implies a broader one on every possible layer exactly when its requirements contain every requirement of the broader frame. The checked-in vocabulary gives two concrete implications. Every Flows witness also witnesses Connections. Every Parts of a whole witness also witnesses Measurements. [Vocabulary](../../contracts/frame-vocabulary.json)
- Adding layers, or adding facts to a layer while preserving its ID, preserves existing witnesses. Joining two views appends the two witness lists.
- Selecting several frames together requires one layer that meets every selected frame's requirements. A map layer and a separate flow diagram may qualify for Places and Flows individually. A query asking where both apply together returns a layer only if it carries the facts for both. An empty selection returns every layer in view order.
- A layer with arrows and a separate layer with amounts cannot establish a weighted transfer between the arrows' endpoints.

## A shared operation for Flows

For any finite list of directed edges with nonnegative integer amounts, adding a batch contributes precisely its incoming and outgoing amounts to each node. A single traversal that credits each edge once at its source and once at its destination returns the same pair of totals as recomputing the two sums independently. If every endpoint belongs to the roster and each node ID appears once, the sum over all incoming totals and the sum over all outgoing totals both equal the total edge weight. Individual nodes can receive and send different amounts. The results also hold for parallel edges, cycles, zero amounts and self-loops. [Flow accounting model](FlowTotals.lean)

## A shared operation for Hierarchies

Tree and cluster place branch junctions between leaves at fixed horizontal positions. For each tree edge, count the horizontal distance between parent and child. The objective is the sum of those distances. Competitors may place every internal junction anywhere on the real line. Each sibling subtree keeps its assigned leaves, and each chart keeps its existing vertical coordinates.

A subtree reports its least possible cost and the interval of free-root positions that achieve it. Connecting an external parent adds exactly the parent's distance to that interval. With an odd number of ordered children, the middle child's interval minimizes the combined cost. With an even number, the gap between the middle intervals minimizes it. Pairing the remaining intervals from the outside in adds a fixed lower bound for each pair. Projecting a parent into the minimizing interval gives an attaining drawing. The Rust layout can preserve the old midpoint where it ties. The replay checks the chosen drawing itself.

Together these composition laws give a global optimum for each fixed leaf order. They apply to arbitrary finite arities and continuous coordinates in any linearly ordered commutative ring, including the real numbers. The replay specializes the laws to the actual leaf pins and link endpoints at the chart's millipixel precision. It checks the published examples, unary and singleton trees, and both scenes from the sibling-order optimizer. It rejects a moved root and a false claimed total. [Interval and global proofs](BranchPlacement.lean) · [Scene replay](check_branch.py)

## Minimum forward port crossings

At fixed node positions, straight positive-width transfers sharing a pair of columns cross properly exactly when their endpoint orders disagree. At either endpoint, the node bands fix the order of transfers at different nodes. Inside a node, sort the ports by opposite row and use the input position to break parallel ties. Lean shows pairwise attainment of every forced reversal and sums that lower bound over arbitrary finite inputs. The replay binds the rank proof to the actual SVG path coordinates in ordinary and named optimal Sankey and circular Sankey scenes. It includes returns, skips, parallel records, unequal amounts, empty input, a false total and altered geometry. The composition theorem sums the optimum across any finite collection of column spans. When every link advances one stage, distinct strips have disjoint interiors, so the sum is the minimum **total number of proper centerline crossings in the entire drawing**, for the given node order. The replay independently counts intersections across all painted segments of a three-stage example using its SVG coordinates. With skip links or returns, the reported objective covers forward pairs sharing their span. [Port optimality](FlowPorts.lean) · [Scene replay](check_ports.py) · [Centerline geometry](../network/LayeredOptimality.lean)

## Reproduce

From the experiment directory, build the native programs and set up the pinned Lean 4.36.0 environment, including mathlib for the continuous-coordinate proof. The setup script supplies the Apple Silicon toolchain. [Verification environment](../lean-environment.md)

```sh
cargo build --locked -p semiotic-chart-core --features frames --bin semiotic4-frames
cargo build --locked -p semiotic4-network
bash verification/setup-lean.sh /tmp/semiotic-frame-tools
. /tmp/semiotic-frame-tools/env.sh
python3 verification/frames/check.py target/debug/semiotic4-frames --network target/debug/semiotic4-network
python3 verification/frames/check_branch.py target/debug/semiotic4-network
python3 verification/frames/check_ports.py target/debug/semiotic4-network
```

The replay reads the catalog declarations, runs the native resolver and encodes the complete ordered reports as claims. Lean compares them to results it computes from the original inputs and the vocabulary. For process Sankey, circular Sankey and chord, Lean also replays all candidate scenes from three checked-in authoring examples and the two drawings of the shipment data in the handbook. It compares every node's two reported amounts to the input edges, including a self-loop and parallel returns in the circular example. Ordinary process and circular graph exports follow the same check. A forged result that swaps incoming amounts between two nodes fails even though the grand total still balances. [Handbook inputs](../../fixtures/frames/handbook.json) · [Replay](check.py) · [Flow inputs and projection](flow_cases.py)

The independent nanoda kernel checks the exported theorem roots and their dependencies under the repository's axiom policy. The general results establish the mathematical model. Replaying the native program checks the supplied cases against that model. Chart descriptions and the choice of which facts a visual metaphor conveys are author judgments. The flow model uses natural-number arithmetic. Lean proves that a roster with at most 256 edges and amounts in the full unsigned 32-bit range fits its per-node totals into the unsigned 64-bit counters used by Rust.
