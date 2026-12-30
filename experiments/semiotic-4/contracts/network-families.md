# Reading goals across network charts

The v4 author API lets an author express a reading task such as “keep departments together” and see what it costs in link length or ordering. The chart owns its data encoding. For example, a treemap can change the shape of a rectangle while preserving its share of the collection. The chart report supplies the supported goal names, units, raw measurements, normalized scores and chosen drawing. [Input examples for all eleven family layouts](../fixtures/network-author/families.json)

The opt-in Rust author profiles also support fixed-unit optimization and explicit bounds for these chart families. [Network layout optimality](network-optimality.md)

Tree and Cluster expose the shared branch placement on every candidate scene. To read the cost and its lower bound, or choose the centered alternative, see the frame reference. [Branch placement and measured tradeoffs](semantic-frames.md#hierarchies--shorten-sideways-branch-travel)

## Choosing a goal

| Goal | Author intent | Where it applies in the family command |
| --- | --- | --- |
| `avoidCrossings` | Make connections easier to follow | Force and orbit count proper intersections of straight links. Arc, radial and chord count alternations of distinct endpoints in display order. Chord counts each bundled pair once. These counts describe endpoint order for curved paths. |
| `keepGroupsTogether` | Put items with the same named group near each other | Every family. Sum center-to-center distances within groups, or count intervening rows in the matrix. Authors supply the group on the nodes. |
| `shortenLinks` | Bring strongly connected items closer | Force, chord, arc, radial, tree and cluster sum straight endpoint distance multiplied by link value. Matrix uses distance from the diagonal in cells. Tree and cluster use a weight of one on each parent link. |
| `leaveRoom` | Give marks enough space to distinguish or select them | Force, orbit, tree and cluster measure how many pixels are missing from four pixels of clearance between disks. Treemap and circle pack measure how far the smaller dimension of each leaf falls below 18 pixels. The scene has a 600 by 400 logical pixel view box. |
| `keepOrder` | Keep the author's arrangement familiar | Count reversed sibling pairs in a hierarchy, or reversed pairs in a row or circular sequence. Force measures how far nodes move from the settled drawing seeded by the authored order. |
| `balanceShapes` | Give each area a shape that is easy to compare | Treemap measures leaf rectangles, adding how far each long-to-short-side ratio exceeds one. The areas retain their measured values. |

A Boolean `true` gives a goal weight 100. Integers from zero to 100 express relative importance. Omission of the entire `goals` object uses defaults for the family. An explicit goals object starts every omitted goal at zero. An empty object chooses the authored candidate. Unsupported goals produce an error. A constant measure has the same value for every candidate in that comparison. A source with no group shared by two nodes gives every candidate zero group cost, so raising its weight alone retains the authored arrangement.

## Native layouts and protected data

| Released surface | v4 kind | What the native comparison holds fixed |
| --- | --- | --- |
| ForceDirectedGraph | `force` | [mountNetwork](custom-charts.md#network) draws nodes, parallel links and link values. A deterministic cooled spring and repulsion layout starts from each candidate order. |
| ChordDiagram | `chord` | Arc angle measures outgoing value. One ribbon per pair collects both directions and all contributing IDs and values. A dot identifies an item with no outgoing amount. `mountChord` paints those arcs and ribbons on Canvas. `relations(id)` lists each directed transfer that touches that group, including both directions inside one ribbon. Use `padAngle` for gap size in radians and `groupWidth` for ring thickness in the 600 × 400 reference space. [Initial nodes and pushes](chart-updates.md) |
| SankeyDiagram | `sankey` | The solver returns weighted centerlines. `mountSankey` draws curved flows between rectangles. Choose horizontal or vertical `orientation` and pass `routing` for circular returns. [Initial nodes and pushes](chart-updates.md) |
| OrbitDiagram | `orbit` | The parent of every child and the parent-centered orbit. A static circular snapshot uses the flat-ring weighting of the released implementation. `mountOrbit` paints that scene on Canvas. Set `rotation` to turn the layout continuously, or use `setPerspective` to tilt the view. Disk-clearance scaling remains separate. [Initial nodes and pushes](chart-updates.md) |
| TreeDiagram | `tree`, `cluster` | Parent, leaf positions, sibling order within each candidate and vertical levels. Cluster aligns leaves at a common height. Both place branches at the minimum total horizontal travel for that order by default. `mountTree` paints the `tree` or `cluster` scene on Canvas. Use `layout: "cluster"` on a mount or `kind: "cluster"` on a native request. `branchPlacement` chooses centered or minimum travel before horizontal or radial projection. `edgeStyle` chooses lines or curves. The placement bound covers horizontal travel in the vertical reference tree. [Initial nodes and pushes](chart-updates.md) |
| Treemap or TreeDiagram treemap | `treemap` | Each leaf's area is proportional to its value using a common scale. Binary splits divide a parent by subtree value. [Adaptive tiling](treemap-adaptive.md) also compares ordered strips and windmills in the target plot. `mountTreemap` paints those leaf rectangles. Use [nodeLabel](network-author.md#naming-nodes) for custom names. Nested child accessors, padding and the interactive legend remain in v3. [Initial nodes and pushes](chart-updates.md) |
| CirclePack or TreeDiagram circlepack | `circlepack` | Each leaf's disk area is proportional to value across the entire hierarchy. Siblings pack into shelves inside their containing parent disk. `mountCirclePack` paints those disks on Canvas. Use [nodeLabel](network-author.md#naming-nodes) for custom names. The interactive legend and motion remain in v3. [Initial nodes and pushes](chart-updates.md) |
| TreeDiagram partition | `partition` | Each depth gets a band. Child widths divide the parent width in proportion to value. |
| Arc recipe | `arc` | Equal baseline spacing and the Semiotic quadratic link recipe. |
| Circular node recipe | `radial` | Equal spacing around a circle. The ring arranges nodes. Return ribbons belong to the circular Sankey profile. |
| Adjacency matrix recipe | `matrix` | A cell collects the values and IDs linking a pair and is mirrored across the diagonal. The v4 profile also displays self-links in diagonal cells. |

The native engine compares a small set of deterministic arrangements including authored order, group order, strong connections and value order. Hierarchies reorder siblings and retain ancestry. A result gives the best weighted score among the actual candidate drawings. The library's existing optimality receipts for bounded NetworkFrame row orders have their own mathematical domain. [NetworkFrame row-order contract](network-layout.md)

The `family` command accepts one JSON object with `kind`, `nodes`, optional `edges` and optional `goals`. Each node has a unique `id`, optional `label` and optional `group`. Each edge has a unique `id`, existing `source` and `target`, and an optional integer `value` defaulting to one. Hierarchy records declare one root by omitting `parent`. Every other node supplies a parent ID. Put measured values on leaves. Branch values are their descendant sums. The profile accepts 1–64 nodes, up to 256 links and positive individual values through 1,000,000.

## Layout ownership and specialized readers

The released network entry exports eight high-level charts plus NetworkCustomChart and StreamNetworkFrame. Semiotic owns the layout plugin boundary, its renderer and data translation. The force plugin uses d3-force, chord uses d3-chord and d3-shape, and the hierarchy plugin uses d3-hierarchy. Semiotic owns its orbit scene construction and uses d3-shape for angular allocation. The process layout is native TypeScript and the circular Sankey integration uses the vendored sankey-plus engine. The v4 native family profiles implement their documented geometry directly. Their candidate positions can differ from the released d3 algorithms. [Released exports](../../../src/components/semiotic-network.ts) · [Layout registry](../../../src/components/stream/layouts/registerBuiltIn.ts) · [Sankey vendor ownership](../../../src/vendor/VENDORING.md)

| Specialized path | Meaningful control boundary |
| --- | --- |
| DependencyMatrix in the atlas entry | Its actual published projection accepts a node order. The `rank` example changes row and column order while keeping every directed cell and original edge ID. It compares distance from the diagonal, department grouping and input order. [Example with ranked scenes](../fixtures/network-author/dependency-matrix.json) |
| DependencyForestChart and MotifBraidChart | Their prepared projections own selected backbone and residual edges, evidence, and motif occurrence identity. Candidate geometry can vary sibling or ribbon ordering while keeping that projection and record coverage fixed. |
| Transit, lineage DAG and adjacency-flow recipes | Semiotic owns routing or assembly here. Keep station coordinates when supplied, line identities, temporal/dependency direction and original flow totals fixed as applicable. Compare alternative tracks, routes or orderings through `rank` once a recipe emits those candidates. |
| Dagre and flextree recipe adapters | The released recipes fit externally positioned nodes. The producer supplies candidate coordinates with the same node dimensions and connections. |
| NetworkCustomChart and registered custom layout plugins | The author owns the drawing and knows which spatial positions carry data meaning. Its candidates can use `rank` after the producer computes comparable measurements on the same data revision. |

These specialized paths apart from DependencyMatrix have no dedicated v4 candidate generator in this profile. The first-class native chart and layout names are listed above. Additional projections and view transforms such as pan, zoom and [perspective](custom-charts.md#perspective) have separate display contracts. [Network recipe exports](../../../src/components/semiotic-recipes-core.ts) · [Prepared atlas readers](../../../src/components/semiotic-atlas.ts)

## Ranking a supplied comparison

The `rank` command accepts a chart `kind`, a shared `evidenceId`, the ID of the `authored` baseline, a map of `measures` with a plain-language definition and units for each supported goal, and 1–128 `candidates`. Every candidate supplies an `id`, a `name`, and nonnegative safe integer `metrics` covering exactly those measures. The first candidate must match `authored`. Omitted goals use equal weights for the declared measures. The common goal normalization works the same way as for the built-in profiles.

A producer can include `order` and/or `scene` on every candidate. Orders must preserve the set of node IDs. Each scene must contain `nodes` and `edges`, with unique IDs inside each collection and existing link endpoints. The ranker checks that node labels, values, groups and parents and link endpoints, direction, values, contributor IDs and source records stay identical for each mark. Geometry may change. The producer owns the mapping from external evidence into these fields, the choice of units, and the accuracy of supplied scores. The result reports `scope: "supplied-measurements"`.

```sh
cargo build --release --locked -p semiotic4-network
jq '.input' fixtures/network-author/dependency-matrix.json | target/release/semiotic4-network rank
jq '.[] | select(.id=="treemap") | .input' fixtures/network-author/families.json | target/release/semiotic4-network family
```

The reference check takes a disposable installation of Semiotic 3.15.0, React 19.3.0 and react-dom 19.3.0. It compares every fixture candidate against the released arc positions, circular positions and symmetric matrix cells. It also prepares a real atlas, projects directed DependencyMatrix cells, renders the published React table for each ordering, and compares its accessible cell descriptions with the stored edge IDs and counts. Run with `--write` to regenerate the atlas example. [Reference checker](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/scripts/check-network-family-reference.mjs)

For offline replay, prepare the pinned runtime workspace in the math lab and run its checkers. [Lab setup](https://github.com/nteract/semiotic-math-lab#reproduce-the-laboratory) · [check-network-family-reference.mjs](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/scripts/check-network-family-reference.mjs)
