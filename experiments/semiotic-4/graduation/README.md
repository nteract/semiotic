# Layout graduation scorecard

Each covered solver has two successive chart snapshots. The second adds observations. The corpus records the selection and source file for each extract from Semiotic's documentation. The scorecard sends the same requests through the base and proposed release WASM artifacts and measures the returned geometry independently of the solver's optimality telemetry.

## Reading a result

A promotion that changes what a solver draws requires all three conditions for every affected family.

1. Both candidate snapshots have zero measured hard legibility violations. Checks include expected marks and identities, viewport containment, overlap or clearance, and geometry that carries the input values where applicable.
2. The summed gap across both snapshots decreases, or previously present marks move less between snapshots. Gap compares a perceptual objective with a fixed lower bound. Bounds can be loose. The report records the units per family below. Stability sums distances between matched centers in pixels. Axis stability counts changes in tick visibility. Annotation stability measures movement relative to the data anchors.
3. Candidate p99 solver time is at most the base p99 on **each** snapshot. The gate alternates the order of the two release WASM instances in one Node process and compares nearest-rank p99 in unrounded nanoseconds. Timing includes Rust decoding, solving and constructing the output. Module startup, host buffer copies and host-side checks happen outside the timed section. Each call must reproduce its initial output bytes.

For changed output the family and author reports list the objectives that improved and worsened under `quality`. The gate permits a tradeoff. If a smaller summed gap comes with more movement or vice versa, review the individual frames and the reader task before interpreting the result.

Both builds use a fixed number of synchronous calls per snapshot. Axis labels, annotations, the headless chart solvers and the author controls run 1,024 warmups and 4,096 measured calls each. On these short calls, a few interruptions on a shared runner can move the tail substantially. The larger sample puts p99 at the 41st slowest call instead of the fourth. Direct network and physics cases, including the large DAG refinement, keep 40 warmups and 320 measured calls. The schedule depends only on the solver family.

| Family | Gap measured on the corpus |
| --- | --- |
| DAG, Sankey, process | Crossings between independent links in the same layer strip or time span, above a floor of zero. |
| Circular Sankey | Peak occupied top or bottom tracks above half the peak simultaneous return intervals rounded up. |
| Treemap | Worst leaf aspect ratio above one. Leaf area must agree with input weight. |
| Circlepack | Shelf height above the largest integer disk diameter. Disk area and requested clearance must hold. |
| Arc, radial, chord | Alternating endpoint pairs in rendered order, above zero. Chord counts each unordered link once. |
| Matrix | Total weighted distance of each non-loop link beyond the closest possible off-diagonal cell. |
| Tree, cluster, partition | Group switches in leaf reading order beyond the minimum needed to visit all groups. |
| Force, orbit | Uniform viewport enlargement above the original scale while preserving disk clearance. |
| Axis labels | Potential retained weight of all ticks minus the selected feasible score. Required ticks and the inter-label gap must hold. |
| Annotations | Count of labels away from the requested northeast slot. Label bounds, collisions and data occlusion are checked directly. |
| Physics | Sum of squared distances to authored targets. The fixed snapshots require separated disks, in-bounds trajectory samples and allowed final placements. |

## A change that draws the same thing

The treemap timing gate covers the focused strip profile. When the adaptive solver
is present in either checkout, `node graduation/treemap-family.mts BASE_DIR HEAD_DIR`
also checks the nested six- and seven-leaf author requests. It preserves the default
bytes and checks adaptive replay, selection, identity, area, containment and coverage.
The reported aspect gap and shortfall below an 18-pixel shorter side describe these
two snapshots only. The pilot makes no claim of a timing or quality gain.

Compiler options, a dependency update or a refactor can change the release module without changing a single returned byte. Such a change has no gain to demonstrate, so the reporter records which of three bases a family passed on.

| Basis | Evidence | What is required |
| --- | --- | --- |
| `identical-module` | The release WASM digests match. | Zero hard violations, complete samples and identical output on both snapshots. The report records timings but skips the timing comparison. |
| `identical-output` | The module differs and every corpus snapshot returns the same bytes. | Zero hard violations, complete samples, and candidate p99 at most the family's allowance times the base p99 on **each** snapshot. |
| `strict-gain` | Any returned byte differs. | The three conditions above. |

The allowance in `thresholds.json` pays for checks the base build did not make, such as arithmetic overflow detection. It never excuses a hard violation, and it does not apply once output changes. Identical output is established on the corpus fixtures, the same evidence a gain is measured on.

The ordinary identical-output allowance is 1.25 for **every** family. Only the exact pair of workspace digests in `overflowCheckTransition` gets the two historical exceptions in `equivalentMaximumP99RatioByFamily`. Those measurements covered the cost of enabling release overflow checks. The report records the figure a family was held to as `p99Allowance`.

| Family | Allowance | Candidate p99 over base p99 with overflow checks on |
| --- | --- | --- |
| `process` | 2 | 1.44 to 1.66 |
| `physics` | 2.2 | 1.33 to 1.82 |
| The other sixteen | 1.25 | 0.60 to 1.24 |

The ratios come from eight scorecard runs on Apple Silicon, each timing both snapshots of every family: sixteen measurements per family. A family's own figure is its worst measurement plus one fifth, rounded up to the next 0.05. A name in `equivalentMaximumP99RatioByFamily` that is not a corpus family is refused when the policy is read.

The two entries apply only to the pre-overflow and checked release manifests pinned in `overflowCheckTransition`. Each build records its workspace manifest digest next to its WASM. Missing metadata, a different manifest, or a later comparison between two checked builds uses the general allowance.

