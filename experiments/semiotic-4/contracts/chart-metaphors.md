# Which chart can teach another?

A useful chart metaphor lets a reader make a prediction, find the first place the prediction fails, and learn a new way to answer the question. **Which details can the second chart safely ask a reader to remember from the first?** The answer can change when someone turns on labels, navigates a table, follows a link, or loses the opening observation of a stream.

The atlas also asks what survives if you set aside every view that answers a question by itself. Each book on the shelf represents one question. Interlocking rings mark the ten questions where two partial views recover the answer. Choose one to load that pair into the comparison. A dash marks a question still unresolved by every combination of partial views. A check marks a question every available view answers alone. The search excludes proposed features. The [express-route example](insights.md) shows how to recover an answer from complementary views, when to add a single annotation and when the combination fails.

## Findings for chart authors

| Begin with | Move to | What carries over | Where to stop and how to proceed |
| --- | --- | --- | --- |
| Changes drawn as arrows | A waterfall with an opening level | Every change and the net change | Recover levels from one absolute reading. Even the peak works. |
| Named pie slices | A proportional treemap | The leaf shares | Keep the labels. Reveal a parent at a time. Add a total to recover absolute leaf amounts. |
| A stack with exact counts | A normalized treemap | Leaf proportions | Branch membership is new. Counts can disappear. Keep both views to compute branch counts, or write the grand total on the tree. |
| A histogram | A mechanical Galton replay | The landing distribution | The replay adds paths. Matching bins cannot establish which mechanism produced real observations. |
| A map of positions | A radial travel-time cartogram | An origin and the bearing of each stop | A longer radius now means more minutes. Preserve kilometres in a linked reading if the question is speed. |
| A heatmap of reachable pairs | A directed graph | Which destinations a path can reach | A drawn direct edge makes a stronger claim. Mark a redundant edge even when reachability stays fixed. |
| Stacks of departures and arrivals | A two-stage Sankey | The margins and the net change | Reveal pairings. A Sankey that pools a third stop can itself forget complete journeys. |

The cases assume exact amounts or exact named relations. An unlabeled area does not convey an exact integer to a person. Specify how to obtain the value. For example, count the keyboard-accessible table when testing the entire application and leave it out when evaluating a screenshot. In the [network contracts](network-families.md), a chord's arc, ribbon and directed relation inspector disclose different information. In the [matrix solver](chart-solvers.md), records already have IDs. Unlinked panels and panels joined by those IDs are separate comparisons.

## What the literature supports

