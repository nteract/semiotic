# NetworkFrame row ordering, profile 1

The native Rust engine takes a directed multigraph and returns a normalized
NetworkFrame plus three row orders. The process model assigns a permanent lane
to each activity. The circular and DAG models assign a row within each fixed
column. Run the process example from `experiments/semiotic-4`.

```sh
cargo run --release --locked -p semiotic4-network < fixtures/network/process.json
```

## Input

| Field | Accepted values |
| --- | --- |
| `version` | Integer `1` |
| `kind` | `process`, `circular`, or `dag` |
| `nodes` | 1–128 objects with a unique string `id`, optional `label`, optional categorical `group`, and optional unsigned integer `layer` |
| `edges` | Up to 256 objects with a unique string `id`, existing node IDs `source` and `target`, and an integer `value` between 1 and 1,000,000 inclusive |
| `priority` | `crossings` (default), `groups`, or DAG-only `clearance` |
| `intent` | Optional [reader intent](intent.md). With no `priority`, the first stated aim that has one chooses it |
| `budget` | Requested maximum number of order evaluations, 1–100,000 inclusive, default 20,000 |
| `overflowSide` | Circular only. `top` (default) or `bottom` for all returns |
| `overflowGap` | Circular only. Display clearance between return ribbons, 1–64 inclusive in drawing units, default 12 |

IDs, labels, and groups must contain a non-whitespace character, fit in 128
UTF-8 bytes, and contain no control characters. Node and edge IDs have
separate namespaces. Distinct IDs preserve parallel links, even when both
endpoints and weights coincide. Omitted labels default to node IDs. Records
use named fields and reject unknown and duplicate fields. Omit optional
fields to use defaults. A literal JSON `null` fails validation. The native
command accepts up to 512 KiB of UTF-8 JSON, emits one JSON report on success,
and exits with a JSON diagnostic on stderr if validation fails.

