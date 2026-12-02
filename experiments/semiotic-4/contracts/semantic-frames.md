# Semantic frames

A frame names a question several charts can answer. **Connections** lets a reader follow a relationship between two identified items. **Flows** adds a source, a destination and an amount carried between them. These readings can coexist. A Sankey band and a shipping route on a map both answer “how much goes from here to there?” The map also answers “where?”

The frame layer in Semiotic 4 is a Rust API for describing what a chart encodes, finding the layers on which an operation makes sense, and stating guarantees those layers can share. Rendering and updates still run through the chart’s host. The earlier XY, Ordinal, Network, Geo and Physics frame APIs are in the handbook under their original names. [Explore charts by frame](/v4/frames)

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

## Ask a running chart

The native adapters inspect validated data or a computed trace. For example, the line and bar host distinguishes a series with meaningful order from a single measured point. The network adapter distinguishes Sankey transfers from weighted DAG dependencies. A zero-step disk simulation has no observed trajectory to inspect.

```sh
cargo run --locked -q -p semiotic4-static -- frames < examples/bar.json
cargo run --locked -q -p semiotic4-static -- frames < examples/line.json
cargo run --locked -q -p semiotic4-network -- frames < fixtures/network/process.json
cargo run --locked -q -p semiotic4-network -- frames < fixtures/network/dag.json
cargo run --locked -q --manifest-path crates/physics/Cargo.toml -- frames < fixtures/physics/lower-bound.json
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

These are general statements over finite declarations. The verification also replays the actual Rust results for the handbook and rejects altered results. The connection between authored facts and what a particular picture communicates still needs inspection. [Lean model and replay](../verification/frames/README.md)

### A shared operation on transfers

The Process Sankey, circular Sankey and chord implementations use endpoint totals. Each recorded transfer contributes its amount once to its source's outgoing total and once to its destination's incoming total. A return drawn at the bottom, a self-link and two parallel transfers obey the same rule. Chord ribbons may combine directions visually, so the totals are taken from the original directed records. The shared operation computes those totals before chord layout candidates are drawn.

Across the whole graph, the incoming total and the outgoing total each equal the sum of all transfer amounts. At an individual node the two can differ. This provides an accounting check across chart types and leaves crossings, lane order and legibility to the relevant layout model. [Transfer accounting](../crates/network/src/transfer_totals.rs) · [Network layout guarantees](network-optimality.md)

## Extending the frame layer

Start with a question a reader can ask of at least two different drawings. Identify the smallest set of facts that makes the question meaningful on one layer. Give a positive example and a close counterexample, such as a directed dependency with a priority weight versus a shipment with an amount. Add the requirements to the vocabulary, describe the example layers, and have each participating host report only the facts it can establish.

State the assumptions of a shared operation separately. Transfer totals need identified endpoints, a consistent unit and additive amounts. Reading routes on a map also needs a geographic reference. A claim about the number of visible crossings needs the actual drawing. Keeping the assumptions explicit lets the same accounting proof apply to several layouts while their geometric proofs stay specific.

## Where this design comes from

Munzner distinguishes the data and task from the visual encoding and algorithm. Wickham's layered grammar makes it possible for layers in one graphic to use different data and mappings. Semiotic uses those ideas to give each reading an explicit layer and a small set of verifiable requirements. [Visualization Analysis and Design](https://www.cs.ubc.ca/~tmm/vadbook/) · [The Layered Grammar of Graphics](https://ggplot2-book.org/mastery)