The scorecard also measures a four-column, 32-node DAG before and after two edges are added. It checks the geometry for hard violations and crossing regressions, and records p99 alongside both drawings. This exercises the explicit 100,000-step search budget used to improve a final drawing. For latency-sensitive redraws, `searchBudget: 0` skips refinement. The original fixtures and their timing gates still run.

## Author controls

Process inventory and its native renderer participate in the process ordering
corpus. That corpus scores the straight reference layout. As soon as either
module is present in the base or candidate, the native gate also requires
10,000 cases checking minimum opening stock, timed levels and strip geometry
on the process author scene. These checks make no claim about the number of
crossings in the curved drawing.

The scorecard reports twelve additional pairs under `controls`. Each runs through its family’s release WASM and decision checks. These small requests use the existing short-call sample counts. The direct layout fixtures remain in place.

- Matrix ranks two supplied orders, then all three orders with the complete scenes from the dependency matrix fixture. The checker verifies that the evidence survives intact, including each cell's contributing records. It recomputes every weighted score and checks the winner. Stability measures row movement in the chosen order.
- Physics also opens ChainReactionChart and FlowCircuitChart recipes using six and seven class names from the size corpus. The chain checks each task's lane and completion state. The circuit uses synthetic queues that distinguish missing readings, zero, square-root steps and the radius cap. The checker reconstructs the board, placement regions, alternatives, targets, radii, connections, readings and labels. Both fixtures start at rest with no gravity, so every trajectory sample and the final placement must preserve their centers.
- The other nine physics recipes use small, separated examples in [recipe-controls.mts](recipe-controls.mts). Unit piles, Galton bins, event windows, process stages, gauntlet removals and crucible combinations check exact readings and the fall into each column. Swarm lanes, horizontal and vertical packet routes, and custom moving and fixed bodies check their regions and motion. Each second frame adds an observation or route. The checks compare the full projection, all 17 trajectory states and the final placement. The classifier checks the recipe enum against the measured list. The Galton binning recipe accepts measured values and does not exercise the separate sampler.

## Running it

Use Node 22. Use the same Rust toolchain and release options for each checkout. Copy the three resulting WASM files to one directory per checkout under their original basenames.

```sh
cargo build --release --locked --target wasm32-unknown-unknown -p semiotic4-network --example network_author
cargo build --release --locked --target wasm32-unknown-unknown -p semiotic-static-wasm
cargo build --release --locked --target wasm32-unknown-unknown -p semiotic4-physics --example physics_feed
node --test graduation/scorecard.test.mts
node graduation/scorecard.mts compare /tmp/base-wasm /tmp/head-wasm layered-dag,sankey /tmp/score.json
```

CI derives the family list from the protected base's source mapping and verifies the lab receipt separately. A new solver surface needs reviewed measurement coverage before its first submission. Submit that coverage change separately so the promotion runs against the reviewed version. The Galton sampler still requires new measurement coverage before graduation.

The one-time migration uses `equivalence BASE_DIR HEAD_DIR all REPORT`. It checks every returned byte and every hard constraint across all fixtures. Timings in that report describe the run. A promotion uses `compare`. It must demonstrate a strict quality gain wherever output changed and stay within the equivalence allowance wherever it did not.

## Promote certified sources

1. Push the exact runtime source commit to a branch in `nteract/semiotic`. Pin that Git SHA in [the lab](https://github.com/nteract/semiotic-math-lab), regenerate its receipt, and review the theorem and its hypotheses alongside the implementation. The lab's `certified` job must pass on the resulting main-branch push.
2. State theorem changes in `graduation/claims.json` before certification and regenerate the handbook table. After the lab's main-branch run, update `graduation/provenance.json` with its immutable lab commit and exported policy digests. Run `node graduation/standing.mts --write` to record the runtime revision and digest from that receipt. Only the provenance file may differ from the runtime the lab tested.
3. Open the shipping PR against the v4 integration branch. Its required check derives the affected families from the base revision and compares actual release WASM on the base revision's corpus. Ordinary changes outside the math boundary run contributor CI without a lab checkout. The lab's proof run and the perceptual report can be reviewed independently.

To reproduce the comparison, run `bash graduation/build-wasm.sh /path/to/base /tmp/base-wasm` and the same command for the candidate using a separate output directory. Use the reporter from the base checkout. Source digests identify exactly what was examined. A successful certificate applies to its stated model and the corpus measures the documented geometries.

Changes to an enrolled Rust certificate test require a refreshed mathematical receipt and a native properties run. The protected suite names each Cargo integration target and each property individually. It counts accepted cases from the pinned proptest runner at verbosity 2 and requires the test harness to report success for that exact function. An ignored, missing or reduced property fails even if Cargo exits successfully. Run the same check locally with `node graduation/native.mts . all`.

A new Rust module in a production crate requires an explicit scope classification. Cargo target configuration is benchmarked across all registered families. The named optimal layout requests cover their listed fixture parameters. Generic search and animation-specific routes require dedicated fixtures before promotions touching those implementations.

## Headless chart geometry

The `chart-solvers` receipt entry covers one release module. Each of its 32 public chart names must appear in the protected corpus. The initial release must pass all 64 geometry fixtures, the registered native properties and external certification. Its p99 measurements establish the first baseline.

Once the base contains the crate, comparisons require both release binaries. The reporter alternates their execution order, times the WASM solver call, checks every replay against the original output bytes and applies the existing timing thresholds to each chart independently. Each failed fixture counts as one objective gap. Changed output must correct a measured violation or first gain a reviewed, chart-specific quality metric. Geometry invariants for all 32 charts run on every candidate. The handbook lists the narrower mathematical claims certified by the lab.
