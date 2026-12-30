# Network layout goals for authors

An author describes what a reader needs to do. A Rust solver compares drawings of the same data, reports what each goal costs, and returns the best drawing it evaluated for the chosen weights. The same request runs in a browser, in the native process, and in the offline review. These are Semiotic 4 experiment inputs. [Try the examples](../examples/network-author/README.md) · [Machine-readable input schema](network-author.schema.json)

On browser mounts and native snapshots, set `nodeLabels: true` to name tree, orbit, packed circle, treemap, chord and Sankey marks. Packed circles and treemaps label leaves. Names that cannot fit remain available in the table. Use `colorByDepth: true` on hierarchies to give each level a palette color. Explicit fill rules take precedence. These display options belong on the view.

`mountSankey` draws horizontal or vertical flows, with optional circular returns. Arrow keys and the pointer inspect nodes and links. [Initial nodes and pushes](chart-updates.md)

### Aligning flows

On `mountSankey`, a native Sankey or the `sankey` and `circular` author inputs, choose either explicit layers for every node or `nodeAlign`. The default `"left"` keeps the inferred columns. `"right"` moves nodes as late as the forward and return constraints allow. `"center"` takes the midpoint of each feasible interval, rounding down. `"justify"` moves sinks toward the last column while keeping nodes with forward outputs in their original columns. Return targets must stay at or before their sources. In vertical views the same choices run from top to bottom.

