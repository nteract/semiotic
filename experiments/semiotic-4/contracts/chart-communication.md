# Chart answers, grounded annotations and portable views

Ask which shift had the most orders, show the answer as a bar, or mark the reading on the original chart. Each response comes from the same committed observations a reader can inspect. The example above starts with two plotted readings and one missing value. Push the closing reading to see the comparison change and to inspect the new citations.

## Ask a chart

For a question about where the original records went, use [observation continuity](continuity.md). The result supplies both revision stamps, the mark overlaps and a short description. A group with outside contributors cannot support a claim about the pinned group alone.

Build the experimental package with `npm --prefix packages/communication run build` from `experiments/semiotic-4`. Install its local tarball or the communication tarball in a native archive that includes it. A browser, Node process or framework adapter can use the same functions. The package has no runtime dependencies. See the [native delivery guide](native-delivery.md).

```js
import {
  observeChartAnswer, annotateChartAnswer, createChartConversation
} from "@semiotic-experiment/communication"

const request = {
  sourceId: "warehouse-orders",
  question: { kind: "compare", left: "Opening", right: "Closing", column: 1 }
}
const answer = await observeChartAnswer(chart, request, { pageSize: 64 })
if (answer.status === "answered") {
  showText(answer.text)
  showTable(answer.table)
  if (answer.chart) showNativeChart(answer.chart)
}
```

Here `chart` is the mounted owner. The three `show…` functions belong to the application. The result is ordinary data. Consumers decide which representations to present and how to label their controls. Asking a question does not require a model, send data to a provider or initiate a network call. An application can translate a natural-language question into one of these inspectable requests.

| Question | Meaning | Evidence required |
| --- | --- | --- |
| `{kind: "overview"}` | Counts for the committed chart | Owner totals, including omissions. A partial page can carry complete chart totals. |
| `{kind: "table"}` | Return the observed page and its cells | The reported offset, cells, shapes, missing fields and coverage. |
| `{kind: "window-threshold", id, quantifier: "any", threshold: 8}` | Did any sample contributing to this window strictly exceed 8? Use `"all"` for every contributing sample. | A window row with finite, ordered sample extrema at the source revision. A legacy page without a range returns `incomplete`. |
| `{kind: "lookup", id}` | Read one retained row, including a row omitted from the picture | A typed ID and its cells. The number 7 and string "7" can refer to different scatter points. |
| `{kind: "compare", left, right, column}` | Compare two numeric cells, including their signed difference when representable | Both matching rows at one source revision. Columns are zero-based. |
| `{kind: "extreme", column, operation: "max"}` | Find the maximum among plotted numeric rows. Use `"min"` for a minimum. | Complete retained scope. Ties report their count and cite the first matching row in source order. |

`answerChart(page, request)` works on a single semantic page. `observeChartAnswer(owner, request, options)` can follow pages within a row budget, stopping once it has the required witnesses. Inspect `status` before using an answer. For example, `incomplete` means more evidence is needed, `not-found` means a complete view lacks a requested ID, and `stale-source` means the requested revision or observed source changed. An omitted row can support a lookup. An extremum describes the plotted numeric population. The chart envelope carries evidence counts and absolute row indices so an application can explain those choices.

The application assigns `sourceId` to an owner or immutable dataset. Keep that binding stable and give different charts distinct IDs. Use `expectedRevision` when following up on a particular commit. Some feeds restart their revision counter when the whole source is replaced. To restrict a follow-up to the original source, also send `expectedGeneration` with the value of `source.generation` from the previous answer. A request that names a generation the chart has left is `stale-source`. A standalone native request has a null revision. Keep its original input or bind it to an immutable application version. Source labels and revision numbers alone do not authenticate an external document.

### Read a linked dashboard

