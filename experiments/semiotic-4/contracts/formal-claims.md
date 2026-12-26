# What the proofs cover

The [registered solver families](#what-the-receipt-names) have proofs written in Lean. The proofs live in a separate laboratory repository, and this repository pins one certified state of it. This page says what those proofs establish, how one result is connected to them, what rests on tests alone, and what nobody claims. [Math laboratory](https://github.com/nteract/semiotic-math-lab)

The short version: **a proof is about a model, a replay is about one result, and neither is about the Rust program in general.**

## Three kinds of evidence

| Evidence | What it establishes | When it runs |
| --- | --- | --- |
| Proved for a model | A theorem checked by Lean's kernel and by the independent nanoda kernel. For every finite input of a stated mathematical model, a result that passes a stated check is feasible, and is optimal or inside a proved bound among all alternatives the model allows. The theorems carry no size limit. | In the laboratory, on every certification. |
| Checked for one result | A replay. The laboratory reads a request and the bytes the Rust engine returned for it, rebuilds the model's input from both, and has the two kernels check the theorem's hypotheses for that instance. A wrong order, a wrong score or a result that loses to a competitor is rejected. | On the laboratory's fixtures at every certification, and on any other result when someone replays it. |
| Tested | Property and differential tests in this repository, the graduation scorecard, and the browser checks. | In this repository's CI. |

A result the engine returns at run time has not been replayed. It becomes a certified result when its request and response bytes are put through the replay. Until then it is the output of tested Rust that has passed replay on the fixtures.

## Publishing a linked report

The laboratory's [publication model and replay](https://github.com/nteract/semiotic-math-lab/tree/e2da8d4ee26348c175e5ca087100e9674f13ed79/experiments/semiotic-4/verification/view-evidence) cover a fully disclosed ledger of posted orders with integer amounts. Six additional theorem roots cover replacement, stale request stamps, membership, conservation of signed amounts under partition, and the sum and revision of each published bar. A matching revision alone does not make a delayed report current.

Seven checks replay native point, daily and regional readings from [the two order snapshots](../examples/regional-orders.mjs) and test the correction, a delayed response, mixed views, a wrong generation and a lost zero-dollar contribution. Lean and nanoda check the exported terms. The bridge selects posted orders, supplies the stamp and encodes the readings. It assumes unique IDs and the previous report. The model does not verify the bridge, floating-point arithmetic, browser scheduling or the renderer. The [browser checks](../scripts/check-upgrade-dashboard.mjs) exercise the implementation separately. This extends the laboratory evidence without changing the registered solver receipt.

### Change in the lead

The [signed margin proofs](https://github.com/nteract/semiotic-math-lab/blob/1d6ec8cab98e29c094f5ecb55e1311332bb50cc2/experiments/semiotic-4/verification/view-evidence/Margin.lean) cover the change between two exact integer differences. A move between sides changes the signed gap by twice its amount. Reversing the comparison preserves its magnitude. For a catalog limited to individual totals with no constraints, each of the four totals is necessary. Other views work when their readings determine those totals. The native replay checks each margin, each side delta, the signed change and its magnitude against both ledgers. This does not verify model output or general floating-point arithmetic.

The [record attribution proofs](https://github.com/nteract/semiotic-math-lab/blob/39700fea7fdc85aeb1dd6b6289e5e41cd8e389dc/experiments/semiotic-4/verification/view-evidence/Attribution.lean) show that the before and after contributions for each ID on a fixed roster suffice to identify a unique change. Multiple contributing changes preclude a unique answer. Moving either of two equal deliveries yields identical chart totals. The replay checks both alternatives against the pinned native output. The result is about exact contributions, including zero for omissions. It cannot establish who authorized the change or whether the supplied records cover every real event. These additional theorems leave the existing family certification unchanged.

### Partial disclosure and changing views

The [disclosure model](https://github.com/nteract/semiotic-math-lab/tree/14e4bb6be1707203c0daa0c51d2b84c797c13875/experiments/semiotic-4/verification/view-evidence) separates a complete group's signed total and count from its visible inputs. A hidden zero can leave the sum unchanged. The count exposes the omission when the full count is available. Two different hidden IDs may produce identical visible evidence. The native replay compares count, mean and untraced totals on the two order states and removes Gift in a separate projection. It uses exactly representable half-integers. A truncated trace remains invalid as a complete native bar trace.

The plan transfer result requires a mapping back to covered cases, preservation of the earlier distinctions and a new answer determined by the old answer. With a fixed question, scope and cases, failure after a change requires a pair of previously distinguishable cases with different answers that the new evidence merges. This does not price a switch or establish that the old plan remains optimal.

## What is not claimed

- **No Rust is generated from Lean, and for these families no Lean is extracted from the Rust.** The solvers are ordinary Rust. A defect in one can produce a wrong layout. Replay would reject that layout; nothing prevents the engine from returning it. The only code emitted from Lean is five small TypeScript policy modules (worker admission, worker posting, frame policy, feed attachment and answer grounding), whose digests are pinned here and checked by `tooling/check-wall.mts`. The retention kernel and the scatter snapshot projection are a different arrangement, extracted from Rust and proved on the extraction, and are described in [Data retention](retention-v1.md) and [Snapshot contents](snapshot-body.md).
- **Readability.** Each objective is a countable stand-in: crossings, row distance, aspect ratio, track count, uniform scale. A proved optimum of the objective is a statement about the objective. Whether the drawing is easier to read is measured separately, on a fixed corpus, by the [graduation scorecard](../graduation/README.md).
- **Rendering.** The process model covers an ideal rational cubic sweep. Crossings of the rendered curves, text measurement, antialiasing and floating-point drawing coordinates are outside the models. They are tested.
- **Reader intent.** Turning an order of reader priorities into goal weights, a `priority` or a category layout is ordinary tested Rust, and so is the chart recommender. No theorem says the chosen settings serve the stated reading. The solver the settings feed keeps the claim it had: an exact profile's proof covers the prices in force, with or without an intent, and the intent report repeats that profile's own bounds. [Reader intent](intent.md#what-is-tested-and-what-is-not-proved)
- **Anything past a cap.** Exact methods run inside stated size and work limits. Past them the engine returns a bound or a heuristic and labels it. [Size limits and what happens past them](limits.md)
- **The trust base.** The laboratory's bridge programs translate request and response JSON into Lean declarations, and are trusted. So are the two kernels, the foundational axioms `propext`, `Classical.choice` and `Quot.sound`, and the Rust compiler.
- **Speed.** No theorem bounds running time. The scorecard measures it.

## Certified small, honest large

Every result from an optimizing profile says which of three things it is: proved optimal, bounded with a stated gap, or heuristic. The fields are `optimal`, `lowerBound`, `upperBound`, `gap`, `method` and, for the general search and physics placement, `exhaustive`. [How to read them](limits.md#certified-small-honest-large)

Inside the exact methods' limits the engine's upper and lower bounds meet, and replay can confirm the result against its theorem. Past them it does not pretend: the same request shape returns a layout with the interval the best layout must lie in, or a layout that is only known to be no worse than the authored one.

## What the receipt names

The table is generated from [`graduation/claims.json`](../graduation/claims.json), the tracked copy of the pinned receipt. The laboratory commit, runtime commit and source digest are recorded in `graduation/provenance.json`.

<!-- claims:begin -->
| Family | Proof module | Theorems the receipt names |
| --- | --- | --- |
| `treemap` | [`network/TreemapStrips.lean`](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/network/TreemapStrips.lean) | `TreemapStrips.thresholdLower`, `TreemapStrips.thresholdUpper`, `TreemapStrips.uniformBalanced_minimax` |
| `circlepack` | [`network/OrderedShelves.lean`](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/network/OrderedShelves.lean) | `OrderedShelves.table_lower`, `OrderedShelves.envelope_least`, `OrderedShelves.disk_inside`, `OrderedShelves.disk_gap` |
| `layered-dag` | [`network/LayeredOptimality.lean`](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/network/LayeredOptimality.lean) | `LayeredOptimality.layout_interval`, `LayeredOptimality.column_certificate`, `LayeredOptimality.adjacent_crossing` |
| `sankey` | [`network/LayeredOptimality.lean`](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/network/LayeredOptimality.lean) | `LayeredOptimality.layout_interval`, `LayeredOptimality.column_certificate`, `LayeredOptimality.adjacent_crossing` |
|  | [`frames/FlowPorts.lean`](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/frames/FlowPorts.lean) | `FlowPorts.optimal`, `FlowPorts.strips_optimal` |
| `process` | [`network/ProcessArrangement.lean`](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/network/ProcessArrangement.lean) | `ProcessArrangement.raw_globally_minimal`, `ProcessArrangement.recurrence_solves` |
|  | [`network/ProcessClearance.lean`](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/network/ProcessClearance.lean) | `ProcessClearance.ribbon_meets_band_iff` |
|  | [`network/ProcessComponents.lean`](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/network/ProcessComponents.lean) | `ProcessComponents.componentMinimum` |
|  | [`network/ProcessHub.lean`](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/network/ProcessHub.lean) | `ProcessHub.greedy_minimal`, `ProcessHub.hubNoCrossings` |
|  | [`network/ProcessArrangementTimed.lean`](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/network/ProcessArrangementTimed.lean) | `ProcessArrangementTimed.interval` |
|  | [`network/ProcessPathCertificate.lean`](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/network/ProcessPathCertificate.lean) | `ProcessPathCertificate.optimal` |
|  | [`network/ProcessInventory.lean`](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/network/ProcessInventory.lean) | `ProcessInventory.scan_minimum`, `ProcessInventory.peak_minimum`, `ProcessInventory.maximumScale`, `ProcessInventory.sweep`, `ProcessInventory.bezier_hit`, `ProcessInventory.verticalWidth`, `ProcessInventory.hermiteCost`, `ProcessInventory.minimumBending`, `ProcessInventory.leastCapacity`, `ProcessInventory.hermiteShape`, `ProcessInventory.first`, `ProcessInventory.extend`, `ProcessInventory.optimalTravel` |
| `circular` | [`network/CircularAssignment.lean`](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/network/CircularAssignment.lean) | `CircularAssignment.weakDual`, `CircularAssignment.minimumAccess`, `CircularAssignment.minimumPeak` |
|  | [`network/ReturnTracks.lean`](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/network/ReturnTracks.lean) | `ReturnTracks.minimum_of_clique` |
|  | [`frames/FlowPorts.lean`](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/frames/FlowPorts.lean) | `FlowPorts.optimal`, `FlowPorts.strips_optimal` |
| `axis-labels` | [`axis/AxisLabels.lean`](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/axis/AxisLabels.lean) | `AxisLabels.optimal_for_sorted`, `AxisLabels.global_best` |
| `annotations` | [`annotations/AnnotationPlacement.lean`](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/annotations/AnnotationPlacement.lean) | `AnnotationPlacement.priority_sequence_optimal`, `AnnotationPlacement.move_above_allowance` |
| `physics` | [`physics/SeparableOptimum.lean`](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/physics/SeparableOptimum.lean) | `PhysicsFrame.checkSeparable_sound` |
|  | [`physics/PhysicsFrame.lean`](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/physics/PhysicsFrame.lean) | `PhysicsFrame.checkGlobal_sound`, `PhysicsFrame.checkLocal_sound`, `PhysicsFrame.trace_safety` |
| `arc` | [`network/OrderedLayouts.lean`](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/network/OrderedLayouts.lean) | `OrderedLayouts.quartetBound`, `OrderedLayouts.cliqueFloor`, `OrderedLayouts.checkedInterval` |
| `radial` | [`network/OrderedLayouts.lean`](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/network/OrderedLayouts.lean) | `OrderedLayouts.quartetBound`, `OrderedLayouts.cliqueFloor`, `OrderedLayouts.checkedInterval` |
| `chord` | [`network/OrderedLayouts.lean`](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/network/OrderedLayouts.lean) | `OrderedLayouts.quartetBound`, `OrderedLayouts.cliqueFloor`, `OrderedLayouts.checkedInterval` |
| `matrix` | [`network/OrderedLayouts.lean`](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/network/OrderedLayouts.lean) | `OrderedLayouts.matrixOptimal`, `OrderedLayouts.matrixDual` |
| `tree` | [`network/HierarchyOrder.lean`](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/network/HierarchyOrder.lean) | `HierarchyOrder.sound`, `HierarchyOrder.complete`, `HierarchyOrder.lower_bound` |
|  | [`frames/BranchPlacement.lean`](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/frames/BranchPlacement.lean) | `BranchPlacement.global_minimum` |
| `cluster` | [`network/HierarchyOrder.lean`](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/network/HierarchyOrder.lean) | `HierarchyOrder.sound`, `HierarchyOrder.complete`, `HierarchyOrder.lower_bound` |
|  | [`frames/BranchPlacement.lean`](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/frames/BranchPlacement.lean) | `BranchPlacement.global_minimum` |
| `partition` | [`network/HierarchyOrder.lean`](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/network/HierarchyOrder.lean) | `HierarchyOrder.sound`, `HierarchyOrder.complete`, `HierarchyOrder.lower_bound` |
| `force` | [`network/DiskClearance.lean`](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/network/DiskClearance.lean) | `DiskClearance.attained`, `DiskClearance.minimal`, `DiskClearance.minimumTicks`, `DiskClearance.impossible` |
| `orbit` | [`network/DiskClearance.lean`](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/network/DiskClearance.lean) | `DiskClearance.attained`, `DiskClearance.minimal`, `DiskClearance.minimumTicks`, `DiskClearance.impossible` |
| `chart-solvers` | [`charts/HeadlessGeometry.lean`](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/charts/HeadlessGeometry.lean) | `HeadlessGeometry.stack_conserves`, `HeadlessGeometry.zero_keeps_offsets`, `HeadlessGeometry.world_copy_separation` |
<!-- claims:end -->

## What each module proves

Each row states the model and the theorem in plain terms. "Every" means every finite input of that model.

<!-- models:begin -->
| Module | Model | Proved for every input of the model |
| --- | --- | --- |
| `axis/AxisLabels.lean` | Tick labels are intervals on one row with a minimum gap, weights and required ticks. A request offers several candidate tick plans. | The selected labels are feasible and no other gap-respecting selection from a sorted plan scores higher. Across all plans and all selections the certified winner has the greatest net weight, then the greatest coverage, then the lowest plan index. |
| `annotations/AnnotationPlacement.lean` | Each label takes one of eight positions around its anchor. Labels are compared in strict priority order, so the first label that differs decides. | Placing labels in priority order gives a result no assignment of positions beats under that ordered comparison. A label whose position covers more data than it is allowed moves when an allowed position is no worse for earlier labels. A different objective, such as least total overlap, can prefer a different placement. |
| `physics/PhysicsFrame.lean` | Bodies choose among permitted integer positions. Scores and motion use exact integers. | A result that passes the global check is optimal among all assignments for the chosen priority. One that passes the local check is best among the placements that move at most one body from its authored position. In every simulated tick each body stays inside its region. |
| `physics/SeparableOptimum.lean` | The same placement model. | An assignment that attains each of the three metric lower bounds at once is globally optimal for either priority, whatever the search budget was. |
| `network/TreemapStrips.lean` | Siblings in fixed order fill consecutive strips across a rectangle. Areas and aspect ratios are exact rationals. | A checked threshold shows no strip tiling has a smaller worst aspect ratio, and the chosen tiling meets it. For equal weights, balanced strips are best. |
| `network/OrderedShelves.lean` | Disks in fixed order sit on shelves of integer width with constant clearance. Each disk gets the smallest integer diameter that holds its area. | A checked table bounds the height of every permitted set of shelf breaks from below. Each disk lies inside its envelope and neighbours keep the requested gap. |
| `network/LayeredOptimality.lean` | Nodes are ordered within layers. Each pair of links has a fixed crossing price. | Between adjacent layers a pair of links crosses exactly when their endpoint rows are reversed. A checked column table bounds every continuation of a layout, and a checked bound holds for every layout the stated choices admit. |
| `frames/FlowPorts.lean` | Straight transfers occupy ports on two ordered columns. Each node keeps its band. | Ordering ports by the far endpoint gives the fewest crossings over every alternative port order, in every column span at once. |
| `network/ProcessArrangement.lean` | Each entity has one row. The cost is flow-weighted row distance, separation within a group, and movement from the authored row. | The subset recurrence determines the minimum over all row orders. A table that satisfies every recurrence inequality, with a winner that meets it, proves that winner optimal. |
| `network/ProcessClearance.lean` | Ribbons have straight sides and activity bands are axis-aligned, scored as exact rationals. | A ribbon overlaps a band in the interior of their common time interval exactly when the stated endpoint tests succeed. |
| `network/ProcessComponents.lean` | The same arrangement cost without the movement term. | Joining independently optimal components is optimal among all orders of their union. |
| `network/ProcessHub.lean` | One hub with any number of spokes. | The closed-form order has the least weighted lane distance over every choice of hub row and leaf rows. Transfers that share a hub never cross. |
| `network/ProcessArrangementTimed.lean` | Small timed drawings scored with exact rational time coordinates. | When every row order has been scored, the winner attains the reported cost and every order costs at least the reported lower bound. |
| `network/ProcessPathCertificate.lean` | An order in which every transfer spans one row and the group and movement terms are zero. | That order is optimal among all row orders, without enumerating them. |
| `network/ProcessInventory.lean` | Ordered stock events, fixed lanes and port order, integer offsets and finite rational C¹ cubic splines with fixed endpoints and horizontal end tangents. | Least feasible opening and lane capacity, greatest uniform scale for fixed positive capacity and reserved space, least absolute travel of held stock and least integrated squared vertical acceleration for the sweep. Vertical thickness is preserved. |
| `network/CircularAssignment.lean` | Each return link runs along the top or the bottom. A column has a fixed number of tracks per side. | Every legal side assignment costs at least a dual floor. An assignment that meets the floor has the least access cost, and the reported peak track count is the least any assignment can reach. |
| `network/ReturnTracks.lean` | Return runs on one side are intervals of columns. Two share a track when the intervals are disjoint. | A packing into k tracks is minimal when k of its intervals pass through one column. |
| `network/OrderedLayouts.lean` | Nodes in one display order. Arc, radial and chord count alternating endpoint pairs. Matrix sums weighted distance from the diagonal. | A lower bound on crossings holds for every order. For the matrix, a checked table with a winner that meets it proves the winner optimal at any size. A small instance may instead be certified by scoring every order. |
| `network/HierarchyOrder.lean` | Sibling order may change within each parent. The cost counts changes of group between neighbouring leaves and reversed sibling pairs. | Every state the table keeps is a legal display, and for every legal display the table keeps one at least as cheap. A bound on the kept states is a bound on every legal order. |
| `frames/BranchPlacement.lean` | Leaf coordinates are fixed. Internal nodes may sit anywhere. The cost is total horizontal travel from parent to child. | The returned positions attain the minimum over all internal coordinates, real-valued ones included. |
| `network/DiskClearance.lean` | Disk centres and the viewport scale together while painted radii stay fixed. Geometry is in integer millipixels. | The reported squared scale gives every pair and every border the requested clearance, and no smaller scale does. The reported display tick is the least that reaches it. Coincident centres admit no finite scale. |
| `charts/HeadlessGeometry.lean` | Values at a signed-stack sample and longitude intervals use a common integral unit. A region spans at most one world and its hole has positive width. | The positive and negative prefix sums conserve every signed value. A zero leaves both offsets unchanged. Two placements of the hole separated by a whole world cannot both fit. The other headless geometries have corpus checks. |
<!-- models:end -->

## What replay checks on a result, and what is only tested

| Families | Replay of one request and response | Tested in this repository |
| --- | --- | --- |
| Axis labels | Binds both byte strings by digest and verifies the returned indices, score and constraints. Fabricated scores, missing required ticks and overlapping selections are rejected. [Axis tick labels](axis-labels.md) | The engine's certificate against every subset on small inputs. |
| Annotations | Rebuilds the eight candidate boxes from the anchors, sizes and obstacles, and compares each label's side, rectangle and score with the result. [Annotations and placement](annotations.md) | The certificate against each of the eight positions. Leader crossings and glyph outlines are not modelled. |
| Physics | Recomputes the trace, the permitted centres and the score, then applies the global, local or separable check. [Physics layouts](physics-frame.md) | The placement certificate against the full product of alternatives on small inputs. |
| Treemap, circlepack | Tests the threshold in both directions on the returned strips, or the shelf table on the returned breaks, and compares painted marks with the analytic rectangles and envelopes. [Treemap optimization](treemap-optimality.md) · [Layered and shelf layouts](layered-and-shelf-optimality.md) | Tilings fill the viewport and attain the lower bound. Shelves are feasible and of minimum height. |
| Layered DAG, Sankey | Rebuilds each strip from the graph, checks the recurrence inequalities for the returned column table, and scores the winner independently. [Layered and shelf layouts](layered-and-shelf-optimality.md) | Reported bounds enclose every legal order on small graphs. Port order equals the count of unavoidable endpoint inversions. A result whose `method` is `component-bounds`, `component-dp`, `pair-search`, `refined-sweeps`, `skip-bounds`, `skip-search` or `skip-refined` comes from the refinement pass, which has no replay checker yet. Its bound is proved by search in Rust and compared with exhaustive enumeration on small graphs; it is tested, not certified. |
| Process | Checks one potential per subset for structural results of up to 12 lanes, scores every order for timed results of up to four lanes, and checks the adjacent-path certificate at any size up to the input limit. [Process Sankey optimization](process-optimality.md) | The recurrence certificate against every order of small graphs. Separate inventory checks compare the Rust levels and spans with enumerated opening balances. Lean replays signed balances on native fixtures. |
| Circular | Rebuilds columns, link costs, pins and visibility, binds the chosen sides and tracks to their IDs, and verifies both optimality statements. [Circular layout optimization](circular-optimality.md) · [Circular Sankey returns](network-returns.md) | Valid primal and dual witnesses, and all side assignments on small seeded networks. |
| Arc, radial, chord, matrix | Recomputes the bound from the records. Scores every order for crossing results of up to six vertices and checks the matrix table for up to nine. [Ordered network layouts](ordered-network-optimality.md) | Certificates over every order of four nodes. |
| Tree, cluster, partition | Replays binary nodes and small multiway alternatives against the request and the returned order, and the branch positions against the fixed leaves. [Network optimization](network-optimality.md) · [Frame membership and proof rules](semantic-frames.md) | The bound against every sibling reversal. Branch positions against a small lattice of alternatives. |
| Force, orbit | Rebuilds the candidate layouts, checks each pair and border requirement in exact decimals, and tests the serialized disks. [Disk clearance](disk-clearance-optimality.md) | The scale satisfies all pairs and borders. The force relaxation and orbit seeds that supply the centres are inputs to the proof and are not themselves proved. |

The registered property tests are named in [`graduation/native.mts`](../graduation/native.mts). A change to a certified solver must also pass the scorecard, which counts hard legibility violations on a fixed corpus.

## Whether the certification still stands

Two laboratory commits are pinned, and they do different jobs.

| Pin | Where | What it does |
| --- | --- | --- |
| Provenance pin | [`graduation/provenance.json`](../graduation/provenance.json) | Names the laboratory commit whose main-branch run certified this repository's solvers, and the digests of the policy modules it emitted. |
| Lane pin | `.github/workflows/semiotic-4-lanes.yml` | Names the laboratory commit whose workflow a pull request is sent through when it touches a certified input. |

A receipt certifies one runtime commit. The branch moves on. `node graduation/standing.mts` asks whether the pin still describes the revision in front of it:

1. The laboratory's certification run for the provenance pin succeeded on a main-branch push.
2. The receipt's policy digests equal the provenance record, and the checked-in policy modules match them.
3. The runtime commit the laboratory read is an ancestor of this revision.
4. No certified family's solver has changed since that commit, by the same path policy the pull-request gate uses.
5. The receipt agrees with the theorem list in `claims.json` and the runtime pin in `provenance.json`. This page lists those theorems.
6. Preflight and certification use identical proof sources, workflows, policies and theorem claims. Their runtime pins can differ.

The parts that need no network run as `node graduation/standing.mts --offline`, which trusts `claims.json` in place of the receipt: checks 3 and 4, the checked-in policy modules, this page, and agreement between the lane workflow's two references to the laboratory. The [standing workflow](../../../.github/workflows/semiotic-4-standing.yml) runs the full check on every push to the branch.

Check 4 names any families whose certified code or build inputs have changed. For those families, the claims here describe the earlier revision until the laboratory certifies the new runtime and the provenance pin moves. Run the standing check against your checkout to identify the affected families.

After the laboratory certifies the runtime, set the lab commit in `provenance.json` and run `node graduation/standing.mts --write`. The command checks the tested claims and handbook table before recording the certified runtime commit and source digest in the same file.

A change that adds or renames a theorem states it before it is certified: the runtime change edits the `claims` in `claims.json` and runs `node graduation/claims.mts --write`, so this page is part of what the laboratory reads. The pin commit then changes only the two commit identifiers and the source digest.
