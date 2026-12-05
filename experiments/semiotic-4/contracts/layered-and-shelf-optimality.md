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

At a finite work limit the solver retains a feasible order and a global lower bound. A group of four endpoints across two free columns can realize only one of two crossing-pair prices. The smaller price bounds every completion. Fixed neighbors supply further lower bounds. The API reports `upperBound`, `lowerBound`, `gap`, and `optimal`. For links that skip columns, the DAG scorer compares exact integer heights at both ends of their shared interval. It can exhaust legal orders on small inputs. On larger ones it returns an interval, which the refinement below narrows.

`searchBudget` defaults to 100,000 and admits 0 through 1,000,000. It bounds the combined subset and column transitions of this first pass, or its extra full orders for skip-layer graphs. Conflict decomposition, pairwise bounds, and the two deterministic fallback sweeps still run at zero, and a zero budget returns exactly this first answer. In the first pass a cyclic subset table admits up to 18 vertices per component. A free column table admits up to 5,040 states. The transition evaluation guard is ten million term visits. Current wire limits are 128 nodes and 256 links. A seed with five edges can have very different evaluation cost from a seed with 250. The work counters keep these units visible.

The asymptotic improvement depends on the measured graph. Precomputing overlapping edge pairs on a dense strip can itself take quadratic time in its edge count. Bounding widths, pinning stages, and separating independent conflicts yield exact solutions for infinite graph families. One-sided crossing minimization for arbitrary families is a classical hard graph drawing problem. [Jünger and Mutzel, 1997](https://www.jgaa.info/index.php/jgaa/article/download/paper1/2965/2771)

## Refinement at network size

The first pass proves a drawing optimal when the pair preferences are acyclic, when their cycles are small, or when every free column has at most seven nodes and the column table fits the budget. A wider graph leaves the first pass as `bounded-sweeps` with an open interval. When the first pass leaves a gap and `searchBudget` is above zero, the solver refines the answer. It keeps the first answer whenever refinement neither lowers the score nor raises the bound.

Refinement reads the same score as a sum over pairs of nodes that share a free column. A pair is in authored order or reversed. A unary price depends on one pair: the authored-order charge and crossings against a pinned neighbor. A coupled price depends on whether two pairs in neighboring columns agree.

1. **Pieces.** Nodes joined by a link between two free columns, or by a pair with a strict unary preference, form a piece. Stacked pieces share no price, so each piece is bounded and solved alone and the bounds add.
2. **Sweeps.** Each piece is improved by one-sided sweeps in both directions and then by two-sided descent. A column is ordered exactly when its cyclic preference blocks hold at most nine nodes, and by insertion and sifting otherwise. This spends no budget.
3. **Cycle bound.** The cheaper side of every price asks its pairs for a state. Around a cycle of prices those requests can contradict each other. Every drawing then pays the dearer side of at least one price on the cycle. Each cycle takes its smallest remaining price from all of its members, so the amounts add, and their sum joins the pair floor. This spends no budget.
4. **Column table per piece.** The exact column table of the first pass is tried on each piece alone, where columns are narrower.
5. **Pair search.** A depth-first search decides one pair at a time and closes transitivity inside the column after each decision. It prunes with the larger of two bounds. The first adds the decided prices to the cheapest remaining side of every undecided pair. The second is the cycle bound, with a cycle charged again for each paid price after its first. The packed and full prices can prefer different branches. Each bound prices the specific branch being pruned. The threshold starts at the bound and rises to the smallest pruned value after each complete round. A round that reaches a drawing proves it optimal. A search that runs out of budget keeps the last bound it finished.

The refinement may spend `searchBudget` once more on its own column transitions and search steps, shared evenly among the pieces that are still open, smallest gap first. A piece whose gap exceeds twice the base-two logarithm of the budget, counted in units of its smallest price, gets one round at the bound with a sixteenth of its share and no more. The ten million term visit guard applies to each stage.

For a DAG with skip links, the links between neighboring columns form a proper drawing. Its refined bound, plus every crossing among pinned ends, bounds the whole score. The drawing is improved on its true segments: single nodes are sifted through their column, and each swap rescores only the segment pairs at the two nodes it moves. A skip-link drawing is proved optimal only when its score meets that bound. A link that skips a column has no bound of its own. A straight segment between row indices can pass through a node without a crossing, so replacing it with a chain of bends does not preserve the score.

| `method` | The answer | What establishes it |
| --- | --- | --- |
| `pair-preferences`, `preference-subsets`, `column-dp`, `segment-enumeration` | First pass, unchanged | The receipts described under Reproduce |
| `bounded-sweeps`, `segment-bound` | First pass, unchanged. The interval can be open | The same bounds |
| `component-bounds` | Every piece meets its pair floor plus cycle bound | Rust, this section |
| `component-dp` | Open pieces were closed by their own column tables | Rust, this section |
| `pair-search` | Open pieces were closed by completed searches | Rust, this section |
| `refined-sweeps` | A lower score, a higher bound, or both. The interval is open | Rust, this section |
| `skip-bounds`, `skip-search` | A skip-link drawing meets the neighboring-link bound, without or with a search | Rust, this section |
| `skip-refined` | A skip-link drawing with a narrower open interval | Rust, this section |

`work.refinement` appears only when refinement changed the answer. It reports `components`, `provedComponents`, `sweeps`, `cycleBound`, `columnTransitions`, `searchSteps`, `searchRounds` and, for skip links, `segmentMoves`.

The refinement is proved by search in Rust. It is not certified. The laboratory replays receipts for the first pass, and it has no checker yet for a cycle packing or a search threshold. Two Rust suites stand in until it does. `tests/dag_refine.rs` compares every refined interval with exhaustive enumeration on graphs of up to four columns of four, and with the first pass's column table on up to six columns of five nodes, across prices, pinned columns and budgets. The oracle scores drawn segments and shares no code with the solver.

### Measured reach

`tests/dag_scale.rs` draws seeded graphs in five classes at 16, 32, 64 and 128 nodes with the authored order shuffled, and checks every reported score against its own count of drawn crossings. A pipeline has up to eight lanes with occasional links between lanes. A sparse layered graph has five links for every four nodes. A dense one has two links per node, which is 256 links at 128 nodes. The skip-link variant adds links that skip a column: up to one for every eight nodes in pipelines and trees, about one in six of the random links in layered graphs, and the closing link of each shorter branch in series-parallel graphs. This is the share proved optimal at the default budget, on 40 graphs per cell:

| Class | Skip links | 16 nodes | 32 nodes | 64 nodes | 128 nodes |
| --- | --- | ---: | ---: | ---: | ---: |
| Pipeline | no | 100% | 100% | 98% | 2% |
| Pipeline | yes | 100% | 48% | 5% | 0% |
| Tree | no | 100% | 100% | 100% | 100% |
| Tree | yes | 78% | 55% | 2% | 0% |
| Series-parallel | no | 100% | 100% | 100% | 100% |
| Series-parallel | yes | 100% | 100% | 92% | 88% |
| Sparse layered | no | 100% | 100% | 60% | 0% |
| Sparse layered | yes | 28% | 8% | 0% | 0% |
| Dense layered | no | 100% | 20% | 0% | 0% |
| Dense layered | yes | 2% | 0% | 0% | 0% |

A budget of 1,000,000 raises 64-node pipelines to 100%, 64-node sparse layered graphs to 85% and 32-node dense layered graphs to 55%, on 20 graphs per cell. It does not close the 128-node pipeline, sparse or dense cells, and it does not help skip links, whose bound ignores the long links. An unproved drawing reports its interval. The table is a measurement of these generators, not a guarantee for a graph class.

### What to rely on

The table is the reach this version commits to. The default budget stays at 100,000. Closing the open cells would need a stronger lower bound, and this version does not include one.

| Graph without skip links | Proved optimal at the default budget |
| --- | --- |
| Tree, series-parallel | Every measured graph through 128 nodes, the largest request |
| Pipeline | Every measured graph through 32 nodes, and 39 of 40 at 64 |
| Sparse layered | Every measured graph through 32 nodes |
| Dense layered | Every measured graph at 16 nodes |

Past those sizes the answer is a drawing with its interval: `optimal: false`, the drawing's score as `upperBound`, and a `lowerBound` that no drawing can beat. The drawing is the best the sweeps and the search found, and the interval says how far from the best it can be. [How to read a result](limits.md#certified-small-honest-large)

A graph with skip links keeps the interval. Only series-parallel graphs are reliably proved with them: every measured one through 32 nodes, and about nine in ten at 64 and 128. Scoring a long link as a chain of bends through the columns it skips would let the bound for neighboring columns close more of these graphs. It would also count something other than what is drawn: a straight link can pass through a node without a crossing, and a chain of bends cannot. The engine offers no such scoring mode.

The default budget is a choice about time. In the measurement above, the slowest cell at the default budget took 53 ms at the 99th percentile, for 64-node dense layered graphs, and every cell that is proved throughout took under 20 ms. At 1,000,000 the cells that gain proofs took 177 to 484 ms, and 64-node dense layered graphs took 549 ms and gained none. An author who wants more proof for more time sets `searchBudget` on the request. The timings are from a native release build on Apple Silicon, three solves per graph.

The `stated_reach_*` tests in `tests/dag_scale.rs` run with the ordinary test suite. At the default budget they solve all 40 seeded graphs of every cell this section describes as proved for every measured graph: the cells in the table, and series-parallel graphs with skip links at 16 and 32 nodes. A graph that is no longer proved optimal fails them.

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
cargo test --locked --release -p semiotic4-network --test dag_refine
cargo test --locked --release -p semiotic4-network --test dag_scale -- --ignored --nocapture
```

`DAG_SCALE_BUDGET`, `DAG_SCALE_SEEDS`, `DAG_SCALE_ONLY` and `DAG_SCALE_NODES` select the budget, the seeds per cell, the graph classes and the sizes of the scale table.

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
