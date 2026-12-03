# Layers and ordered circle shelves

## DAG and forward Sankey

Send `kind: "dag-optimal"` or `kind: "sankey-optimal"` with the usual network `nodes` and positive-valued `edges`. Supply every node’s zero-based `layer` or let the solver infer longest-path DAG layers. Each node stays in its column. `fixedLayers: [0, 2]` preserves the relative row order in the first and third columns. Omitting the field frees every column. DAGs can include skip-layer links. Forward Sankey requires adjacent-layer links.

| Fixed unit price | Drawing feature charged |
| --- | --- |
| `avoidCrossings` | One pair of unrelated link centerlines that exchange vertical order inside their common horizontal interval |
| `protectHeavyLinks` | The smaller transferred value of those two links. A crossing of flows 2 and 9 incurs two units |
| `keepOrder` | One within-column pair of nodes whose relative order has been reversed |

Omitting `costs` prices each crossing at one. Inside an explicit object an omitted price is zero. Each price accepts a boolean or an integer from 0 through 1,000. Parallel records keep their identities. Links that share a node and coincident centerlines have a zero crossing charge. Forward Sankey’s weighted ports stay within separate node bands. For unrelated edges joining the same two columns, the vertical order of the ports therefore agrees with the order of their nodes. The measured feature is centerline crossing. The shared Flows operation then orders the positive-width ports within each node. It attains the lowest possible number of same-strip centerline crossings for the selected row ordering, including pairs that share a node. [Compare ribbon placement](/v4/frames#flow-ports)

With both neighboring columns pinned, each pair of movable nodes has two possible prices. Each neighboring edge pair votes for the cheaper row order, and an authored-order charge adds another vote. Taking the smaller of the two prices for every pair gives a universal lower bound. If the strict cheaper-order preferences form an acyclic graph, a topological order attains that bound at any size. When they contain cycles, the solver separates strongly connected components. Between components the topological order pays every cheaper price. Inside a component of k vertices a subset recurrence needs 2ᵏ states and k·2ᵏ⁻¹ predecessor choices. Precomputed half-subset sums give each transition its incoming price without rescanning the subset.

Multiple free neighboring columns can change one another’s prices. Each adjacent column pair contributes its own crossing charges, and each column contributes its own reversal charges. The cheapest prefix ending in a particular column order therefore captures all information needed by subsequent columns. The exact column DP needs only the first column’s state count plus the sum of adjacent state-count products. A 12-stage example with three vertices at each stage uses 72 states and 402 transitions to cover 2,176,782,336 legal layouts.

At a finite work limit the solver retains a feasible order and a global lower bound. A group of four endpoints across two free columns can realize only one of two crossing-pair prices. The smaller price bounds every completion. Fixed neighbors supply further lower bounds. The API reports `upperBound`, `lowerBound`, `gap`, and `optimal`. For links that skip columns, the DAG scorer compares exact integer heights at both ends of their shared interval. It can exhaust legal orders on small inputs and return an open interval on larger ones.

`searchBudget` defaults to 100,000 and admits 0 through 1,000,000. It bounds the combined subset and column transitions, or the extra full orders for skip-layer graphs. Conflict decomposition, pairwise bounds, and the two deterministic fallback sweeps still run at zero. A cyclic subset table admits up to 18 vertices per component. A free column table admits up to 5,040 states. The transition evaluation guard is ten million term visits. Current wire limits are 128 nodes and 256 links. A seed with five edges can have very different evaluation cost from a seed with 250. The work counters keep these units visible.

The asymptotic improvement depends on the measured graph. Precomputing overlapping edge pairs on a dense strip can itself take quadratic time in its edge count. Bounding widths, pinning stages, and separating independent conflicts yield exact solutions for infinite graph families. One-sided crossing minimization for arbitrary families is a classical hard graph drawing problem. [Jünger and Mutzel, 1997](https://www.jgaa.info/index.php/jgaa/article/download/paper1/2965/2771)

## Ordered circle shelves

`kind: "circlepack-optimal"` packs one flat ordered collection. A leaf has `id`, positive integer `value`, and optional `group` and `label`. Its radius is the square root of its value. Its area is therefore π times the author’s value. The solver computes the smallest integer cell diameter d with d² ≥ 4·value. Using integer cells makes width and clearances reproducible across native and WASM arithmetic. The rendered disks have zero stroke width.

`width` is the available width, from 1 through 4096 with default 128. `clearance` is the minimum horizontal separation of neighboring cells and the vertical separation of neighboring shelves, from 0 through 128 with default 4. Every disk must fit within the width. Each row contains a consecutive sequence of leaves centered vertically, and charges the height of its largest cell. The selected shelf breaks minimize total sheet height including the gaps. The 12-unit margins around the scene are outside the score. The authored comparison fills each row until the next item would overflow. Both drawings preserve order. At the fixture’s width of 136 the best drawing uses five shelves and height 208. Next-fit uses four shelves and height 232.

The suffix DP tries every feasible first shelf and reuses the best height of the remaining suffix. It takes O(n²) time and O(n) storage for n leaves. Its input cap is 128. For equal cell diameters, fixed capacity gives a direct minimum row count. A collection fitting on one shelf attains the height of its tallest member. Both fast paths take linear time including reading the values and emitting the shelf assignment. Arbitrary two-dimensional packing, changing the leaf order, and nested enclosing circles are outside this profile.

## Reproduce

Run these examples from `experiments/semiotic-4` with the pinned Rust toolchain.

```sh
cargo build --locked --release -p semiotic4-network
target/release/semiotic4-network dag-optimal < fixtures/network/dag-optimal-columns.json
target/release/semiotic4-network circlepack-optimal < fixtures/network/circlepack-optimal.json
```

For offline replay, prepare the pinned runtime workspace in the math lab and run its checkers. [Lab setup](https://github.com/nteract/semiotic-math-lab#reproduce-the-laboratory) · [study-layered-and-shelf-optimality.py](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/scripts/study-layered-and-shelf-optimality.py) · [test_dag_optimal.py](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/network/test_dag_optimal.py) · [test_circlepack_optimal.py](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/network/test_circlepack_optimal.py)

| Workload | Legal choices before pruning | Score interval | Native work |
| --- | ---: | ---: | --- |
| Nine fixed docks, three mutually conflicting movable rows | 6 | 39–39 | 8 subset states, 12 predecessors |
| Eight consecutive copies of that three-way conflict, one price unit per crossing | 24! | 104–104 | 64 subset states, 96 predecessors |
| Two, three and two free nodes in successive columns | 24 | 2–2 | 10 column states, 26 transitions |
| Same columns with zero budget | 24 | 0–3 | Two sweeps |
| Twelve coupled three-node columns | 6¹² | 92–92 | 72 column states, 402 transitions |
| Eight unequal leaf circles | 128 break sets | 208–208 | 9 suffix states, 17 feasible first shelves |
| 128 leaves with equal envelopes | 2¹²⁷ break sets | 258–258 | Direct capacity calculation |

Lean and the independent nanoda kernel replay instance receipts against the original graph or leaf values and the returned native order. The twelve-column receipt independently reconstructs the incoming edges of each proper strip, binds its per-stage price to the original graph, and verifies Bellman inequalities for every pair of neighbor orders. The kernel checks 402 transitions to place a lower bound of 92 on every legal layout and checks the winner’s global straight-segment score independently. The 32-free-vertex matching receipt establishes its zero-cost order over 32! permutations. The layered suite also checks 135 intervals against a separate exhaustive scorer and inspects the emitted SVG path intersections. The shelf suite checks 100 drawings against 5,467 possible break sets. A shelf certificate binds the exact integer envelopes, chosen height, and inequalities for all possible first shelves. The Python bridge checks the emitted centers, circle radii, bounds and minimum clearances against that integer geometry. Forged scores, moved ports, changed disk areas, and suboptimal feasible drawings are rejected. [Layered proof](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/network/LayeredOptimality.lean) · [Shelf proof](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/network/OrderedShelves.lean)
