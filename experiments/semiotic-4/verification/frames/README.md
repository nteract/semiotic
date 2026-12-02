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

## Reproduce

From the experiment directory, build the native programs and put the pinned Lean 4.36.0 kernel tools on your path. The setup script supplies the Apple Silicon toolchain. [Verification environment](../lean-environment.md)

```sh
cargo build --locked -p semiotic-chart-core --features frames --bin semiotic4-frames
cargo build --locked -p semiotic4-network
bash verification/setup-lean.sh /tmp/semiotic-frame-tools --kernel-only
. /tmp/semiotic-frame-tools/kernel-env.sh
python3 verification/frames/check.py target/debug/semiotic4-frames --network target/debug/semiotic4-network
```

The replay reads the catalog declarations, runs the native resolver and encodes the complete ordered reports as claims. Lean compares them to results it computes from the original inputs and the vocabulary. For process Sankey, circular Sankey and chord, Lean also replays all candidate scenes from three checked-in authoring examples and the two drawings of the shipment data in the handbook. It compares every node's two reported amounts to the input edges, including a self-loop and parallel returns in the circular example. Ordinary process and circular graph exports follow the same check. A forged result that swaps incoming amounts between two nodes fails even though the grand total still balances. [Handbook inputs](../../fixtures/frames/handbook.json) · [Replay](check.py) · [Flow inputs and projection](flow_cases.py)

The independent nanoda kernel checks the exported theorem roots and their dependencies under the repository's axiom policy. The general results establish the mathematical model. Replaying the native program checks the supplied cases against that model. Chart descriptions and the choice of which facts a visual metaphor conveys are author judgments. The flow model uses natural-number arithmetic. Lean proves that a roster with at most 256 edges and amounts in the full unsigned 32-bit range fits its per-node totals into the unsigned 64-bit counters used by Rust.
