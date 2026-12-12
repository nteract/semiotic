# Recommending an insight for a reader

A finding can hold steady while its value rises and falls. A buyer first wants the overall on-time record. When both bidders claim to lead, the buyer wants to understand the disagreement. After learning how route mix affects the result, the buyer may care more about awarding individual routes.

Separate three questions in an application.

1. **What holds in this table?** Record the transformation, the evidence and the size of the contrast.
2. **What can this reader use now?** Supply a history of priorities, understood chart conventions, remembered findings and available effort. The clock advances with the reader.
3. **Which views carry all the evidence?** Compare individual charts with linked arrangements. Offer an unfamiliar chart as a lesson whenever it can answer the same question more economically.

## Try it with another table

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
