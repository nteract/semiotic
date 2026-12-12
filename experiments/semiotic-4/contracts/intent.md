# Reader intent

When the same table serves different readers over time, [recommend a finding and the views that explain it](insights.md).

A suggestion can also teach an unfamiliar reading. [Review which decision it opens up and how to introduce it](visual-literacy.md).

A chart request can carry an `intent`: what the chart is for, which readings matter most, and who reads it. The Rust engine reads it, chooses values for settings the chart already has, and returns a report of what it chose and what that bought. The same vocabulary ranks charts for a data shape. A request with no `intent` draws exactly as it did before intent existed, and returns no report. [Intent schema](intent.schema.json) · [Vocabulary](intent-vocabulary.json) · [Chart registry](chart-capabilities.json) · [Shared cases](../fixtures/intent-v1.json) · [Engine](../crates/chart-core/src/intent.rs) · [Host types](../packages/host-core/src/intent.ts)

```json
{
  "kind": "force",
  "nodes": [{ "id": "intake", "group": "front" }, { "id": "billing", "group": "back" }],
  "edges": [{ "source": "intake", "target": "billing" }],
  "intent": {
    "purpose": {
      "intents": [{ "id": "flow", "strength": "primary", "source": "author",
                    "rationale": "Show which teams hand work to each other." }],
      "stakes": "operational"
    },
    "priorities": ["groups", "connections"]
  }
}
```

On the force example of the [network author fixtures](../fixtures/network-author/families.json), that intent returns this report beside the drawing. The purpose is echoed in `purpose` and is left out here.

```json
"intent": {
  "version": 1,
  "act": { "value": "tracing", "source": "derived" },
  "aims": [
    { "aim": "groups", "from": "stated", "status": "set",
      "levers": [{ "setting": "goals.keepGroupsTogether", "value": 100 }],
      "measures": [{ "measure": "keepGroupsTogether", "value": 442, "best": 442, "worst": 701 }],
      "outcome": "best" },
    { "aim": "connections", "from": "stated", "status": "set",
      "levers": [{ "setting": "goals.avoidCrossings", "value": 50 },
                 { "setting": "goals.shortenLinks", "value": 33 }],
      "measures": [{ "measure": "avoidCrossings", "value": 1, "best": 0, "worst": 4 },
                   { "measure": "shortenLinks", "value": 3878, "best": 3828, "worst": 3951 }],
      "outcome": "traded" },
    { "aim": "flows", "from": "task", "task": "flow", "status": "absent",
      "reason": "No layer of this chart carries this reading." }
  ]
}
```

The author asked for groups before connections. The engine set three goal weights, drew the layout whose groups are tightest among those it compared, and says that this cost one crossing. It also says that the stated task, flow, is a reading this chart cannot show.

## Two rules

1. **Intent adds no solver.** It chooses values for settings a chart already has, names each one as the request would name it, and reports the measures those settings govern. A setting the request states itself always stands, and the report says so.
2. **Nothing is invented.** A purpose nobody stated is recorded as unknown. A reading the chart has no evidence for is reported as absent, with the reason. An intent that names nothing the chart can trade changes no mark.

## Readings and aims

A chart supports **readings**. A reading is one of the ten frames of the [frame vocabulary](frame-vocabulary.json): `measurements`, `groups`, `sequences`, `connections`, `flows`, `hierarchies`, `places`, `dynamics`, `parts` and `distributions`. Each has a reader's question and the evidence a view needs before it can claim the reading. [Semantic frames](semantic-frames.md) describes how a view's layers supply that evidence.

An **aim** is something a reader must be able to do: one of the ten readings, or `separation`, the condition that each mark can be told apart from its neighbours. `separation` is the only aim that is not a frame. Room between marks is a condition of every reading and is evidence for none.

## The request member

`intent` is an object with three optional members. An unknown member is refused.

| Member | Says |
| --- | --- |
| `purpose` | What the chart is for |
| `priorities` | Which aims matter most, in order |
| `audience` | Who reads the chart and through what channel |

### `purpose`