**Reader intent.** With an `intent` and no `priority`, the first stated aim
that has a priority chooses it: `connections` or `flows` gives `crossings`,
`groups` gives `groups`, and `separation` gives `clearance` on a DAG. A
`priority` in the request stands. The native command then prints an `intent`
member beside the layout. It names the priority in force and the measures it
governs, and after an exhaustive search it marks the measure the priority
leads with as proved. A request without an `intent` returns the report it
returned before. [Reader intent](intent.md#network-layout-version-1)

**Process.** Every transfer must carry integer `startTime` and `endTime`
between 0 and 4,294,967,295 inclusive, with `startTime < endTime`. Choose
a consistent time unit and origin suited to the dataset. Source and target
must differ. Reverse transfers and repeated visits to activities are
supported. The profile uses one unpacked block of lanes. Supplied node layers
are rejected. This is the ordering step of a process Sankey. Time-dependent
band masses and curved paths belong to the renderer.
[Current process ordering](../../../src/components/charts/network/processSankey/ordering.ts)

**Circular.** Give every node a column using contiguous layer numbers starting
at zero. A link to the previous or same column is a return, including a
self-loop. A forward link connects adjacent columns. Layer assignment fixes
which links return. The NetworkFrame preserves their values so a renderer can
use one value-to-width scale for forward and return ribbons. The selected
side affects row optimization. The gap affects rail spacing during drawing.
[Semiotic circular routing](../../../src/vendor/sankey-plus/circularPath.js)

**DAG.** Give every node a layer or omit them all. When omitted, the engine
assigns each node the length of the longest directed path ending there.
Sources and isolates enter column zero. Cycles fail validation. Each edge
advances one or more columns and follows a straight segment between its row
centers. Long edges pass through intermediate columns without introducing
dummy nodes. Comparisons cover row orders for the resulting columns. Layered
models reject process timestamps.

## What a score measures

A candidate order is one array of node IDs per input block, in column order
from left to right and row order from top to bottom. Every block must be a
permutation of its authored members. Rows start at zero.

| Cost | Computation |
| --- | --- |
| `crossings` | Count unordered pairs of links with four distinct endpoints. For process transfers require overlapping time interiors and a strict inversion of source and target row orders. For circular graphs count inverted pairs of forward links that span the same gap. For DAGs count proper intersections of straight row-center segments. Parallel links retain their multiplicity when paired with a third link. |
| `grouping` | For each pair of nodes with the same supplied group, add the number of intervening rows when both belong to one column. For consecutive columns add their absolute row difference. Ignore other pairs. |
| `obstructions` | For DAGs, count each node whose center lies on an edge in a strictly intermediate column, plus each pair of collinear edges sharing a positive-length interval. Coincident parallel links and overlapping links sharing an endpoint count. Process and circular scores use zero. |
| `span` | For a process transfer or forward link, add its value times the absolute row difference. For each return link, multiply its value by the sum of the distances from its two endpoints to the selected outer rail. An endpoint in row `r` of a column with `h` nodes has distance `1 + r` to the top and `h − r` to the bottom. |

The priorities use the following tie breakers, read left to right. A strict
improvement in an earlier metric takes precedence over any change in later
metrics. All costs are exact nonnegative integers.

| Priority | First | Second | Third | Fourth |
| --- | --- | --- | --- | --- |
| `crossings` | Crossings | Grouping | Obstructions | Span |
| `groups` | Grouping | Crossings | Obstructions | Span |
| `clearance` | Obstructions | Crossings | Grouping | Span |

The process crossing term matches the existing temporal inversion predicate.
It can count a pair whose drawn curves avoid one another because their
endpoints occur at different times. Its meaning is fixed by the predicate.
The circular crossing term concerns the forward portion; return length enters
through weighted rail distance. A certificate covers the chosen priority,
fixed side, fixed columns or times, and these rank-based costs. Individual
ribbon curvature, rail packing, label collisions, and tested reader
comprehension require separate evidence.
[Process crossing predicate](../../../src/components/charts/network/processSankey/crossings.ts)

For DAG links whose column ranges overlap from `L` to `R`, require `L < R`.
Evaluate both segment heights at `L` and at `R` by exact linear interpolation.
A proper crossing occurs precisely when one segment is strictly above at
one boundary and strictly below at the other. For identical column ranges
this reduces to endpoint rank inversion. Equal heights at both boundaries
indicate a positive-length collinear overlap and contribute one obstruction.
A node at an intermediate column contributes an additional obstruction when
the exact interpolated segment height equals its row. The same long edge can
both obscure a node and overlap another edge. In the build-and-release
example, minimizing crossings gives one crossing and four obstructions.
Minimizing obstructions gives two crossings and zero obstructions.

## Search and result

- `graph.nodes` preserves identity and authored sequence and reports resolved
  `label`, optional `group`, numeric `layer`, and total incoming and outgoing
  flow. An isolate has zero for both totals. A self-loop contributes once to
  each. `graph.edges` preserves all IDs, endpoints, values and process
  timestamps and assigns each edge a `transfer`, `forward`, or `return`
  route. Circular graphs also report the resolved side and gap.
- `blocks` and `authored.order` preserve authored sequence within each fixed
  block. Each stage has an `order` and a `score`. `local` records the best
  examined member of the authored layout and its one-adjacent-swap neighbors.
  `localEvaluated` counts examined members of that neighborhood, including the
  authored order. `optimized` records the best layout found overall.
- `searchSpace` counts all legal orders by multiplying the factorials of the
  block sizes. It is `null` above 9,007,199,254,740,991 to preserve exactness
  for JSON consumers. `effectiveBudget` is the lower of the requested budget
  and the integer part of 10,000,000 divided by the estimated cost of scoring
  one order. That cost is one plus node count, edge count, eligible crossing
  pairs, and eligible group pairs. A pair of DAG segments with differing
  column ranges counts as eight terms for the products needed to compare
  interpolated heights. Those comparisons detect collinear overlaps too.
  Each intermediate column of each DAG edge adds three terms for testing
  the integer row hit. Duplicate edges on the same two nodes contribute a
  constant computed once. Input limits also bound the one-time pair discovery.
- An `exhaustive` search scores every legal order and reports its count in
  `evaluated`. It retains the first optimal order in lexicographic order of
  authored node indices. Otherwise a `budget-limited` search starts at the
  authored order and evaluates adjacent swaps. From that first pass it scores
  three deterministic alternatives when the budget permits. One compacts
  each group and uses the same group order across columns. One sorts each
  column by the flow-weighted mean row of forward-linked neighbors. One
  compacts groups after the mean-row sort. It then descends from the best
  examined order, adopting strictly improving adjacent swaps. It stops at
  the budget or when a completed sweep finds no improvement. The final
  candidate scores at least as well as the authored and first-pass orders.
  A complete search supports a global optimum claim.

The Rust search status describes its execution. The independent Lean checker
takes a request and result, reconstructs the discrete objective and feasible
orders, and tests the reported claim. A proof receipt identifies the inputs
and the obligations that were actually checked.
[Lean scoring model](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/network/NetworkOptimality.lean) ·
[Certificate replay](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/network/check.py)
