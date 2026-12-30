# Following the same records across charts

A selection can follow a note into a chart when both cite the same observations. [Share evidence across roles](visual-literacy.md).

A customer asks which tickets waited between 10 and 20 minutes at the start of the shift. By noon the same bar contains other tickets. Pin the original records once. At each update ask which marks still tell the truth about them.

## One question across frames

A point can represent one observation. A bar or cell can represent many. A route can include the same observation on several segments. All three cases use a list of contributors per mark. The mapping may overlap. No coordinates, labels or chart types enter the match.

A mark is **whole** when all its contributors are in the pin. Otherwise a mark touching the pin is **mixed**. The reader counts each pinned record once.

| Record | What the reader can show |
| --- | --- |
| Covered | At least one whole mark represents it. Highlight those marks. |
| Blocked | Only mixed marks represent it. Give the overlap or offer drill-down. |
| Missing | No drawn mark represents it. The record could be filtered, omitted or evicted. |

For example, pin A, B and C. A cell containing A and C is safe. A second cell containing B and D would add D. The answer is two covered and one blocked. A chart of individual tickets can recover all three from the original pin. Passing the second cell forward as a new selection would introduce D.

## Pin and follow

Use the experimental browser packages with the same source namespace and dataset generation on both charts. Assign unique, stable IDs before sending data to either chart.

```js
import { loadContinuity } from "@semiotic-experiment/static-host"
import { mountHistogram, mountHeatmap } from "@semiotic-experiment/chart-feeds"

const data = [
  { id: "A", wait: 11, team: "North", shift: "AM" },
  { id: "B", wait: 13, team: "South", shift: "AM" },
  { id: "C", wait: 17, team: "North", shift: "AM" }
]
const waits = await mountHistogram(waitContainer, {
  data, idField: "id", xField: "wait", x: { start: 0, step: 10, bins: 3 }
})
const shifts = await mountHeatmap(shiftContainer, {
  data, idField: "id", aggregation: "count",
  xField: "team", x: { categories: ["North", "South"] },
  yField: "shift", y: { categories: ["AM", "PM"] }
})
const source = await loadContinuity("support-tickets")
const target = await loadContinuity("support-tickets")
const frame = await source.read(waits)
const pin = frame.pin("bin:1") // or waits.state().selected.id
const stop = target.follow(shifts, pin, ({ reading, error }) => {
  statusElement.textContent = reading?.text ?? String(error)
})
shifts.push({ id: "D", wait: 22, team: "South", shift: "AM" })
// Call stop() before disposing the mounts. Then call source.dispose() and target.dispose():
// each reader keeps its index in an engine that the page's charts share.
```

Give the status element `role="status"`. Keep keyboard focus under the reader's control. `follow` coalesces synchronous pushes, ignores hover and focus changes and returns an unsubscribe function. A paused view follows the displayed revision. A manual read refuses a disagreement between the committed data and the displayed revision.

## Which records follow a mark

The [packed browser comparison](../scripts/check-chart-answers.mjs) links 51 of 52 mounted charts in both directions without a `members` callback. This counts charts with an identified input path. A chart can only report records supplied to it. Two charts must use the same IDs for the same unit of observation.