`purpose` has the shape of the portable purpose contract that Semiotic 3 charts carry, so a purpose written for one is valid for the other.

| Member | Type | Notes |
| --- | --- | --- |
| `intents` | List, required, at most 8 | Analytical tasks. An empty list records that none is known |
| `intents[].id` | String, required | A task ID. Each ID appears once |
| `intents[].strength` | `primary` or `secondary` | `primary` when left out |
| `intents[].source` | `author`, `derived`, `model-proposal` or `import` | Who stated the task. Carried and reported |
| `intents[].rationale` | String | Carried and reported |
| `communicativeAct` | String | Stated as written. Left out, the first recognised task supplies one |
| `decisionContext` | String | Carried and reported |
| `stakes` | `exploratory`, `informational`, `operational` or `high` | Carried and reported |
| `allowedUses`, `prohibitedUses` | Lists of strings, at most 16 each | Carried and reported |

Task IDs are an open vocabulary. An ID the vocabulary does not know is carried, listed under `unrecognised` in the report, and drives nothing. The vocabulary knows fourteen tasks. Each names the communicative act it performs and the readings it leans on, most important first.

| Task | Act | Readings |
| --- | --- | --- |
| `trend` | tracking | sequences, measurements |
| `compare-series` | comparing | groups, sequences, measurements |
| `compare-categories` | comparing | measurements, groups |
| `rank` | ranking | measurements, groups |
| `part-to-whole` | apportioning | parts |
| `distribution` | characterizing | distributions |
| `correlation` | relating | measurements |
| `flow` | tracing | flows, connections |
| `hierarchy` | nesting | hierarchies |
| `geo` | locating | places |
| `outlier-detection` | alerting | distributions, measurements |
| `composition-over-time` | apportioning | parts, sequences |
| `change-detection` | alerting | sequences, measurements |
| `lookup` | presenting | measurements |

### `priorities`

`priorities` is a list of aims, most important first. An entry is an aim ID or `{ "aim": "groups", "rationale": "Readers look for their own team first." }`. Priorities are a closed vocabulary: an aim the engine does not know is refused, and so is an aim listed twice. A misspelt instruction that did nothing would be worse than an error.

The engine works from one ordered list of aims: the stated priorities, then the readings of the stated tasks, primary tasks before secondary ones, each aim at its first place. With no `priorities`, the tasks alone give the order. The report marks each aim `stated` or `task`.

### `audience`

`audience` has the member names of the Semiotic 3 audience profile.

| Member | Type | Notes |
| --- | --- | --- |
| `name` | String | Used in the reasons a recommendation gives |
| `familiarity` | Object of chart to 1–5, at most 64 charts | 1 is unknown to the audience, 5 is read without effort |
| `targets` | Object of chart to `{ direction, weight?, reason? }`, at most 64 charts | `direction` is `increase` or `decrease`. `weight` is 1, 2 or 3 and is 1 when left out |
| `exposureLevel` | 0, 1 or 2 | How much the author will stretch the audience. 2 raises the stretch ceiling |
| `receptionModality` | `visual`, `screen-reader`, `sonified` or `agent` | Carried and reported. It moves no score and no setting in this version |

A chart key is a registry ID such as `sankey` or the name of the Semiotic 3 component such as `SankeyDiagram`, which portable profiles are keyed by. An audience moves recommendations. It changes no chart setting.

### Refusals

A malformed intent refuses the request before any layout is computed. The refusal names the member at fault.

