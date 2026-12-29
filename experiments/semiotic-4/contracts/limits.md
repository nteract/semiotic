# Size limits and what happens past them

Every engine here bounds the input it reads, the output it returns and the work it does for one request. This page lists each bound and what a caller receives on the far side of it. The values in the tables are read from the Rust and TypeScript sources, so they cannot drift from the code. Parameter ranges, such as a gap of 1 to 64 pixels or a padding of 0 to 128, are stated on each feature's own contract page.

## Four outcomes

| Outcome | What the caller receives |
| --- | --- |
| Refused | An error code or message and no result. A live session or a pushed chart validates a command before committing it, so a refusal leaves what it holds unchanged. |
| Falls back | A result from a cheaper method. The result names the method and says whether its answer is proved. |
| Truncated | A result with part of an effect left out. Each row says which part, and whether anything marks the omission. |
| Paged | Everything, a page at a time. |

Integers that must survive JSON exactly are held to 2⁵³ − 1 throughout. A value above that is refused where it is read, and a search-space size that would exceed it is reported as `null`.

## Certified small, honest large

The layout solvers are exact where exactness is affordable and say so where it is not. A caller never has to guess which it got.

| A result is | It says | Meaning |
| --- | --- | --- |
| Proved optimal | `optimal: true`, or `exhaustive: true` | No legal layout in the stated model scores better. `lowerBound` equals `upperBound` where the profile reports them. |
| Bounded | `optimal: false` with `lowerBound`, `upperBound` and `gap` | The returned layout scores `upperBound`. No layout can score below `lowerBound`. The best layout lies between them. |
| Heuristic | `exhaustive: false` and no bounds | The search stopped at its budget. The layout is feasible and scores at least as well as the authored order. Nothing is claimed about how far it is from the best. |

