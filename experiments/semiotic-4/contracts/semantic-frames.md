# Semantic frames

For each frame, identify a familiar cue, a new decision and a way the encoding can fail. [Design principles and examples across frames](visual-literacy.md)

[Observation continuity](continuity.md) connects frames through the observations supporting each mark. A point can contain one ticket, a cell several tickets, and several route segments can share a ticket. The same rule chooses safe whole marks in each case.

A frame names a question several charts can answer. **Connections** lets a reader follow a relationship between two identified items. **Flows** adds a source, a destination and an amount carried between them. These readings can coexist. A Sankey band and a shipping route on a map both answer “how much goes from here to there?” The map also answers “where?”

The frame layer in Semiotic 4 is a Rust API for describing what a chart encodes, finding the layers on which an operation makes sense, and stating guarantees those layers can share. Rendering and updates still run through the chart’s host. The earlier XY, Ordinal, Network, Geo and Physics frame APIs are in the handbook under their original names. [Explore charts by frame](/v4/frames)

For retained observation IDs, geometry, keyboard neighbors, chunked tables and render evidence, use the semantic scene. [Semantic scene contract](semantic-scene.md)

## Choose a reading

| Frame | What the reader can do | Example |
| --- | --- | --- |
| Measurements | Compare values through an encoded magnitude or read an exact number. | Read the height of a bar or the number on a scorecard. |
| Groups | Identify membership in a named category. | Compare values by department on a bar chart. |
| Sequences | Trace observations in an order supplied by the data. | Follow successive temperatures on a line. |
| Connections | Follow a relationship to its other endpoint. | Inspect the tasks that depend on a particular task. |
| Flows | Trace an amount from one endpoint to another. | Compare inbound and outbound shipments. |
| Hierarchies | Follow a parent to its descendants. | Find the leaves inside a treemap branch. |
| Places | Locate an observation through named regions or geographic coordinates. | Find a route on a flow map. |
| Simulation | Follow changes produced by rules that advance a modeled state. | Inspect where a falling bead lands. |
| Parts of a whole | Read amounts against the same identified total. | Compare the shares of a budget in a donut. |
| Distributions | Inspect the frequency, spread or concentration of observations. | Compare a histogram with the landing bins on a Galton board. |

A frame describes a **configuration**. A graph with edge weights that encode similarity supports Connections. Calling those weights transfers would change the meaning of the data. A map and a scatterplot can use the same circle mark while answering different questions. Passing rows through the push API describes how observations arrive. A static snapshot can still show a sequence or the result of a simulation.

An author can rank these readings. The `intent` member of a chart request lists the readings that matter most, by the frame IDs above, and the engine chooses the chart's settings from that order. Its report uses the same layer evidence as the frame report: a reading the chart shows without a setting is fixed, and one with no witnessing layer is absent. The chart recommender scores each chart by the readings it carries. [Reader intent](intent.md)

## Describe one layer at a time

Give a layer a stable name and list the facts its data and encodings establish. A layer is a single coherent set of marks or observations with the same interpretation. A geographic route layer can carry both geographic locations and directed amounts. In a view with an independent basemap, unlocated network arrows and a separate table of totals, those facts belong to different layers. Split mixed records into layers when their interpretations differ. Declarations record the author's assessment of their own data.

The optional `together` query asks which layers support **all** the selected frames. This gives software a way to attach a flow inspector to the right marks. From the experiment directory run the following example.

```sh
cargo run --locked -q -p semiotic-chart-core --features frames --bin semiotic4-frames <<'JSON'
{
  "version": 1,
  "layers": [
    {"id":"coast","facts":["geographicReference"]},
    {"id":"shipments","facts":["geographicReference","linkedItems","directedLinks","transferAmounts"]}
  ],
  "together": ["places","flows"]
}
JSON
```

The report identifies both layers under `places`, only `shipments` under `connections` and `flows`, and returns `"sharedLayers":["shipments"]`. A reading can be available somewhere in a chart while two readings have no common layer. On the mechanical Galton board, the falling beads establish Simulation. The final bins establish Distributions. Compare those two settings directly in the explorer. [Frame vocabulary](frame-vocabulary.json) · [Catalog readings and layer facts](../fixtures/frames/handbook.json)

## Keep a reading through a change