| Input | Automatic membership |
| --- | --- |
| Line and connected scatter | The authored point ID. A computed window follows the observations it counted when the line sets [`aggregate.contributors`](line-ingestion.md#following-a-window-to-its-observations). Without it, a window needs an explicit mapping, and so does a position generated on arrival. |
| Scatterplot and waterfall | Set `idField` to the stable record column, even when it is named `id`. Every new row must supply it. A waterfall step represents its own change. |
| Area, stacked area, bump and multi-axis line | Each reading along the path follows the corresponding input row. Added crossing points have no identity. |
| Difference | Each span follows both endpoint rows. Both pieces of a crossing retain those endpoints. |
| Bubble, quadrant, candle, radar, Likert, swimlane, pie, donut, funnel, gauge and word cloud | The supplied row ID. A gauge track has no membership. For orders behind a slice, [trace the total](#following-a-total-to-its-records). |
| Maps with data | A geographic record keeps its ID across copies, clipped routes and camera changes. Cost rings and background tiles carry no data. TileMap alone needs an application mapping to associate a tile with records. |
| Dependency forest, boundary loom and resolution atlas | A dependency node represents its incident edges. Edge readings retain their edge ID and membership readings their node ID across thresholds. |

For example, two daily readings with IDs `mon` and `tue` can link directly to the span from Monday to Tuesday. To link those readings to individual sales, [trace the daily totals](#following-a-total-to-its-records), or retain the sale IDs per day and pass them in [`members`](interaction.md#cross-highlighting-by-source-record). The regional dashboard does the latter for daily totals. It uses automatic membership for individual orders, traced regions, bins and boxes.

## Following a record into a summary or hierarchy

For a box plot, violin, dot plot or swarm, set each sample’s `id` to the same source ID used by the other charts. IDs must be unique across groups for automatic linking. If two groups both start numbering at zero, supply an explicit `members` mapping. A single dot, swarm point or outlier carries its own sample ID. A violin density represents the entire group. Box marks use the [rank witnesses](chart-solvers.md#tracing-a-box-plot), including ties and both observations for interpolation. A quartile box joins the two quartile witnesses and a whisker line joins its two endpoints.

A tree, cluster, circle pack or orbit joins each parent to all its descendant leaf IDs. A treemap draws only leaves. The link describes membership, independent of area or a supplied parent weight. For example, a department containing orders A and B shares the group of those two orders. Moving B to a different department leaves only part of the group under the old parent. If each leaf is itself an aggregate, [trace it](#following-a-total-to-its-records) to the underlying records.

A motif braid uses each complete trajectory’s source ID and the solver’s list of those IDs for every shared prefix. A trajectory can cross several prefixes. Count distinct records when reporting the size of a selection.

Pass these charts directly to `linkCharts` or `reader.read`. Use one namespace for the same records and a fresh scope when replacing them with an unrelated dataset. Explicit mappings take precedence.

### Follow a corrected shipment

In the [four-view example](../examples/connection-history.mjs), P17 changes from eight crates out of Seattle to eleven out of Oakland. Chicago remains its destination. The bar changes segment, the Sankey reroutes the same link, the map changes its origin and the tree places the same leaf under a different sender. Joining on coordinates, parents or the old segment ID would lose the shipment.

The example measures movement in plot pixels between the centers of the old and new bounding boxes. With 300 × 190 plots, the correction moved the stack, flow, route and leaf by about 17, 73, 17 and 136 pixels respectively. The center of a curved route’s bounds may lie outside the route. Appending P20 can change the scale and branch spacing again. When P21 displaces P17 from the four-record ledger, the dashboard removes the pin. [Browser checks](../scripts/check-live-dashboard.mjs)

## Following a total to its records

A mean, median, minimum or maximum alone cannot identify its contributors. Supply a `members(row)` mapping from the semantic mark to the correct aggregate ID and use the trace reader’s `recordsOf` to expand it. Equal values can belong to disjoint groups. A measured zero can be pinned even if its rectangle has no height. A missing value stays in the omission list, and a published empty fill has no contributors. Both linked views and continuity readers use this distinction.

A chart can say which of its rows a mark stands for. If each row is already a total, only the ledger knows the records behind it. `traceRecords` reduces the ledger and keeps that knowledge. `joinTraces` follows a total of totals down to the same records.

```js
import { joinTraces, readTrace, traceRecords } from "@semiotic-experiment/communication"
import { linkCharts } from "@semiotic-experiment/static-host"

const tons = { value: "tons", unit: "tons", revision: 0 }
const lanes = traceRecords(trips, { ...tons, by: ["from", "to"] })
// Group the lanes again, by where they start. The rows of a trace have a markId, keys and a value.
const senders = joinTraces(
  traceRecords(lanes.groups, { ...tons, id: "markId", by: lane => lane.keys[0], value: "value" }), lanes)
let read = { lanes: readTrace(lanes), senders: readTrace(senders) }

const links = await linkCharts("trips", {
  trips: { chart: swarm }, // One dot per trip
  flow: { chart: sankey, records: id => read.lanes.recordsOf(id) }, // Edges with the lane IDs
  tree: { chart: tree, records: id => read.lanes.recordsOf(id) }, // Leaves with the lane IDs
  slices: { chart: pie, records: id => read.senders.recordsOf(id) },
})
read.senders.follow("t1") // Its value, unit, group and the lane it went through, or why it was left out
```

* `records` runs after a chart has named its own rows, or after `members`. A town in the Sankey first collects its lanes, then the trips of every lane. A trip shared by two rows counts once. For a bar or line without published contributors, add `members: "id"`. `reader.read`, `follow` and `followReading` accept `{ records }` or `{ members, records }` where they accept a members function.
* `by` names a field, reads a function or takes a list of either. A list gives a compound ID such as `["Mill","Shop"]`. A network link without an ID gets the same one, so its lanes need no `edgeId`. Labels on Sankey, process, boundary loom and resolution atlas links leave out an ID that only repeats the two ends.
* Reduce with `"sum"`, `"mean"`, `"count"`, `"median"`, `"min"` or `"max"`. A mean carries its `meanDivisor`. A median or an extreme carries `witnessIds`, every record tied at a value that decides it. An even group's median lies halfway between its two middle values, as in a [box plot](chart-solvers.md#tracing-a-box-plot). Set `share: true` to give each group the `denominator` for its share, the sum of absolute totals. Each input keeps its value and either a `markId` or an `omission`: `filtered` when `includeIds` leaves it out, `unmatched` when `rows` declares no such row, and `missingValue` when it has no measurement. A zero is counted. A declared row without records appears in `empty`. It can be drawn and links to nothing.
* To draw the largest rows and one for the rest, [rank the trace](#ranking-the-rows-of-a-trace). To combine rows by a rule of your own, group again with `by` and join.
* A join needs one ledger at one revision. It refuses different revisions or units, a row the inner trace lacks and a row with a different value. Counting rows ignores their unit, and the joined trace keeps the unit of the rows it counted as `rowUnit`, so a count of places still joins to the tons below them. Joining three or more traces gives the same result in either order, including the records that decide a median or an extreme. `through` lists the reductions below the top one and `via` the rows each record passes through.
* After a correction, call `links.suspend()`, replace the traces, update the charts and call `await links.refresh()`. A chart that draws a row unknown to its trace fails with the trace's revision. A trace cannot detect an old total under a row it still knows, so replace the charts and traces together. A pin keeps its original records. Charts that start a new source when their data is replaced [drop their own pins](interaction.md#cross-highlighting-by-source-record).
* A trace is plain JSON and names every record, including the omitted ones. Keep it private if its readers should not see them. It works in [`explainTotalChange`](chart-communication.md#explain-a-change-in-totals) when each reduction is a sum. A joined bar whose rows had no records is read as zero there, and as nothing else.

[A packed browser check](../scripts/check-trace-joins.mjs) hovers real marks in six linked charts and compares every match with the trips, before and after two corrections. [Another](../scripts/check-live-traces.mjs) follows calls through live windows, a ranking that changes its leader and a bar chart of medians.

### Ranking the rows of a trace

`rankTrace` puts the rows of any trace in the order of a [sorted bar chart](static-chart.md) and gives each its place.

```js
const top = rankTrace(traceRecords(calls, { by: "route", value: "ms", unit: "ms", revision }), { limit: 5, rest: "Other" })
await chart.update({ rows: top.groups.map(({ markId, value }) => ({ id: markId, category: markId, value })) })
```

* `sort` is `value-desc` (the default), `value-asc`, `magnitude-desc` or `magnitude-asc`. Ties keep their order and share the better `rank`, so ranks can read 1, 1, 3. `of` counts all the rows, including those below the cut.
* `limit` keeps that many rows, even if it separates a tie. Without `rest`, the records below the cut are omitted as `belowCut`. With it, they make one more row that lists the rows inside it as `rowIds` and has no rank.
* The value of that row comes from its records. The rest of a mean is the mean of all those records, and not a mean of means. After a join this works for sums and counts. Other reductions are refused there, because the rows between no longer say how each was weighed.
* Rank again after each push and pass the new trace to the links as you would after a correction. A pin made on a row keeps its records when the row changes place or drops into the rest.

## Other frames and readers

For single, grouped and stacked bars, [publish the contributors](v3-react-profile.md#publishing-a-filtered-total) and call `source.read(chart)` directly. A pin follows the original source records if a correction moves them between categories or series. A legend lock follows the named series when the records change.

For an individual-observation line with the same explicit source IDs, read the existing semantic scene. For [Network and Plot](custom-charts.md), the view retains incident links and observation IDs. Use explicit membership to link summaries over other records.

```js
const detail = await loadContinuity("support-tickets")
const points = await detail.read(line, row => [row.id])
const recovered = points.trace(pin)

const routes = detail.publish({
  generation: 0, sourceRevision: 7,
  marks: [
    { id: "intake", members: ["A", "B"] },
    { id: "review", members: ["B", "C"] },
    { id: "handoff", members: ["C", "D"] }
  ]
})
const reading = routes.trace(pin)
```

Mounted Sankey and chord charts retain the directed transfer IDs from the admitted layout. A Sankey stroke has one transfer. A node in either view represents every incident transfer, counted once, including distinct records bundled into one chord ribbon. This describes the connections highlighted when inspecting the node. The chord arc angle measures outgoing value only. Use an explicit mapping when the question concerns only shipments sent, or when an edge already aggregates several trips.

On a mounted Sankey, pass `row => tripsByMark.get(row.id)` to `read` with the explicit trip IDs for each node and link. For example, `"node:north"` and `"link:north"` may represent the same set of trips. The [packed example](../scripts/check-continuity.mjs) combines that relation with the histogram to isolate a ticket that neither view can select alone.

The two whole route segments cover three distinct tickets. B appears twice. The mixed handoff adds no new safe highlight. Use `matches` for mark IDs, `shared`, `total` and `whole`. Use `covered`, `blocked`, `missing` and `exact` to ground a spoken summary or an AI answer. `reading.from` and the top-level fields identify the two source revisions. Treat the raw pin and exception lists as data. Share only authorized fields with a model. Counts describe membership even when a chart displays sums or means.

The `motion` recommendation follows the evidence. `follow` identifies one unique equal mark in `single`. `regroup` means whole marks recover the pin with no unique one-to-one target. `explain` means the view needs exceptions. Only the first case licenses a direct move. The application chooses how to animate and can use the same text with reduced motion.

## Follow a question across views

Three tickets waited 11, 12 and 13 minutes. A ten-minute histogram puts all three in [10, 20). With five-minute bins the same three land in [10, 15). The count of these tickets survives. Carrying the old interval label into the new bar would mislead the reader.

Use `pin` and `trace` to highlight records. Use `pinReading` and `traceReading` when a label, motion or answer also needs the same interpretation. A **binding** gives a fact a stable meaning. Here the measurement counts tickets, and the distribution describes the field, unit and exact interval.

~~~js
import { loadContinuity } from "@semiotic-experiment/static-host"

const reader = await loadContinuity("waits")
function show(revision, end) {
  return reader.publish({
    generation: 0, sourceRevision: revision,
    marks: [{
      id: "bar", members: ["a", "b", "c"],
      bindings: {
        encodedValue: ["count", "tickets"],
        distributionSummary: ["wait", "minutes", 10, end, "closed-open"]
      }
    }]
  })
}
const wide = show(1, 20)
const count = wide.pinReading("bar", ["measurements"])
const interval = wide.pinReading("bar", ["distributions"])
const narrow = show(2, 15)
const same = narrow.traceReading(count)
const changed = narrow.traceReading(interval)
~~~

Here `same.single` is `"bar"`. The second answer has `changed.records.exact === true`, `changed.single === null` and `changed.candidates[0].changed` names `distributionSummary`. The host can retain the highlight, rewrite the interval and announce the change.

### What each frame needs

Use a nonempty string, a safe integer or a nonempty ordered tuple of those for each binding. A scalar and its singleton tuple mean the same thing. Numeric and text IDs stay distinct. Use stable semantic keys you control. Include the units, grouping rule and direction relevant to the question. If an endpoint pair is undirected, put it in a consistent order before binding it. Use a stable ID for an interval with fractional boundaries. Keep localized text and pixel coordinates out of these keys.

| Frame | Bind these facts on the same mark | A reason to explain a change |
| --- | --- | --- |
| Measurements | `encodedValue` | Minutes became seconds |
| Groups | `categoryMembership` | The grouping field changed |
| Sequences | `orderedObservations` | Time now runs backwards |
| Connections | `linkedItems` | One endpoint changed |
| Flows | `linkedItems`, `directedLinks`, `transferAmounts` | Goods now travel the other way |
| Hierarchies | `parentChild` | The child moved under a different parent |
| Places | `geographicReference` | The region or coordinate reference changed |
| Simulation | `simulationRule` | A different rule produced the trajectory |
| Parts of a whole | `encodedValue`, `commonWhole` | A share of all pears became a share of the entire market |
| Distributions | `distributionSummary` | A boundary changed sides |

[Executable examples for every frame](../fixtures/frames/reading-identity.json) · [Registry and required facts](frame-vocabulary.json)

### Attach evidence once

For [composed marks](visual-literacy.md), put `bindings` on a reading, sum or change definition. Its projections and references inherit the bindings, signed contributions and source IDs. A reference cannot override them. A new sum or change needs its own interpretation. For example, a change in shipments can use `encodedValue: ["change", "crates"]` and `orderedObservations: ["last Monday", "this Monday"]`. Pass the actual projected mark, or an annotation’s `evidence`, in `publish`. The host also exports `defineBindings` to make an immutable copy of reusable bindings.

For a mounted chart, pass `reader.read(owner, members, evidence)`. The evidence callback receives a drawn semantic row and returns `{ bindings }` or `{ bindings, coefficients }`. Leave `members` undefined to use the owner's retained contributors. Otherwise supply a function from the row to its record IDs, or [`{ records }`](#following-a-total-to-its-records) when those rows are totals. Use `reader.followReading(owner, pin, receive, evidence, members)` to repeat the check across revisions. It has the same subscription and disposal behavior as `follow`. Use a separate reader per live target.

### What survives

- Each reading pin contains a source observation pin and the requested frames. The source must bind every required fact. Rust uses the [frame vocabulary](semantic-frames.md) and rejects empty, duplicate or unknown frame selections. Facts outside the request may differ.
- `records` gives the ordinary selection trace, including partial recovery. Only a mark with exactly the original contributors can carry the complete reading. Each candidate reports missing and changed bindings and whether its calculation agrees. A location on one mark and a transfer on another cannot jointly establish a geographic transfer.
- `matches` lists every compatible candidate in target order. Only a unique match yields `single` and `motion: "follow"`. With no match or multiple matches, explain the change or ask the reader to choose. Use `text` for a status announcement and keep the structured evidence for inspection.
- `basis: "linear"` means the pin supplies one signed integer coefficient per contributor. The host aligns coefficients by typed source ID. A new value can still answer the same question. A sum has different coefficients from a difference. When two calculations disagree, `correction` identifies one record and the two effects of adding one unit to it. With a reversed change, the effects can be −1 and +1 even when both charts currently report zero.
- `basis: "declared"` uses author-supplied meanings alone. A calculation on just one side fails the comparison. Pure declarations work for relationships, locations and simulations that have no linear scalar interpretation. Include any nonlinear operator or model version in the relevant binding.

The paired Lean model proves that the filter returns exactly the safe candidates under these assumptions. For equal-length, aligned integer coefficient lists, agreement under **every** integer correction is equivalent to equality of coefficients. If two lists differ, changing one record by one unit can expose the difference. The browser reports a witness to that difference. This is an exact arithmetic model. It does not certify floating-point rounding, the truth of a binding or the continuing validity of an old conclusion. Recompute values and check the current revision before reusing an answer.

## Two ambiguous views can make one exact filter

Advance the example through F. The wait bar contains A, B, C and E. The South morning cell contains B and F. Either mark alone would add an outsider. **Their intersection isolates B.** The North morning cell recovers A and C together. The combined filter is “North AM OR (10 to under 20 minutes AND South AM)”.

```js
const byWait = await source.read(waits)
const byShift = await target.read(shifts)
const plan = byWait.filter(pin, byShift)
```

Use separate readers for the live views. Stop a live subscription before reusing its reader. Each term in `plan.clauses` identifies a view by argument order (0 for the receiver) and a mark by ID. Require every term within a clause, then take the union across clauses. Apply these tests to records. Highlighting each input mark in full would include outsiders. The plan has the view stamps it was computed against. Recompute on change.

`rescued` lists records that require intersections. After G arrives, every wait or team mark containing B also contains G. The result includes `{ member: "B", outsider: "G" }` in `inseparable`. No filter built from these marks with AND and OR can keep B and reject G. A new view, an explicit ID or a different predicate could change the answer. Records in no mark appear in `missing`.

**The plan covers every record any safe combination of these AND and OR tests can cover.** For each remaining visible record, intersect every mark that contains it. An outsider surviving that intersection also passes every positive test the record passes. Otherwise the intersection is safe. This works with overlapping marks and any finite number of views. It maximizes record coverage. The resulting expression may contain redundant terms.

Building a combined plan reads the complete supplied relations. Rust checks candidates from the smallest incident mark, reuses identical intersections and refuses with `filterWorkLimit` after a budget of four million candidate and membership checks. The normal engine byte limits also apply. No partial plan is returned on refusal.

## When one chart explains another

A slope chart can be read as a chart of arrows. Each arrow tells you a change. Can you read the original levels from the changes? This is a different question from which marks contain a pinned record.

```js
import { composeMarks, loadContinuity } from "@semiotic-experiment/static-host"

const reader = await loadContinuity("inventory")
const marks = composeMarks([
  { id: "a", label: "Monday", kind: "reading", record: "mon", value: 10 },
  { id: "b", label: "Tuesday", kind: "reading", record: "tue", value: 12 },
  { id: "c", label: "Wednesday", kind: "reading", record: "wed", value: 9 },
  { id: "ab", label: "First change", kind: "change", subjects: ["a", "b"] },
  { id: "bc", label: "Second change", kind: "change", subjects: ["b", "c"] },
  { id: "ac", label: "Net change", kind: "change", subjects: ["a", "c"] },
  { id: "start", label: "Opening count", kind: "reference", subjects: ["a"] }
])
const report = reader.compareViews({
  marks, shown: ["ab", "bc"], questions: ["ac", "c"], annotations: ["start"]
})
```

- `answers[0]` is `recoverable`. Add the two changes to get the net change, even after the data updates. Multiply each mark named in `terms` by its signed `weight`, sum, then divide by the positive `divisor`.
- `answers[1]` is `ambiguous`. Add one item to every day. The arrows stay identical, yet Wednesday's count changes. The returned `exchange` gives a signed `delta` per affected record. The answer moves by `difference`. The positive and negative parts of an exchange also give two nonnegative tables that prove the ambiguity. A particular exchange may take today's table below zero.
- `bridge.annotations` is `["start"]`. One opening count recovers all the levels. `bridge.answers` contains the recipes for all the requested questions together. Try `annotations: ["ac"]` and the bridge is `null`. Restating the net change cannot fix the gap. A bridge with an empty list means the original marks already suffice.
- `obstructions` lists counterexamples encountered during the search. Each one names the question it changes and the offered marks that distinguish the pair in `breaks`. Any working set must include at least one of those marks for each obstruction. The search minimizes **how many** offered marks you add. Ties use ascending subset masks with the first option in the lowest bit. This does not measure effort or reader preference.

Use one catalog of exact additive counts. A record is one independent cell. Keep its ID, meaning and units consistent across both charts. Describe only the quantities the view actually exposes. A tooltip, label or accessible description can change the answer. Include it when available. Recheck after a regrouping or a change of visible marks. Comparing views leaves the reader's pin index alone.

This tests what follows for **every** nonnegative integer table under the supplied calculations. Extra constraints such as fixed zeros can make a particular table easier. An arithmetic identity says nothing about rounding in a renderer, perceptual precision, the truth of supplied units, or what a reader will learn. A chain of explanations carries a question only if each step supplies everything the next step needs.

See [the library returns example](../examples/book-returns.mjs). The host accepts up to 64 independent cells, 24 shown marks, 16 questions and 6 optional annotations. Supply at least one question. Use distinct IDs within each list and keep the optional marks separate from the shown marks. See [limits](limits.md) for arithmetic refusals.

For nonlinear questions or a specified finite domain, use [assessMetaphor](chart-metaphors.md#reproduce-or-adapt) to distinguish what each chart can answer from what requires both.

## Reverse the question

To find a view that can still show a pinned group, pass the pin and each candidate frame’s `snapshot()` to [progressive recommendation](intent.md#follow-the-evidence). The snapshot contains the membership relation and source stamp. Only export it to a trusted recipient. The native recommender checks whole-mark recovery before ranking the remaining views or choosing its next question. To find a complementary chart, pass the current frame’s snapshot as `decision.continuity.alongside`. This admits a candidate when it contains every pinned record and the two views together can isolate the pin.

## Limits and guarantees

- A [traced bar chart](static-chart.md#publishing-bar-contributors) supplies the records for `reader.read(chart)` and `linkCharts`. During a pause, cross-highlighting follows the displayed bars. An explicit `members` mapping takes precedence.
- Histogram and heatmap owners retain IDs only with `idField`. Use nonempty strings or safe integers. Numeric 7 and text "7" differ. Missing IDs, duplicates in a batch and collisions with live IDs reject the update. Never recycle an evicted ID for another record in the same generation. Whole replacement starts a new generation on a mount. Coordinate replacements across views and use a fresh scope for unrelated data.
- `contributorFrame()` exposes retained groups and omitted IDs on demand. `read` checks the displayed revision and skips missing or zero-area geometry, except for traced bars at zero with contributing records. A zero fill has no records to pin. It labels native membership `retained`. A callback or `publish` gives `declared` membership. Supply the complete relation and a generation for custom frames. Labels, row positions and synthetic IDs cannot establish shared identity.
- Use one reader per live target. A successful publication retires that reader's previous frame. A pin survives later publications. Reuse it for every projection. Indexing visits the frame's membership links. After indexing, the Rust query follows only links incident to pinned records and orders touched marks by frame order. `incidences` counts these links. A new revision requires a fresh index.
- The union of all whole marks is the largest set any choice of marks can cover without outsiders. **The minimum number of individual records needed to finish the answer is exactly the number blocked plus the number missing.** This holds for overlapping marks. It measures exceptions, regardless of how many marks are highlighted. A drill-down can only improve or preserve coverage when every old member has a finer mark inside its old group.
- The math lab's Lean model proves those set properties. The lab also checks optimal AND/OR coverage and replays concrete WebAssembly results. [Rust tests](../crates/chart-core/src/interaction.rs) enumerate all 2,401 nonempty pin and three-mark combinations on three identities, including the full closure under union and intersection. [Packed browser checks](../scripts/check-continuity.mjs) exercise the host and the [semantic scene](semantic-scene.md). Correctness of the source IDs, declared membership, visual perception and the entire Rust binary are outside the proof.
