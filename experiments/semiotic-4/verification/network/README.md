# Network layout certificates

A certificate answers a question about one graph and a particular choice of objective. For an exhaustive result, every permissible assignment of nodes to rows has a score greater than or equal to the reported score, in the chosen priority order. Multiple assignments can tie. The proof also identifies the smallest attainable value of the first metric. [Lean definitions and proofs](NetworkOptimality.lean)

## What changes between assignments

A process Sankey has one ordered block containing every lane. Its transfer times remain fixed. A DAG or circular Sankey has one ordered block per layer. A layout can permute the nodes within each block. DAGs may supply ranks or use longest-path ranks from sources. DAG links may advance through any number of layers. Circular forward links span one layer. In a circular request all same-layer and backward links use the selected overflow side.

The score compares four integers.

| Component | Measured quantity |
| --- | --- |
| Crossings | Count unordered forward-link pairs with four distinct endpoints. For process transfers with overlapping open time intervals, count a reversal of source and target row order. Circular forward links use this inversion test in their shared layer interval. DAG links are straight segments between node rows and layers. On a common horizontal interval of positive length, count a strict reversal of interpolated height order between its endpoints. Ties, touches, and collinear overlaps contribute zero. |
| Grouping | For every pair of nodes with the same assigned group in one layer, count intervening rows. For a pair in adjacent layers count the absolute row difference. Other pairs contribute zero. All process lanes share one block. |
| Obstructions | In a DAG, count every pair of an edge and a node whose center lies on that edge strictly between its endpoint columns. Also count every unordered edge pair whose straight segments coincide over a positive horizontal distance. This includes duplicate links and collinear links with a shared endpoint. The component is zero for process and circular Sankeys. |
| Span | For a forward link, multiply its value by its absolute row difference. For a return link, add the two endpoints' row distances to the selected exterior rail, then multiply by the link value. The nearest row is one unit from the rail. |

Crossing priority minimizes crossings, then grouping, obstructions and span. Group priority exchanges crossings and grouping. DAG clearance priority minimizes obstructions, then crossings, grouping and span. Each later component breaks ties in all earlier components. Overflow clearance changes drawn spacing, while rail side can change the span score. For DAGs, the theorems `dagCrossing_iff`, `nodeObstruction_iff` and `edgeObstruction_iff` relate integer calculations to exact rational segment heights. A node obstruction requires equality with the node row inside the open column interval. Collinear overlap requires equal heights at both ends of a common interval of positive length. For process and circular layouts, the crossing objective is an endpoint-order proxy. Counting intersections of rendered curves, return tracks, or ribbon boundaries would require a geometric model. Label readability and human preferences require separate evaluation.

## What Lean checks

| Stage | Theorem for the exact request and Rust result |
| --- | --- |
| Authored | The order equals the request's input order inside each block. The reported score equals an independent Lean calculation. |
| First pass, exhaustive search | The order is feasible, its score is correct, and it belongs to the authored order's one-swap neighborhood. No single adjacent swap in any one block, or retaining the authored order, gives a better score. |
| Optimized, exhaustive search | The order is feasible, its score is correct and it attains the global minimum over all within-block permutations. |
| First pass and optimized, bounded search | Both stages have feasible orders and correct scores. Both scores are at least as good as the authored score. The optimized score is at least as good as the first pass score. |

The global theorem quantifies over `List.Perm` independently for each block. The proof of `mem_orders_iff` shows that the Lean enumeration covers exactly these assignments. The local theorem quantifies over every valid layer and adjacent pair index. Lean checks the Rust candidate and score against independently computed alternatives. Neither theorem assumes that Rust visited its claimed search space. The number of assignments is the product of the factorials of the block sizes. Exhaustive proof replay is practical for small instances, and grows with that product and the number of edges.

## Replaying a result

From `experiments/semiotic-4`, activate the pinned environment containing Lean 4.36.0, mathlib, leanexport and nanoda. The bootstrap script supports Apple Silicon macOS. [Environment setup](../lean-environment.md)

```sh
cargo build --release --locked -p semiotic4-network
request=fixtures/network/process.json
output=$(mktemp -d)
target/release/semiotic4-network < "$request" > "$output/result.json"
python3 verification/network/check.py "$request" "$output/result.json" \
  --work "$output/proof" --cache "$output/modules" --mutations
```

The runner prints a JSON receipt only after the Lean and independent nanoda kernels accept the exported theorems. The optional `--work` path must be new. It retains the generated Lean declarations and receipt for inspection. Point `--cache` at a trusted, reusable directory to share the compiled generic model across requests. With `--mutations` a nontrivial exhaustive example must reject a duplicate-node order, a wrong reported score and a feasible, correctly scored order that loses to a competitor.

To exercise the public replay command on known coordinates, run the regression script with the same proof environment. It checks a fractional crossing, a crossing outside the shared interval, a boundary touch, collinear segments, a zero-width overlap, two collinear links sharing a source, diverging links sharing a source and duplicate links. Each has independent expected crossing and obstruction counts. It also supplies a modified graph, an incorrect score, a duplicate node and an invalid request to the certificate command and requires a rejection for each.

```sh
python3 verification/network/test_replay.py target/release/semiotic4-network
```

