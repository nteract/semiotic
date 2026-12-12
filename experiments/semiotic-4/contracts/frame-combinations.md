# What the frame combinations cover

Ten frames give an author 45 ways to ask two questions about the same marks. All 45 have a concrete example or a design grounded in one. The handbook already identifies 26 pairs on a single layer. Another eleven appear in existing native or archived examples once we look beyond the configurations currently indexed. The eight pairs still needing examples all involve Hierarchies or Simulation. The clearest case for extending the vocabulary comes from an ordinary scatterplot. Its points can answer “do these two measurements vary together?” Today its frame report says only **Measurements**.

## What counts as an example?

Pick one configuration, identify its marks and ask both questions of those marks. A chord diagram's ribbons carry transfers and its outgoing arcs divide a total. This gives the *chart* both readings. To find them on the *same layer*, look for ribbons whose amounts divide an identified total. The distinction matters to an author deciding whether a shared operation, such as computing shares, applies to the selected marks. [Try “Together on one layer” in the frame explorer](/v4/frames?frame=flows&frame=parts&scope=layer) · [Frame rules](semantic-frames.md)

The census runs the Rust classifier over the layer descriptions for 64 configurations across 59 chart types. They include v3 examples. The descriptions identify 80 layers with at least one matching frame. The ordinary histogram has separate configurations for value bins and time bins. Only the time bins establish Sequences. The census evaluates each configuration independently. Each selection appears once in the first three coverage columns. “Exact on a layer” counts selections for which at least one layer has precisely those readings. A richer layer still answers every subset of its questions. [Handbook configurations](../fixtures/frames/handbook.json)

| Frames selected | Possible selections | On one layer | Split across layers only | Absent even across layers | Exact on a layer |
| --- | --- | --- | --- | --- | --- |
| 2 | 45 | 26 | 5 | 14 | 9 |
| 3 | 120 | 22 | 12 | 86 | 8 |
| 4 | 210 | 8 | 4 | 198 | 4 |

Two implications explain why requiring an *exact* example for every pair would give authors a misleading target. Flows requires identifiable connected endpoints. Parts of a whole requires an encoded magnitude. For example, any layer answering both “where does it happen?” and “how much moves?” also answers “what is connected?” Only 30 of the 45 pairs can stand alone under today's rules. All 45 can be sought on richer layers. [Machine-readable requirements](frame-vocabulary.json)

## An example for every pair

Read each pair once, starting with the earlier frame in the table. Each middle entry names a chart and its marks. Each right-hand entry points to a specific configuration beyond the census. **Split** means both readings already occur in one handbook chart on different layers. The other entries in that column are absent even across layers. “Parts” abbreviates “Parts of a whole.”

