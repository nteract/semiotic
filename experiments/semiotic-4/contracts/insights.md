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
    source: "April ferry arrivals",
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

## What the table can tell us

| Question | Evidence to show | Strength |
| --- | --- | --- |
| `overall` | Success rates after pooling counts by group | Absolute percentage point gap |
| `exceptions` | Total minus success for each group | Absolute difference in counts, capped at 100 |
| `within` | Both group rates in each stratum | Smaller absolute percentage point gap |
| `reversal` | Overall rates, both conditional comparisons and actual shares | Smallest of the three absolute percentage point gaps |

The reversal requires both conditional rankings to strictly oppose the pooled ranking. Exact integer cross products establish direction. Only then does the planner round strengths down to whole units. A sub-point reversal can exist and still score zero. A tie or conflicting conditional rankings remove the reversal from the results. This is a descriptive test of the supplied counts. It makes no inference about sampling error, causal effects or future performance.

Each of `overall-bars`, `exception-bars` and `paired-bars` costs one unit and needs the `bars` skill. `share-stacks` costs one and needs `shares`. Together the overall, paired and share views explain the reversal. Give a group the same name, shape and color throughout. Highlight all views from the same selection. A share uses the group’s own total as its denominator.

A single `mix-lines` view costs two and needs the `mix-lines` skill. If the route rates are A and B, the line’s height at share x is (1 − x)A + xB. Its endpoints reproduce the paired bars. The horizontal position of the observed point reproduces a share, and its height reproduces the overall rate. Reading both lines at a common x answers a hypothetical question under fixed route rates. Give these hypothetical marks a distinct shape and label. Keep the actual points anchored. See [how a mark can change jobs](visual-literacy.md).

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

You supply the detector, evidence keys and the truth of every `shows` declaration in a custom catalog. Give facts from different scopes or transformations distinct names. Only combine panels that can be linked on the same evidence. A map of stations from another year cannot witness this year’s links. The built-in detector covers the two-by-two count profile only.

## Where Lean helps

The companion math lab checks an independent specification of complete, least-effort coverage, the preservation of a feasible plan when skills grow and the exclusion of a costlier plan after a cheaper complete chart becomes readable. For a previously positive score, each saved unit adds exactly ten points at fixed value. Another theorem shows that two strict advantages survive every common mixture with nonnegative whole weights of positive total. This includes rational proportions by clearing denominators.

The replay checks the example’s plans, unavailable questions and scores against that specification. The proofs concern these mathematical rules. The JavaScript implementation, data semantics, visual perception, teaching effectiveness and priorities still need tests and human judgment.