The Python bridge reads the original request and actual Rust result. It maps input IDs and group names to integers, resolves optional DAG ranks, checks the normalized graph the gallery draws, and emits declarations containing graph data, candidate orders and scores. Lean independently calculates the blocks and objective from these declarations. The receipt binds the original bytes of both files, the model, the bridge and the generated Lean module by SHA-256. Receipts also identify the checked stage claims and theorem roots. The bridge and its mapping between JSON and Lean are part of the trust boundary. The allowed foundation axioms are `propext`, `Classical.choice` and `Quot.sound`. General Rust implementation correctness, rendering geometry, timing and the human perception of legibility are outside these per-result theorems. [Replay bridge](check.py) · [Axiom audit](../proofs/AxiomPolicy.lean) · [External kernel configuration](../nanoda.json)

## Global process lane arrangement

The `process-optimal` experiment arranges one row per entity with fixed transfer times and fixed author prices. For example, enter these commands from `experiments/semiotic-4` in the pinned Lean environment.

```sh
cargo build --release -p semiotic4-network
request=fixtures/network/process-arrangement.json
result=$(mktemp)
target/release/semiotic4-network process-optimal < "$request" > "$result"
python3 verification/network/check_process_arrangement.py "$request" "$result"
python3 verification/network/test_process_arrangement.py target/release/semiotic4-network --out target/process-receipts.json
```

The structural objective charges for flow-weighted row distance, intervening rows between every same-group pair, and movement from the authored row. Each transfer contributes its price times its flow value to the weight between its endpoints. Each same-group pair contributes the grouping price. Crossing a row boundary charges the sum of all pair weights with exactly one endpoint above that boundary. Lean proves that summing these charges equals weighted endpoint distance. Subtracting one grouping price per group pair gives the exact intervening-row metric.

For a subset of lanes `S`, the optimum prefix cost is the boundary charge for `S` plus the minimum, over each candidate last lane `v`, of the optimum for `S` without `v` and the movement charge for placing `v` at row `|S| − 1`. Lean proves that this recurrence and its zero base case uniquely determine the minimum over every permutation. It also proves that fixing any sequence of bottom rows preserves the optimality of a minimum-cost arrangement of the remaining top rows. Lean also counts exactly 2ⁿ subsets and n·2ⁿ⁻¹ predecessor choices for n ≥ 1. The theorems cover arbitrary finite graphs, natural-number weights and per-row placement charges. [Structural proofs](ProcessArrangement.lean)

For an actual structural-only result with up to 12 lanes, Python reconstructs a potential with one natural number per subset. Lean checks every Bellman inequality and checks that the reported winner attains the potential of the full set, including the group offset. Both kernels check the exported statement that every feasible permutation costs at least the reported score. The seven-lane fixture has a certified optimum of 129. Append `--large` to the test command to replay the 12-lane fixture and all 4,096 subset potentials. [Structural fixture](../../fixtures/network/process-arrangement.json)

For four or fewer lanes with a positive timed geometry price, the checker enumerates every row order. Lean independently scores it with the exact rational time-coordinate model, checks the returned order's crossing and band-overlap counts, and proves that the optimal cost lies in the reported interval. The four-lane fixture reaches 103 with one crossing and four band overlaps. The regression suite also replays a legitimate open interval from a zero search budget and rejects a forged optimum. [Timed proof](ProcessArrangementTimed.lean) · [Time geometry](ProcessClearance.lean) · [Timed fixture](../../fixtures/network/process-arrangement-timed.json)

An adjacent-path certificate can cover a much larger graph. If every transfer spans exactly one row, its travel is as short as possible, independent transfers cannot cross, and each unrelated activity band is clear. The replay accepts these layouts up to the native input limit of 128 lanes when the selected order also incurs zero weighted grouping and movement costs. CI verifies a shuffled 128-lane, 127-transfer path with optimum 8,128, then breaks adjacency by swapping two interior rows and requires rejection. [Path proof](ProcessPathCertificate.lean)

Hosted CI also runs the 12-lane fixture with `--large`. The optional `--out` bundle includes each positive case’s receipt, request JSON and native result JSON. The two strings preserve the exact UTF-8 bytes needed to reproduce the input hashes.

The JSON bridge translates original entity IDs, flow values, group membership, prices and the selected order to Lean inputs. The receipt hashes that bridge and both input files. It covers the discrete rows, timed geometry and bounds examined in its stated scope. The proof of the mathematical recurrence is independent of the Rust code. A particular larger native result, an emitted SVG and measured execution time each need their own evidence. [Replay bridge](check_process_arrangement.py)

## Other network layouts

The additional proofs cover fixed-column and return routing, node orders, subtree composition, ordered packing and fixed-center clearance. After activating the pinned Lean/nanoda environment, the native replay suites accept the release binary and an optional receipt output path.

```sh
mkdir -p target/network-optimality-receipts
for family in circular_optimal dag_optimal ordered_optimality hierarchy_optimal treemap_optimal circlepack_optimal disk_clearance; do
  python3 "verification/network/test_${family}.py" target/release/semiotic4-network --out "target/network-optimality-receipts/${family}.json"
done
```

Each receipt states its objective and search space. The verification job also checks forged claims, and the browser job exercises the same profiles against the native solver on the chart fixtures. [Profile scopes and experiments](../../contracts/network-optimality.md)
