# Recommending an insight for a reader

A finding can hold steady while its value rises and falls. A buyer first wants the overall on-time record. When both bidders claim to lead, the buyer wants to understand the disagreement. After learning how route mix affects the result, the buyer may care more about awarding individual routes.

Separate three questions in an application.

1. **What holds in this table?** Record the transformation, the evidence and the size of the contrast.
2. **What can this reader use now?** Supply a history of priorities, understood chart conventions, remembered findings and available effort. The clock advances with the reader.
3. **Which views carry all the evidence?** Compare individual charts with linked arrangements. Offer an unfamiliar chart as a lesson whenever it can answer more within the reader's effort, or answer the same question more economically.

## How little can we show and still be right?

Imagine that a rider asks whether an express runs from the first stop to the last. A grid says where you can get, including with transfers. A total says how many direct links exist. The rider needs a fact that neither view always gives alone.

With three stops in order, there are eight possible timetables. A journey between neighbors must be direct. Count the connected neighbors on the grid and subtract that number from the total. The remainder tells you whether the express runs.

With four stops, a link left over might skip just one stop. For instance, compare these networks.

| Timetable | Direct links | Links skipping one stop | A to D direct? |
| --- | --- | --- | --- |
| Morning | AB, AC, BC, BD | 2 | No |
| Evening | AB, AD, BC, BD | 1 | Yes |

They have identical reachability and identical totals. This is a concrete reason to decline an answer. It also suggests a repair. Subtract the links skipping one stop as well. In the [four-stop model](../examples/express-routes.mjs), only the express can remain. Across all 64 timetables, **just 10 need that extra count** when the grid and total stay visible. A reader who can follow the links can get the answer from a single route diagram.

The maps group the ten ambiguous timetables into four sets. Each set has identical readings on the departures board. Gold marks the links that change within the set. Point to a route or focus it to follow it across the maps. The stops stay fixed so the eye can compare services without having to learn a new layout.

This is a property of the stated forward-only network. Return services, parallel links or a fifth stop change the problem. Repeat the search when the assumptions change.

### Ask the recommender

Use the `evidence` form of `suggestChartViews` for a finite set of possibilities. Each array position represents a **whole possible dataset**. Here the three possible direct links are AB, BC and AC. An indicator records whether each one exists.

```js
import { suggestChartViews } from "@semiotic-experiment/communication/interop"

const edges = Array.from({ length: 8 }, (_, i) =>
  [Boolean(i & 1), Boolean(i & 2), Boolean(i & 4)])
const evidence = {
  signals: {
    edges,
    reachable: edges.map(([ab, bc, ac]) => [ab, bc, ac || (ab && bc)]),
    links: edges.map(row => row.filter(Boolean).length),
    express: edges.map(row => row[2])
  },
  views: [
    { id: "Grid", shows: ["reachable"], cost: 1 },
    { id: "Total", shows: ["links"], cost: 1 },
    { id: "Route diagram", shows: ["edges"], cost: 1, skills: ["arcs"] }
  ],
  questions: [{ id: "express", required: true }]
}
const reusable = suggestChartViews({ evidence })
const snapshot = suggestChartViews({ evidence: { ...evidence, caseIndex: 7 } })
const learned = suggestChartViews({ evidence: { ...evidence, skills: ["arcs"] } })
const stable = suggestChartViews({
  evidence: { ...evidence, skills: ["arcs"], caseIndex: 7, preferReusable: true }
})
```

- `reusable.best.views` selects Grid and Total. Its `lesson` identifies the new skill that would let the reader use one diagram.
- `snapshot.best.views` selects Total. Three links fill every possible connection. `best.reuseFailure` supplies two cases where the same reading would give different answers.
- `learned.best.views` selects Route diagram. Skills are explicit inputs. A visit or a click alone gives no evidence of learning.
- `stable.best.views` selects Route diagram over the equally priced Total. Try **Just this one**, **Express only**, and the route diagram skill. Turn on the tie breaker to see which view still works after a change.

