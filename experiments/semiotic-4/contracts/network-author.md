# Network layout goals for authors

An author describes what a reader needs to do. A Rust solver compares drawings of the same data, reports what each goal costs, and returns the best drawing it evaluated for the chosen weights. The same request runs in a browser, in the native process, and in the offline review. These are Semiotic 4 experiment inputs. [Try the examples](../examples/network-author/README.md) · [Machine-readable input schema](network-author.schema.json)

`mountSankey` paints the selected forward scene on Canvas. Each node is a rectangle and each forward link is a straight stroke whose width follows its value. The plot is one tab stop; arrow keys and the pointer inspect nodes and links. Circular returns, orientation, alignment and flow particles remain outside this mount. [Initial nodes and pushes](chart-updates.md)

## Opening a network before its rows arrive

A retained network can receive edges before nodes, or an authored candidate ID and measures before a ranking pool. Its snapshot stays `null` until the first valid batch of nodes or candidates. The owner checks options, edge IDs, values and process times as they arrive. It checks endpoint membership once it has nodes. A rejected batch leaves the previous source intact.

Rust callers can use `semiotic4_network::author::try_author_json`. Only `Refusal::Empty` means the source can wait for rows. `Refusal::Invalid` includes malformed input and exceeded limits. The two cases can share the same message. The existing `author_json`, native CLI and browser continue to report text.

## Choose a reading goal

| Author control | JSON key | A reason to use it |
| --- | --- | --- |
| Reduce link crossings | `avoidCrossings` | “I need to follow this handoff across the diagram.” For timed process ribbons this counts proper crossings during their common time interval. For chord it counts alternating endpoint pairs. |
| Keep groups together | `keepGroupsTogether` | “I want to see which activities belong to the same department.” Supply the group on each node. Geometry and ordering can change, group membership stays fixed. |
| Keep links short | `shortenLinks` | “Frequent handoffs should travel less.” Depending on the chart, distance is measured in rows, pixels, or matrix cells from the diagonal. |
| Leave clear space | `leaveRoom` | “I need to distinguish individual marks.” Process Sankey counts ribbons covering unrelated activity bands. A DAG counts centerline obstructions. Circular Sankey counts full return tracks on the more crowded side. A force chart measures missing space between nodes. |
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

The solver orders the lanes, so set `intent` or `options` to say what the order is for. The axis names each lane and its height is 56 pixels unless you give a `plot`. A lane spans the first through the last of its own transfers. One with no transfers keeps its name and draws nothing. Give lanes a `group` to color them and add a legend.

The table lists transfers in order of `startTime`, then lanes. The start and end are the source values, so `format.x` can word them as dates. The narrowest transfer is one pixel wide and the pointer reaches four pixels around it. For amounts too small to compare by width, read the table.

Ribbons are straight and keep one width. Animation, curved ribbons and a vertical time axis are outside this mount. A native snapshot of the same request lists lane anchors instead of times. [Browser checks](../scripts/check-process.mjs)

## Scope of the comparisons

The layered profiles compare every legal row order when the order count fits the budget. On larger inputs the candidate pool includes authored, grouped, connected-neighbor, nearby and sampled orders. The default budget is 512. The maximum is 2,048 evaluated orders with a separate geometry-work limit. `comparison.exhaustive` records the coverage. Each displayed candidate’s `poolIndex` refers to its row in `comparison.metrics`. Group-aware, hierarchy and other specialized drawing modes compare named alternatives and keep their underlying data contracts. The supplied-candidate adapter can rank externally generated drawings with a declared common evidence identity. Its producer owns the measurements.

The time view draws straight, constant-width transfer ribbons and rectangular activity bands spanning the observed incident transfers. Its SVG stores integer ribbon vertices and band rectangles in one coordinate system with a shared positive scale. The checker reads the actual SVG path data and independently recomputes proper crossings and positive-area coverage of unrelated bands. The mathematical claim concerns vector geometry before rasterization. The released ProcessSankey’s curved paths and time-varying mass use the separate reference viewer. A layered DAG uses node-center segments. A weighted Sankey stacks quantities at ports for drawing and uses node-center metrics where specified. Return turns, crossings on entry to exterior tracks, text overlap and human reading speed have their own geometry or measurement requirements. [Original release comparison](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/examples/network-review/README.md)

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
