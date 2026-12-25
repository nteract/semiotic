# Follow a record across five views

The Print and Photo studios share two students in each roster. In the first, those people are Ada and Eli. In the second they are Cy and Eli. Joining the charts on the words “Print + Photo” would carry Cy into a selection that began with Ada. **Pin the people behind the mark.** The selection can split across bars, meet again on one path, or disappear from a view that has no mark for them.

Try the journey question. Then check that you can read the new view on your own. The matrix can now step aside. Require the old pair counts as well and it returns. This is a way to make a lesson removable.

Open **Read as a table** and use Up or Down to move between readings. Home and End move within the current page of up to 100 rows. Enter or Space acts on the same records as the mark. A button with a mixed pressed state and a dashed row outline means that only part of the selection matches. When a record moves, the view computes that match again.

## Use one record owner

```js
import {
  createRecordFrame, mountIntersections, mountWeightedMatrix
} from "@semiotic-experiment/chart-feeds"

const frame = createRecordFrame({
  sets: ["Clay", "Print", "Photo"], capacity: 200,
  data: [
    { id: "Ada", sets: ["Clay", "Print", "Photo"] },
    { id: "Eli", sets: ["Clay", "Print", "Photo"] }
  ]
})
const a = await mountIntersections(left, { frame, title: "Exact groups" })
const b = await mountWeightedMatrix(right, { frame, title: "Students shared" })
a.select(frame.marks("intersections")[0].id)
frame.push({ id: "Ada", sets: ["Clay", "Print"] })
console.log(frame.state().selection.members) // ["Ada", "Eli"]
a.dispose()
b.dispose()
```

Use distinct nonempty text or safe integer IDs. Text and numbers stay distinct. Each push inserts or replaces complete rows. Updates keep their window position. A full window evicts the earliest insertion. Default capacity is 4,096. The batch commits together or fails together. `reset(rows)` begins a new generation and clears the pin. Do that when reusing IDs for different people. A returning ID within a generation denotes the same person.

A view accepts `{ frame }` or its own schema and data. In React, Vue and Angular, keep the frame instance across renders. You can create a fresh request object around that same frame without losing focus. A new frame or a change to another request field such as the title replaces the view. The SVG mounts take an optional title and description, share the keyboard, tooltip, state subscription and semantic table APIs, and draw immediately. Click a mark or press Enter or Space to pin. Arrow keys visit readings, including coincident paths. Every positive mark has an equivalent table button. A mixed mark includes outsiders. A whole mark can still be just part of the pin. Inspect `frame.state().selection` for the original records. These IDs also appear in the table and default tooltip. Use appropriate public identifiers. `showIds: false` omits IDs from the displayed table and default tooltip. Code running on the client can still access the records and join views. Aggregate sensitive data before sending it to a client.

Focus a mark to read it, move with the arrow keys and press Enter to select it. The keyboard reading stays beside the focused mark when the plot changes size or scrolls that mark into view. Escape dismisses it. Resizing a chart leaves a dismissed reading closed.

## Render the same groups without a browser