| First frame | Second frame and existing handbook layer | Second frame and further example |
| --- | --- | --- |
| Measurements | **Groups** on [heatmap cells](/charts/heatmap) · **Sequences** on [a line](/charts/line-chart) · **Connections** and **Flows** on [chord ribbons](/charts/chord-diagram) · **Hierarchies** on [circle-pack disks](/charts/circle-pack) · **Places** on [choropleth regions](/charts/choropleth-map) · **Simulation** on [unit-pile bodies](/charts/unit-pile-chart) · **Parts** on [chord outgoing arcs](/charts/chord-diagram) · **Distributions** on [scatterplot-matrix diagonal bins](/charts/scatterplot-matrix) | All nine occur in the handbook. |
| Groups | **Sequences** on [resolution-atlas partitions](/charts/resolution-atlas-chart) · **Places** on [tile-map earthquake marks](/charts/tile-map) · **Simulation** on [unit-pile bodies](/charts/unit-pile-chart) · **Parts** on [stacked-area bands](/charts/stacked-area-chart) · **Distributions** on [Likert responses](/charts/likert-chart) | **Connections** (split) and **Flows** on [ballot transfers](#one-eliminated-candidates-ballots) · **Hierarchies** on [grouped treemap rectangles](#a-grouped-treemap-already-runs-in-rust) |
| Sequences | **Connections** and **Flows** on [motif-braid journeys](/charts/motif-braid-chart) · **Simulation** on [event-drop bodies](/charts/event-drop-chart) · **Parts** on [stacked-area bands](/charts/stacked-area-chart) · **Distributions** on [histogram time bins](/charts/histogram#time-bins) | **Hierarchies** on [growing branches](#branches-with-a-birth-generation) · **Places** on [geographic tracks](#geographic-tracks) |
| Connections | **Flows** on [chord ribbons](/charts/chord-diagram) · **Hierarchies** on [dependency-forest backbone edges](/charts/dependency-forest-chart) · **Places** on [flow-map routes](/charts/flow-map) | **Simulation** (split) on [modeled transfers](#a-closed-transfer-model) · **Parts** (split) and **Distributions** on [ballot transfers](#one-eliminated-candidates-ballots) |
| Flows | **Places** on [flow-map routes](/charts/flow-map) | **Hierarchies** on [drainage reaches](#a-mapped-drainage-tree) · **Simulation** (split) on [modeled transfers](#a-closed-transfer-model) · **Parts** (split) and **Distributions** on [ballot transfers](#one-eliminated-candidates-ballots) |
| Hierarchies | **Parts** on [treemap rectangles](/charts/treemap) | **Places** on [drainage reaches](#a-mapped-drainage-tree) · **Simulation** on [growing branches](#branches-with-a-birth-generation) · **Distributions** on [nested observation counts](#where-the-observations-fall) |
| Places |  | **Simulation** on [modeled river reaches](#a-mapped-drainage-tree) · **Parts** and **Distributions** on [mapped migration counts](#where-the-observations-fall) |
| Simulation | **Distributions** on [collision-swarm samples](/charts/collision-swarm-chart) | **Parts** on [modeled transfers](#a-closed-transfer-model) |
| Parts | **Distributions** on [Likert responses](/charts/likert-chart) | This pair occurs in the handbook. |

## Three and four readings that earn their place

These examples have exactly the listed readings on their named handbook layers. The native process host independently reports the same four readings for its edge layer. The [GeoFrame example](geo-frame.md) also runs the geographic layers in v4. A handbook frame match describes the example's meaning, and each chart page gives its implementation status.

| Example and marks | Frames | What the extra reading buys |
| --- | --- | --- |
| [Box plot](/charts/box-plot), summaries | Measurements, Groups, Distributions | Compare medians **and spread** across groups. |
| [Treemap](/charts/treemap), rectangles | Measurements, Hierarchies, Parts | Descend a branch and read each leaf's share of the total. |
| [Histogram, counts over time](/charts/histogram#time-bins), time bins | Measurements, Sequences, Distributions | Find when observations concentrated as well as how many arrived. |
| [Process Sankey](/charts/process-sankey), transfers | Measurements, Sequences, Connections, Flows | Trace an amount to its destination and to the stage when it moved. |
| [Flow map](/charts/flow-map), routes | Measurements, Connections, Flows, Places | Trace the same transfer question to real geographic endpoints. |
| [Stacked area](/charts/stacked-area-chart), bands | Measurements, Groups, Sequences, Parts | Follow a group's contribution as the total changes. |
| [Collision swarm](/charts/collision-swarm-chart), samples | Measurements, Groups, Simulation, Distributions | Watch samples settle while comparing the value distributions across lanes. |

## Examples beyond the chart index

### A grouped treemap already runs in Rust

The checked-in network-author treemap has North and South groups among siblings. The same rectangles encode category by color, quantity by area, containment by nesting and share against a total. The native frame report returns exactly **Measurements, Groups, Hierarchies and Parts** on `rectangles`. The handbook's other treemap configuration has three. This is a reason to index configurations under a chart type. An author should be able to find both. [Network-author fixtures](../fixtures/network-author/families.json) · [How to inspect a running chart](semantic-frames.md#ask-a-running-chart)

### One eliminated candidate's ballots

In the v3 ballot-transfer ledger, select Maya Wiley's pool. In the final transfer, 130,384 ballots went to Kathryn Garcia, 49,856 to Eric Adams and 74,488 became inactive. These three exclusive outcomes sum to 254,728. Across the chart, ribbons from the same source pool share a color. Within a pool, follow each ribbon to its labeled destination. Hovering it gives both names, the ballot count and its share of that pool. Together those ribbons show the distribution of destinations. Adding all displayed transfers across rounds would count some of the same ballots repeatedly. [Explore the ballot ledger](/examples/ballot-transfer-ledger) · [NYC Board of Elections certified rounds](https://vote.nyc/sites/default/files/pdf/election_results/2021/20210622Primary%20Election/rcv/024306_1.html)

This recovers six pairs. Connections and Flows each combine with Groups, Parts and Distributions. The missing ingredient in a plain Sankey is usually the declared population and accounting interval. Parallel Sets supplies a useful comparison from the literature. Its bands can encode frequencies between categories, even when users freely rearrange the dimensions. Calling those bands transfers requires evidence that something actually passed between endpoints. [Kosara, Bendix and Hauser, Parallel Sets](https://eagereyes.org/publications/Kosara-TVCG-2006)

### Geographic tracks

The archive already has Sequences and Places on a single route layer. In the streaming version of Minard's march, use Step to reveal the retreat along the route from Moscow toward Kowno. Each segment acquires its position from geographic endpoints, and the named stages supply its order. The order within a branch is meaningful even where separate detachments traveled concurrently. The seasonal migration recipe offers a second version with geographic legs keyed to quarter and species. [Minard's march, streaming version](https://semiotic3.nteract.io/blog/minards-march/#streaming) · [Seasonal migration](/recipes/streaming-migration-map)

A proposed version with downloadable observations would use storm tracks. Plot successive dated storm-center fixes from NOAA's best-track archive. On the track itself, a reader can locate a fix and follow the same storm to its next recorded position. A gap in observations should stay visible. Scrambling the input rows should preserve the track after ordering by storm and time. These are observed sequences. Simulation requires a model that advances a state. [NOAA IBTrACS archive and column descriptions](https://www.ncei.noaa.gov/products/international-best-track-archive)

### Branches with a birth generation

Proposed branching example. Grow a small plant drawing by applying a branching rule to each active tip. Retain each segment's identifier, parent and birth generation. A reader can follow a twig to its parent, identify which twigs appeared together and step the rule to see what grows next. A saved final drawing establishes ancestry. Showing birth generations and executing the rule supply the other two readings. Prusinkiewicz's L-system work demonstrates this combination in virtual plants. [Art and Science for Life](https://algorithmicbotany.org/papers/asl.acta2004.html)

### A mapped drainage tree

Proposed geographic network. Choose reaches draining to one outlet, verify one downstream parent for every included non-root reach, and draw the geographic reach geometry. A reader can locate a tributary and follow its parent downstream. Encoding the water volume passed over a named interval adds Flows to the same reaches. Discharge in cubic metres per second is a rate. Converting it to volume requires the interval and an integration rule. River networks can diverge, so a proposed tree fixture should explicitly exclude diversions or document its choice of main path. [USGS NHDPlus High Resolution user's guide](https://pubs.usgs.gov/publication/sir20255031)

A second version can advance a runoff and routing model and show successive modeled amounts on the same geographical reaches. This supplies Places with Simulation. NOAA's National Water Model provides a field example of routed streamflow and published forecast time steps. Rainfall, storage and withdrawals matter to the balance in a real basin. [NOAA National Water Model](https://water.noaa.gov/about/nwm)

### Where the observations fall

The archive's New York migration maps already answer two geographic questions on the same arcs. In the 2016–2020 inbound panel, each width gives the estimated number arriving from one of five disjoint suburban origins into the five-county city core. The estimates 11,475, 6,101, 7,922, 1,548 and 13,026 sum to the displayed “Mapped” total of 40,072. A reader can see the geographic distribution of origins or read one route as a part of that specific mapped total. These ACS estimates compare residence with one year earlier. The period labels identify the survey estimates. [Explore the inbound map in chapter six](/examples/hellhole-changed-addresses) · [U.S. Census Bureau county-to-county flows](https://www.census.gov/data/tables/2020/demo/geographic-mobility/county-to-county-migration-2016-2020.html)

The earthquake globe gives Distributions and Places a simpler example. The geographic positions of the fixture's individual epicenters show where those points cluster. The seeded sample describes this example, and estimating a real event rate would require an observation period and a sampling model. [Explore the earthquake globe](/examples/earthquakes)

Proposed geographic example with hierarchical drill-down. Count trips that started in a fixed city and time window. Locate each eligible start in one fine grid cell and show both its count and its share of all located starts. Group fine cells by their logical parent so readers can move up a level and recover the same total. Each cell supports Places, Distributions, Parts and Hierarchies, as well as the implied Measurements. Missing coordinates need a visible count and an explicit denominator. In H3, logical ancestry is exact while boundaries across resolutions nest only approximately. Assign a fine cell once and aggregate by its parent identifier. [H3 geographic indexing](https://h3geo.org/docs/)

Hierarchies and Distributions also occur together in the v3 playbook treemap. Nine leaf rectangles represent frequencies of individual plays inside three strategy families. For example, the three Attack leaves have weights 22, 18 and 12. Looking inside Attack shows how the 52 uses are distributed. [Playbook usage example](/examples/data-viz-for-dummies#hierarchy)

The same count test works on other hierarchies. Give bird sightings a species and family, then show nested sectors sized by observation count. Readers can descend the taxonomy to see where observations concentrate. A folder treemap sized by bytes can answer the containment and share questions with no observation-frequency encoding. Krona provides a published precedent for exploring relative abundance within a hierarchy. [Ondov, Bergman and Phillippy, Krona](https://doi.org/10.1186/1471-2105-12-385)

### A closed transfer model

Proposed small simulation. Start three depots with 8, 4 and 0 crates. Each tick the first sends half to each of the other two, which send their entire starting stock back to the first. Apply the transfers simultaneously. The first tick draws three ribbons of four crates, each a third of the 12 moved. The next stocks are 4, 4 and 4. The next tick draws four ribbons carrying 2, 2, 4 and 4 crates. A reader can step the rule, trace each transfer and compare its share of that tick. This gives Simulation with Connections, Flows and Parts on the ribbons themselves. Both demonstration ticks have an even number at the first depot, so each split uses whole crates.

The animation on a packet-flow chart can already show packets moving along a fixed route. Reporting a modeled amount on the route requires linking that amount to the state transition. This small case also admits an exact test. Sum the transfer ledger by destination to obtain the next stocks, then check their total against the 12 starting crates.

Bike-sharing research offers a larger version of the problem. A fixed fleet can include bikes at stations, in transit or waiting for a free dock. To display fleet shares as transition ribbons, record one start state and one end state per bike per interval, including bikes that stayed put. Event counts alone can count a bike more than once. This would be a new chart using the published model. [Fricker, Gast and Mohamed, Mean field analysis for inhomogeneous bike sharing systems](https://dmtcs.episciences.org/3006)

## What the vocabulary is missing

**Associations** is the strongest candidate for a new frame. An author might ask “do higher values of one measurement tend to accompany higher values of another?” Try a scatterplot and a binned density plot with two tiny datasets. Pair 1, 2, 3 with 1, 2, 3 in one and with 3, 2, 1 in the other. Both variables retain their individual distributions while the association reverses. Require paired observations or joint bins and a visible encoding of both variables. Independent histograms cannot recover the pairing. Rensink and Baldridge directly measured how readers perceive correlation in scatterplots. [Scatterplot](/charts/scatterplot) · [The Perception of Correlation in Scatterplots](https://www2.psych.ubc.ca/~rensink/publications/abs.10.4.html)

**Uncertainty** asks “what other values are plausible for this estimate?” Try an interval around an estimate and a sequence of hypothetical outcomes. Both should name the target and explain what the bounds or draws mean. The same band could otherwise represent observed variation or a prediction interval. Hullman, Resnick and Adar found that hypothetical outcome plots helped people judge ordering across quantities, with similar accuracy among displays for most of their single-quantity questions. That is a reason to compare two encodings on the same task. [Hullman, Resnick and Adar](https://doi.org/10.1371/journal.pone.0142444)

**Overlapping membership** merits a refinement of Groups. Two groups of two people can be disjoint or have identical members. A reader needs item identity and multiple memberships to tell which. UpSet makes those intersections and their sizes visible. Exclusive membership patterns partition a declared population. Summing inclusive intersections can count an item several times. This is a promising small proof for Groups and Parts. [Lex and colleagues, UpSet](https://doi.org/10.1109/TVCG.2014.2346248)

## Recommended build order

Pair coverage tests whether the vocabulary composes. Completeness asks another question. Can authors describe a task they already perform, and can a reader tell which marks answer it? The scatterplot pairing test exposes that gap even in a catalog with examples for all 45 pairs.

1. **Let a chart have multiple named examples.** Start with the two treemaps and the selected ballot pool. Store the example link, layer name and evidence source so a running Rust report, a v3 example and a proposed design are distinguishable in search.
2. **Build a small mapped drainage model first.** The eight outstanding pairs fall naturally into three examples. Each can be judged by what changes when a reader steps through it.
3. **Try Associations before expanding the registry.** Verify that two encodings support the same question and that breaking the pairing removes it. Repeat for Uncertainty with an estimate and its alternatives. Keep the combinations with fewer independent author tasks as examples rather than targets for new chart types.

| Proposed example | Outstanding pairs it would demonstrate | First acceptance check |
| --- | --- | --- |
| Two tributaries and a receiving reach | Flows × Hierarchies, Hierarchies × Places, Places × Simulation | Keep the mapped reaches and their parentage fixed. Start with 8 and 4 cubic metres in the tributaries. If each sends half its starting storage downstream in one tick, their transfer marks must show 4 and 2 cubic metres and the receiver must gain 6. This is a deliberately small routing model. |
| A plant growing one generation at a time | Sequences × Hierarchies, Hierarchies × Simulation | Every new tip names a parent from an earlier generation. Stepping the rule creates the next generation while existing branch identities survive. |
| A closed depot or bike-share model | Connections × Simulation, Flows × Simulation, Simulation × Parts | Trace one transfer to its endpoints, sum the transfers into the next state and recover the fleet total, including bikes that stayed put. |

The geographic count example is a separate opportunity for a reusable proof across frames. Each identified start belongs to exactly one fine cell, each parent count equals its children's sum, and the shares at one level total one for a nonempty population. Test empty windows, missing locations and boundary points.

The handbook check recomputes these counts with the Rust classifier. The lab’s census script also lists every matching chart and layer for all 375 selections with `--json`, including exact matches and logically required additional frames. [Handbook coverage check](../../../scripts/check-v4-docs-coverage.mjs) [Census script](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/scripts/audit-frame-combinations.mjs)