Use the view names passed to [`linkCharts`](interaction.md#cross-highlighting-by-source-record). The regional dashboard asks about the two bars and reads the orders behind them. A view name becomes the answer's source ID within the group's scope.

```js
import { observeLinkedAnswers } from "@semiotic-experiment/communication"

const result = await observeLinkedAnswers(links, {
  regions: { kind: "compare", left: "North", right: "South", column: 1 },
  orders: { kind: "table" }
}, { pageSize: 64, maxRows: 2048 })

if (result.status === "answered" && result.isCurrent()) {
  const { regions, orders } = result.answers
  const north = new Set(result.members("regions", "North"))
  showComparison(regions.comparison, orders.table.rows.filter(row => north.has(row.id)))
}
```

Each chart keeps its own generation and revision. The reader checks every requested page against that chart's displayed source and watches the entire group, including views omitted from the question. If a view changes during the read, or a paused chart supplies rows ahead of its drawing, the result is `stale-source`. A missing witness, nonnumeric comparison or exhausted budget withholds all answers and identifies the failing view. Invalid questions and unknown view names throw. An `AbortSignal` in `signal` cancels observation between page reads.

The row budget applies to each view. A linked `table` must fit in full, even when it spans several pages. Use `observeChartAnswer` for a single page. A brush that only washes out marks leaves them in the table. Apply the filter to the source rows to ask about a subset.

Check `isCurrent()` immediately before presenting a result after further asynchronous work. The methods refer to the live mounts. For a saved report keep the scope, ledger edition, filters and individual answer data. [Recheck the citations](#ask-a-chart) against fresh evidence on reopen. A remount can reuse both counters.

The [regional example](../../../docs/src/v4/regionalEvidence.js) checks the signed bar inputs, daily sums, plotted orders, occupied cells and the orders behind each median and outlier. A zero-dollar gift counts. An order awaiting an amount appears separately. The application coordinates writes across the five charts and owns the ledger revision.

### Which observations make up this bar?

A lookup on a [traced bar](static-chart.md#publishing-bar-contributors) gives the reduction, unit, number of contributors and ledger revision. The answer table includes `row.details.barTrace.inputs` in reduction order. For a measured mean the divisor is the input count. [Grouped and stacked bars](chart-solvers.md#publishing-grouped-and-stacked-bars) identify the category and series. A filled zero has no inputs. A normalized lookup reports the raw reading and the category's total magnitude. On a partial page the reader checks that magnitude against the visible cells. It can verify the full sum only when it sees the whole matrix. The chart's own revision still governs whether an answer can be applied.

The reader checks that each total reconciles and that records have distinct IDs across the observed bars. Changing an ID can invalidate an earlier lookup even when the visible total stays the same. A totals-only export has no order IDs to look up.

### Did a sample in this window exceed a threshold?

Two windows can both plot a mean of 5. If their samples were 0 and 10, one sample exceeded 8. If the samples were 5 and 5, neither did. For an aggregated line, pass the window row's ID from `semanticScene()` to the question. Use `"any"` to test its maximum or `"all"` to test its minimum. Equality with the threshold does not count.

```js
const page = await chart.semanticScene(0, 1)
const row = page.table.rows[0]
if (row?.details?.window) {
  const answer = await observeChartAnswer(chart, {
    sourceId: "station-readings",
    expectedRevision: page.sourceRevision,
    question: { kind: "window-threshold", id: row.id, quantifier: "any", threshold: 8 }
  })
  if (answer.status === "answered") {
    console.log(answer.threshold.exceeded, answer.threshold.window.sampleRange)
  }
}
```

The citation identifies the window and source revision. A partial window answers for the samples released so far. A page containing that row can answer even when the other windows are on another page. A historical row containing only the plotted mean yields `incomplete`. [Line windows and retained samples](line-ingestion.md)

A dedicated candidate check compares the shipped endpoint selector with the Lean emitter and replays public answers against the samples fed to the native renderer. The lab also gives a sufficient summary for identifying the first crossing in a fixed source order. [Proofs, counterexamples, benchmark and open questions](https://github.com/nteract/semiotic-math-lab/tree/e3780745dfd6dc588457a58d64cd330478de1069/experiments/semiotic-4/verification/window-readings)

## Explain a change in totals

In [linked charts](../../../docs/src/v4/RegionalComparison.jsx), South leads by $4 before a correction and North leads by $8 afterward. Removing a $5 refund from North adds $5 to its total. Charging the corrected $7 refund to South subtracts $7 from its total. Together those moves swing the lead by $12. The bars establish who leads. To identify the responsible order, compare records with stable IDs.

```js
import { explainTotalChange } from "@semiotic-experiment/communication"

// Both traces come from prepareV3Bars or traceRecords with aggregate "sum".
const result = explainTotalChange({
  before: original.trace, after: corrected.trace, left: "North", right: "South"
})
if (result.status === "answered") {
  console.log(result.before.margin, result.after.margin, result.shift) // -4, 8, 12
  console.table(result.changes) // Refund, +5 on the left, -7 on the right
}
```

Pass the same object on stdin to `semiotic4-communicate change`. This comparison works in the communication package and CLI. It does not require a mounted chart or a model.

* Use [single-series sum traces](v3-react-profile.md#tracing-a-correction), or [your own ledger](continuity.md#following-a-total-to-its-records) with the same unit and record identity convention. Both revisions are returned. The caller chooses the snapshots and applies the same filter to each if the question concerns a correction. Reusing the original list of included IDs would miss a record crossing the date boundary.
* `margin` is left minus right. A positive `shift` favors the left category, even if it still trails. A tie has a zero margin and no leader. If either category lacks a total in either snapshot, the comparison returns `unavailable` with reason `missing-category` and retains the readings that exist.
* `changes` lists each source ID that changed either sum, including offsetting contributions. Each entry gives both inputs and the two deltas. An absent record is null. Omitted inputs, such as filtered, unmatched, missing, held and late ones, retain their reasons and contribute nothing to that side. A zero value remains a reading.
* The comparison checks contributors against each published sum and rejects malformed or incompatible traces. A [joined trace](continuity.md#following-a-total-to-its-records) may differ from its records by the rounding of its subtotals. `residual` reports the observed shift minus the sum of the individual shifts. Use whole minor units for money and inspect any residual before attributing the entire change to the rows. This is an accounting comparison. It cannot infer the cause of an edit.

Try day 2 alone to see the $5 removal, then day 3 alone to see the $7 charge. On days 2–3 North already led by $22 and now leads by $34. The same correction changes the margin without changing the winner. In the [library exercise](../../../docs/src/v4/deliveryComparison.js), two different deliveries can produce the same totals and identical delivery logs can leave different branches ahead. Keep both views to answer both questions.

### What can a reader tell from the bars?

Try [orders first](/features/linked-charts?reading=orders) or [books first](/features/linked-charts?reading=books). Either link starts a fresh session without showing the dashboard. Each pair of charts uses one scale. The tables under the charts give the same totals as the labels.

Choose the leading category before and after the correction, the size of the swing and the changed record ID. Choose **Can’t tell** if the evidence is insufficient. Record your confidence, then open the records and revise any answers. Both ledgers finish before you see feedback. A correct ID guessed from the totals alone still counts as unsupported.

**Save my readings** downloads the four passes as JSON. The file includes confidence, answers and outcomes. Unrecognized IDs become “Other ID”. Closing the exercise clears the session. The [offline evaluation](../../../evals/v4-ledgers.md) uses the same records and chart requests to test what a model can establish from a PNG, structured evidence or both.

## Interpret the unit before comparing

| Owners | What a row means | A meaningful reading |
| --- | --- | --- |
| Line, connected scatterplot, scatterplot, bar, waterfall | Retained reading or step. Its shape and omission fields describe its plotted state. A windowed line also identifies its aggregation window. | Compare two readings. Inspect the retained row even if a missing value prevented drawing it. |
| Mounted histogram and heatmap | Occupied bin. The aggregate evidence separately counts retained, counted and omitted input observations. | Compare two reported bin values. Check whether raw observations fell outside the admitted domain. |
| Chart solver mounts | Source observation, distribution statistic, route, or atlas membership associated with solver geometry. One path may have several observations. | Look up the structured reading ID from the table. Numeric columns also support comparisons and extrema. [Browser mount readings](chart-solvers.md#browser-mounts) |
| Network layouts | Node anchor in the selected layout, with `Layout X` and `Layout Y`. Request a layout that includes its scene. | Locate a node. Call `await chart.relations(id)` to inspect its incident links in that layout, including original link records when the layout supplies them. |
| Physics recipes and direct body layouts | Body position in the committed optimized layout | Compare coordinates or locate a body. A coordinate alone cannot establish its mass or event rate. |
| Compiled scatter snapshots | A sealed viewport with the capabilities recorded in its artifact | Read a table or answer questions without loading WASM. Spatial navigation requires the corresponding snapshot option. |

`mountChord` exposes that network reading on the mounted handle. `ab` carries 2 from A to B and `ba` carries 3 from B to A. The drawing collects those transfers as one ribbon. `relations("A")` still lists both source IDs, directions and values. An unknown ID returns status `not-found` and an empty list. Pushing another transfer advances `sourceRevision`; `semanticScene()` reports the same revision. Build chart-feeds from the v4 checkout with `npm --prefix packages/layout-feed run build` in `experiments/semiotic-4`. The downloadable preview tarball at `8cb6f1b` does not include chart-feeds.

```js
import { mountChord } from "@semiotic-experiment/chart-feeds"

const chord = await mountChord(element, {
  nodes: [{ id: "A", label: "A" }, { id: "B", label: "B" }],
  edges: [
    { id: "ab", source: "A", target: "B", value: 2 },
    { id: "ba", source: "B", target: "A", value: 3 }
  ]
})
const touching = chord.relations("A")
```

For a headless count owner, call `observationPage(offset, limit)` to inspect actual interval bounds or categories, group values and raw observation counts. It reports `geometry: "unavailable"`. Mount the histogram or heatmap to obtain displayed rectangles and their keyboard neighbors. A headless waterfall has native layout rectangles and supports the usual `semanticScene` and chart questions with a layout basis.

For bin records, inspect `details.bin` to distinguish the number of contributing observations from the displayed count, sum or mean. Each waterfall step can provide `details.change.before` and `after`. A finite step hidden by insufficient space still has a value. Mounted count, waterfall and treemap pages expose `evidence.presentation`. Their geometry describes the committed target, while `presentedRevision` and `paused` describe the state last accepted by the presentation. A mark can still be moving toward its target.

Use `chartCapabilities()` to discover each registered chart's unit, questions and source-transfer support. Pass `{ includeFrames: true }` to include GeoFrame, custom geography and the five [record views](record-views.md). Use `frameCapabilities()` for reader tasks such as tracing links or inspecting containment. `describeFrameReadings(report)` returns the layer IDs that individually witness every required fact. Authored declarations retain the `declared` origin. Two unrelated layers containing one fact each cannot establish a flow. [Semantic scenes](semantic-scene.md) · [Frame membership](semantic-frames.md)

### Following a moving bin

Use a row's opaque `id` to ask about the same interval after a push. The headless observation page and mounted chart agree when given the same grid, aggregation and data history. A moving grid now identifies a bin by its interval on each axis and its group, including the exact endpoint convention. Earlier experiment builds returned slot IDs on headless moving grids. Read fresh IDs when upgrading. Fixed grids keep their existing IDs. Use `dimensions[i].index` for a slot within the current revision.

For example, select the interval containing 1 on a histogram with three unit bins. Its column changes after a push. A lookup still finds both observations in `[1, 2)`.

```js
import { mountHistogram } from "@semiotic-experiment/chart-feeds"
import { annotateChartAnswer } from "@semiotic-experiment/communication"
import { readingAnnotations } from "@semiotic-experiment/static-host/reading-annotations"

const chart = await mountHistogram(element, {
  x: { step: 1, bins: 3 }, capacity: 5, data: [{ x: 0 }, { x: 1 }, { x: 2 }]
}, { annotations: await readingAnnotations() })
const { id } = chart.semanticScene().table.rows[1]
chart.select(id)
chart.push([{ x: 3 }, { x: 1 }])
const { answer, applied } = await annotateChartAnswer(chart, {
  sourceId: "queue", question: { kind: "lookup", id }
})
console.log(answer.text, answer.evidence.observations, applied)
```

The result reports five retained observations, four counted and one omitted. A lookup reports the contributor count alongside a sum or mean. Only a mounted bin with positive area provides a callout anchor. If a pause holds an earlier drawing, the text can report a newer commit. Check `answer.source.revision` against `answer.evidence.presentation.presentedRevision`. The layer refuses the newer callout until resume. Ask again to place it. An accepted empty push advances the count owner's revision and clears the previous callout. A rejected batch preserves both.

## Ask about a value inside a layout

A layout can use metres, counts or other source measures to place an item. For that question, discover the measures exposed by the selected owner. Each descriptor and its column labels identify the scope, origin and measured quantity. Interpret units from the source when the recipe supplies them. In a treemap, ranking only leaves avoids comparing a parent's combined total with its own children.

```js
const available = treemap.readingCapabilities()
if (available.measures.some(m => m.id === "leaf-value")) {
  const leaves = treemap.measure("leaf-value")
  const largest = await observeChartAnswer(leaves, {
    sourceId: "collection-leaves",
    question: { kind: "extreme", operation: "max", column: 1 }
  })
  console.log(largest.text, largest.citations)
}
const family = treemap.containment("collection")
console.log(family.parent, family.children)
```

A measure reading uses a `projection` basis. Its values come from the reported network or physics projection and its geometry locates the item in the layout. Hierarchies offer separate leaf and subtree values. Flow layouts can offer incoming and outgoing amounts. A Galton recipe can expose the projected observation’s value and its zero-based bin, and an event-drop recipe can expose time and window. Read the descriptor at runtime. A custom body layout with only positions has no inferred domain measure. Edge incidence and parent/child containment are separate questions.

For Process Sankey, layout readings and both flow measures share a location on the largest stock span by area. A station with only immediate handoffs uses its first handoff. Idle stations have no mark to anchor a callout.

## Put an answer back on the chart

```js
const turn = createChartConversation(chart, "warehouse-orders", { capacity: 8 })
const first = await turn.ask({ kind: "lookup", id: "Noon" })
await chart.push({ id: "Closing", x: 17, y: 19 })
const update = await turn.refresh(first.id)
const highlighted = await annotateChartAnswer(chart, {
  sourceId: "warehouse-orders",
  expectedRevision: update.answer.source.revision,
  question: { kind: "extreme", column: 1, operation: "max" }
})
turn.dispose()
```

`refresh` re-evaluates the same question and reports whether the answer changed, stayed the same, became unavailable or was retracted after eviction. Applications choose when to refresh. The example's “Inspect” buttons move keyboard focus to the cited source marks and expose their ordinary tooltip. A co-design study of conversational tactile interfaces describes how readers select a point, ask a question and return to that point to verify the answer. We applied that pattern here to keyboard and visual inspection. The same typed ID can also identify a target in another application's spoken or tactile view. [Conversational Tactile Data Interfaces, IEEE VIS 2026](https://arxiv.org/abs/2607.14588)

History is bounded and a slower refresh cannot overwrite a newer one. `annotateChartAnswer` requires an owner with answer-annotation support. It draws callouts only for an answer whose status is `answered`, and leaves the chart's current callouts alone otherwise. It hands the owner the answer's generation with its revision, so a callout computed before a whole-source replacement is refused even where the new source reaches the same revision number. An extreme that several rows tie for states the exact count, cites the first eight in table order and says so. When the question asks about the laid-out or stated rows and some numeric rows were left unplotted, the answer names the rows it compared. `verifyChartAnswer` takes one page or every page the answer read. A mounted static line or bar can apply generated callouts against the matching revision. For SVG or Canvas scatter, including the worker host, supply the optional annotation provider using `annotations: await scatterAnnotations([])` from the static host. Every mount in `@semiotic-experiment/chart-feeds` takes its provider the same way, as `annotations: await readingAnnotations()` from `@semiotic-experiment/static-host/reading-annotations`. Without a provider, a chart can still answer and reports `applied: false`. An accepted source update clears them. Authored notes follow the chart's ordinary annotation lifecycle. Inspect `applied` and the returned annotations. A reading with no plotted mark has no mark to annotate. Separate answer-chart rendering works even when an owner has no annotation layer.

Call `await chart.annotationScene()` on a mounted chart to read what the overlay actually placed. The result distinguishes available and empty from an unavailable provider. Inspect each annotation's accessible text, authored or answer origin, anchor and placement, alongside the source and presented revisions. This lets a reader find the author's note as well as a generated answer. A subject drawn without a label has its own placement state.

Third-party findings use `bindExternalFinding(page, sourceId, finding)`. Supply the provider, message, expected source ID and revision, typed row ID and two quoted cells. The result can attach a checked citation to the provider's statement. A successful match verifies the cells it quotes. The provider remains responsible for claims such as a sensor calibration fault or a failed quality rule. Applications control who may supply findings and how many are displayed. This distinction follows the provenance model's separation of an artifact, its derivation and its attributed agent. [W3C PROV-DM](https://www.w3.org/TR/prov-dm/)

## Choose and exchange a representation

```js
import { suggestChartViews, translateChart } from "@semiotic-experiment/communication"

const { suggestions } = suggestChartViews({
  intent: "compare-categories", audience: "visual", plot: { width: 480, height: 200 },
  fields: { id: "shift", category: "shift", value: "orders" },
  rows: [{ shift: "Opening", orders: 12 }, { shift: "Closing", orders: 19 }]
})
const bar = suggestions.find(view => view.component === "BarChart")
if (bar) {
  const exchange = translateChart({
    from: "semiotic-static", to: "vega-lite", input: bar.request, allowLoss: true
  })
  if (exchange.status !== "refused") displayTransfer(exchange.artifact, exchange.lossReport)
}
```

For two measurements, choose `correlation` to compare pairs or `change-detection` to follow a sequence. Both requests go directly to browser mounts. The developer MCP server can also bind these fields through `nativeIntent` and translate the selection to the matching native command.

```js
import { mountConnectedScatterplot } from "@semiotic-experiment/static-host"
import { suggestChartViews } from "@semiotic-experiment/communication"

const result = suggestChartViews({
  intent: "change-detection",
  fields: { id: "id", x: "load", y: "delay", order: "minute" },
  rows: [
    { id: "A", minute: 10, load: 6, delay: 2 },
    { id: "B", minute: 20, load: 9, delay: 7 },
    { id: "C", minute: 30, load: 4, delay: 4 }
  ]
})
const first = result.suggestions[0]
if (first?.component === "ConnectedScatterplot") {
  const chart = mountConnectedScatterplot(element, first.request)
  await chart.ready
}
```

The drop from nine to four is part of the journey. The path keeps input order. It requires a distinct, strictly increasing numeric order column. Missing coordinates, a repeated step or a reversal in that order leave the reader with the exact table and a diagnostic. For `correlation`, bind just the two numeric fields and an optional ID, then pass the `Scatterplot` request to `mountScatterplot`. A constant axis cannot show correlation.

For ordered pairs, `result.reversal` gives the final two IDs as supplied and the final two if the path ran backwards. Here those steps are B to C and B to A. Reversing the path preserves the undirected drawing, so both the browser and native requests ask for one white arrow. If a previous segment covers every usable position, MCP keeps the endpoint IDs in the choice and explains why the cue was withheld. A correlation request only needs the dots. For a direct mount, [orderField](chart-updates.md) can sort a batch. The suggester still requires evidence of strict order before proposing a path.

Both paired suggestions put the table first for screen readers and agents or when a plot dimension is below two CSS pixels. Four ordinary chart suggestions also test the proposed encoding at the requested plot size.

| Encoding | When exact values come first |
| --- | --- |
| Line, scatterplot or connected scatterplot | Two default dots have centers less than six CSS pixels apart. |
| Connected scatterplot | The latest step is shorter than 24 CSS pixels, leaving insufficient room between default dots for an arrow, or its stroke is thinner than 2 pixels. |
| Bars | Two unequal values end less than a CSS pixel apart on the zero-based scale. Exact ties pass this comparison. |

A failed pair leaves the chart available second. Read `diagnostics[].witness` for both IDs, measured separation and minimum. These estimates assume the full nominal plot and default marks. Check the [actual reading positions](temporal-stability.md) and placed annotations after mounting. Passing this screen cannot guarantee legibility. The two paired tasks sit outside the three-task progressive decision model.

`displayTransfer` is application code. When you need exact recovery of an admitted line or bar request, use `semiotic-json`. The Vega-Lite profile admits one inline quantitative line or vertical categorical bar series. Transferring between renderers requires explicit acceptance of the reported differences. Remote URLs, executable callbacks, unsupported transforms and layers are outside this grammar. Every result names the adapter and source and destination formats. A refused transfer includes diagnostics and produces no artifact. Stable IDs, missing measurements, signed bars and authored line order matter when a downstream reader returns to the source. [Vega-Lite](https://idl.cs.washington.edu/papers/vega-lite/)

Use `chartFromArrow(table, {chart, fields, plot})` when the caller has already decoded an Arrow table. The adapter reads the bound vectors and materializes native rows. It retains null measurements and rejects numeric conversions that would silently lose integer precision. Decoding Arrow IPC and selecting columns from a remote dataset belong to the data provider. [Arrow columnar format](https://arrow.apache.org/docs/format/Columnar.html)

Suggestions take an explicit intent and field bindings. They can return an exact table, a line for a trend, a bar for distinct categories, a scatterplot for correlation, a connected scatterplot for an ordered path, a waterfall for signed steps, interval or categorical counts, or a structural view selected from parent or flow records. Each view includes reasons and caveats. A dense series can put the table first. Consumers choose a visual, screen-reader or agent ordering explicitly. They can expose both views and let a reader switch. These choices draw on task-based design, research distinguishing perceptual observations from interpretations, and work with blind readers on navigation and customizable descriptions. The ordering is a product choice. Individual readers can have different preferences. [Brehmer and Munzner](https://www.cs.ubc.ca/labs/imager/tr/2013/MultiLevelTaskTypology/) · [Lundgard and Satyanarayan](https://vis.csail.mit.edu/pubs/vis-text-model/) · [Structured navigation for screen readers](https://vis.csail.mit.edu/pubs/rich-screen-reader-vis-experiences/) · [Customization is Key](https://vis.csail.mit.edu/pubs/customization/)

### Follow a branch or a returning flow

Use `hierarchy` to show where an item belongs. Use `part-to-whole` to compare how much of a total the leaves account for. Both use stable text IDs and a parent column with one null root. A tree can omit the weight binding. A treemap needs a positive integer weight on every leaf. Bind null on branches so the solver can compute each subtotal once.

```js
const budget = {
  fields: { id: "service", parent: "division", value: "spend" },
  rows: [
    { service: "City", division: null, spend: null },
    { service: "Library", division: "City", spend: 7 },
    { service: "Parks", division: "City", spend: 3 }
  ]
}
const tree = suggestChartViews({ intent: "hierarchy", ...budget })
const areas = suggestChartViews({ intent: "part-to-whole", ...budget })
```

A different problem arises when something can return to where it started. For `flow`, bind directed transfers. Add a single return trip and the first suggestion changes.

```js
const fields = { id: "trip", source: "from", target: "to", value: "units" }
const rows = [
  { trip: "out", from: "Depot", to: "Shop", units: 12 },
  { trip: "sale", from: "Shop", to: "Homes", units: 9 }
]
const outward = suggestChartViews({ intent: "flow", fields, rows })
const returned = suggestChartViews({ intent: "flow", fields, rows: [
  ...rows, { trip: "back", from: "Shop", to: "Depot", units: 3 }
] })
```

The first network admits a forward ordering, so the suggestion is a Sankey. The return trip creates a cycle, so the suggestion becomes a chord diagram. A single pass through the nodes and edges checks whether a forward ordering exists before spending time on layout. This test establishes feasibility. Readability still depends on the delivered size, crossings and the reader's familiarity with the view.

Use the first suggestion's `request` with `mountTree`, `mountTreemap`, `mountSankey` or `mountChord`. The same options work as `nativeIntent` with MCP's `component: "auto"`. Check for a table first. A missing parent, ambiguous root, hierarchy cycle, invalid weight or insufficient pixel budget can leave the exact table first. Structural weights range from 1 to 1,000,000. Invalid field bindings can return diagnostics without a suggestion.

In a semantic row, `details.relationships` carries the path of ancestor IDs and immediate children or the incident link records. A lookup copies these into the citation. Two identically named leaves remain distinct. A changed parent or endpoint invalidates the old answer even when the label, position and numeric value still match.

### Progressive suggestions

When the primary task is still open, replace the single `intent` with a `decision`. The answer contains renderable requests and the worst score gap for each. Ask a clarifying question only when it helps the reader.

```js
const input = {
  rows: [
    { id: "A", day: 1, sales: 10 },
    { id: "B", day: 2, sales: 14 },
    { id: "C", day: 3, sales: 11 },
    { id: "D", day: 4, sales: 18 }
  ],
  fields: { id: "id", x: "day", y: "sales", category: "id", value: "sales" },
  decision: { questions: 2 }
}
const first = suggestChartViews(input)
const question = first.decision?.nextQuestion
if (question) {
  // If the reader says yes to the group in question.yes, narrow the list.
  const next = suggestChartViews({
    ...input, decision: { possibleTasks: question.yes, questions: question.remainingQuestions }
  })
}
```

The progressive decision rubric covers `trend` for x and y, `compare-categories` for category and value, and `lookup` for any bound values. Omitting `possibleTasks` includes all tasks supported by the bindings. Each task awards its existing preferred view the full task value and the other views zero. Lookup and category comparison are worth 500 units. A single line trend is worth 400 with at least four distinct drawn x values and 300 otherwise. The ordinary table fallback applies for dense displays, invalid geometry, agent and screen-reader reception. This small rubric and the native 48-chart rubric can produce different recommendations.

To require the original records, include `decision.continuity = { pin, source: { scope, generation, sourceRevision } }`. Supply a stable string ID binding. A reused array position cannot identify an observation across revisions. The table must retain every pinned ID. A line or bar request that drops a pinned observation is excluded, including a zero-height bar. This check uses projected request rows. Use [native contributor evidence](intent.md#follow-the-evidence) to compare actual mounted scenes or groups with overlapping members.

The [question budget guarantee](intent.md#what-is-optimal) applies to either rubric. The portable API enumerates all menus of up to three ready views. The CLI's `suggest` command accepts the same request.

### Native chart selection

Use the recommender to rank the wider chart vocabulary. The caller declares the shape of its data and an intent: analytical tasks, an order of reader priorities and an audience. The answer lists the charts that can draw the data with a score in three parts and the reasons in words, the charts that cannot with why, and stretch picks as a separate list. It returns chart IDs, and `suggestChartViews` remains the call that returns a ready request. On the 28 Semiotic 3 expert-pick fixtures, the expert's chart is among the recommender's top three for 27. [Reader intent and chart recommendation](intent.md#recommending-a-chart)

## Command line and MCP

The installed package exposes `semiotic4-communicate capabilities`. The output lists the intent vocabulary under `intent`: tasks with their acts and readings, the `separation` condition, and the accepted strengths, sources, stakes and modalities. Its `answer`, `change`, `suggest`, `recommend`, `convert`, `frames` and `finding` subcommands accept JSON on stdin. `recommend` passes its request unchanged to the `semiotic4-intent` executable named by an absolute `SEMIOTIC_INTENT_BINARY` path and returns that program's answer or refusal. For `answer`, pass `{scene, request}` or `{nativeSource, request}`. The latter uses the absolute `SEMIOTIC_NETWORK_BINARY` path for network kinds, `SEMIOTIC_SCATTER_BINARY` for scatter commands and `SEMIOTIC_STATIC_BINARY` for the other native charts. It pages the same captured request. Install the native command for the machine running it.

On a current v4 developer MCP server, call `renderChart` with one of the [native chart sources](native-delivery.md) or use `component: "auto"` with `{intent, fields, rows, plot?, audience?}` as `nativeIntent`. Inspect `structuredContent.choice` for the recommendation. A table fallback preserves the bound values. For charts, add a question as `nativeAnswer: {sourceId, question}`. Choose `nativeView: "source"` to inspect the original picture or `"answer-chart"` to render the derived quantitative chart. Read `structuredContent.chartAnswer` for the cited source. The returned SVG and its semantic scene describe the view actually returned. A question without a quantitative view can return text and structured status. MCP evaluates the semantic page included in the bounded native render. A late or global query can return `incomplete` there. Use the paged owner or local CLI when that answer requires additional observations.

## Which v3 ideas made the cut

| V3 area | What to use in v4 |
| --- | --- |
| Observation hooks, interrogation, agent-reader grounding | A semantic page, typed request, source-scoped answer, explicit omissions and citations. Any host can read them. |
| Capability matrix, authoring, variant discovery, audience profiles, scale-aware suggestions | Discover chart owners and witnessed frame readings. Request compatible views using intent, field roles, available width and the reader's chosen ordering. |
| Conference demo, conversation arc, temporal lifecycle | The shift example and bounded conversation API exercise actual evidence, a new commit and a revised answer. The conference application remains a v3 example. |
| Serialization, portability spec, Vega-Lite and Arrow | Use exact native source serialization, an explicitly lossy chart grammar crossing, or a decoded column projection. These operations have distinct contracts. |
| Data Pitfalls, Data-Truth Bridge and generative-UI trust | Preserve an external assessment and its provider. Verify the cited cells and admit only supported requests for rendering. The v3 provider plugins and UI builder retain their v3 interfaces. |
| VACP, HRA/WPP, Observable Plot, Flint Chart, Mermaid and GoFish DisplayList | The named translators, partner pilot and interpreters remain v3 work. A downstream adapter can emit admitted native input, frame facts, or an attributed finding and disclose its own losses. |

## What is proved and what is tested

The Lean policy formalizes when missing coverage, an old source, an unwitnessed ID or a non-numeric operand prevents a supported answer. The lab constructs pairs of complete datasets sharing the observed prefix and total row count but giving different answers. Under these assumptions a partial reader cannot in general decide absence or an unrestricted global maximum. A domain with an independently certified upper bound could admit other strategies. The result concerns the information available to the reader. ChartQAPro's inclusion of unanswerable questions motivates testing abstention alongside correct answers. [Lean proofs and replay](https://github.com/nteract/semiotic-math-lab/tree/255eecce1f130ae930858b0e85aee98f39b7dedd/experiments/semiotic-4/verification/communication) · [Certain answers](https://ijcai.org/proceedings/2015/609) · [ChartQAPro](https://aclanthology.org/2025.findings-acl.978/)

The product executes the emitted policy. Runtime tests cover actual owner data, typed citations, missing values, contradictory revisions, chart rendering, stale annotation cleanup, conversion and packed browser consumption. Independent renderer checks compare the portable profile to Vega-Lite, Vega, Arrow and the native Rust compiler. New charts and frames need a reader contract and real-owner coverage. Visual aesthetics, natural-language interpretation, application accessibility and third-party judgments still require assessment with the target users. [Contributor guide](../internal/ai-development/chart-porting.md)


The fast lane checks the grounding module’s source header and emitted bytes with the SHA-256 hashes in `tooling/grounding-provenance.json`. Its lab commit identifies the emitter and proof. An edit to the policy, its provenance, the answer evaluator or its scene reader also invokes the formal lane. That lane checks out the exact product candidate, regenerates the module from the pinned lab sources, compares the files byte-for-byte, and replays native answers. This communication protocol has independent provenance so it can change without opening a layout benchmark promotion. [Lab emitter and conformance checks](https://github.com/nteract/semiotic-math-lab/tree/255eecce1f130ae930858b0e85aee98f39b7dedd/experiments/semiotic-4/verification/communication)

### Edit a generated chart

Pass the same rows and fields to `suggestChartViews` or to the developer MCP tool as `nativeIntent`. Include a unique text ID for each row. If omitted, generated IDs describe positions in this projection only.

| Intent | Field roles besides id | First visual choice | Reading |
| --- | --- | --- | --- |
| distribution | value | Histogram | Count in an interval of one finite measurement |
| distribution | x, y | Heatmap | Count at an observed pair of text categories |
| change-detection | category, delta | WaterfallChart | Signed step in input order, starting from zero |

Use an explicit request if the bins must stay fixed. Automatic bins depend on the square root of the row count, the plot width and a cap of 40. A missing value, no numeric spread, extreme values without room for aligned bin edges or a grid that cannot fit can return the exact table. A signed step that would disappear below one CSS pixel also puts the table first. The table also comes first for agent and screen-reader audiences. Omitted columns and repeated IDs produce diagnostics. Ask a question only when a chart was chosen.

```js
const result = await client.callTool({
  name: "renderChart",
  arguments: {
    component: "auto",
    nativeIntent: {
      intent: "change-detection", fields: { id: "step", category: "step", delta: "change" },
      rows: [{ step: "Sale", change: 20 }, { step: "Return", change: -6 }]
    },
    nativeAnswer: { sourceId: "orders", question: { kind: "extreme", operation: "max", column: 1 } }
  }
})
```

Inspect `result.structuredContent.chartAnswer` and its citations. Here the maximum change is 20. The second step ends at 14. A bin answer cites the bin. It does not identify a contributing person. Use the original records for record-level questions.

For every chart chosen from rows, `choice.editable.javascript` is a short module using a public browser package. Save the reviewed text as `draw.mjs`, install the imported package from the matching v4 build, and pass `choice.editable.request` as JSON to its default export. The generated code always draws the chosen source, including when a separate answer chart was requested. Keep the module and data separate.

```js
import draw from "./draw.mjs"
const chart = await draw(document.querySelector("main"), request)
const page = await chart.semanticScene()
// On teardown
chart.dispose()
```