Pass the schema and `data` directly with `version: 1` and one of `intersections`, `parallel-coordinates`, `trajectories`, `weighted-matrix` or `weighted-network` as `chart`. Omit the live frame handle and `plot`. The native SVG uses the browser view’s intrinsic dimensions and the same `theme` and `styleRules`. A bounded `capacity` retains the newest records after validation. The table reports one row per group, even when two cells show the same pair. [Try a styled matrix and network](native-delivery.md#carry-a-style-into-a-snapshot).

## Style a group and attach an answer

The five views share themes, style rules, intent receipts and answer callouts with the other chart feeds. Style an aggregate by its `id`, `index`, `category` (its reading label) or `value` (count or weight). Use fill for bars and cells, stroke for paths and links, and opacity for either. The selected group and the reader’s system colors take precedence.

```js
import { readingAnnotations } from "@semiotic-experiment/static-host/reading-annotations"

const view = await mountIntersections(element, {
  frame,
  theme: "semiotic-dark",
  styleRules: [{ when: { field: "value", gt: 1 }, style: { fill: "#d49b57" } }],
  intent: { priorities: ["groups"] }
}, { annotations: await readingAnnotations() })

const page = view.semanticScene()
const row = page.table.rows.find(row => row.cells[1] > 1)
if (row) {
  await view.setAnswerAnnotations([
    { type: "callout", pointId: row.id, label: row.cells.join(" · ") }
  ], page.sourceRevision)
}
```

Inspect `view.intent` for the fixed choices the view reports. Call `view.update({ theme, styleRules })` to change the look without replacing the record frame. The callout scrolls and scales with the SVG. A committed data change clears it and the chart refuses answers to an older revision. Use [layout checkpoints](temporal-stability.md) to measure changes in group positions.

For exact coverage, pass each handle to [the continuity reader](continuity.md). The retained `contributorFrame()` joins each drawn mark to its members at the same revision. The scatterplot matrix supplies that join too, with one mark for each row in each plot. Use the same namespace and generation for views of one source. Keep a pin before reading the next view. The Rust query distinguishes absent records, covered records and those only inside mixed marks. A record can have multiple marks, so adding up highlights overcounts people.

## Intersections

`mountIntersections` and `IntersectionChart` group by the entire set signature. Declare up to twelve distinct set names in `sets`. Each row names its memberships once. A row with an empty list belongs to the all-hollow group. One row contributes one count. An inclusive pair count adds every group containing both sets when weights are one.

## Parallel coordinates

`mountParallelCoordinates` and `ParallelCoordinates` use two to twelve ordered `dimensions` such as `[{ name: "Hours", domain: [0, 10] }, { name: "Pieces", domain: [0, 25] }]`. A row supplies `values: [3, 7]`. Each axis keeps its domain. Measurements outside the domain, nonfinite values and missing axes fail the batch. A segment connects two properties of one record. Compare values within an axis. `axes: { y: { brush: true } }` in the request gives every measure a [brush](interaction.md#brushing-a-chart) of its own, reported in `state().brushed` under the measure's name. Each measure has its own units, so a first span is set with `view.brush({ Hours: [2, 6] })` and not in the request. `axes: { x: { brush: true } }` on `mountIntersections` brushes its counts. A record view draws its axes from its records and refuses any other axis member.

## Trajectories

`mountTrajectories` and `TrajectoryChart` take two to twelve ordered `stages`, each with a name and up to 32 distinct `categories`. Supply one category per stage in `path`. Matching full paths share one mark and retain every ID. Pairwise transitions alone can hide which person finished a trip. Both line views group exact duplicates. Lines can still cross or coincide along a segment. Use the table for exact counts and IDs.

## Weighted matrix

`mountWeightedMatrix` and `WeightedMatrix` count each unordered pair once per record. An optional positive safe integer `weight` replaces one with that amount. Total weight must be safe. Mirrored cells share one reading. The diagonal is unused. Zeros are background. A membership in three studios contributes to three pairs. The sum of these cells is generally a poor estimate of attendance.

## Weighted network

`mountWeightedNetwork` and `WeightedNetwork` draw the same pairs as undirected links. Set order fixes positions around a circle, including isolated studios. Thickness encodes weight relative to the strongest link in this revision. There is no direction, transfer or conservation claim. Both relational views need at least two sets. Their `semanticFrames()` reports declare linked items and magnitude. Flow requires additional evidence. Use the numeric table to compare across revisions.

## What can a pair summary prove?

Call the pair weights a, b and c and the total weight N, including people in none of the three. A triple of weight t uses t units of each pair. After subtracting t from all three, the remaining pair-only groups and the triple need a + b + c − 2t units in total. They must fit inside N. Thus

```text
max(0, ceil((a + b + c − N) / 2)) ≤ t ≤ min(a, b, c)
```

Every integer in the interval works. Put the remaining weight outside the three sets. With eight students and pairs 4, 3, 2, only 1 and 2 work. `tripleWeightRange(8, 4, 3, 2)` returns `{ low: 1, high: 2 }`. It rejects impossible inputs and computes the sum in exact integers. If the endpoints agree, the pair summary already settles this question. Known single-set totals, indivisible records of known weight and linked IDs can further restrict the possibilities.

The companion math lab checks this equivalence in Lean as `Metaphors.tripleWeight`. The implementation is separately tested by enumeration. The proof covers integer mass under these assumptions. It does not certify the renderer or a person's interpretation.

## Recommend a move

```js
import { suggestChartViews } from "@semiotic-experiment/communication/interop"

const plan = suggestChartViews({ metaphor: {
  signals: { size: [8, 8, 9], pair: [2, 2, 3], all: [2, 1, 1] },
  source: ["size", "pair"],
  questions: [{ id: "size", weight: 0 }, { id: "all", required: true, weight: 6 }],
  candidates: [{
    id: "intersections", signals: ["size", "all"], requires: ["dots"],
    cost: 1, pairCost: 2, lesson: { anchor: "size", teaches: ["dots"] }
  }],
  literacy: [], budget: 3
} })
console.log(plan.suggestions[0].mode) // "pair"
```

Use one exact observation per possible table for each signal. List only signals actually accessible in the intended modality. The [metaphor comparison](chart-metaphors.md) checks every supplied case. The studio study takes all 256 subsets of eight distinct membership patterns plus the two illustrated rosters, each under four measurement and journey variants. It compares summaries before opening the IDs. The roster size appears with every view. The example assumes unit weights. These 1,032 cases include repetitions and cannot stand in for all possible tables.

Each candidate competes alone and, if `pairCost` is supplied, alongside the source. Staying costs zero. A required question blocks every option unable to answer it, even at priority zero. A missing skill blocks a move unless the paired lesson explicitly teaches it using a shared, varying question as an anchor. The author supplies the lesson and the reader reports familiarity. The library never promotes literacy from a click. Use `rejected` for missing skills, over-budget flags and blocked questions. Inspect `assessment.answers` for witness pairs and `solo` for what dropping the first panel would lose.

For each admissible option, add the priority gained, subtract the priority lost, add the change in direct-reading bonuses, then subtract effort. `directWeight` is optional. It rewards an explicitly exposed answer even when another chart supports calculating it. Compute recoverability again on the combined observations so joint answers count once. Priorities, bonuses, costs and budget use integers from 0 to 10,000. The default budget is 10,000. Highest score wins, with lower cost and then input order resolving ties. Staying goes first. If nothing qualifies, the suggestions list is empty.

For two admissible versions of a move, the most extra effort worth spending to keep the source is the sum of lost priorities, joint priorities and lost direct bonuses. The lab checks this break-even rule as `Metaphors.keepSource`. The optimum is conditional on the offered menu, cases and declared preferences. The weights in this example are teaching choices. Measure transfer to unfamiliar data before treating them as evidence about readers.