`method` names the route that produced the result, and the `work` counters give what it cost. The caps under [Network layouts](#network-layouts) and [Physics](#physics) decide which row a request lands in: inside them the engine returns a proved optimum, and past them it returns a bound or a heuristic and labels it. For a layered DAG the boundary depends on the shape of the graph as well as its size, and is measured per graph class: [what to rely on](layered-and-shelf-optimality.md#what-to-rely-on). What "proved" means for each family, and which results the proofs have been replayed on, is in [What the proofs cover](formal-claims.md).

## The limits

<!-- limits:begin -->
### Headless chart geometry

| Limit | Value | Past the limit | Defined in |
| --- | --- | --- | --- |
| Input bytes per chart solve | 2 MiB | Refused: `request exceeds 2 MiB`, `inputTooLarge`. The browser mount reports the sentence and the native tools the code. | [`chart-solvers/src/lib.rs`](../crates/chart-solvers/src/lib.rs) |
| Observations per point or sample solve, or rows in a series matrix | 4,096 | Refused: `too many points`, `too many samples`, `matrix dimensions exceed budget`, `solverLimit`. The browser mount reports the sentence and the native tools the code. | [`chart-solvers/src/lib.rs`](../crates/chart-solvers/src/lib.rs) |
| Marks returned by a chart solve | 65,536 | Refused: `scene mark limit exceeded`, `solverLimit`. The browser mount reports the sentence and the native tools the code. | [`chart-solvers/src/lib.rs`](../crates/chart-solvers/src/lib.rs) |
| Structured key text per chart scene | 4 MiB | Refused: `scene key budget exceeded`, `solverLimit`. The browser mount reports the sentence and the native tools the code. | [`chart-solvers/src/lib.rs`](../crates/chart-solvers/src/lib.rs) |

### Native geographic snapshots

| Limit | Value | Past the limit | Defined in |
| --- | --- | --- | --- |
| Authored nodes or projected marks | 65,536 | Refused: `invalidInput`. | [`static/src/solver/camera.rs`](../crates/static/src/solver/camera.rs) |
| Vertices in authored or projected geometry | 262,144 | Refused: `invalidInput`. | [`static/src/solver/camera.rs`](../crates/static/src/solver/camera.rs) |
| Route and segment checks for point labels | 4,000,000 | Refused: `outputTooLarge`. | [`static/src/solver/geo/paint.rs`](../crates/static/src/solver/geo/paint.rs) |

### Request and response size

| Limit | Value | Past the limit | Defined in |
| --- | --- | --- | --- |
| Network layout request, any profile | 512 KiB | Refused: `input exceeds 512 KiB`. | [`network/src/lib.rs`](../crates/network/src/lib.rs) |
| Physics request | 512 KiB | Refused: `input exceeds 512 KiB`. | [`physics/src/lib.rs`](../crates/physics/src/lib.rs) |
| Frame declaration | 512 KiB | Refused: `frame declaration exceeds 512 KiB`. | [`chart-core/src/frames.rs`](../crates/chart-core/src/frames.rs) |
| Scatter request or live command | 4 MiB | Refused: `inputTooLarge`. | [`cli/src/lib.rs`](../crates/cli/src/lib.rs), [`browser/src/runtime.ts`](../packages/browser/src/runtime.ts) |
| Line, bar, count or time chart request, each push, and each continuity request | 4 MiB | Refused: `inputTooLarge`. | [`static/src/lib.rs`](../crates/static/src/lib.rs) |
| Histogram, heatmap or waterfall drawing: its request with the owner's snapshot, and each receipt. Also each chart furniture request | 16 MiB | Refused: `inputTooLarge`. | [`static/src/semantic/rect.rs`](../crates/static/src/semantic/rect.rs) |
| Axis label request | 8 MiB | Refused: `invalidInput`. | [`chart-core/src/axis_labels.rs`](../crates/chart-core/src/axis_labels.rs) |
| Motion command | 32 MiB | Refused: `motionInputTooLarge`. | [`motion/src/lib.rs`](../crates/motion/src/lib.rs) |
| Any response, and a compiled snapshot artifact | 16 MiB | Refused: `outputTooLarge`, `artifact-too-large`. A response is refused before its buffer grows past the limit, so nothing partial is returned. The snapshot player refuses a larger artifact before parsing it. | [`chart-core/src/wire.rs`](../crates/chart-core/src/wire.rs), [`browser/src/runtime.ts`](../packages/browser/src/runtime.ts), [`snapshot/src/artifact.ts`](../packages/snapshot/src/artifact.ts) |

### Rows, identities and pages

| Limit | Value | Past the limit | Defined in |
| --- | --- | --- | --- |
| Charts standing at once in one shared engine instance | 65,536 | Refused: `unknownChart`. Each module of chart-feeds counts its own charts, and a disposed chart frees its place for the next. | [`chart-core/src/lib.rs`](../crates/chart-core/src/lib.rs) |
| Scatter rows in a request, and the retained window | 50,000 | Refused: `tooManyRows`, `capacityLimit`. A live window larger than this cannot be requested; a smaller window evicts its oldest rows by design. | [`cli/src/lib.rs`](../crates/cli/src/lib.rs) |
| Handles one live scatter session assigns to string source IDs | 4,294,967,296 | Refused: `identityLimit`. A name holds a handle only while its record is in the window, so the names held at once are bounded by the window. The command that would take the next handle is refused. | [`cli/src/live.rs`](../crates/cli/src/live.rs), [`control-ts/authored-live.mts`](../packages/control-ts/authored-live.mts) |
| Commands in one live scatter request | 4,096 | Refused: `tooManyCommands`. | [`cli/src/live.rs`](../crates/cli/src/live.rs) |
| Accepted commands in one session (the revision counter) | 4,294,967,295 | Refused: `revisionOverflow`. Later commands are refused. A revision number is never reused. | [`control-ts/retention.mts`](../packages/control-ts/retention.mts) |
| Line or bar rows in a request | 50,000 | Refused: `tooManyRows`, `invalidCapacity`. | [`static/src/input.rs`](../crates/static/src/input.rs) |
| Source cells in a view comparison | 64 | Refused: `invalidAnalogyRow`. Rows must be nonempty and the same length. | [`chart-core/src/interaction.rs`](../crates/chart-core/src/interaction.rs) |
| Shown marks in a view comparison | 24 | Refused: `invalidAnalogySize`. | [`chart-core/src/interaction.rs`](../crates/chart-core/src/interaction.rs) |
| Questions in a view comparison | 16 | Refused: `invalidAnalogySize`. | [`chart-core/src/interaction.rs`](../crates/chart-core/src/interaction.rs) |
| Optional annotations in a view comparison | 6 | Refused: `invalidAnalogySize`. | [`chart-core/src/interaction.rs`](../crates/chart-core/src/interaction.rs) |
| Bits of magnitude per coefficient or reduced result in a view comparison | 53 | Refused: `invalidAnalogyRow`, `analogyOverflow`. Arithmetic never rounds a certificate to fit. | [`chart-core/src/interaction.rs`](../crates/chart-core/src/interaction.rs) |
| Candidate visits plus reserved membership checks for one combined continuity filter | 4,000,000 | Refused: `filterWorkLimit`. | [`chart-core/src/interaction.rs`](../crates/chart-core/src/interaction.rs) |
| Histogram, heatmap or waterfall rows in a request, a push or the retained window | 50,000 | Refused: `rowLimit`. | [`static/src/count.rs`](../crates/static/src/count.rs) |
| Bins on one axis, and cells in a heatmap | 1,000,000 | Refused: `invalidBins`. | [`static/src/count.rs`](../crates/static/src/count.rs) |
| Time chart rows in one push, and its retained window | 50,000 | Refused: `tooManyRows`, `invalidCapacityOrPlot`. | [`static/src/time_plot.rs`](../crates/static/src/time_plot.rs) |
| Line events held for late arrival, rows an aggregation retains, and source IDs its windows name | 50,000 | Refused: `tooManyHeldEvents`, `invalidAggregation`, `tooManyContributors`. | [`static/src/line_stream.rs`](../crates/static/src/line_stream.rs) |
| Hopping windows per event, including rounded boundaries | 1,000 | Refused: `invalidAggregation`, `unrepresentableWindow`. | [`static/src/line_stream.rs`](../crates/static/src/line_stream.rs) |
| Capacity of the retention owner module | 50,000 | Refused: `retention_open` and a resize command return status 1 and change nothing. | [`retention/examples/retention_owner.rs`](../crates/retention/examples/retention_owner.rs) |
| Rows in one page of a semantic scene (default) | 100 | Paged: the reader asks for the next offset. Nothing is dropped. | [`chart-core/src/semantic.rs`](../crates/chart-core/src/semantic.rs) |
| Rows in one page of a semantic scene (largest a caller may ask for) | 512 | Refused: `invalidPageSize`. | [`chart-core/src/semantic.rs`](../crates/chart-core/src/semantic.rs) |
| Tied rows cited by one extreme answer | 8 | Truncated with a count: the answer states how many rows tie and that the first of them are cited. | [`communication/answer.mjs`](../packages/communication/answer.mjs) |
| Groups compared by average, median and shape in one insight request | 100 | Refused: `TOO_MANY_GROUPS`. | [`communication/patterns.mjs`](../packages/communication/patterns.mjs) |
| Groups compared by correlation in one insight request | 12 | Refused: `TOO_MANY_GROUPS`. | [`communication/patterns.mjs`](../packages/communication/patterns.mjs) |
| Items or top-level branches compared in one insight request | 1,000 | Refused: `TOO_MANY_GROUPS`. | [`communication/patterns.mjs`](../packages/communication/patterns.mjs) |
| Series compared in one insight request | 12 | Refused: `TOO_MANY_GROUPS`. | [`communication/patterns.mjs`](../packages/communication/patterns.mjs) |
| Evenly spaced steps in one cycle that a trend insight looks for | 366 | Not looked for: a longer cycle is not reported. | [`communication/patterns.mjs`](../packages/communication/patterns.mjs) |
| Decimal digits between the largest and smallest amount in one insight request | 30 | Refused: `NUMBER_SPAN`. | [`communication/exact.mjs`](../packages/communication/exact.mjs) |
| Rows the accessible table shows at once | 100 | Paged: the table gains previous and next controls. Every row stays reachable. | [`host-core/src/keyed-table.ts`](../packages/host-core/src/keyed-table.ts) |

### Network layouts

| Limit | Value | Past the limit | Defined in |
| --- | --- | --- | --- |
| Nodes in a flow layout request (DAG, Sankey, process, circular) | 128 | Refused: `expected 1..128 nodes and at most 256 edges`. | [`network/src/lib.rs`](../crates/network/src/lib.rs) |
| Links in a network request | 256 | Refused: `expected 1..128 nodes and at most 256 edges`, `use 1..64 nodes and at most 256 edges`. | [`network/src/lib.rs`](../crates/network/src/lib.rs) |
| Nodes in a network family request (tree, cluster, partition, treemap, circlepack, orbit, force, arc, radial, chord, matrix) | 64 | Refused: `use 1..64 nodes and at most 256 edges`. | [`network/src/families.rs`](../crates/network/src/families.rs) |
| Leaves in an ordered circle packing | 128 | Refused: `expected 1..128 flat circlepack leaves, zero edges, width 1..4096 and clearance 0..128`. | [`network/src/circlepack_optimal.rs`](../crates/network/src/circlepack_optimal.rs) |
| Candidate layouts supplied for ranking | 128 | Refused: `the first of 1..128 candidates must match authored`. | [`network/src/families/supplied.rs`](../crates/network/src/families/supplied.rs) |
| Search budget an author may request (`budget`, and `searchBudget` for process and ordered layouts) | 100,000 | Refused: `budget must be 1..100000`, `expected kind process-optimal and searchBudget in 0..100000`, `searchBudget must be in 0..100000`. | [`network/src/lib.rs`](../crates/network/src/lib.rs) |
| Search budget for DAG, Sankey and hierarchy order (`searchBudget`) | 1,000,000 | Refused: `expected dag-optimal with searchBudget in 0..1000000`, `searchBudget must be 0..1000000`. | [`network/src/dag_optimal.rs`](../crates/network/src/dag_optimal.rs), [`network/src/families/hierarchy_optimal.rs`](../crates/network/src/families/hierarchy_optimal.rs) |
| Scoring work in one request, whatever budget was asked for | 10,000,000 | Falls back: the search stops there. The result reports the bounds it reached and is not marked optimal or exhaustive. | [`network/src/lib.rs`](../crates/network/src/lib.rs) |
| Process lanes, or matrix vertices, solved by the exact subset table | 20 | Falls back: a larger input gets a lower bound and a budgeted improvement search. It is reported optimal only when the two meet, as they do for a path forest of any size. | [`network/src/process_dp.rs`](../crates/network/src/process_dp.rs) |
| Table states across independent process components | 2,097,152 | Falls back: the components are not solved separately and the request is treated as one graph. | [`network/src/process_components.rs`](../crates/network/src/process_components.rs) |
| Mutually conflicting nodes in one DAG column solved exactly | 18 | Falls back: a larger group is ordered by insertion, and refinement then tries to close the gap within `searchBudget`. The result reports `optimal: false` with the remaining gap unless its bounds meet. `method` names the route that answered. | [`network/src/dag_optimal.rs`](../crates/network/src/dag_optimal.rs) |

### Physics

| Limit | Value | Past the limit | Defined in |
| --- | --- | --- | --- |
| Bodies | 64 | Refused: `expected 1..64 bodies`. | [`physics/src/lib.rs`](../crates/physics/src/lib.rs) |
| Simulated ticks | 120 | Refused: `ticks must be in 0..120 and budget in 1..100000`. | [`physics/src/lib.rs`](../crates/physics/src/lib.rs) |
| Placement evaluations an author may request (`budget`) | 100,000 | Refused: `ticks must be in 0..120 and budget in 1..100000`. | [`physics/src/lib.rs`](../crates/physics/src/lib.rs) |
| Board width or height, in integer units | 4,096 | Refused: `board dimensions must be in 2..4096`. | [`physics/src/lib.rs`](../crates/physics/src/lib.rs) |
| Alternative positions per body | 16 | Refused: `invalid alternatives or fixed body velocity on …`. | [`physics/src/lib.rs`](../crates/physics/src/lib.rs) |
| Scoring work in one placement search | 10,000,000 | Falls back: the search stops there and the result is not marked `exhaustive`. | [`physics/src/placement.rs`](../crates/physics/src/placement.rs) |
| Rows in a pile chart source | 4,096 | Refused: `expected at most 4096 pile rows`. | [`physics/src/charts.rs`](../crates/physics/src/charts.rs) |

### Axis labels and annotations

| Limit | Value | Past the limit | Defined in |
| --- | --- | --- | --- |
| Candidate tick plans in one axis request | 64 | Refused: `invalidInput`. | [`chart-core/src/axis_labels.rs`](../crates/chart-core/src/axis_labels.rs) |
| Labels in one tick plan | 50,000 | Refused: `invalidInput`. | [`chart-core/src/axis_labels.rs`](../crates/chart-core/src/axis_labels.rs) |
| Labels across all plans | 65,536 | Refused: `invalidInput`. | [`chart-core/src/axis_labels.rs`](../crates/chart-core/src/axis_labels.rs) |
| Annotation labels to place, and labels already reserved | 512 | Refused: `annotationLimit`. | [`static/src/annotation_placement.rs`](../crates/static/src/annotation_placement.rs) |
| Data rectangles an annotation must avoid | 65,536 | Refused: `annotationLimit`. | [`static/src/annotation_placement.rs`](../crates/static/src/annotation_placement.rs) |
| Annotation coordinates, sizes and gap, in integer units | 131,072 | Refused: `invalidAnnotationGeometry`. | [`static/src/annotation_placement.rs`](../crates/static/src/annotation_placement.rs) |

### Chart furniture

| Limit | Value | Past the limit | Defined in |
| --- | --- | --- | --- |
| Axes around one chart, counting one beside each panel of a matrix | 64 | Refused: `frameLimit`. | [`static/src/scene/frame.rs`](../crates/static/src/scene/frame.rs) |
| Labels along one band axis | 4,096 | Refused: `frameLimit`. | [`static/src/scene/frame.rs`](../crates/static/src/scene/frame.rs) |
| Tick values a request names for one numeric axis, or the count of round ones it asks for | 256 | Refused: `frameLimit`. | [`static/src/scene/ticks.rs`](../crates/static/src/scene/ticks.rs), [`host-core/src/furniture-request.ts`](../packages/host-core/src/furniture-request.ts) |
| Records in the recipe of a settled view, and the units it draws of them | 4,096 | Refused: `Settled view limit exceeded`. | [`layout-feed/settled-view.mjs`](../packages/layout-feed/settled-view.mjs) |
| Ingredients, products and balance columns in the still view of a Crucible recipe | 128 | Refused: `Settled view limit exceeded`. | [`network/src/lib.rs`](../crates/network/src/lib.rs), [`layout-feed/settled-view.mjs`](../packages/layout-feed/settled-view.mjs) |
| Flows in the still view of a Crucible recipe | 256 | Refused: `Settled view limit exceeded`. | [`network/src/lib.rs`](../crates/network/src/lib.rs), [`layout-feed/settled-view.mjs`](../packages/layout-feed/settled-view.mjs) |
| Amount in one flow of that view | 1,000,000 | Refused: `Settled view limit exceeded`. | [`network/src/graph.rs`](../crates/network/src/graph.rs), [`layout-feed/settled-view.mjs`](../packages/layout-feed/settled-view.mjs) |
| Height of the packed still view of a collision swarm | 1,600 | The view tries smaller disks, then draws each reading at its measured place on its group's line instead of packing them. | [`layout-feed/settled-view.mjs`](../packages/layout-feed/settled-view.mjs) |
| Search steps asked of the packing for that view | 6,000,000 | The view tries smaller disks, then draws each reading at its measured place on its group's line instead of packing them. | [`layout-feed/settled-view.mjs`](../packages/layout-feed/settled-view.mjs) |
| Days in a calendar view | 1,096 | Refused: `Calendar day limit exceeded`. | [`layout-feed/calendar-view.mjs`](../packages/layout-feed/calendar-view.mjs) |
| Threshold zones of a value view | 32 | Refused: `Value threshold limit exceeded`. | [`layout-feed/value-view.mjs`](../packages/layout-feed/value-view.mjs) |
| Readings of a range view | 5,000 | Refused: `Range reading limit exceeded`. | [`layout-feed/range-view.mjs`](../packages/layout-feed/range-view.mjs) |
| Fields of a scatterplot matrix, which mounts a chart for every pair of them | 6 | Refused: `Scatterplot matrix field limit exceeded`. | [`layout-feed/scatterplot-matrix-view.mjs`](../packages/layout-feed/scatterplot-matrix-view.mjs) |
| Rows of a scatterplot matrix | 4,096 | Refused: `Scatterplot matrix row limit exceeded`. | [`layout-feed/scatterplot-matrix-view.mjs`](../packages/layout-feed/scatterplot-matrix-view.mjs) |
| Points across the plots of a scatterplot matrix: its rows times its ordered pairs of fields | 30,000 | Refused: `Scatterplot matrix point limit exceeded`. Six fields take 1,000 rows, five take 1,500 and four take 2,500. | [`layout-feed/scatterplot-matrix-view.mjs`](../packages/layout-feed/scatterplot-matrix-view.mjs) |
| Characters of a failure's reason in a chart placeholder | 240 | The reason is cut and ends with an ellipsis. The error that was thrown is unchanged. | [`layout-feed/placeholder.mjs`](../packages/layout-feed/placeholder.mjs) |
| Series a chart colors, whether or not its legend lists them | 256 | Refused: `frameLimit`. | [`static/src/scene/frame.rs`](../crates/static/src/scene/frame.rs) |
| Color scale rows above a heatmap | 5 | Five stops wrap when they need more space. | [`static/src/semantic/rect.rs`](../crates/static/src/semantic/rect.rs) |
| Series legend rows above the plot | 3 | Counted: the legend lists the entries that fit and ends with how many it left out. Every series keeps its color. | [`static/src/scene/frame.rs`](../crates/static/src/scene/frame.rs) |
| Labels a mount places itself, such as the spokes of a radar | 256 | Refused: `frameLimit`. | [`static/src/scene/frame.rs`](../crates/static/src/scene/frame.rs) |
| Records tested against style rules, and values colored along a ramp | 65,536 | Refused: `frameLimit`. | [`static/src/scene/frame.rs`](../crates/static/src/scene/frame.rs) |

### Motion

| Limit | Value | Past the limit | Defined in |
| --- | --- | --- | --- |
| Marks in a frame, and removals in a patch | 50,000 | Refused: `tooManyMotionMarks`. | [`motion/src/geometry.rs`](../crates/motion/src/geometry.rs) |
| Path vertices across all marks | 262,144 | Refused: `tooManyMotionVertices`. | [`motion/src/lib.rs`](../crates/motion/src/lib.rs) |
| Magnitude of a mark coordinate or size | 1,000,000,000,000 | Refused: `invalidMotionMark`. | [`motion/src/geometry.rs`](../crates/motion/src/geometry.rs) |
| Per-ID colour overrides in a motion configuration | 128 | Refused: `invalidMotionCommand`. | [`motion/src/config.rs`](../crates/motion/src/config.rs) |
| Per-ID data states in a motion configuration | 1,024 | Refused: `invalidMotionCommand`. | [`motion/src/config.rs`](../crates/motion/src/config.rs) |
| Per-ID timings in a transition | 1,024 | Refused: `invalidMotionCommand`. | [`motion/src/config.rs`](../crates/motion/src/config.rs) |
| Distance steps in a transition's travel | 16 | Refused: `invalidTravel`. | [`motion/src/config.rs`](../crates/motion/src/config.rs) |
| Particles drawn in one frame | 1,024 | Truncated: no further particles are emitted for that frame. Marks are unaffected. | [`motion/src/geometry.rs`](../crates/motion/src/geometry.rs), [`motion/src/lib.rs`](../crates/motion/src/lib.rs) |
| Marks that keep a trail history | 256 | Truncated: a mark beyond this count draws without a trail. | [`motion/src/lib.rs`](../crates/motion/src/lib.rs) |
| Removed marks that animate their exit in one update | 1,024 | Truncated: the remaining removals leave at once, without an exit transition. | [`motion/src/lib.rs`](../crates/motion/src/lib.rs) |

### Themes

| Limit | Value | Past the limit | Defined in |
| --- | --- | --- | --- |
| Style rules | 64 | Refused: `tooManyRules`. | [`chart-core/src/theme/rules.rs`](../crates/chart-core/src/theme/rules.rs), [`layout-feed/scatterplot-matrix-view.mjs`](../packages/layout-feed/scatterplot-matrix-view.mjs) |
| Tokens in a theme after flattening | 2,048 | Refused: `tooManyTokens`. | [`chart-core/src/theme/resolve.rs`](../crates/chart-core/src/theme/resolve.rs) |
| Named modes | 16 | Refused: `tooManyModes`. | [`chart-core/src/theme/resolve.rs`](../crates/chart-core/src/theme/resolve.rs) |
| Diagnostics in a resolved theme report | 64 | Truncated: the report keeps the first findings and omits later ones without a marker. A report this long is not a complete audit. | [`chart-core/src/theme/resolve.rs`](../crates/chart-core/src/theme/resolve.rs) |
| Stripes drawn in one textured mark | 512 | Falls back: the stripe spacing doubles until the mark needs no more than this. | [`chart-core/src/theme/texture.rs`](../crates/chart-core/src/theme/texture.rs) |
| Cells drawn in one textured mark | 4,096 | Falls back: the cell pitch doubles until the mark needs no more than this. | [`chart-core/src/theme/texture.rs`](../crates/chart-core/src/theme/texture.rs) |

### Intent

| Limit | Value | Past the limit | Defined in |
| --- | --- | --- | --- |
| Analytical intents in a purpose | 8 | Refused: `tooMany`. | [`chart-core/src/intent/model.rs`](../crates/chart-core/src/intent/model.rs) |
| Bytes of UTF-8 in a rationale, reason, act, decision context or use | 512 | Refused: `tooLong`. | [`chart-core/src/intent/model.rs`](../crates/chart-core/src/intent/model.rs) |
| Bytes of UTF-8 in an intent ID, a chart key or an audience name | 128 | Refused: `tooLong`. | [`chart-core/src/intent/model.rs`](../crates/chart-core/src/intent/model.rs) |
| Allowed uses, and prohibited uses | 16 | Refused: `tooMany`. | [`chart-core/src/intent/model.rs`](../crates/chart-core/src/intent/model.rs) |
| Charts an audience names under familiarity, and under targets | 64 | Refused: `tooMany`. | [`chart-core/src/intent/model.rs`](../crates/chart-core/src/intent/model.rs) |
| Yes/no questions in a progressive recommendation | 4 | Refused: `invalidField`. | [`chart-core/src/intent/recommend.rs`](../crates/chart-core/src/intent/recommend.rs) |
| Bytes in one recommendation request | 65,536 | Refused: `inputTooLarge`. | [`chart-core/src/intent/recommend.rs`](../crates/chart-core/src/intent/recommend.rs) |
| Charts listed in one recommendation | 16 | Refused: `invalidField`. A `limit` above this is refused. Without a `limit` the answer lists five. | [`chart-core/src/intent/recommend.rs`](../crates/chart-core/src/intent/recommend.rs) |
| Stretch picks listed in one recommendation | 5 | Truncated: the answer keeps the highest-scoring picks. | [`chart-core/src/intent/recommend.rs`](../crates/chart-core/src/intent/recommend.rs) |

### Frames and compiled snapshots

| Limit | Value | Past the limit | Defined in |
| --- | --- | --- | --- |
| Layers one view can declare | 128 | Refused: `a view can describe up to 128 layers`. | [`chart-core/src/frames.rs`](../crates/chart-core/src/frames.rs) |
| Width or height of a compiled snapshot size | 4,096 | Refused: `viewportOutOfRange`. | [`cli/src/compiler.rs`](../crates/cli/src/compiler.rs) |

### Counters

| Limit | Value | Past the limit | Defined in |
| --- | --- | --- | --- |
| Late-event, sequence and window counters, and window sums | the width of the counter | Refused: `lateCountOverflow`, `sequenceOverflow`, `windowCountOverflow`, `windowSumOverflow`, `numericOverflow`. Arithmetic never wraps and never returns a non-finite number. |  |
<!-- limits:end -->

## Keeping this page true

`node scripts/check-limits.mjs` reads every constant named above from its source and fails when a value differs from this page, when a constant named like a cap (`MAX_…`, `…_LIMIT`, `…_BUDGET`, a page size) has no row, or when a limit refusal code in the Rust sources is not named in a row. After changing a cap, run `node scripts/check-limits.mjs --write` to regenerate the tables, and state what happens past the new value if the row is new. The same check runs with the experiment's tests.

A bound written as a bare number in the middle of an expression is registered by the pattern that finds it. The check pins its value. It cannot notice a new one, so a new anonymous bound needs a row added by hand.