On browser and native views `edgeColorBy: "gradient"` blends the source and target colors along the flow axis, including a full return rail. Each overflow stub fades from its own endpoint color. The light palette supplies distinct colors if the theme is omitted. An explicit edge stroke or inherited data-state treatment takes precedence. See [endpoint styles](theming.md#style-sankey-flows-by-endpoint).

## Naming nodes

Use `label` on each node when the source already has the name you want to
show. To derive names as data arrives, pass a `nodeLabel` function in the
third argument to `mountTree` (including clusters), `mountOrbit`,
`mountCirclePack`, `mountTreemap`, `mountChord` or `mountSankey`.

```js
const nodes = [{ id: "all" }, { id: "nw", parent: "all", value: 24 }]
const names = { all: "All depots", nw: "Northwest", se: "Southeast" }
const nodeLabel = node => names[node.id] ?? node.label ?? node.id
const tree = await mountTree(host, { nodes }, { nodeLabel })
tree.push({ id: "se", parent: "all", value: 18 })
```

The function receives a read-only node on admission, including pushes and
resets. Return nonempty text. A bad name rejects the batch. Links, pins
and selections keep using the ID. The full text stays in the table and
keyboard reading even when the name would collide or run off the plot.
With a callback, names draw by default. Set `nodeLabels: false` to keep
only the reading and table names.

For a portable snapshot, save the names with the data before serialization.
Include all the nodes in the edition you intend to export.

```js
const snapshot = {
  kind: "tree", nodeLabels: true,
  nodes: nodes.map(node => ({ ...node, label: nodeLabel(node) }))
}
```

## Opening a network before its rows arrive

A retained network can receive edges before nodes, or an authored candidate ID and measures before a ranking pool. Its snapshot stays `null` until the first valid batch of nodes or candidates. The owner checks options, edge IDs, values and process times as they arrive. It checks endpoint membership once it has nodes. A rejected batch leaves the previous source intact.

Rust callers can use `semiotic4_network::author::try_author_json`. Only `Refusal::Empty` means the source can wait for rows. `Refusal::Invalid` includes malformed input and exceeded limits. The two cases can share the same message. The existing `author_json`, native CLI and browser continue to report text.

## Choose a reading goal

| Author control | JSON key | A reason to use it |
| --- | --- | --- |
| Reduce link crossings | `avoidCrossings` | “I need to follow this handoff across the diagram.” For timed processes this counts crossings of the straight reference lines during their common time interval. For chord it counts alternating endpoint pairs. |
| Keep groups together | `keepGroupsTogether` | “I want to see which activities belong to the same department.” Supply the group on each node. Geometry and ordering can change, group membership stays fixed. |
| Keep links short | `shortenLinks` | “Frequent handoffs should travel less.” Depending on the chart, distance is measured in rows, pixels, or matrix cells from the diagonal. |
| Leave clear space | `leaveRoom` | “I need to distinguish individual marks.” Process Sankey counts reference ribbons covering unrelated activity rectangles. A DAG counts centerline obstructions. Circular Sankey counts full return tracks on the more crowded side. A force chart measures missing space between nodes. |
| Keep the starting order | `keepOrder` | “This is an order my audience knows.” Penalize movement from the input row order or inversions among the original siblings. This is also useful when the author supplies the previous order as the starting point. |
| Balance shapes | `balanceShapes` | “I need to compare area marks.” Prefer less elongated treemap rectangles with the same encoded areas. |

Read the result’s `measures` map to discover the goals and units available on that chart. For example a matrix already eliminates line crossings, so the API rejects a crossing goal on a matrix. Each returned candidate has the raw values under `metrics`. [Chart-by-chart inventory, engine ownership and protected data](network-families.md)

## Switches and weights

Omit `goals` to use the chart defaults. In an explicit `goals` object a missing key or `false` has weight zero, and `true` has weight 100. Any integer from 0 to 100 is valid. An empty object chooses the authored candidate. A binary switch expresses a preference. To require a route on a particular side, use the route setting that enforces it.

For a handoff diagram where department grouping matters half as much as following a path, use the following settings.

```json
{
  "goals": {
    "avoidCrossings": true,
    "keepGroupsTogether": 50
  }
}
```

A weight acts on the observed range for that measure. For each goal, the best candidate has normalized cost 0 and the worst has cost 10,000. Intermediate values scale linearly and round down. A constant measure contributes zero. The solver sums each normalized cost times its weight. Equal totals use the raw costs of the positively weighted goals in schema declaration order, then the first candidate. The full raw ranges are in `ranking.ranges`.

Moving a slider leaves the candidates and ranges fixed. Increasing one weight can only maintain or improve that goal’s normalized cost in the winning drawing. The proof follows from comparing the two winners at their old and new weights. Changing the graph, search budget or routing constraints can change the set of candidates or their ranges, so compare raw values when comparing different requests. A drawing can win for several settings. [Weighted preference theorem](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/network/AuthorGoals.lean)

## Say what readers need

An author often knows what the reader must see and not what weight that deserves. Such an author states an order of reader needs in place of `goals`.

```json
{
  "intent": { "priorities": ["groups", "connections"] }
}
```

The engine turns the order into goal weights: 100 for the first need that has a goal on this chart, then 50, 25, 12, 6, 3 and 1. Goals under one need keep the proportions of the chart's defaults. Goals nobody mentioned keep theirs one step below the last stated need, so a force chart still leaves room when the author spoke only about groups. The chosen weights are in `ranking.weights`. Copy them into `goals` to tune by hand, and the drawing is the same.

| Reader need | Goals it sets |
| --- | --- |
| `connections`, `flows`, `hierarchies` | `avoidCrossings` and `shortenLinks`, on a chart whose links carry that reading |
| `groups` | `keepGroupsTogether` |
| `separation` | `leaveRoom` |
| `sequences` | `keepOrder` |
| `measurements`, `parts` | `balanceShapes` |

The result gains an `intent` member that reports each need: the weights it set, the raw measures of the chosen drawing beside the best and worst in the pool, and whether the need got the best value or traded some of it. A need the chart shows without a goal is `fixed`. A need the chart cannot show is `absent`, with the reason. A `goals` object in the same request stands, and the report marks each need `overridden`.

An exact profile, whose `kind` ends in `-optimal`, proves its result for the prices in its request. Intent chooses no price there. Its report lists the prices in force beside each need, their measures and the bound the profile proved. The supplied-candidate adapter does not accept `intent`. [Reader intent: the request, the report and the limits of the ordering](intent.md)

## Returning links

Use `kind: "circular"` with ordinary nodes and directed edges. Authors can supply stages as `layer` on every node. If stages are omitted, Rust uses Semiotic’s weighted feedback-order heuristic and compacts forward links into columns. Self-links and links back to or within a stage return outside the main flow. Every record retains its source, target, ID and value. A forward ribbon and a return of the same value use the same width scale.

```json
{
  "routing": {
    "side": "both",
    "maxFullLinks": 4,
    "minValue": 2,
    "gap": 9,
    "sides": { "recoat": "top" }
  }
}
```

The example draws continuous paths for up to four of the strongest returns of value two or more. Other returns are drawn twice, as a fade leaving the source and a matching fade entering the target. Selecting either end highlights its partner. With no count or value cutoff, every return is continuous. Zero full links makes all the returns paired fades. The cutoff applies to returning links only.

With both sides available, the router accounts for distance to endpoints and space already reserved by overlapping returns. A per-link side assignment takes precedence. A conflicting single-side setting is rejected. On each side, nonoverlapping horizontal spans can reuse a track. The densest column gives the number of tracks the assigned full links must use. This certifies the track count for the chosen sides and spans. The choice of sides is a heuristic, and the physical height also depends on ribbon widths and the gap. [Routing algorithm and proof](network-returns.md)

In **Rework and inspection** the default goals remove two forward crossings, with three return tracks above and one below. Set `{"leaveRoom":100,"avoidCrossings":20}` to use two tracks on each side. One forward crossing remains. Both settings show four complete returns and six paired fades, so the difference comes from the reading preferences.

## Following transfers through time

Use `mountProcess` when readers need to know when something moved as well as how much. Each node is a lane. Each edge has an integer `startTime` before its `endTime` and crosses from one lane to another between them. Its width follows `value`.

```js
import { mountProcess } from "@semiotic-experiment/chart-feeds"

const orders = await mountProcess(element, {
  title: "Orders on the floor",
  nodes: [{ id: "orders", label: "Orders" }, { id: "pick", label: "Picking" }, { id: "pack", label: "Packing" }],
  edges: [
    { id: "wave-1", source: "orders", target: "pick", value: 40, startTime: 0, endTime: 4 },
    { id: "wave-2", source: "pick", target: "pack", value: 38, startTime: 5, endTime: 9 }
  ]
}, { format: { x: minute => minute + " min" } })
orders.push({ edges: [{ id: "wave-3", source: "orders", target: "pack", value: 6, startTime: 6, endTime: 12 }] })
```

In this example, Picking receives 40 orders at minute 4. It sends 38 at minute 5. The solid band grows to 40 and shrinks to two. During the journey to Packing those 38 belong to the curved ribbon. A station that runs out has a gap until more orders arrive. An idle station keeps its label. Give lanes a `group` to share a color, including on outgoing ribbons.

**Opening stock is inferred.** Each lane starts with the smallest amount that can cover every departure. The example starts Orders at 40. After the push the chart revises that estimate to 46. An arrival is available for a departure at the same instant. A one-pixel join marks an immediate pass-through. The short caps outside the first and last ticks show opening and remaining stock. The default plot budgets 56 pixels per lane in total and shares the space according to peak stock.

Hover the solid band to read the amount held at that time. Keyboard focus gives opening, peak and closing stock. The table keeps transfer rows in departure order followed by lane totals, where a lane's value is the larger of the incoming and outgoing totals. The lane's time columns span its incident transfers. In `semanticScene()`, `row.details.inventory.levels` gives pairs of time and stock after all events at that time. Use `format.x` to word times as dates. A pointer can reach four pixels beyond a thin transfer.

[Browser checks](../scripts/check-process.mjs) cover the curve hit test, resize and live updates. [Native comparisons](../scripts/check-chart-answers.mjs) check painted colors, profiles and inventory. The native SVG has accessible labels on transfers. Its table keeps the original node keys, with timed links in `details.relationships`. Pass `orientation: "vertical"` for time increasing downward with labels on the left. Use `format.y` for these times. Set `taper` from 0 to 1 to remove that fraction of the width by arrival. At 0.6, a transfer starts at full width and arrives at 40% width. This changes only the drawing and its hit region. Read amount from the departure width or the table. Both orientations support [flow particles](animation.md#complete-scenes) in a browser.

### What the inventory layout optimizes

The [Rust plan](../crates/network/src/process_inventory.rs) reserves a quarter of the plot height for space between lanes. The remaining height is proportional to each station's peak, including simultaneous arrivals before departures. That gives the largest common thickness per unit that fits these fixed lanes. At each event the planner packs the connections in opposite-lane order and can slide the stack within the unused height. Across each continuous stretch of stock it minimizes the sum of absolute vertical shifts of the retained blocks, in whole units.

The sweep starts and ends horizontally. Its vertical displacement at fraction `t` of the elapsed time follows `3t² − 2t³`. With the default zero taper the distance between the sides is constant, so a slice perpendicular to time measures the amount in flight. Taper uses the same cubic fraction to reduce width. The optimization applies to the centerline. For fixed endpoints this sweep minimizes integrated squared vertical acceleration over finite, continuously differentiable piecewise cubic paths with rational data and horizontal end tangents. The math lab's `ProcessInventory.lean` models the balances, placement and sweep. Pixel rounding, the choice of spacing and human readability are outside that model.

## Scope of the comparisons

The layered profiles compare every legal row order when the order count fits the budget. On larger inputs the candidate pool includes authored, grouped, connected-neighbor, nearby and sampled orders. The default budget is 512. The maximum is 2,048 evaluated orders with a separate geometry-work limit. `comparison.exhaustive` records the coverage. Each displayed candidate’s `poolIndex` refers to its row in `comparison.metrics`. Group-aware, hierarchy and other specialized drawing modes compare named alternatives and keep their underlying data contracts. The supplied-candidate adapter can rank externally generated drawings with a declared common evidence identity. Its producer owns the measurements.

The lane-order comparison uses straight, constant-width reference ribbons and rectangular activity envelopes. The reference SVG keeps integer vertices under one positive scale. The clearance checker scores that drawing. Its crossing counts do not describe the curved paths that Canvas and the native SVG draw from `scene.inventory`. A layered DAG uses node-center segments. A weighted Sankey stacks quantities at ports for drawing and uses node-center metrics where specified. Return turns, crossings on entry to exterior tracks, text overlap and human reading speed have their own geometry or measurement requirements. [Original release comparison](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/examples/network-review/README.md)

## Run a request

Run these commands from `experiments/semiotic-4`. Replace the input file with your own graph or hierarchy and reuse the same `goals` object across charts that expose those measures.

```sh
cargo build --release --locked -p semiotic4-network
mkdir -p target
jq '.[] | select(.id == "return-work") | .input' fixtures/network-author/flows.json > target/author-input.json
target/release/semiotic4-network author < target/author-input.json > target/author-result.json
jq '.candidates[.ranking.selected] | {metrics, order, routing}' target/author-result.json
```

The author schema describes accepted input shapes. Native checks additionally validate IDs, ranges, graph topology, side overrides and candidate identities. The browser uses the same Rust solver. [Request corpus](../fixtures/network-author) · [Standalone browser build and controls](../examples/network-author/README.md)

The lab’s goal checker records the input and native output digests for each reviewed weight setting. The return-track and process-clearance checkers exercise real route witnesses, SVG geometry and falsified examples.

For offline replay, prepare the pinned runtime workspace in the math lab and run its checkers. [Lab setup](https://github.com/nteract/semiotic-math-lab#reproduce-the-laboratory) · [check_author_goals.py](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/network/check_author_goals.py) · [test_return_tracks.py](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/network/test_return_tracks.py) · [test_process_clearance.py](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/network/test_process_clearance.py)

For fixed prices, global bounds and independently replayable process lane orders, see the [process Sankey optimality experiment](process-optimality.md).

For circular and forward Sankey, DAGs, ordered graphs, hierarchical layouts, and force/orbit clearance, see [network layout optimality](network-optimality.md).
