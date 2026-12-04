# Minimum uniform scale for disk clearance in force and orbit

Use `force-optimal` or `orbit-optimal` to find the smallest uniform expansion that gives every disk an author-chosen amount of clear space. Both profiles use the current family's native centers, hierarchy, paths and node data. Each disk retains its radius as the centers and viewBox expand together. The return value identifies the pair of disks or chart boundary that determines the optimum.

## The author control

`padding` is a whole number from 0 to 128 logical scene pixels, defaulting to 12. It specifies the minimum distance between painted disk boundaries and between each painted disk and the viewport boundary. The computation includes the review's 1.25-pixel node stroke. It prices neither labels nor links. Use native-size viewing to see the requested logical spacing at 1:1. Fitting the entire scene into a narrower CSS viewport scales the displayed distances.

`layout: "authored"` optimizes expansion for the disk centers obtained from the authored seed. The default `layout: "candidates"` considers every distinct native candidate in the existing force/orbit family comparator and takes the lowest exact required scale. The candidate list, actual center coordinates and limiting witnesses are included. This optimization holds centers in fixed proportion. Arbitrary unconstrained placements are outside its scope.

## The mathematical result

For a pair at center distance d with painted radii r and R, the squared scale must be at least (r + R + padding)² / d². A disk at distance b from the nearest bounding side requires a squared scale of at least (r + padding)² / b². The maximum of all these requirements and one is achievable. Any smaller scale violates a requirement attaining that maximum. Minimizing this value over the emitted candidates solves the stated continuous problem.

Native force and orbit provide disk centers on a millipixel grid. The solver compares ratios by integer cross multiplication and returns the optimum squared scale as `scaleSquared.numerator` and `denominator`. It also returns the smallest thousandth-of-scale tick meeting that exact minimum. A result of 1,375 ticks draws at 1.375×, preserving six decimal places in expanded node centers and scaling orbit guides and connection paths consistently. `lowerBound` and `upperBound` use these integer ticks. Equal painted radii let the solver find critical pairs with a closest-pair sweep. Unequal radii use direct pair comparisons. Zero distance between distinct centers with positive radii proves no finite expansion is feasible for their layout. An infeasible result has `feasible: false`, null scale bounds and a witness.

Lean proves attainment and the universal lower bound for the squared scale over any linearly ordered field, as well as the exact least integer display tick. For equal radii it proves that the nearest pair dominates every more distant pair and that the sweep can discard pairs outside the best known distance. It also proves the coincident-center obstruction. The instance checker independently rebuilds the native family candidate pool, checks the chosen base coordinates, computes each pair and border requirement, audits source identities and transforms, and tests the actual serialized expanded disks with exact decimal arithmetic. Lean and nanoda check the continuous result on that pool. The native force relaxation and orbit seed generation define the input center configurations to this proof.

| Fixture | Result |
| --- | --- |
| Eight-node editorial force network, 45-pixel padding | Minimum 1,001 ticks across six settled layouts, compared with 2,070 for the authored seed. The copy and photo disks determine the scale. The sweep evaluates 29 of 168 possible pair distances across those candidates. |
| Eleven-node orbit collection, 36-pixel padding | Minimum 1,375 ticks across four effective sibling orders. The history and print disks determine the scale. The sweep evaluates 25 of 220 possible pair distances. |
| Deep, single-child orbit | Two centers coincide on the serialized grid. No finite isotropic expansion separates them. |

For offline replay, prepare the pinned runtime workspace in the math lab and run its checkers. [Lab setup](https://github.com/nteract/semiotic-math-lab#reproduce-the-laboratory) · [test_disk_clearance.py](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/network/test_disk_clearance.py)

The checker also accepts `--request input.json --result output.json` for individual replay. [Lean model](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/network/DiskClearance.lean) · [Rust implementation](../crates/network/src/families/disk_clearance.rs) · [Independent checker](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/network/test_disk_clearance.py)
