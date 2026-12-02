# Network layout optimality

A NetworkFrame author can choose the features a drawing should optimize and see how much improvement is still possible. Fourteen additional Rust and browser WASM profiles cover the flow and network families alongside the earlier process Sankey experiment. Each profile fixes the inputs that must keep their meaning, defines the permitted drawings, and reports a feasible drawing and a lower bound. A feasible drawing that reaches its bound is optimal within that scope.

Open `examples/network-optimality/` from the running experiment server. The CI artifact `semiotic-4-network-optimality` contains the same review and WASM solver in one offline HTML file. Switch between chosen and authored drawings, hover or focus an actual mark, and inspect the solver input below the chart. [Review source](../examples/network-optimality/index.html) · [Process Sankey experiment](process-optimality.md)

| Chart | What the author can change | What the optimum covers |
| --- | --- | --- |
| Circular Sankey | Visibility threshold, individual return sides, extra track allowance | First minimize the peak number of tracks on either side, then minimize flow-weighted endpoint access distance under the allowed peak. The computation holds column and row order fixed. |
| DAG and forward Sankey | Prices for crossings, flow involved in a crossing, and reversals of authored node pairs; columns whose row orders are fixed | All allowed row permutations of the fixed columns. For adjacent columns a crossing of disjoint links contributes one pair and the lesser of their two flow amounts. The DAG profile also scores straight links that skip columns. The solver can report an open interval on larger instances. |
| Arc, radial and chord | Prices for alternating connections and moving node pairs out of order | All orders of the supplied nodes. A four-endpoint bound counts inevitable alternations. Chord uses bundled connections. This objective measures endpoint order for curved ribbons. |
| Adjacency matrix | Prices for distance from the diagonal, intervening rows within a group, and reversed row pairs | All simultaneous row and column permutations. Weight levels and the subset recurrence can give exact optima without enumerating complete orders. The same order can feed the published directed DependencyMatrix. |
| Tree, cluster and partition | Prices for leaf-group changes and reversed sibling pairs | All orders of children that preserve every parent and keep each subtree contiguous. The input relative order of children is the reference at each branch. The three renderers use the resulting left-to-right leaf order. |
| Treemap | Width, height, focused parent and allowed strip direction | Minimize the worst child aspect ratio over all contiguous strip breaks for the chosen parent, in either permitted orientation. Child area remains proportional to subtree value. |
| Circle pack | Shelf width and envelope clearance | Minimize total height of an ordered flat shelf packing, with the original disk areas. Each circle has a conservative integer envelope. The search can choose to use more shelves to reduce height. |
| Force and orbit | Desired space around marks; authored centers or the available center layouts | For each fixed configuration, find the smallest uniform expansion of the centers and viewport with disk radii held constant. A disk pair or a border witnesses the bound. The overall comparison covers the supplied candidate configurations. Coincident centers can make finite expansion impossible. Distances are logical scene pixels. Choose 1:1 scene pixels for inspection. |

For a reproducible comparison, start with rework returns. With the pins and visibility threshold in the fixture, three tracks per side is the smallest possible peak. That cap forces an access cost of 70. Allow one extra track and access falls to 62. The ordinary peak-four route is useful when the author values shorter approaches. [Circular routing and proof](circular-optimality.md)

Try the field-service tree next. Its authored order changes leaf group seven times. Reversing two sibling pairs reduces that count to four. At prices of five for a group change and one for a reversal, the winning score is 22 across all 128 legal sibling orders. Raising the reversal price to 100 makes the authored order optimal. The same controls work for the cluster and partition versions. [Field service fixture](../fixtures/network/hierarchy-optimal.json)

## Why hierarchy optimization scales

Every subtree occupies one uninterrupted run of leaves. Once its first and last group are known, the rest of the tree only needs its internal cost. The solver retains the cheapest witness for each pair of boundary groups. At a branch with several children it also tracks which children have already been placed. Appending a child pays for the new group boundary and the exact number of already placed siblings that came after it in the input.

On a binary tree with n nodes and g distinct leaf groups, the algorithm considers O(n·g⁴) combinations of boundary states. There are at most g² retained entries per complete subtree. Returning witnesses adds the cost of constructing their actual node orders. The implementation admits 64 nodes and up to eight children per exact subset table. `searchBudget` limits combinations, defaults to 100,000, and accepts 0–1,000,000. If a branch or budget exceeds these limits, authored and group-sorted orders still give feasible scores. Visiting each distinct leaf group supplies the lower bound of at least one change per group after the first. Missing group labels share one unlabeled category.

Lean proves that combining two equally exposed subtree states preserves cost dominance. It also proves that every retained state is attainable, that a state at least as cheap survives for every legal alternative, and that the distinct-group floor holds for any leaf sequence. Concrete receipts replay binary nodes and small multiway alternatives against the original request and returned order. The 63-node cluster has 32 leaves and 2,147,483,648 legal orders. Its alternating build and review groups give an exact score of 88 at the default prices. The technique is related to optimal leaf ordering in hierarchical clustering. This profile exploits a small group alphabet and adds an explicit price for changing sibling order. [Lean model](../verification/network/HierarchyOrder.lean) · [Bar-Joseph, Gifford and Jaakkola, 2001](https://people.csail.mit.edu/tommi/papers/BarGifJaa-ismb01.pdf)

## Drawings, evidence and replay

From `experiments/semiotic-4`, build and run a native case.

```sh
cargo build --locked --release -p semiotic4-network
target/release/semiotic4-network circular-optimal < fixtures/network/circular-optimal.json
target/release/semiotic4-network author < fixtures/network/hierarchy-optimal.json
```

The `kind` value selects the same profile in the browser author API. Use `includeScene: true` for both the authored and selected scene. Price-based profiles accept booleans or integer costs from 0 to 1,000. An explicit cost object sets the prices of omitted features to zero. Each family defines its default prices and search limits. Fixed-budget results include the upper bound, lower bound, gap, and work performed. The treemap returns exact fractions as decimal-string numerators and denominators. Disk clearance also reports the exact squared continuum scale and the first safe thousandth-scale drawing.

Lean and the independent nanoda kernel check the general mathematical statements and the exported per-instance certificates. The `semiotic-4-network-optimality-proofs` CI artifact contains separate receipts for each experiment. Native and browser results acquire a per-instance Lean receipt when replayed. SVG rendering, practical readability and runtime costs have separate geometry, interaction and measurement checks. [Wire schema](network-author.schema.json) · [Ordered families and matrix proofs](ordered-network-optimality.md) · [Layered and shelf results](layered-and-shelf-optimality.md) · [Force and orbit clearance](disk-clearance-optimality.md) · [Strip treemap proof](treemap-optimality.md)

For an atlas DependencyMatrix, price each original directed dependency record as one transfer when the displayed cell counts records. Pass the resulting `matrix-optimal` order as the component’s `nodeIds`. The released projection and renderer replay checks all directed cells at that order against the original edge IDs, including reciprocal links, parallel records and a self-loop. [Released atlas integration check](../scripts/check-network-family-reference.mjs)