Use the same JSON with the communication CLI’s `suggest` command. For the Rust implementation of the ambiguity test, pass the result of `await loadInteraction()` from `@semiotic-experiment/static-host` as the second argument. The portable version also runs without WebAssembly.

### What a recommendation means

1. Give 2–512 aligned cases and 1–12 views with distinct IDs. Each view discloses a nonempty set of signals through `shows`. The union can have up to 12 signal IDs. Observations are booleans, safe integers, short strings or flat tuples of these. The unit is a declared reading. An entire grid can be one reading. Model rounding, occlusion, accessibility, link identity and missing context in what a reader can actually recover.
2. Name 1–12 nonconstant answer columns as questions. Any two cases with different answers must be distinguishable by the chosen readings. Supply a zero-based `caseIndex` to check just the current case against every alternative. Omit it for a design intended to work across the full set.
3. Declare each view’s whole-number cost from 1 to 100, any required skills and the reader’s `skills`. Set a `budget` from 0 to 1200, default 1200. Every required question must be answerable. Maximize the sum of answered question weights, each 1–255 and defaulting to 1. Charge each chosen view once. Break ties by lower cost, fewer views, fewer disclosed signals and finally the smaller subset mask in input order. With `caseIndex` and `preferReusable: true`, the selected plan gets one extra check before settling ties on signal count and input order. Among readable plans with exactly the same answers, cost and number of views, prefer one that answers those questions in every supplied case. If none does, retain the original winner and inspect `best.reuseFailure`. The [edit replay](../scripts/measure-view-updates.mjs) shows where this helps and where more evidence is still needed.
4. `suggestions` lists affordable improvements in descending value. `next` is the first higher-value option beyond budget. It may exchange optional questions. `lesson` describes an affordable plan that needs new skills and keeps every winning answer. It either answers more, or saves effort or panels for the same answers. When several qualify, the one that answers most is offered, with the plan order in step 3 breaking ties. If no answer was available, it is the cheapest plan that makes one possible.
5. `best.minimum` gives one smallest sufficient set of visible signals. Its `essential` list contains the signals shared by **every** sufficient subset. `catalogMinimum` repeats this over the full catalog without cost or skill limits. A short list of readings can still be costly to display.
6. Each entry in `best.necessary` gives a question and two case indices that become indistinguishable if that view is removed. Its `neededIn` lists the in-scope cases that need the view **while all the other selected views remain visible**. Use this to conditionally show one extra annotation. Recompute before hiding another. Two individually safe removals can be unsafe together.
7. `cheaperRejected` counts every cheaper readable arrangement ruled out for the winning answers, including the empty one. An infeasible request returns `best: null` with a budget, skills or indistinguishability reason. The latter two include a conflicting pair. Invalid input returns diagnostics and no suggestions.