| Code | When |
| --- | --- |
| `invalidField` | A member has the wrong type or a value out of range, or a text holds a control character |
| `missingField` | `purpose.intents`, an intent's `id` or a list entry's `aim` is missing |
| `unknownField` | A member the shape does not have. `intent.audience.modality` is one: the member is `receptionModality` |
| `unknownValue` | A value outside a closed list, such as a `stakes` of `critical` |
| `unknownAim` | A priority that is not one of the eleven aims |
| `duplicateAim`, `duplicateIntent` | An aim or a task ID stated twice |
| `tooMany`, `tooLong` | A list or a text over its limit. [Limits](limits.md#intent) lists each one |

The network engine returns the refusal as its error text, for example `unknownAim at intent.priorities[0]: expected one of measurements, groups, …`. The static chart binary and the live scatterplot session return `error: "invalidIntent"` with `code`, `path` and `detail`. A mounted histogram, heatmap or waterfall rejects with the same three members on a `ThemeError` whose `error` is `invalidIntent`: the mount has one refusal type for a request it cannot read, and it is named for themes. The WebAssembly static host says less. It returns only the word `invalidIntent`.

The schema refuses most malformed intents and the engine refuses all of them. Duplicates, control characters and lengths counted in bytes are the engine's alone. [The shared cases](../fixtures/intent-v1.json) record which refusals the schema makes.

## The report

The output gains an `intent` member when the request had one, and only then. TypeScript hosts read it as `IntentReceipt`.

| Member | Meaning |
| --- | --- |
| `version` | 1 |
| `purpose` | The stated purpose as the engine read it. `{ "intents": [] }` when none was stated |
| `fieldStatus` | `{ "purpose.intents": { "status": "unknown" } }` when no task was stated. The purpose is unknown, and the engine does not guess one |
| `unrecognised` | Stated task IDs the vocabulary does not know |
| `act` | `{ value, source }`. `source` is `stated` or `derived` from the first recognised task |
| `aims` | One entry per aim, in the engine's order |
| `audience` | The stated audience |
| `objective` | On an exact network profile: the total the profile minimised, the bound it proved, and whether they meet |

Each entry of `aims` has the `aim`, where it came `from` (`stated`, or `task` with the task's ID), an optional `rationale`, and a `status`.

| `status` | Meaning |
| --- | --- |
| `set` | Intent chose the value of at least one setting |
| `overridden` | The request set the same setting, and the request's value stands |
| `yielded` | A setting that takes one value serves this aim, and an earlier aim chose it |
| `manual` | A setting serves this aim and intent does not choose it on this chart. The value in force is shown, and the author can set it |
| `fixed` | The chart shows this reading and has no setting that trades it |
| `absent` | The chart has no evidence for this reading. `reason` says why |

`levers` lists each setting under the name a request would use for it: `goals.keepGroupsTogether`, `costs.avoidCrossings`, `priority`, `categoryLayout`. An author who wants to tune by hand can copy the values into the request, and the drawing is the same.

`measures` lists what the settings govern in the chosen drawing. Lower is better for every measure.

| Member | Meaning |
| --- | --- |
| `measure`, `value` | The measure and its value in the drawing that was chosen |
| `best`, `worst` | The lowest and highest values among the drawings the chart compared. Left out when nothing bounds this measure by itself |
| `proved` | `true` when `best` holds for every drawing, not only those compared |

`outcome` is `best` when no measure of the aim could be lower and `traded` otherwise. It is left out when any measure of the aim has no `best`, so a report never claims an outcome it cannot back.

## What each chart does with an intent

| Chart | Reads `intent` | Chooses |
| --- | --- | --- |
| [Network author](network-author.md) profiles that compare a pool of layouts | Yes | Goal weights, when the request has no `goals` |
| Network author exact profiles (a `kind` ending in `-optimal`) | Yes | Nothing. The report shows the prices in force, their measures and the proved bound |
| [Network layout version 1](network-layout.md) | Yes, in the native binary | `priority`, when the request has none |
| Histogram with a category field | Yes | `categoryLayout`, when the request has none |
| Histogram without one, heatmap, waterfall | Yes | Nothing. Each aim is `fixed` or `absent` |
| Stacked area, stacked bar and likert mounts | Yes | `normalize`, when the data sets none and the intent states `parts` |
| The other chart mounts that solve their own geometry, such as bump, pie, bubble and radar | Yes | Nothing. Each aim is `fixed` or `absent` |
| Tree, chord, Sankey, circle pack, orbit and treemap mounts | Yes, through the network engine | What a network profile of that kind chooses. The report is the handle's `intent` and `snapshot().intent` |
| [Line, bar and static scatterplot](static-chart.md) | Yes | Nothing. Each aim is `fixed` or `absent` |
| [Live scatterplot](live-scatter.md) | Yes | Nothing. The report is fixed at the start of the session |
| Supplied network measurements, the physics frame, the snapshot compiler | No | Nothing. These requests are strict and refuse the member as an unknown field |

`fixed` and `absent` come from the same layer evidence as the [frame report](semantic-frames.md). A chart with no category colors has no evidence of groups, and says so. An exact profile has no frame report, so its evidence comes from the request (whether nodes have groups or parents, whether there are links) and the base family's layers.

### Network charts that compare layouts

These charts already rank a pool of layouts under weighted goals. Each goal serves the aims whose marks it moves.

| Goal | Serves |
| --- | --- |
| `avoidCrossings`, `shortenLinks` | The readings this chart's links carry: `connections`, `flows`, `hierarchies` |
| `keepGroupsTogether` | `groups` |
| `leaveRoom` | `separation` |
| `keepOrder` | `sequences` |
| `balanceShapes` | `measurements`, `parts` |

A chart offers only the goals it measures, so the same aim can be `set` on one chart and `fixed` on another: `separation` has a goal on a force layout and none on a matrix.

Intent turns the order of aims into weights with a ladder.

1. Each aim that has a goal on this chart takes the next rung: 100, 50, 25, 12, 6, 3, 1.
2. Goals under one aim keep the proportions of the chart's defaults. The largest takes the rung.
3. A goal that serves two stated aims takes the earlier one.
4. Goals no stated aim serves keep their default proportions one rung below the last stated aim. They never gain on an aim that was stated, and they do not fall to zero: a force layout still leaves room when the author spoke only about groups.

A force layout's defaults are `avoidCrossings` 60, `shortenLinks` 40, `keepGroupsTogether` 25, `leaveRoom` 65 and `keepOrder` 10. Under `["groups", "connections"]` they become 50, 33, 100, 25 and 3. The result is an ordinary `goals` map. It appears in `ranking.weights` and in the report's `levers`.

What the ladder guarantees, and what it does not:

- Sending the reported weights as `goals` gives the same drawing. The ranking is the one the chart always had.
- A `goals` member in the request stands. Every aim it would have set is `overridden`.
- On a chart with two goals, promoting one never worsens its normalised cost.
- On a chart with three or more goals, promoting an aim can worsen its measure, because the rest of the weights move too. The report shows the measure either way.
- The ladder is a weighting, not a strict order. A small gain in the first aim does not outvote a large loss in the second. Ties break in the order the goals are declared.

### Network layout version 1

A version 1 layout searches under one `priority`. With an intent and no `priority`, the first aim that has one chooses it.

| Aim | `priority` | Condition |
| --- | --- | --- |
| `connections`, `flows` | `crossings` | The layout carries the reading |
| `groups` | `groups` | Nodes have groups |
| `separation` | `clearance` | `kind` is `dag`. Other kinds report `fixed` |

A later aim that also has a priority is `yielded`. A `priority` in the request stands, and the aim is `overridden`. When the search is exhaustive, the measure its priority leads with is `proved`. The native command prints the report beside the layout. In Rust, `reported_layout_json` returns both, and `layout_json` honours the intent and returns the layout alone.

### Exact network profiles

An exact profile proves its result for the prices in its request. Prices also decide how the problem splits and how much proof a gap costs, so intent chooses none of them here. The report gives each aim the prices in force as `costs.<price>` levers, their measures, and the status `manual`.

`objective` holds the profile's own `upperBound`, `lowerBound` and `optimal` as `value`, `bound` and `proved`. The proved bound belongs to the priced total, which is the sum of price times measure. It becomes a bound on one measure only when exactly one price is charged, and then that measure carries `best` and `proved`. Profiles without prices (circular, treemap, circle pack, force clearance, orbit) report `fixed` or `absent`. The drawing is the same with and without an intent.

### Histogram, heatmap and waterfall

A histogram with a category field draws its categories stacked or side by side. With an intent and no `categoryLayout`, the first aim that a layout serves chooses it: `parts` gives `stacked` and `groups` gives `grouped`. The other of the two is `yielded`. A `categoryLayout` in the request stands. Without an intent the default is `stacked`, as before.

The mounted view reads the layout from Rust, so pushes, removals and replacements keep the layout the intent chose. The report is on the scene packet and on the handle returned by `mountCountChart` and `mountWaterfall`. It is not part of the reader proof.

### The other chart mounts

Every other mount in `@semiotic-experiment/chart-feeds` reads `intent` on its request and holds the report on its handle's `intent`. The Rust view module that draws the chart's axes and legend answers it from the chart's layer evidence, as a line or bar chart is answered, so each aim is `fixed` or `absent`. A malformed intent rejects the mount with `invalidIntent`.

One setting is chosen. Stacked area, stacked bar and likert draw each row as shares of its whole when `normalize` is set. With an intent that states `parts` and data that sets no `normalize`, the mount sets it and the report says `set`. A `normalize` in the data stands, and the report says `overridden`. Replacing the data keeps the setting the intent chose. [Theme and intent on every mount](chart-furniture.md#theme-and-intent)

## Recommending a chart

The same vocabulary ranks charts. A caller declares the shape of its data and an intent. The engine does not look at rows, guess a purpose or call a model.

```json
{
  "version": 1,
  "data": { "kind": "table", "rows": 48, "x": "time", "distinctX": 12, "measures": 1, "series": 4 },
  "intent": { "purpose": { "intents": [{ "id": "trend", "strength": "primary", "source": "author" }] } }
}
```

| Request member | Meaning |
| --- | --- |
| `version` | 1 |
| `data` | The shape of the data: a `kind` and the facts of that kind |
| `decision` | Optional. Minimize worst-case loss for one uncertain task and plan the next question. |
| `intent` | Optional. The same member a chart request takes |
| `charts` | Optional. Registry IDs to rank among |
| `limit` | Optional. 1 to 16 charts. 5 when left out |

| `data.kind` | Facts |
| --- | --- |
| `table` | `rows`, `x` (`none`, `time`, `ordered` or `unordered`), `distinctX`, `repeatedX`, `measures`, `distinctValues`, `signedChanges`, `categoryFields`, `categories`, `series`, `ohlc`, `stages`, `ratings` |
| `network` | `nodes`, `links`, `timed`, `weighted` |
| `hierarchy` | `nodes` |
| `map` | `regions`, `points`, `routes` |
| `trajectories` | `items` |

A count the caller leaves out is 0, a flag is false and `x` is `none`. So a chart that requires a flag, such as a candlestick's `ohlc`, is refused until the caller declares it. `distinctX` and `distinctValues` have no default. Left out, they are undeclared: a condition on an undeclared fact is false, and a requirement on one is met.

### Choosing before the task is known

A reader may want to follow a trend, compare two quantities or find an unusual observation. When only one of those tasks will turn out to matter, ask how badly each chart could miss. This is **minimax regret**. Regret is the gap between a chart's score and the best eligible chart's score for the reader's actual task.

```json
{
  "version": 1,
  "data": { "kind": "table", "rows": 8, "x": "ordered", "distinctX": 8, "measures": 2, "series": 1 },
  "charts": ["line", "scatter", "connected-scatterplot"],
  "decision": {
    "possibleTasks": ["trend", "correlation", "outlier-detection"],
    "questions": 1
  }
}
```

The interactive example uses this shape. With three possible tasks, the line has the smallest worst gap. The first question asks whether the reader wants to see change over time.

| What we know | Best choice | Largest remaining gap |
| --- | --- | --- |
| Any of the three tasks | Line chart | 3 points |
| The task is trend | Line chart | 0 points |
| Trend ruled out | Scatterplot | 1 point |
| The task is correlation | Connected scatterplot | 0 points |
| The task is finding outliers | Scatterplot | 0 points |

For these same three views, averaging the three task scores favors the scatterplot. Its worst gap is 4 points. The objectives answer different questions. Use `intent.purpose.intents` for goals that apply together. Use `decision.possibleTasks` for mutually exclusive alternatives. The engine refuses to interpret a nonempty purpose list and a decision together. Fixed audience and priority settings still apply.

#### Follow the evidence

Recommendations use record coverage. Before transferring an annotation, decision or answer to a recommended view, [check the reading on its actual evidence](continuity.md#follow-a-question-across-views). A contributor snapshot carries membership only. An old interval label can become wrong while the very same observations stay visible.

Start with `decision: {}` to consider every task served by some eligible candidate. Narrow the list when the reader provides information. A known primary task is a one-item list. Unknown, duplicate, empty or explicitly unserved alternatives are refused. Omit `decision` for the original weighted ranking.

The optional `decision.continuity` requires every pinned observation to be recoverable by whole marks without outsiders. Give each candidate a checked [contributor snapshot](continuity.md) from a separate reader. The native engine recomputes coverage, excludes unevidenced or incomplete candidates and refuses mismatched source scopes or generations. A current observation can move to a different mark at a later revision. Snapshots contain IDs. Share only data the recipient may inspect.

```js
const decision = {
  possibleTasks: ["trend", "outlier-detection"],
  questions: 1,
  continuity: {
    pin,
    views: { line: lineFrame.snapshot(), scatter: scatterFrame.snapshot() }
  }
}
```

When the reader already has a view open, add `alongside: existingFrame.snapshot()` next to `pin` and `views`. Each candidate must still contain every pinned record. This time the two views together must be able to isolate the group using [AND and OR filters](continuity.md#two-ambiguous-views-can-make-one-exact-filter).

Suppose the current cell contains B and E, and the pin is B. Another cell containing B and E adds no information. A bar containing B and F distinguishes B by intersection. The recommender can admit that bar even though highlighting it alone would also select F. Inspect `decision.continuity.combined` on the recommendation for the joint counts. Use `candidateFrame.filter(pin, existingFrame)` on those same revisions to recover the actual clauses. Apply the filter to records. Highlighting the whole bar would misstate the result.

The snapshot describes a particular candidate configuration. Keep the axes, grouping and revision consistent with that configuration. Recompute after a change. Declared membership and the assignment of stable IDs remain the caller's responsibility. A gap of zero can mean there is only one eligible choice. Check the absolute scores and caveats before claiming a reader's question has been answered.

#### Read a decision

All losses use hundredths of a point. The baseline `score` and `parts` remain visible for comparison. The order in this mode minimizes `decision.worstRegret`, then the sum of task gaps, then uses the ordinary order. The engine considers every fitting candidate before applying the display `limit`. A future choice in `menu` can therefore fall outside the displayed list. There are no stretch picks in this mode.

- `decision.optima` gives the best chart and score for each task. The task score is its registry value times 100 plus the fixed priority and audience contributions. A chart with no support for the task or a nonpositive result receives zero. Candidates with no positive score for any remaining task drop out.
- Each recommendation's `decision.losses` follows `possibleTasks` order. `worstTask` and `alternative` identify a witness to the largest gap.
- `bestNow` minimizes the worst gap before asking anything. `regretByQuestions` gives the optimal bound from zero questions up to `questionsToZero`, the fewest answers needed to guarantee a top-scoring choice.
- `questions` defaults to one and accepts zero through four. `guaranteedRegret` is the smallest worst gap achievable within that budget. `menu` is a sufficient set of terminal choices.
- `nextQuestion.yes` and `nextQuestion.no` partition the remaining alternatives. Ask whether the task is in the first group. Send the chosen list as `possibleTasks` with `remainingQuestions` as the new budget. A null question means the budget is exhausted or all remaining tasks agree on an optimal chart. If the budget cannot improve the bound yet, the question begins a shortest route to zero.

#### What is optimal

A policy with *q* truthful binary answers has at most 2^*q* terminal charts. Fix a tolerated gap. Each chart covers the tasks for which it is within that gap of the best. If a menu of at most 2^*q* charts covers every task, assign each task to a covering chart and split the groups in halves. This constructs a policy within the budget. The engine solves this finite covering problem exactly using task subsets and a search over the observed gaps.

The math lab proves both directions for arbitrary finite loss matrices. It proves that narrowing the tasks or allowing more answers cannot worsen the optimum **while the candidate set and scores stay fixed**. The lab also checks sample menus, lower bounds and proposed questions from the native and ready-view APIs against an independent executable specification. [The Rust tests](../crates/chart-core/src/intent/recommend.rs) exercise every three-task, three-chart binary support matrix in which each task has a winner.

The guarantee concerns deterministic choices under the declared rubric and arbitrary truthful yes/no partitions of one fixed task. It does not establish that the rubric predicts human preference, that every partition is equally easy to explain, or that a chart is adequate in an absolute sense. Changing the eligible views or the rubric starts a new decision.

### The registry

[`chart-capabilities.json`](chart-capabilities.json) lists the 48 representations the native recommender can rank. The first sixteen are line, bar, scatterplot, connected scatterplot, waterfall, heatmap, histogram, table, force, chord, Sankey, process, tree, treemap, circle pack and orbit. The other 32 are the charts a chart solver draws: bubble, quadrant, candlestick, scatterplot matrix, bump, area, difference, stacked area, multi-axis line, grouped bar, stacked bar, Likert, swimlane, dot plot, swarm plot, box plot, violin plot, pie, donut, gauge, funnel, choropleth, proportional symbol map, flow map, tile map, distance cartogram, word cloud, motif braid, dependency forest, resolution atlas, boundary loom and radar. They come after the first sixteen, so an earlier chart wins a tie on score, accuracy and familiarity. Each entry is data: what the chart requires, with the reason given when a requirement fails; the readings it carries; a rubric of familiarity, accuracy and precision; a score from 0 to 5 for each task it serves, as the first case whose conditions hold; and caveats. Forty entries name the Semiotic 3 descriptor they were ported from. The table has none, and neither do seven chart solvers that Semiotic 3 has no descriptor for: scatterplot matrix, tile map, word cloud, motif braid, dependency forest, resolution atlas and boundary loom. Their rubrics and scores were written for Semiotic 4, and no comparison with Semiotic 3 covers them. `chartCapabilities()` also describes physics recipes that can answer questions about their current data. These profiles can participate in native ranking once they have a recommendation rubric.

### The score

Scores are whole numbers in hundredths of a point on the 0 to 5 scale. The total has three parts, and the answer shows each.

| Part | Value |
| --- | --- |
| `tasks` | The weighted mean of the chart's scores for the stated tasks. A primary task weighs 2 and a secondary task 1 |
| `priorities` | 200 times the share of the priority ladder that the chart's readings carry. `separation` is no chart's reading and moves no score |
| `audience` | 50 for each level of stated familiarity above or below 3, and 100 times the weight of a target, added for `increase` and taken away for `decrease` |

A chart that carries every stated priority gains two points on one that carries none. That is more than an audience's familiarity can move a chart, so what the reader must see outranks what the reader is used to.

With no stated task, the registry's `unstatedPurpose` table supplies task weights from the data shape alone, and the answer says the purpose is unknown.

### The answer

```json
{
  "version": 1,
  "basis": { "from": "tasks", "purpose": "stated", "tasks": [{ "id": "trend", "weight": 2 }], "priorities": [] },
  "recommendations": [{
    "chart": "line", "label": "Line chart", "owner": "render", "source": "LineChart",
    "score": 500, "parts": { "tasks": 500, "priorities": 0, "audience": 0 },
    "reasons": ["Serves trend at 5 of 5."],
    "readings": ["measurements", "groups", "sequences"],
    "rubric": { "accuracy": 4, "familiarity": 5, "precision": 4 },
    "tasks": { "change-detection": 4, "compare-series": 4, "correlation": 2, "outlier-detection": 2, "trend": 5 },
    "caveats": []
  }],
  "refused": [{ "chart": "bar", "reasons": ["A bar chart needs a category field.", "A bar chart needs at least one category."] }]
}
```

| Member | Meaning |
| --- | --- |
| `basis` | Where the task weights came from: `tasks`, `data-shape` or `task-scores`, and whether the purpose was `stated` or `unknown` |
| `intent` | The report's purpose, act and audience, when the request had an intent |
| `recommendations` | The charts that can draw the data, best first, each with its score, the three parts and the reasons in words |
| `refused` | Every chart that cannot draw the data, and why |
| `stretch` | Present with an audience. Up to five charts worth trying that the audience does not know well |

A chart that serves none of the stated tasks is not recommended. Data no chart can draw returns no recommendation and the reasons.

A stretch pick is a fitting chart the audience knows at 3 or below (4 or below at `exposureLevel` 2) that either the audience wants to use more, or that scores within 1.5 points of the best chart the audience knows well. Stretch picks compare scores before the audience moved them. Each names the chart it would replace and gives its rationale. They are a separate list and never reorder `recommendations`.

### Commands

`semiotic4-intent` is a native binary with four commands. `vocabulary` and `capabilities` print the two files. `recommend` and `explain` read one JSON request on standard input. `explain` evaluates every chart against a data shape with no intent and no ranking: whether it fits, why not, and each task score.

The [communication CLI](chart-communication.md) forwards `recommend` to that binary unchanged. `SEMIOTIC_INTENT_BINARY` names it. The CLI's `capabilities` command lists the intent vocabulary under `intent`. The 48-chart registry runs in the native binary. The handbook example uses precomputed native decisions. The browser's [ready-view suggester](chart-communication.md#progressive-suggestions) can also plan questions over line, bar and table requests.

## What is tested and what is not proved

The lowering from intent to settings is tested. It is not certified, and [Formal claims](formal-claims.md) lists it that way. The solvers it feeds keep the claims they had: an exact profile's proof covers the prices in force, with or without an intent.

- [The shared cases](../fixtures/intent-v1.json) hold accepted and refused intents, network reports, exact profiles, version 1 layouts and recommendations. `scripts/check-intent.mjs` runs them natively and through the network author WebAssembly module and requires equal output. It also requires that every fixture drawing is unchanged when the intent is removed or names nothing the chart can trade.
- On eleven priced exact fixtures, the sum of price times measure in the report equals the total the profile proved.
- `docs/src/v4/intentParity.test.js` holds the vocabulary equal to Semiotic 3's intent list and communicative acts and to the portable purpose and audience enumerations. It compares the registry with the 40 Semiotic 3 descriptors on more than a thousand data shapes: whether each chart fits, and every task score, more than twenty thousand in all. One difference is listed. Semiotic 3 refuses a bump chart when the distinct x values were not counted, and the registry meets a requirement on a fact the caller left out. On the 28 Semiotic 3 expert-pick fixtures, the expert's chart is among the top three for 27. The miss is a heatmap of eight services by seven weekdays. It scores 4 and comes fourth, behind a dot plot and two more familiar charts with the same score. Semiotic 3 reaches it through a chart variant, and variants are not ported. `scripts/check-intent.mjs` requires that a chart solver's readings are ones its handbook record establishes.

## Differences from Semiotic 3

- One vocabulary file and one audience shape replace the several copies Semiotic 3 keeps.
- `lookup` is a fourteenth task. It is what a table serves.
- `priorities` and the report are new. Semiotic 3 has no ordered reader aims and does not turn intent into chart settings.
- Scores are whole numbers. The data-shape weights for an unstated purpose are Semiotic 3's, doubled to make them whole.
- The registry holds the charts Semiotic 4 draws. It has no chart variants.
- Semiotic 3 finds a candlestick, a funnel and a Likert chart by the names of fields, and reads rows to see whether the series of a bump chart share a column. The registry takes these as declared facts: `ohlc`, `stages`, `ratings` and `repeatedX`. A candlestick here needs an open and a close as well as the high and low that Semiotic 3 asks for.
- Semiotic 3's adjustments for scale, data quality and receivability are not ported, and neither is its caveat on temporal categories. `receptionModality` is carried and scores nothing.
- A chart that serves no stated task is never recommended.

## Not in this version

- The physics frame does not read `intent`. Its `priority` stays a required member that the author sets.
- Intent chooses no price on an exact profile.
- Animation, axis labels and contrast have no setting an aim chooses.
- Annotation provenance is not aligned with the purpose's `source`.