A chart can still support Flows after a route reverses. A reader who pinned the old direction needs to know the difference. [Pin a question](continuity.md#follow-a-question-across-views) to check the actual bindings and source records together. The same Rust registry supplies the requirements for classification and continuity across all ten frames. Each new frame needs an example of a valid transfer and a counterexample using the same records.

## Ask a running chart

The native adapters inspect validated data or a computed trace. For example, the line and bar host distinguishes a series with meaningful order from a single measured point. The network adapter distinguishes Sankey transfers from weighted DAG dependencies. It also admits ordinary network-family configurations directly. For example, Tree and Cluster report the branches that establish parent–child relationships. A zero-step disk simulation has no observed trajectory to inspect.

```sh
cargo run --locked -q -p semiotic4-static -- frames < examples/bar.json
cargo run --locked -q -p semiotic4-static -- frames < examples/line.json
cargo run --locked -q -p semiotic4-network -- frames < fixtures/network/process.json
cargo run --locked -q -p semiotic4-network -- frames < fixtures/network/dag.json
cargo run --locked -q -p semiotic4-physics -- frames < fixtures/physics/lower-bound.json
```

The `origin` field distinguishes a declaration from static-host, network or physics evidence. In Rust, `Report::shared_layers` selects suitable layers from that report. Empty selections return all layer IDs and an unknown frame ID produces an error. The handbook's 64 records describe specific documented examples, including charts currently available through v3. Their support banners describe the implementation of each chart. Frame membership alone grants no renderer, hover behavior or layout-quality certificate. [Native resolver](../crates/chart-core/src/frames.rs) · [Data and push updates](chart-updates.md)

On a mounted line or bar chart, call `semanticFrames()` to read the current retained window. A line gains a Sequences witness when two drawable points share a segment. A gap or eviction can remove that witness on a later update. The browser reads evidence retained by the Rust host after the last successful update.

```js
const report = await chart.semanticFrames()
const series = report.matches.find(match => match.frame === "sequences")
if (series) console.log("Follow the observations on", series.layers)
```

## What Lean checks

Think of a frame as a set of eligible layers. For a layer with facts *L* and a frame requiring facts *R*, membership means *R ⊆ L*. A chart has the frame when **at least one named layer** meets that condition. The returned layer IDs are witnesses a caller can inspect.

- **Refinement.** A more specific frame implies a broader frame for every possible layer exactly when its requirements contain the broader frame’s requirements. Every Flows layer therefore supports Connections. Every Parts of a whole layer supports Measurements.
- **Composition.** Put two views alongside each other, keeping their layers distinct. The result supports exactly the union of their frames. This permits adding a layer without revoking an existing reading. A change to data or encodings within a layer can legitimately change its frames.
- **Intersection.** To use two readings together on a mark layer, a single layer must supply the union of their requirements. The checker rejects an invented flow assembled from direction on one layer and an amount on another.

These are general statements over finite declarations. The verification also replays the actual Rust results for the handbook and rejects altered results. The connection between authored facts and what a particular picture communicates still needs inspection. [Lean model and replay](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/frames/README.md)

### A shared operation on transfers

The Process Sankey, circular Sankey and chord implementations use endpoint totals. Each recorded transfer contributes its amount once to its source's outgoing total and once to its destination's incoming total. A return drawn at the bottom, a self-link and two parallel transfers obey the same rule. Chord ribbons may combine directions visually, so the totals are taken from the original directed records. The shared operation computes those totals before chord layout candidates are drawn.

Across the whole graph, the incoming total and the outgoing total each equal the sum of all transfer amounts. At an individual node the two can differ. This provides an accounting check across chart types and leaves crossings, lane order and legibility to the relevant layout model. [Transfer accounting](../crates/network/src/transfer_totals.rs) · [Network layout guarantees](network-optimality.md)

## Layout operations shared by frames

### Hierarchies · Shorten sideways branch travel

Tree and Cluster ask the same placement question once the leaf positions and reading order are fixed. Where can each parent sit to minimize the sum of the horizontal distances along its branches? The two drawings use different vertical levels. The same horizontal solution serves both. The uneven shop menu takes **544 pixels** of sideways travel, down from **833** with centered parents. The shallow menu already attains its 816-pixel minimum. Switch examples to see both cases. [Compare Tree and Cluster](/v4/frames#branch-layout)

Rust walks the hierarchy twice. Each subtree first reports the interval of equally good positions for its root. The middle child's interval, or the space between the two middle children, determines the parent's interval. A second pass selects positions that attain the bound while retaining the old centered anchor wherever it ties. Leaf order, leaf spacing, vertical levels and parent–child identity stay fixed. Both passes take linear time in the number of nodes. Lean proves that even allowing arbitrary real-valued internal positions cannot beat the reported total for these leaf positions. The native scene reports its policy, branch count, anchors and measured horizontal travel under `scene.branchPlacement`. Coordinates, costs and the lower bound use millipixels. [Shared Rust placement](../crates/chart-core/src/frames/branch_placement.rs) · [Proof and scene replay](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/frames/README.md)

When a tree or cluster uses horizontal or radial orientation, `scene.branchPlacement.coordinateSpace` is `"vertical-before-projection"`. The bound concerns sideways travel along the original leaf axis. The displayed branches can be curved. Their arc lengths and the angular distances in a radial drawing have no such guarantee.

Horizontal distance answers a particular reading goal. We measured every ordered rooted tree shape through eight nodes, 626 shapes per chart. On **299 shapes** sideways travel decreased. On the other 327 it tied. Total sideways travel fell **8.62%**. The sum of the diagonal lengths of the drawn branches increased on 18 Tree drawings and 36 Cluster drawings. To retain centered parents, pass `branchPlacement: "centered"` to an ordinary `tree` or `cluster` author request. The default is `"shortest-horizontal"`. [Reproduce the comparison](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/benchmarks/frame-layouts.py)

### Flows · Untangle ribbons at a node

A Sankey node has a vertical band for each incoming or outgoing shipment. Attaching the bands in input order can make two ribbons cross immediately after leaving the same node. Rust now orders the outgoing bands by destination row and the incoming bands by source row. Parallel transfers use the same tie order at both ends. A return attaches on its assigned side, including when it is drawn as fading stubs. Node positions, amounts and ribbon widths remain fixed. The dispatch example goes from **six crossings to zero**. Magnify the area beside Dispatch to inspect the change. [Compare ribbon attachment orders](/v4/frames#flow-ports)

The guarantee applies to forward straight centerlines between the same two columns. Two distinct sources that lead to destinations in reversed order force a crossing. The new port placement attains exactly that lower bound on every such column pair, for any finite number of records and any positive widths that fit the node bands. When every link advances exactly one stage, the interiors of different strips are disjoint. The sum is then the minimum number of proper centerline crossings in the entire forward drawing at that node order. Ordinary and named optimal Sankey and circular Sankey layouts use the same placement. Crossings between different column spans, painted ribbon overlap and bends on the return route have separate geometry. The timed Process Sankey uses time-anchored transfers. [Shared Rust port placement](../crates/chart-core/src/frames/flow_ports.rs) · [Port order theorem](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/frames/FlowPorts.lean) · [Straight-line crossing theorem](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/network/LayeredOptimality.lean)

Each weighted scene reports `scene.portPlacement.quality` with the number of forward links, the input-order crossing count and the attainable minimum at the chosen node order. Computing the placement and both counts costs at most O(E log E) for E transfers. In the census of every ordered input of one to four transfers between two source and two destination nodes, **226 of 340** drawings improved and 114 tied. Across them, 654 input-order crossings fell to **218 unavoidable crossings**. [Reproduce both layout measurements](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/benchmarks/frame-layouts.py)

For offline replay, prepare the pinned runtime workspace in the math lab and run its checkers. [Lab setup](https://github.com/nteract/semiotic-math-lab#reproduce-the-laboratory) · [frame-layouts.py](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/benchmarks/frame-layouts.py)

## Extending the frame layer

For examples of all 45 pairs, selected triples and quadruples, and proposed readings for associations and uncertainty, see [What the frame combinations cover](frame-combinations.md).

Start with a question a reader can ask of at least two different drawings. Identify the smallest set of facts that makes the question meaningful on one layer. Give a positive example and a close counterexample, such as a directed dependency with a priority weight versus a shipment with an amount. Add the requirements to the vocabulary, describe the example layers, and have each participating host report only the facts it can establish.

State the assumptions of a shared operation separately. Transfer totals need identified endpoints, a consistent unit and additive amounts. Reading routes on a map also needs a geographic reference. A claim about the number of visible crossings needs the actual drawing. Keeping the assumptions explicit lets the same accounting proof apply to several layouts while their geometric proofs stay specific.

## Where this design comes from

Munzner distinguishes the data and task from the visual encoding and algorithm. Wickham's layered grammar makes it possible for layers in one graphic to use different data and mappings. Semiotic uses those ideas to give each reading an explicit layer and a small set of verifiable requirements. [Visualization Analysis and Design](https://www.cs.ubc.ca/~tmm/vadbook/) · [The Layered Grammar of Graphics](https://ggplot2-book.org/mastery)
