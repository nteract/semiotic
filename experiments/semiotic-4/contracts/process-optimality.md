# Process Sankey lane optimality

An author can now ask how far a process drawing is from the best possible lane order under explicit prices. The native and browser solvers return a chosen order, its score, a lower bound applying to every permitted order, and the remaining gap. A zero gap establishes global optimality for that drawing model. Arithmetic in the scorer uses integers. The bounds use the same units even as the set of examined orders grows.

[Open the interactive review](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/examples/process-optimality/index.html) in the math lab’s prepared workspace. Its CI artifact `semiotic-4-process-optimality` contains a single offline HTML file with the solver embedded. Try the dispatch example first, then fulfillment with zero and 20,000 geometry evaluations. The dropdown above the chart switches between chosen and authored lanes. Hover or focus a band or ribbon to inspect the identity, amount and transfer time.

## What the author is buying

The fixed inputs are an activity lane for each distinct node, positive-duration directed transfers, their times and amounts. Authors may reorder every lane. The order scorer uses straight reference connections and activity rectangles. The [inventory display](network-author.md#what-the-inventory-layout-optimizes) uses the selected order with variable stock levels and curved connections. These two models have separate guarantees. Repeated transfers, opposing directions, isolates and disconnected networks are supported.

| Input price | One unit of the measured feature |
| --- | --- |
| `avoidCrossings` | One pair of transfers with disjoint endpoints whose centerlines exchange vertical order inside their shared time interval |
| `leaveRoom` | One transfer ribbon entering the interior of an unrelated activity band for a positive time interval |
| `shortenLinks` | One unit of transferred flow moving one lane vertically |
| `keepGroupsTogether` | One intervening lane between a pair with the same explicit group |
| `keepOrder` | One lane of displacement from a node’s authored position |

Multiply each feature count by its price and sum. For example, prices of 40 for a crossing and 1 for flow travel make one crossing as expensive as 40 units of flow moving one lane. Group gaps count every labeled pair, including pairs that span other members of the same group. A contiguous group of four already contributes four gaps.

The separate `process-optimal` author profile uses fixed prices. Omit `costs` for defaults of 40, 10, 1, 0 and 0 respectively. Within an explicit costs object, omitted prices are zero, booleans mean zero or one, and integer prices range from 0 to 1,000. Existing `kind: "process"` author configurations continue using pool-normalized preferences.

## Where an all-orders result comes from

| Network and goals | Why the solver can stop |
| --- | --- |
| Independent chains with arbitrary time windows, amounts, repeated and reversed transfers | Traverse the undirected path components and place each consecutively. Every transfer travels one lane, disjoint transfer centerlines cannot cross, and no ribbon enters an unrelated band. Active group and authored-order goals also have to attain their own floors. |
| Single dispatch hub, optionally with isolated lanes | All transfer pairs share an endpoint. Aggregate the price per spoke, including eligible clearance, then put heavier spokes successively one, one, two, two, three, three lanes from the hub. A lane line has only two positions at each distance. This route supports inactive group and displacement prices and either inactive or fully reducible clearance. |
| Any finite transfer graph, optimizing flow travel, group gaps and authored displacement | A pair at distance d crosses exactly d boundaries between lanes. The price of a boundary depends only on the set above it. A subset table therefore captures the exact minimum for every choice of lanes in a prefix, including authored displacement charged at placement time. |
| Branching networks with full activity coverage | If each unrelated band contains a transfer’s entire window, its ribbon covers exactly the lanes strictly between the endpoints. When this holds for every transfer the solver folds the complete clearance price into the same subset computation. Windows may differ across transfers. |
| Independent structural components with zero authored-displacement price | Removing other components can only shorten internal distances. Concatenating locally optimal orders attains the sum of their minima. A group whose gap price is positive connects its members even when no flow joins them. |
| Arbitrary timed geometry | Every fixed crossing or band overlap on assigned rows persists in all completions. The exact remaining structural minimum plus these fixed penalties bounds an entire branch. A search can discard the branch, improve its chosen order, or retain a lower bound when its budget expires. |

For n lanes the general structural algorithm needs 2ⁿ states and n·2ⁿ⁻¹ predecessor choices. It stores just one cut from each complementary pair of subsets. At 20 lanes the two main arrays total 12 MiB. Independent components pay this cost per component. For a path forest the indexed recognition and ordering step is O(n + m) for n lanes and m transfers. A Lean adversary theorem requires inspecting Ω(m) edge records even on a positive four-lane instance to certify that every transfer can achieve unit travel. Returning all n lane IDs takes Ω(n). This makes the path route asymptotically optimal for this input/output model. Identifier and group maps use expected-time hashing. Rendering and scoring an optional authored comparison have separate costs.

The weighted hub route takes O(n + m + k log k) with k distinct spokes. For distinct arbitrary spoke prices, an output can represent at most two orderings per equal-distance pair, for at most 2^⌊k/2⌋ compatible price orderings out of k!. This gives an Ω(k log k) **comparison-model** lower bound in the worst case. This counting argument is separate from the kernel-checked proof of minimum drawing cost. Fixed-width integer sorting admits other computation models.

Even the restricted goal of minimizing flow travel includes unweighted Minimum Linear Arrangement. Give each undirected edge an arbitrary direction, a unit flow, and valid transfer times, and set the other prices to zero. Every process lane order has exactly the original arrangement cost. The decision problem is NP-complete. A polynomial-time exact solver for all these inputs would imply P = NP. [Garey, Johnson and Stockmeyer, 1976](https://doi.org/10.1016/0304-3975%2876%2990059-1)

## What the bounds cover

The mathematical statements quantify over arbitrary finite inputs satisfying their hypotheses, including infinite families of networks. The wire profile admits 1–128 lanes and at most 256 transfers. Whole-graph subset DP and geometric refinement each admit up to 20 lanes. Component DP admits at most 20 lanes per component and at most 2,097,152 total nontrivial subset states. Above those limits, the solver can still return a direct optimum or a feasible order with a conservative bound. For a high-degree lane, only two neighbors fit at each distance. The solver sums the cheapest possible extra travel over all lanes, counts each transfer at most twice, and retains the strongest individual-lane bound too. These bounds also apply when group and displacement prices are positive.

`searchBudget` ranges from zero to 100,000 and defaults to 20,000. It limits drawing evaluations after the structural seed. The solver first tries swaps from the authored and seeded orders, with up to 512 evaluations per distinct seed. It spends any remaining allowance on geometric prefixes where whole-graph search is supported. A second work limit caps the product of evaluations and worst-case geometry terms at ten million. A budget of zero still computes eligible structural optima. With an open search frontier the solver reports its smallest outstanding lower bound or the best feasible score, whichever is smaller. The work counters distinguish evaluated subset states, predecessor choices, swap drawings, geometric prefixes and prunes.

Lean and the independent nanoda kernel check general geometric and arrangement theorems. Separate receipts bind specific requests and returned witnesses to the proofs. Ordinary native/WASM results come from Rust; a per-result receipt requires replay. The repository also cross-checks Rust against a separate exhaustive scorer for small graphs. These guarantees concern the five named features and given rendering primitives. They do not model label readability, curved rerouting, variable lane spacing or human task performance. [Proof scope and replay](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/network/README.md) · [Reproducible measurements](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/benchmarks/process-optimality.md)

## Run it

Run these commands from `experiments/semiotic-4`.

```sh
cargo build --release --locked -p semiotic4-network
target/release/semiotic4-network process-optimal < fixtures/network/process-arrangement-timed.json
```

For offline replay, prepare the pinned runtime workspace in the math lab and run its checkers. [Lab setup](https://github.com/nteract/semiotic-math-lab#reproduce-the-laboratory) · [study-process-optimality.py](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/scripts/study-process-optimality.py)

The same JSON works with `semiotic4-network author` and the network WASM author entry. Set `includeScene: true` to include both drawings and the authored feature counts. The browser review and both wire entry points use the same solver. [Input schema](network-author.schema.json) · [Timed example](../fixtures/network/process-arrangement-timed.json)
