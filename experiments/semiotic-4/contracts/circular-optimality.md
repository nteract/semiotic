# Circular Sankey return-side optimum

`kind: "circular-optimal"` keeps the node columns, authored row order, flow widths and full/faded threshold fixed. It first finds the smallest possible number of simultaneous tracks on the busier side. It then minimizes the flow-weighted distance from both return endpoints to their assigned side. One access step is one row of travel. Each return also pays two fixed port steps multiplied by its flow. Both endpoints of a faded return still count toward access.

Set `extraTracks` to allow 0–256 additional tracks on each side above the minimum. The cap stops at the busiest column’s total full returns. All existing return routing options work, including `minValue`, `maxFullLinks` and individual side pins. `includeScene: true` includes both the conventional and selected drawings, using the same port, ribbon, horizontal track and fade geometry. [Return controls](network-returns.md) · [Example request](../fixtures/network/circular-optimal.json)

## A tradeoff an author can see

The example has three parallel returns between shipping and intake, plus a top-pinned intake loop, a bottom-pinned exception loop and a faded audit link. Local congestion never exceeds four full returns in a column. Two tracks per side still fail. At intake, the top pin leaves room for only one of the three parallel returns above the drawing. At shipping, the bottom pin requires at least two of those same three returns above the drawing.

| Allowance | Smallest possible peak | Chosen peak | Minimum access within cap |
| --- | ---: | ---: | ---: |
| No extra tracks | 3 | 3 | 70 |
| One extra track | 3 | 4 | 62 |

The output reports `minimumPeak`, `trackCap`, `peakTracks`, `metrics.access`, the route plan for each original link and integer column prices for independent replay. `lowerBound` and `upperBound` are both the access optimum under the selected cap. The visual objectives cover track count and endpoint access distance. Ribbon widths and spacing determine the displayed pixel heights; optimizing that separate quantity can produce different assignments.

## Why the solver can finish

Give a full return spanning columns a through b a unit-capacity arc from boundary a to boundary b+1. One unit of flow selects the top side. Fix that flow for a pinned return. A faded return has an empty span. At each column a backward arc carries exactly the number of top returns in that column. If total depth is d and the allowed peak is k, constraining that arc between d−k and k enforces both side capacities. This network has one arc per return and one arc per column.

A binary search of feasible capacities finds the minimum peak. Signed arc costs encode the difference between top and bottom access. The solver starts at the cheapest bound for each arc, then uses shortest augmenting paths with integer potentials to restore flow conservation. At the optimum, the potentials yield nonnegative column prices. Each route pays a toll for every occupied column on its side. Summing the cheapest permitted priced choice for each individual return gives a lower bound after crediting both sides’ track capacity. Equality certifies the chosen access score. An infeasible smaller peak yields column prices whose compulsory toll exceeds the total credit at that peak. [Minimum-cost circulation and reduced costs](https://people.orie.cornell.edu/dpw/orie633/LectureNotes/lecture12.pdf)

There is a direct algorithm for every network with unpinned full returns. Partition the intervals into reusable track colors on a single side, then alternate those colors above and below. The peak is half the maximum simultaneous count rounded up. Integer column buckets make this placement linear in links plus columns once intervals are known. If the individually cheapest side choices also fit the cap, both goals close with zero circulation solves. This includes all single-row layouts with unpinned full returns and any visibility threshold. Competing ribbons of variable width still retain their flow encoding.

For pinned cases, each circulation has O(R+C) arcs and vertices for R returns and C columns. The supply to be balanced is O(R): total variation in active depth across columns is at most 2R. Each augmentation sends at least one integer unit, using a priority queue over the residual network. The solver therefore takes polynomial time for every admitted chart. This analysis covers placement of prepared returns. Shared graph preparation, the comparison against the conventional router, final track packing and optional scene serialization also contribute to end-to-end time.

## Verification

Lean’s `weakDual` theorem bounds **every** legal fixed-capacity side assignment for arbitrary finite networks. `splitMinimum` proves that splitting a minimum one-side interval coloring in two attains the globally minimum two-sided peak. Instance replay reconstructs columns, link costs, pins and visibility from the request, binds the selected side and track plan to its original IDs, and verifies the two optimality statements. The independent nanoda kernel checks the exported proofs. The witness size is linear in links and columns. Native differential tests compare 384 seeded pinned/faded interval networks at three track allowances against all permitted side assignments. The replay suite also verifies a 40-return case and rejects a feasible, correctly scored higher-cost route and a forged bottleneck. [Lean model](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/network/CircularAssignment.lean) · [Replay bridge](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/network/check_circular_optimal.py)

Run the native example from `experiments/semiotic-4`.

```sh
cargo build --locked --release -p semiotic4-network
target/release/semiotic4-network circular-optimal < fixtures/network/circular-optimal.json
```

For offline replay, prepare the pinned runtime workspace in the math lab and run its checkers. [Lab setup](https://github.com/nteract/semiotic-math-lab#reproduce-the-laboratory) · [test_circular_optimal.py](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/network/test_circular_optimal.py)
