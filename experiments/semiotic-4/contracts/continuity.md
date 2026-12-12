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
// Call stop() before disposing the mounts.
```

Give the status element `role="status"`. Keep keyboard focus under the reader's control. `follow` coalesces synchronous pushes, ignores hover and focus changes and returns an unsubscribe function. A paused view follows the displayed revision. A manual read refuses a disagreement between the committed data and the displayed revision.

## Other frames and readers

For an individual-observation line with the same explicit source IDs, read the existing semantic scene. Supply the relation yourself for a hierarchy, journey or custom layout.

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

On a mounted Sankey, pass `row => tripsByMark.get(row.id)` to `read` with the explicit trip IDs for each node and link. For example, `"node:north"` and `"link:north"` may represent the same set of trips. The [packed example](../scripts/check-continuity.mjs) combines that relation with the histogram to isolate a ticket that neither view can select alone.

The two whole route segments cover three distinct tickets. B appears twice. The mixed handoff adds no new safe highlight. Use `matches` for mark IDs, `shared`, `total` and `whole`. Use `covered`, `blocked`, `missing` and `exact` to ground a spoken summary or an AI answer. `reading.from` and the top-level fields identify the two source revisions. Treat the raw pin and exception lists as data. Share only authorized fields with a model. Counts describe membership even when a chart displays sums or means.

The `motion` recommendation follows the evidence. `follow` identifies one unique equal mark in `single`. `regroup` means whole marks recover the pin with no unique one-to-one target. `explain` means the view needs exceptions. Only the first case licenses a direct move. The application chooses how to animate and can use the same text with reduced motion.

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

## Reverse the question

To find a view that can still show a pinned group, pass the pin and each candidate frame’s `snapshot()` to [progressive recommendation](intent.md#follow-the-evidence). The snapshot contains the membership relation and source stamp. Only export it to a trusted recipient. The native recommender checks whole-mark recovery before ranking the remaining views or choosing its next question. To find a complementary chart, pass the current frame’s snapshot as `decision.continuity.alongside`. This admits a candidate when it contains every pinned record and the two views together can isolate the pin.

## Limits and guarantees

- Histogram and heatmap owners retain IDs only with `idField`. Use nonempty strings or safe integers. Numeric 7 and text "7" differ. Missing IDs, duplicates in a batch and collisions with live IDs reject the update. Never recycle an evicted ID for another record in the same generation. Whole replacement starts a new generation on a mount. Coordinate replacements across views and use a fresh scope for unrelated data.
- `contributorFrame()` exposes retained groups and omitted IDs on demand. `read` checks the displayed revision and skips missing or zero-area geometry. It labels native membership `retained`. A callback or `publish` gives `declared` membership. Supply the complete relation and a generation for custom frames. Labels, row positions and synthetic IDs cannot establish shared identity.
- Use one reader per live target. A successful publication retires that reader's previous frame. A pin survives later publications. Reuse it for every projection. Indexing visits the frame's membership links. After indexing, the Rust query follows only links incident to pinned records and orders touched marks by frame order. `incidences` counts these links. A new revision requires a fresh index.
- The union of all whole marks is the largest set any choice of marks can cover without outsiders. **The minimum number of individual records needed to finish the answer is exactly the number blocked plus the number missing.** This holds for overlapping marks. It measures exceptions, regardless of how many marks are highlighted. A drill-down can only improve or preserve coverage when every old member has a finer mark inside its old group.
- The math lab's Lean model proves those set properties. The lab also checks optimal AND/OR coverage and replays concrete WebAssembly results. [Rust tests](../crates/chart-core/src/interaction.rs) enumerate all 2,401 nonempty pin and three-mark combinations on three identities, including the full closure under union and intersection. [Packed browser checks](../scripts/check-continuity.mjs) exercise the host and the [semantic scene](semantic-scene.md). Correctness of the source IDs, declared membership, visual perception and the entire Rust binary are outside the proof.
