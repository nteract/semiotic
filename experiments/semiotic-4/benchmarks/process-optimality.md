# Process Sankey optimality measurements

The 20-lane weighted multigraph reached its minimum structural score of 5,761 after 10,485,760 predecessor comparisons. There are 2,432,902,008,176,640,000 possible lane orders. Two 128-lane workloads reached their full visual score minima directly. The ten-lane fulfillment example improved from 243 to 143 points. Independently scoring every permutation established that 143 is optimal. The solver itself reported a lower bound of 73, leaving a 70-point gap in its own certificate.

Run from `experiments/semiotic-4` with Python 3 and the pinned Rust toolchain.

```sh
cargo build --release --locked -p semiotic4-network
python3 scripts/study-process-optimality.py target/release/semiotic4-network --repeats 7
```

## Work and end-to-end time

Fixed seeds and fixtures determine the scores and work counts. Both ends of a closed interval give the global minimum. In an open interval the lower endpoint is a bound on every order and the upper endpoint is the actual cost of the returned drawing. Times below are medians of seven fresh CLI processes after one warm-up per workload on Darwin arm64 with Rust 1.89.0 and Python 3.9.6. They include process launch and JSON input and output. The subset and predecessor columns count structural search work. Swap evaluations and geometric prefixes share the work budget. The search first tries swapping pairs of lanes to improve the drawing, then uses the remaining budget to narrow the interval.

| Workload | Lanes / transfers | Budget | Lower–upper | Subsets | Predecessors | Swap evaluations | Geometric prefixes | Median ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Full-width activity with nested transfers | 12 / 24 | 0 | 2,232–2,232 | 4,096 | 24,576 | 0 | 0 | 2.1 |
| Arbitrary weighted transfers | 16 / 35 | 0 | 3,076–3,076 | 65,536 | 524,288 | 0 | 0 | 2.7 |
| Arbitrary weighted transfers | 20 / 50 | 0 | 5,761–5,761 | 1,048,576 | 10,485,760 | 0 | 0 | 13.5 |
| Good Earth, positive-duration claims | 20 / 31 | 5,000 | 4,046–4,758 | 1,048,576 | 10,485,760 | 702 | 4,298 | 24.3 |
| Fulfillment shifts | 10 / 14 | 0 | 73–243 | 1,024 | 5,120 | 0 | 0 | 2.2 |
| Fulfillment shifts | 10 / 14 | 20,000 | 73–143 | 1,024 | 5,120 | 585 | 19,415 | 8.5 |
| Full geometry, small | 8 / 15 | 100,000 | 857–857 | 256 | 1,024 | 196 | 155 | 2.4 |
| Full geometry, bounded | 12 / 36 | 0 | 2,657–3,902 | 4,096 | 24,576 | 0 | 0 | 2.2 |
| Full geometry, bounded | 12 / 36 | 5,000 | 2,662–3,687 | 4,096 | 24,576 | 776 | 4,224 | 14.4 |
| Geometry-only, dense | 12 / 55 | 5,000 | 0–2,964 | 0 | 0 | 512 | 2,200 | 17.4 |
| Beyond the subset limit | 21 / 45 | 5,000 | 2,233–10,609 | 0 | 0 | 512 | 0 | 5.8 |
| 16 interleaved eight-lane cycles | 128 / 128 | 0 | 672–672 | 4,096 | 16,384 | 0 | 0 | 2.5 |
| Weighted dispatch hub | 128 / 170 | 5,000 | 327,887–327,887 | 0 | 0 | 0 | 0 | 2.5 |
| Shuffled path | 128 / 127 | 5,000 | 24,384–24,384 | 0 | 0 | 0 | 0 | 2.3 |

The mixed seeded and Good Earth cases charge 17 per crossing, 11 per unrelated band overlap, 3 per flow-weighted lane step, 5 per intervening same-group row and 2 per authored row moved. Fulfillment uses the review’s defaults of 40, 10 and 1 for crossings, overlaps and travel. The dense geometry-only case prices crossings and overlaps at 29 and 9. Its transfer count limits affordable geometric work to 2,712 evaluations, split across 512 swaps and 2,200 prefixes. The 21-lane example exceeds the subset limit for a connected graph with authored displacement. Limiting each lane to two neighbors at each distance raises its lower bound by 482 points. A further 512 swap evaluations cut the cost of the authored drawing from 16,600 to 10,609. The 128-lane cycle workload factors into 16 components and each component attains 14 lane steps.

The Good Earth case preserves the example dataset’s node order, family labels, integer flow weights and times of its 31 positive-duration claims. Four same-stage claims have zero duration and fall outside this experiment’s input domain. The v4 geometry derives activity bands from incident transfers. [Good Earth dataset](../../../docs/src/pages/examples/data/good-earth-to-lying-flat-process-sankey.json)

## Independent checks

The standard study independently priced all 5,449 lane orders across 22 small graphs using oriented segment intersections and clipping against the open rectangles of the activity bands. It verified the five raw metrics on every returned order and that each reported interval contained the exact minimum. It ran four price profiles and four increasing budgets, producing 352 CLI results. Every interval tightened or stayed fixed as the budget increased. All final intervals closed.

An additional exhaustive run independently scored all 3,628,800 orders of Fulfillment shifts at its default prices. The exact minimum is **143**. At a budget of 360 the solver reaches that minimum using 360 swaps and zero geometric prefixes. With 100,000 requested evaluations its own lower bound reaches 75. One optimal top-to-bottom order is lab, return, inspect, intake, pick, review, invoice, bill, pack, ship. It has zero crossings, six band overlaps and 83 flow-weighted steps, scoring 0 × 40 + 6 × 10 + 83 = 143. Request the slow oracle explicitly to reproduce this result.

```sh
python3 scripts/study-process-optimality.py target/release/semiotic4-network --fulfillment-oracle
```

The Rust unit tests separately enumerate all 4,096 labelled directed four-lane supports against all 24 orders. They compare every bottom-up completion bound to exhaustive scores on a five-lane weighted multigraph, reject corrupted certificates and check the 20-lane complete graph against its closed-form distance sum. The hub oracle covers all six possible hubs, every nonempty subset of their five neighbors, three price profiles and all 720 orders, with unequal weights and repeated transfers. The local degree lower bound was checked across all 1,024 five-lane undirected supports with weighted transfers in both directions.

```sh
cargo test --locked -p semiotic4-network --lib
python3 scripts/study-process-optimality.py target/release/semiotic4-network --oracle-only
```