- [Gentner's structure mapping](https://doi.org/10.1207/s15516709cog0702_3) motivates aligning relations and their roles. The same color can identify a branch across views. The correspondence that matters is who left which branch and where they returned.
- [Ruchikachorn and Mueller](https://www3.cs.stonybrook.edu/~mueller/research/pages/visAnalogies/) demonstrated teaching through intermediate visualizations, including pie to treemap. [Huang, Lee and Nobre](https://visanalogy.github.io/visualization-analogies/) studied everyday analogies for eight charts. [GraphScape](https://idl.uw.edu/papers/graphscape) models paths through chart edits. Semiotic adds a question-by-question check on what a proposed path preserves. Short edit distance alone cannot supply that check.
- [Kindlmann and Scheidegger](https://people.cs.uchicago.edu/~glk/pubs/pdf/Kindlmann-AlgebraicVisDesign-VIS-2014.pdf) analyze how transformations of data and graphics agree. [McNutt, Kindlmann and Correll](https://www.tableau.com/research/publications/surfacing-visualization-mirages) test data perturbations. Here a pair of indistinguishable tables becomes an example for a reader and a regression test for the author.
- [Saket, Endert and Demiralp](https://arxiv.org/abs/1709.08546) found task-dependent performance. [Ghoniem, Fekete and Castagliola](https://mohammad.ghoniem.info/research/ivs-usability-2005.pdf) show why path tracing and adjacency lookup need separate tests. An adjacency matrix and a node-link chart can agree on every edge and still invite different readings.
- [Varona and colleagues' literacy review](https://arxiv.org/abs/2509.01018) ties competence to context. [Boucher and colleagues](https://pubmed.ncbi.nlm.nih.gov/41264435/) found improvements on complex charts in their classroom study without significant differences between the four learning materials. Test transfer, comprehension and engagement separately.

## The fitness model

Choose a set of possible tables **W**. Include variations that could invalidate the claim. Map each view to the observations actually available to this reader, in this modality, at this revision. Align IDs, directions, denominators, units, order, time boundaries and missing-value policy before comparing. Never infer those correspondences from the look of a mark. The [frame rules](semantic-frames.md) and [reading continuity checks](continuity.md) help establish them.

Write **A(x)** for the tuple disclosed by the familiar chart on table x. The question q is recoverable exactly when, for all x and y in W,

```text
A(x) = A(y)  implies  q(x) = q(y).
```

Necessity follows because a decoder receives identical inputs. For sufficiency, choose any representative of each observation class and return its answer. The implication makes that choice immaterial. This is the deterministic case of comparing information available to a decision maker, related to the [Blackwell order](https://tamuz.caltech.edu/teaching/info.pdf). The test makes no distributional assumptions.

**The largest common reading.** Connect two tables if either chart treats them alike. Take connected components, allowing successive steps to alternate charts. Every answer that both charts support must be constant along every such chain. Conversely each view determines the component. This is the deterministic common part studied by [Gács and Körner](https://iris.uniroma1.it/handle/11573/16907). We count classes, without assigning probabilities or measuring bits. **Together**, the pair shows the tuple (A(x), B(x)). That separates two tables if either chart can. These are different constructions.

For a fixed question list and nonnegative priorities, sum the weights in five disjoint roles.

| Role | A answers | B answers | Together answer | Decision |
| --- | --- | --- | --- | --- |
| Shared | Yes | Yes | Yes | An idea the reader can carry over |
| Gained | No | Yes | Yes | A new reason to learn B |
| Lost | Yes | No | Yes | Preserve the original or restore the missing reading |
| Joint | No | No | Yes | Place the two charts together and align their records |
| Missing | No | No | No | Obtain another observation or decline the claim |

**Evaluate fitness for an intent.** A required question that B cannot answer blocks substitution, even at weight zero. For a lesson, first require a shared anchor and a gain the reader wants. For a replacement, require all protected answers and minimize lost priority. For an arrangement, count the joint answers and charge for exposing both charts. Prefer one plan when it is at least as good on every chosen objective and strictly better on one. Otherwise keep the tradeoff visible. A single utility is appropriate only with declared values for gain, loss, effort and exposure. Adding the two views' individual scores misses joint answers and double counts shared ones.

Changing the list of readable signals models a change of literacy or access. Changing the weights models intent. A chart may expose a new question directly even when it was already computable. The API flags explicitly supplied question columns. Neither this flag nor the class count is a model of effort. Use [insight recommendations](insights.md) for a reader's changing priorities and skills. When chaining lessons, carry the same question and alignment across every step. A sequence of locally appealing lessons can still drop the original goal.

## What the experiments found

**Across the catalog.** The [recommender](chart-capabilities.json) contains 48 chart descriptors. Of 2,256 ordered pairs of distinct descriptors, 2,066 share a frame, 485 preserve the first set of frames and 223 preserve it while adding one independent reading. The [handbook census](../fixtures/frames/handbook.json) separately covers 64 configurations, including archived examples. Of 4,032 ordered pairs, 3,400 share a frame, 1,022 have at least one source layer covered by one target layer and 486 can add a reading in that comparison. Each ordered pair counts once per criterion. A flow brings connections with it and a part brings magnitude. Extra implied readings do not cost another step.

These are search candidates. A display of a single number and a scatterplot can both carry Measurements. The descriptor test would admit 42 charts on that reading alone for correlation, while only nine name correlation in their task rubric. Require paired measurements for association. Nor does preserving one layer preserve a whole chart. See [frame combinations](frame-combinations.md) for further gaps.

**On aligned data.** We specified ten small exhaustive experiments with 1,471 case instances. They include 158 ordered within-problem comparisons of declared observation sets, excluding proposed additions and self-pairs. The same underlying binary domain occurs in several problems. The counts describe these designs and have no sampling interpretation.

| Outcome on the named questions | Ordered comparisons |
| --- | ---: |
| Keep a named anchor, gain answers and lose none | 57 |
| Reverse of those extensions | 57 |
| Same answers in both directions with a named anchor | 16 |
| Keep an anchor, gain some answers and lose others | 8 |
| No shared named question | 20 |

In 22 comparisons at least one answer needs both charts. This cuts across the rows above. The classification checks observations under the stated contracts, including whether an aggregate is exposed directly. It does not measure pixels, comprehension or deployed defaults. Finite success may depend on the case range. A single real counterexample is enough to refute a universal claim.

### Discover a question nobody asked

Four comparisons without a named anchor still have a nonconstant common reading. In one pair, the two stacks and a lone crossing count share **odd versus even**. If b and c are crossings in opposite directions, the stacks determine b − c and the counter reports b + c. Those answers differ by 2c. A net of 15 and a reported total of 54 disagree, even if both numbers came from plausible charts. This gives a check for inconsistent revisions or an AI-generated explanation. Passing parity alone cannot establish consistency with fixed margins. In the other pair, the three-node reachability display and the edge-count bar agree on zero, one or at least two edges. Test that pattern again before changing the graph family.

### The last observation need not be the first

When all signed changes are known, every possible series differs by a constant shift. Any statistic that moves by the same shift can recover the series. Sum changes from a temporary zero, subtract the peak of those temporary levels from the known peak, then shift every level by that amount. A maximum label can therefore replace a missing opening label. A range or a repeated net-change label cannot. The peak must cover the very same window, including the opening point.

### How three pairwise panels can hide every journey

Take three binary columns. The four rows 001, 010, 100, 111 and the four rows 000, 011, 101, 110 have no complete record in common. Each possible pair occurs exactly once in every two-column projection. In the library above the bits designate hour, branch and first visit. A third pairwise projection still cannot say who came to River at ten. Linking one actual record can distinguish these two tables.

Across all 256 ways of allowing zero or one copy of each profile, exact pair counts give **255 distinct results**. The single collision flips every cell. A high average score could conceal precisely the mistake the reader cares about. The same obstruction applies to complete journeys, intersections of sets and a scatterplot matrix without linked identities. This is a visualization use of a known [contingency table problem](https://www.keisu.t.u-tokyo.ac.jp/data/2002/METR02-04.pdf).

| Binary attributes | Disclosed marginal counts | Independent readings | Additional exact cell counts to recover every cell |
| ---: | --- | ---: | ---: |
| 2 | Both one-way summaries | 3 | 1 |
| 3 | Adjacent pairs AB and BC | 6 | 2 |
| 3 | All pairs | 7 | 1 |
| 4 | All pairs | 11 | 5 |
| 4 | All triples | 15 | 1 |

For each subset of attributes, count records with ones in all those positions, including the empty subset for the total. These counts form a basis. Ordered by subset size, the inclusion matrix is triangular with unit diagonal. Each panel supplies exactly the subset counts on its axes and their subsets. Inclusion–exclusion recovers all of its cells. Each additional scalar linear count increases rank by at most one. The [Rust experiment](../examples/binary-profiles.mjs) meets each lower bound with exact cell labels. This concerns arbitrary nonnegative counts and scalar linear disclosures. A record inspector can reveal several facts at once.

More generally, for any positive number of binary attributes with **all panels omitting one attribute at a time**, agreeing tables have opposite count differences across each edge of the binary cube. One cell fixes the rest by propagation. Alternating zero and one across the cube proves that an extra observation is necessary in general. The four-attribute pairwise row explains the limit of that shortcut.

## Which missing chart would help most?

For each nonempty set of the ten frame readings, include every reading implied by its required facts. Deduplicate. There are 575 closed signatures, 28 represented in the handbook. From a signature S, add one absent reading and close again. Count an edge when both ends exist. We observe 40 such steps. We scored every absent signature by how many additional steps to or from existing signatures it would enable. Of these candidates, 130 add at least one step. Many logically possible combinations may make poor designs. This objective measures coverage at equal cost.

| Missing layer signature | New steps | Steps weighted by existing configurations | Practical candidate |
| --- | ---: | ---: | --- |
| Distribution, groups, magnitude and sequence | 4 | 9 | Hour-by-branch frequency heatmap, or small multiples of aligned histograms |
| Connections and magnitude | 3 | 17 | A weighted tie, such as shared authorship, with no implied movement |
| Sequence alone | 3 | 16 | Ordered event strip with no fictitious quantitative spacing |
| Simulation and magnitude | 3 | 13 | A measured state with a rule and step control |
| Magnitude, parts and sequence | 3 | 12 | Single-series cumulative share over time with an explicit denominator |

**First by variety.** The frequency heatmap can start from a multi-series trend by adding distribution, a grouped distribution by adding order, or time bins by adding groups. Showing each interval's share of a named whole supplies the fourth step. The pilot above uses the existing heatmap with two trailing hourly intervals and two categorical branches. The census keeps this proposed layer separate. Our first opportunity is to register and explain a configuration already expressible.

**First by reach.** Counting each neighboring signature once per handbook configuration carrying it changes the winner. A weighted connection sits between seven measurement configurations, six connection configurations and four configurations with measured flows. These are editorial frequencies, not usage logs. Give an undirected weighted adjacency cell and its link the same pair ID, accessible value and focus. Only introduce direction and transfer when the data actually support them. [Existing network layouts](network-families.md) provide building blocks.

**First by consequence.** Invest in stable record links across aggregation, a joint-count annotation and a keyboard-accessible record trail. Try exclusive membership rows such as [UpSet](https://doi.org/10.1109/TVCG.2014.2346248) for overlaps, parallel coordinates with traceable records for several measurements and paths that preserve identity across merges for trajectories. These solve a loss that another pairwise panel cannot. Keep aggregate-only alternatives where revealing identities would be inappropriate. A feature that reuses IDs already present in the solver can be more valuable than a new renderer.

## Choose the next view

[Follow the same eight students](record-views.md) through five views. The paired example uses `suggestChartViews({ metaphor })` to score a replacement, an arrangement and staying put. It also computes the exact range of possible three-way overlap given only a population total and three pair weights.

## Reproduce or adapt

```js
import { assessMetaphor } from "@semiotic-experiment/communication/interop"

const report = assessMetaphor({
  signals: {
    origin: ["N", "N", "S", "S"],
    destination: ["N", "S", "N", "S"],
    crossed: [false, true, true, false]
  },
  source: ["origin"],
  target: ["destination"],
  questions: [{ id: "crossed", weight: 3, required: true }]
})
// report.answers[0].role is "joint". report.blocked includes "crossed".
```

Supply 1–4,096 aligned cases, up to 64 IDs per list, at least one varying question, priorities from 0 to 10,000 and exact booleans, safe integers, strings up to 256 code units or flat tuples up to 128 entries. Each question must vary. The class arrays identify each case by its first matching case index. Each unsupported answer has a pair of case indices in `from`, `to` or `together`. Use [compareViews](continuity.md#when-one-chart-explains-another) for arbitrary additive counts instead of inferring a general identity from examples.

With handbook dependencies and the v4 Rust toolchain installed, run from the experiment directory.

```sh
npm --prefix packages/static-host run build
npm --prefix packages/communication run build
node scripts/compare-metaphors.mjs
node scripts/compare-metaphors.mjs --json > /tmp/chart-comparisons.json
```

The [study definitions](../examples/metaphor-atlas.mjs) and [catalog search](../examples/metaphor-census.mjs) give every case and inclusion rule. The companion math-lab experiment checks common readings, joint readings, the binary result, a translation-based anchor and concrete WebAssembly answers in Lean. The current [graduation receipt](formal-claims.md) covers its existing families separately.

**How to test teaching.** Randomize a familiar-chart comparison, an equally timed direct explanation and linked views without narration. Hold data, labels and access modes fixed. Measure the original decision, success on an unfamiliar table, confident misuse on an impossible question, time, voluntary continuation and delayed transfer after removing the familiar chart. Stratify by initial skill and modality. Report those outcomes separately. This study has yet to run.