The [Lean proof](https://github.com/nteract/semiotic-math-lab/tree/main/experiments/semiotic-4/verification/view-evidence) explains why finding a conflicting pair is decisive. If all visible readings agree, any rule that uses those readings has to give the same answer. Conversely, if every such pair agrees on the answer, a lookup by readings is well defined. This also explains why a snapshot certificate transfers to any other case with exactly the same readings. Proving that each chosen view matters establishes that none can be deleted. Establishing minimum cost also requires checking completely different, cheaper arrangements.

The search records each conflicting pair once at the largest set of signals on which it agrees, then propagates failures to subsets. All arrangements reuse the resulting table of at most 4,096 entries. The mathematical result is conditional on the cases, observations and costs. A sample can miss a counterexample. Neither the proof nor the program measures perception or guarantees that a particular reader understands the result.

### Same test across chart families

The [atlas experiment](../scripts/measure-view-evidence.mjs) removes proposed features and every view that can answer a given question alone. It charges one unit per remaining view. Across ten studies, 6 of 57 questions have no partial views left, 10 can be recovered by pairing partial views, and 41 remain unresolved even with all of them. Examples include a tree with leaf counts from a stacked bar, and a series of signed changes with a latest-value label.

For the 51 questions with partial views, there are 7,063 question–snapshot combinations. In 2,602, the current case has an answer despite the absence of a reusable arrangement. In another 496, fewer views suffice for the snapshot. These counts describe the [atlas’s finite cases](chart-metaphors.md), without weighting by real-world frequency.

## Discover rate reversals in a table

The `insight` form of `suggestChartViews` is opt-in in the experimental communication package. The regular task and [question budget](intent.md) forms keep their existing responses.

```js
import { suggestChartViews } from "@semiotic-experiment/communication/interop"

const rows = [
  { id: "a", line: "Gull", route: "Sea", onTime: 48, trips: 80 },
  { id: "b", line: "Gull", route: "Port", onTime: 19, trips: 20 },
  { id: "c", line: "Tern", route: "Sea", onTime: 20, trips: 40 },
  { id: "d", line: "Tern", route: "Port", onTime: 136, trips: 160 }
]
const visit = {
  weights: { overall: 4, within: 5, reversal: 10 },
  skills: ["bars", "shares"],
  budget: 3
}
const result = suggestChartViews({
  rows,
  fields: { id: "id", group: "line", stratum: "route", success: "onTime", total: "trips" },
  insight: {
    source: "October ferry arrivals",
    visits: [visit, { ...visit, skills: [...visit.skills, "mix-lines"] }]
  }
})
if (result.history) {
  console.log(result.history.map(t => t.best?.plan?.views))
  // [["overall-bars", "paired-bars", "share-stacks"], ["mix-lines"]]
}
```

A **long** table gives the stratum on each row. A **wide** table puts each stratum’s pair of measures in its own columns. For wide records like `{ id: "G1", line: "Gull", seaOn: 48, sea: 80, portOn: 19, port: 20 }`, replace the fields above with this binding.

```js
const fields = {
  id: "id", group: "line",
  strata: [
    { name: "Sea", success: "seaOn", total: "sea" },
    { name: "Port", success: "portOn", total: "port" }
  ]
}
```

Bind two groups and two strata. The adapter sums counts within each cell, then divides. Provide distinct source IDs, string labels and safe whole counts with successes between zero and total. Each cell needs a positive total after grouping. Duplicate IDs, incomplete grids, overflow or invalid settings yield diagnostics and no suggestions. Inputs should represent disjoint counts of the same outcome over comparable opportunities. The software cannot infer that condition.

`groups` holds observed counts, exception totals and cell-level source IDs. Groups and strata sort by label in JavaScript string order. `claims` records the necessary evidence, strength and memory key. `history` returns a ranking and a positive-scoring winner or `null` for each visit. `suggestions` is the last ranking. These are view plans for an author or renderer. Keep the source table, denominators and plain-language answer available. Check the actual rendered space for collisions and imperceptible contrasts before using the plan.

In the ferry example, a stack can itself be a chart. A hull represents one crossing. Reading across a row gives the share of trips on each route. Counting rows gives the relative size of the two fleets’ schedules. Filled and hollow hulls show how many arrived on time or late. They are grouped by outcome without implying departure order. The rate bar and the block of hulls highlight together because their counts come from the same logbook entries.

## What a rate table can tell us

| Question | Evidence to show | Strength |
| --- | --- | --- |
| `overall` | Success rates after pooling counts by group | Absolute percentage point gap |
| `exceptions` | Total minus success for each group | Absolute difference in counts, capped at 100 |
| `within` | Both group rates in each stratum | Smaller absolute percentage point gap |
| `reversal` | Overall rates, both conditional comparisons and actual shares | Smallest of the three absolute percentage point gaps |

The reversal requires both conditional rankings to strictly oppose the pooled ranking. Exact integer cross products establish direction. Only then does the planner round strengths down to whole units. A sub-point reversal can exist and still score zero. A tie or conflicting conditional rankings remove the reversal from the results. This is a descriptive test of the supplied counts. It makes no inference about sampling error, causal effects or future performance.

Each of `overall-bars`, `exception-bars` and `paired-bars` costs one unit and needs the `bars` skill. `share-stacks` costs one and needs `shares`. Together the overall, paired and share views explain the reversal. Give a group the same name, shape and color throughout. Highlight all views from the same selection. A share uses the group’s own total as its denominator.

A single `mix-lines` view costs two and needs the `mix-lines` skill. If the route rates are A and B, the line’s height at share x is (1 − x)A + xB. Its endpoints reproduce the paired bars. The horizontal position of the observed point reproduces a share, and its height reproduces the overall rate. Reading both lines at a common x answers a hypothetical question under fixed route rates. Give these hypothetical marks a distinct shape and label. Keep the actual points anchored. See [how a mark can change jobs](visual-literacy.md).

## Find other patterns

Add a `kind` to the `insight` form to look for something other than a rate reversal. The response has the same `claims`, `history` and `suggestions`.

```js
import { suggestChartViews } from "@semiotic-experiment/communication/interop"

const rows = [20, 21, 20, 22, 41, 40, 42, 41].map((riders, i) => ({ id: "day-" + i, day: i, riders }))
const result = suggestChartViews({
  rows,
  fields: { id: "id", time: "day", value: "riders" },
  insight: {
    kind: "trend",
    source: "April ridership",
    visits: [{ weights: { step: 9, change: 4 }, skills: ["bars", "lines"], budget: 2 }]
  }
})
if (result.history) {
  const best = result.history[0].best
  console.log(best.id, best.plan.views)
  // step ["line"]
  console.log(result.claims.find(claim => claim.id === best.id).facts)
  // { before: { low: 20, high: 22 }, after: { low: 40, high: 42 }, at: 4, gap: 18 }
}
```

Each finding is an exact statement about the rows you supply. The rule in the last column is what keeps a look-alike out.

| `kind` and fields | Finding | Holds when |
| --- | --- | --- |
| `trend`: `time`, `value` | `change` | The last reading differs from the first |
| | `turn` | Readings rise then fall, or fall then rise. The turn lasts for two readings in a row. `size` is how far both sides reach. Take off every move against the turn on the way there and on the way back, and more than half the full range has to remain. One stray reading, a ripple or a zigzag does not count |
| | `step` | At least three readings sit on each side, and the space between the two levels is wider than either level. A steady climb does not count |
| | `spike` | One of at least four readings is farther from every other reading than the others are from each other. `latest: true` warns that it could be the start of a new level |
| | `repeats` | Readings follow a cycle. One part of it is always high and another always low, with a space between them wider than any part varies from cycle to cycle. Every part needs three readings. `drift` is a steady change per cycle, which is allowed for first, so a seasonal pattern on a rising line counts and a steady climb does not |
| `series`: `series`, `time`, `value`, with at least six times that every series has | `trade-places` | Two series change order once and for good, with at least three readings on each side. A momentary crossing does not count |
| | `gap-changes` | The distance from the highest series to the lowest at least doubles or halves, and every distance in the later half is on the same side of all the earlier ones. One wide reading does not count |
| | `against-the-rest` | One of at least three series moves against all the others. Each series has every reading in its later half above, or below, its whole earlier half. A low last reading does not count |
| | `step-together` | Every series has a `step` at the same time, up or down |
| `distribution`: `group`, `value` | `typical` | The highest and lowest group medians differ |
| | `average-misleads` | Two groups rank one way by average and the other way by median |
| | `clusters` | A group splits into two sets of three or more, with a space between them wider than either set. The average can fall where there are no readings |
| `comparison`: `item`, `before`, `after` | `largest` | One item leads now |
| | `overtake` | A different item led before |
| | `growth-misleads` | The largest increase and the fastest increase belong to different items. Not offered when an item grew from zero, which has no percentage |
| | `total-misleads` | The total moved one way and most items moved the other way |
| `hierarchy`: `parent`, `value` | `largest-branch` | One top-level branch leads |
| | `largest-leaf-elsewhere` | The largest leaf is outside the largest branch |
| | `one-leaf-carries` | One of at least three leaves makes up more than half of the largest branch |
| `network`: `source`, `target`, optional `value` | `busiest` | One node has the most volume, counting both directions. A link from a node to itself counts once |
| | `busiest-not-best-connected` | A different node has the most distinct partners. Repeated links add volume, not partners |
| | `only-connector` | Removing one node separates others that were connected. The node that separates the most pairs is reported |
| `map`: `region`, `count`, `base`, optional `area` and `neighbors` | `most`, `highest-rate` | One region leads by count, or by count divided by base |
| | `count-misleads` | Those are different regions |
| | `area-misleads` | More than half of the area is on one side of the overall rate, and more than half of the base is on the other |
| | `one-block` | The widest break in the ranking of rates sets apart at least three regions, no more than half of them, that all connect through shared borders. Scattered regions with the same rates do not count |
| | `unlike-neighbors` | A region between the highest and lowest rates differs from each of at least three neighbors by more than any other two neighbors on the map differ. A patchwork has no such region |
| | `sharpest-border` | One border has the largest difference in rate |
| `relationship`: `x`, `y`, optional `group` | `association` | The two measures have a nonzero linear correlation |
| | `groups-reverse` | Every group has at least three records, and each correlates in the opposite direction to the whole |
| | `one-record-decides` | Removing one record reverses the direction |

The [example tables](../examples/insight-tables.mjs) pair 24 findings with tables that look similar and lack them.

**A shared first place has no leader.** Nothing is reported, so the order of the rows never picks a winner. Three findings are about a difference that holds whichever example shows it: `typical`, `trade-places` and `only-connector`. Where several groups, pairs or nodes show it equally, the first by name is the one reported, in JavaScript string order, whatever order the rows came in. Amounts are compared in decimal as they are written. In binary, 0.1 + 0.2 is greater than 0.3, which would turn a tie into a finding. A table whose amounts need more than 30 digits to line up is refused.

**A missing amount can hide the leader.** Comparisons, hierarchies, networks and maps refuse a row without its amount. Trends, series, distributions and relationships leave out incomplete rows and name them in `omitted`. Their findings describe the readings that are there.

`claims` lists only what holds. Each claim has its `facts`, the source `ids` behind it and a `strength` in whole points from 0 to 100, rounded down. Strength is a share of the full range, the leader or the whole. For a finding that depends on two contrasts, it is the smaller one. Compare strengths within a kind. A 40-point step and a 40-point share are different things. A small base can produce the highest rate in a map, so show `base` with the finding.

These are descriptions. They make no claim about significance, causes or what comes next. A short table can hold a pattern by chance. In 1,500 tables of random readings with six readings each, `spike` held in 13%, `turn` in 7%, `repeats` in 3% and `step` in 1%. With 24 readings, `repeats` held in 0.3% and `turn` in none. Ask for more readings before acting on a pattern in a short table.

**Series are compared at the times they share.** A series that skips a time could have led there, so readings at times that some series lack are listed in `omitted`. Fewer than six shared times is refused with `TOO_FEW_READINGS`, since every series finding compares two stretches of three. Compare up to 12 series in one unit. `gap-changes` measures amounts. Two series that grow by the same percentage also move apart. Use a `trend` request for a finding about one line.

**A cycle needs an even beat.** Times can skip a reading, but at least half of the evenly spaced times need one. Number the months from 1 instead of using their timestamps, because months have different lengths. The shortest cycle that passes is reported, up to 366 steps.

**Say which regions touch.** Give each row a list of the regions it borders, or an empty list for an island.

```js
const rows = [
  { id: "a", region: "Coast", cases: 30, people: 1000, borders: ["Hills"] },
  { id: "b", region: "Hills", cases: 12, people: 1000, borders: ["Coast"] }
]
const fields = { id: "id", region: "region", count: "cases", base: "people", neighbors: "borders" }
```

List each border on both of its regions. A border listed once is refused, because a missing one could split a block or join two. You decide whether a bridge or a shared corner counts. Borders are not worked out from map shapes, since neighboring outlines often fail to line up exactly.

### Draw the views

`views` names a v4 chart for each view, together with the facts it shows. `colorBy` appears when the chart hides its facts unless color separates the groups. Give each parent its own [style rule](theming.md#style-rules) in a treemap. Set `colorBy` on `mountPlot` for grouped points, because its legend names the groups. For several series, pass `series` to `mountLine`. The `gap-line` view is one line of the distance between the highest and lowest series, which your application works out.

A view is listed only for facts it draws. A box plot can span the empty space between two clusters, so it never counts as showing them. A chord diagram's arcs measure what leaves each node, so it is not offered for total volume. The [browser check](../scripts/check-insights.mjs) draws the recommended charts for all 24 examples and reads each finding back from the result. For borders it uses the regions that touch in the drawn map.

## What changes between visits

Each of 1 to 100 visits is a full snapshot, ordered earliest first. `weights` gives each question an integer priority from 0 to 10. Omitted priorities are zero. `skills` names the chart conventions the reader can use. `budget` is a whole number of effort units. A visit by itself grants no skill. Let the reader declare or practice a skill and opt in to using it. A new situation can also take skills or time away.

A reader may report knowing a result. Pass that claim’s `key` in the next visit’s `known` list. A key encodes the chosen source scope, question and relevant grouped counts. Reordering or reshaping equivalent counts preserves it. A changed witness reopens the question. Use a different source for different units, populations or time periods. Keys include data and belong under the same access controls as the table. The package stores no reader profile.

For each question the planner tries every nonempty subset of the catalog. A subset qualifies when it fits the budget, the reader has every required skill and the union of visible facts includes every prerequisite. Repeating a clue never fills a gap. The planner minimizes total effort, then chart count, then catalog subset mask in ascending order. The original catalog order supplies the reading sequence. `bridge` names a better affordable single chart and its missing skills when one exists, even when there is no current plan.

The value is strength times priority. Remembered results keep one quarter of that value, rounded down. Deduct ten points per effort unit and floor at zero. An unavailable plan scores zero. Rank by score, then lower effort, then claim order. The planner recommends one question at a time. It abstains if none earns a positive score.

For Mira, interest in explaining the reversal grows from 4 to 10. Its score rises from 10 to 70. With the same interest and a new skill, the cost drops from 30 to 20 and the score reaches 80. Remembering the answer brings it down to 5. All four scores describe the same counts. The unit conversions, discount and effort charges are explicit design choices for experimentation. Test them with your audience.

## When would learning change the question?

Each suggestion reports `minimumPriority`, the first integer from 0 to 10 at which it wins, keeping other priorities fixed. A null result means it cannot win within that range. The bridge reports the threshold after adding its missing skills. Reprice *all* competing views when evaluating a new skill. A newly readable chart could make another question cheaper too.

In Mira’s second visit, the route comparison scores 40. The reversal costs 30 to explain, so a priority of 7 would tie at 40. The cheaper route comparison wins ties. Mira therefore needs a priority of 8. Reading the one-chart view drops the threshold to 7. At exactly 7 the same question becomes worth answering first because the reader can use another encoding.

To find this boundary, take the strongest rival’s score. Add one if the rival wins a tie. Require at least one point. Add the cost back, multiply by four for a remembered result, divide by the strength and round up. The companion Lean theorem proves both directions of this threshold rule for positive strengths. The runtime also checks for a usable plan, a positive strength and a threshold within the allowed range.

## Extend the catalog

`planInsightViews` accepts your own evidence and view vocabulary. Supply 1 to 12 claims with unique IDs and evidence keys, 1 to 12 views with unique IDs, and the same visit snapshots. Use whole strengths from 0 to 100, per-view costs from 1 to 100 and budgets from 0 to 1200. Invalid custom catalogs throw a profile error. With twelve views there are 4,095 subsets to check.

```js
import { planInsightViews } from "@semiotic-experiment/communication"

const plans = planInsightViews({
  claims: [{ id: "hub", key: "routes/april/hub/v1",
    requires: ["station-volume", "station-links"], strength: 8 }],
  views: [
    { id: "rank", shows: ["station-volume"], skills: ["bars"], cost: 1 },
    { id: "routes", shows: ["station-links"], skills: ["map"], cost: 1 },
    { id: "sized-nodes", shows: ["station-volume", "station-links"], skills: ["network"], cost: 1 }
  ],
  visits: [{ weights: { hub: 7 }, skills: ["bars", "map"], budget: 2 }]
})
```

You supply the detector, evidence keys and the truth of every `shows` declaration in a custom catalog. Give facts from different scopes or transformations distinct names. Only combine panels that can be linked on the same evidence. A map of stations from another year cannot witness this year’s links. The built-in detectors cover the two-by-two count profile and the eight kinds above.

## Keep the useful panels as a visit changes

`rankInsightViews` ranks whole arrangements. Pass the current claims, views and **one** visit, plus the IDs of the panels the reader actually kept. Recompute when the data, intent, available panels or skills change. Keep an ID stable only while its panel means the same thing. Change a claim’s evidence key when its facts change.

```js
import { rankInsightViews } from "@semiotic-experiment/communication"

const result = rankInsightViews({
  claims: [{ id: "hub", key: "april/v2", strength: 8, requires: ["volume", "links"] }],
  views: [
    { id: "rank", cost: 1, skills: ["bars"], shows: ["volume"] },
    { id: "map", cost: 1, skills: ["map"], shows: ["links"] },
    { id: "network", cost: 1, skills: ["nodes"], shows: ["volume", "links"] }
  ],
  visit: { weights: { hub: 7 }, budget: 2, skills: ["bars", "map", "nodes"] },
  previous: ["rank", "map"], required: ["hub"]
})
// result.best.views is ["rank", "map"]. Reducing the budget to one leaves ["network"].
```

The planner tests every subset, including the empty display. It drops arrangements that exceed the effort budget, assume an unavailable skill or omit **any** required claim. No feasible arrangement gives `best: null` and an empty `ranked` list. Without required claims the empty display is available. Previous panels can disappear from the catalog. Nothing updates the accepted selection automatically.

Each missing claim costs its strength times the visit weight, divided by four and rounded down if its evidence key is already known. Each panel added or removed costs `switchCost` (a whole number from 0 through 10,000). Replacing a panel counts twice. Sort by total loss, then missing-answer loss, number of changes, effort, panel count and catalog bit mask. Inspect `supported`, `missing`, `added`, `removed`, `answerLoss`, `switching` and `loss` before accepting a suggestion. With no previous selection, opening each panel counts as an addition.

### How much stability to buy

Run `node scripts/compare-arrangements.mjs` from the experiment directory. This held-out synthetic catalog generator uses 128 sessions of eight visits, with changing evidence, goals, skill, budget and panel availability. Each policy accepts its own last proposal. All see the same inputs. In 95 visits no arrangement covers the required answers. Those visits clear the display, count removals and incur no scored answer loss. The effort comparison breaks equal answer scores by effort and panel count first.

| Policy | Weighted answer loss | Panel changes | Total effort | Visits giving up a better answer score |
| --- | ---: | ---: | ---: | ---: |
| Effort breaks ties | 47,969 | 1,476 | 2,788 | 0 |
| 0, continuity breaks ties | 47,969 | 1,315 | 2,937 | 0 |
| 1 per change | 47,974 | 1,305 | 2,932 | 4 |
| 5 | 48,130 | 1,249 | 2,891 | 40 |
| 10 | 48,724 | 1,166 | 2,787 | 101 |
| 20 | 51,243 | 1,015 | 2,605 | 214 |

The default is zero. Keeping panels on ties saved 161 changes at the cost of 149 effort units with the same answer loss. Every positive price gave up answer quality on some visits. These units measure declared evidence and priorities. They cannot tell us how much a reader values stability. The search optimizes a single visit and makes no guarantee about the best sequence of future choices.

## Where Lean helps

The companion math lab checks an independent specification of complete, least-effort coverage, the preservation of a feasible plan when skills grow and the exclusion of a costlier plan after a cheaper complete chart becomes readable. For a previously positive score, each saved unit adds exactly ten points at fixed value. Another theorem shows that two strict advantages survive every common mixture with nonnegative whole weights of positive total. This includes rational proportions by clearing denominators.

The replay checks the example’s plans, unavailable questions and scores against that specification. The proofs concern these mathematical rules. The JavaScript implementation, data semantics, visual perception, teaching effectiveness and priorities still need tests and human judgment.
