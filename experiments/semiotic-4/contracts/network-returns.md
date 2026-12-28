# Show returning flows

A circular Sankey can carry several flows back to earlier stages. An author can draw the busiest flows all the way around the drawing and show the remainder as paired fading ends. Every flow keeps its source, target, ID and value. Parallel flows and self-loops retain their individual identities.

On a Sankey mount or snapshot use `routing: {}` to enable returns. Choose `orientation: "vertical"` for top-to-bottom flow. The router's top and bottom sides then correspond to the left and right edges of the plot. A split return has one table row and either end reveals the same transfer.

| Author control | JSON | Meaning |
| --- | --- | --- |
| Return sides | `side` | `both` lets the router choose separately for each flow. `top` or `bottom` keeps the whole return system on that side. The default is `both`. |
| Show up to this many complete returns | `maxFullLinks` | Draw the largest eligible flows continuously. Enter 0 to show two fading ends for every return. Sankey mounts and snapshots default to four complete returns. Raw routing and optimization requests consider all 256 possible links unless given a limit. |
| Smallest value for a complete return | `minValue` | A return with a value below this inclusive cutoff gets two fading ends. Ties at the count limit use ascending link ID. The default admits every positive value. |
| Space between return tracks | `gap` | Clearance between successive horizontal tracks, in drawing units from 1 to 64. Defaults to the graph's `overflowGap` when supplied and otherwise 12. |
| Pin a return's side | `sides` | Map a return ID to `"top"` or `"bottom"`. The pin also applies when that return is shown as two fading ends. A conflicting single-side selection produces a diagnostic. |
| Flow scale | `nodeFlowHeight` | Draw the busiest node's throughput at this height, from 1 to 128 drawing units. All flows use this same scale, including faded ends. The default is 32. |

```json
{
  "side": "both",
  "maxFullLinks": 4,
  "minValue": 2,
  "sides": { "recoat": "top", "recut": "bottom" },
  "gap": 9
}
```

## Side assignment and track packing

The router reserves space for pinned complete links first. It then visits other complete returns in descending order of value, followed by faded returns. For each eligible side it estimates the distance from both endpoint rows to the outer boundary and the amount of return flow already occupying the same columns. A congested side costs more, as does reaching the top from a low row. Equal estimates favor the side with fewer full links and then the top. A faded return reserves no horizontal track. Changes to row order, capacity, weights, pins or threshold can change the estimated best side. The `shortenLinks` measure counts the value-weighted row distance to each selected side as an endpoint-access measure, including returns shown with fading ends.

On each side, continuously drawn returns receive tracks in order of their lowest spanned column. The first available track can be reused once its last column is strictly before the next return's first column. Sharing a column excludes sharing a track, even at a single endpoint. Each track is wide enough for its widest ribbon. Its offset is measured from the outer edge of the node area to the track center. Faded ends leave their actual outgoing and incoming ports, with the same ribbon width and identity as a full link. The two parts occupy a single row in the return table.

## Run the native router

Build `cargo build --release --locked -p semiotic4-network` from `experiments/semiotic-4`. The `author` command takes the chart input and returns candidate drawings with full SVG path geometry. The `returns` command accepts a circular graph, row order and routing preferences to return the track assignment for that specific layout.

```sh
jq '.[] | select(.id == "return-work") | .input' fixtures/network-author/flows.json > target/return-chart.json
target/release/semiotic4-network author < target/return-chart.json > target/return-author-result.json
jq -n --slurpfile chart target/return-chart.json --slurpfile layouts target/return-author-result.json '
  $chart[0] as $c | $layouts[0] as $r |
  {graph:{version:1,kind:$c.kind,nodes:$c.nodes,edges:$c.edges},
   order:$r.candidates[$r.ranking.selected].order,routing:$c.routing}
' > target/return-request.json
target/release/semiotic4-network returns < target/return-request.json > target/return-plan.json
```

`returns` contains one entry for each original return in source order, with its IDs, value, width, mode, side and endpoint columns. A full return names its zero-based track and outward offset. A faded return reports `null` for both and records either `fullLinkLimit` or `belowMinimumValue`. `tracks` reports each track's width and center offset per side. `witnesses` gives a column and the links that force the displayed track count. An empty side has zero tracks and an empty witness.

## What can be proved

For **each selected side and set of full returns**, the horizontal track count is minimal. If three distinct returns are all present at one column, they must occupy at least three different tracks. An actual assignment with three tracks establishes that three suffice, regardless of how any other router might reorder these links on that side. The same reasoning covers singleton spans, parallel links and an empty side. The sum of variable ribbon widths, the side assignment itself and the connections from ports to tracks are further layout objectives.

The checker reconstructs the admitted flow identities, columns, threshold decisions, explicit side constraints, and per-side spans from the graph and selected order. It checks the widths and offsets against the plan. Lean proves that the reported assignment is legal and has minimum track count among **all assignments** of those spans on each side. Nanoda rechecks the exported proofs. The receipt records the input and result hashes.

For offline replay, prepare the pinned runtime workspace in the math lab and run its checkers. [Lab setup](https://github.com/nteract/semiotic-math-lab#reproduce-the-laboratory) · [check_return_tracks.py](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/network/check_return_tracks.py) · [test_return_tracks.py](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/network/test_return_tracks.py)

[Formal interval model](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/network/ReturnTracks.lean) · [Existing NetworkFrame row-order contract](network-layout.md)
