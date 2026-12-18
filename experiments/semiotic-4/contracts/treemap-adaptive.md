# Finding the smallest share

**Experimental, opt-in, stateless.** Use `tiling: { mode: "adaptive" }` on a treemap to compare layouts for the plot where readers will see them. Omitting `tiling` keeps the original binary layouts and report. The separate [focused strip solver](treemap-optimality.md) retains its exact objective.

## Try the same data with two priorities

```ts
import { mountTreemap } from "@semiotic-experiment/chart-feeds"

const chart = await mountTreemap(element, {
  plot: { width: 600, height: 400 },
  nodes: [
    { id: "root" },
    { id: "housing", parent: "root", value: 110 },
    { id: "transit", parent: "root", value: 92 },
    { id: "schools", parent: "root", value: 70 },
    { id: "parks", parent: "root", value: 41 },
    { id: "arts", parent: "root", value: 1 }
  ],
  intent: { priorities: ["separation", "parts"] },
  tiling: { mode: "adaptive", order: "free", searchBudget: 4 }
})
console.log(chart.snapshot()?.tilingReport)
```

With these weights Arts is 1/314 of the total. Reversing the priorities changes the winning drawing among the same eight candidates.

| First priority | Winner | Arts short side | Worst aspect | Rounded room deficit | Shape cost |
| --- | --- | ---: | ---: | ---: | ---: |
| Separation | Horizontal strips | 13.43 px | 11.31 | 5 px | 1,514 |
| Parts | Windmill, shift 1 | 9.34 px | 7.50 | 9 px | 930 |

The first layout leaves a wider target at the edge. The second improves shape cost and puts Arts inside four other rectangles. Both fall below 18 px. These measurements describe geometry. They establish neither label fit nor how quickly a person can find a mark.

## Request and result

- The [network family limits](network-families.md) apply. Supply one rooted tree with up to 64 nodes, including branches. Put positive integer values through 1,000,000 on leaves only. A missing weight means one. A lone root is itself a leaf.
- Direct `author`, `family` and WASM requests take `kind: "treemap"` and an optional `tiling.viewport` with integer `width` and `height` from 1 through 4096, defaulting to 600 × 400. `mountTreemap` and native snapshot commands take the size from `plot` and reject a nested viewport. Each fractional dimension rounds to the nearest integer for scoring, at least one. The original plot still drives display. The mounted report includes both `plot` for scoring and `displayPlot` for display. Remount to change the scoring viewport. CSS scaling alone keeps the selected plan.
- Free order compares binary trees in the existing sibling orders and two authored-order strip trees. Horizontal strips form rows and vertical strips form columns. Each parent minimizes worst strip aspect for its axis. Set `order: "strips"` to admit only those two trees. Equal layouts with equal traversal count once.
- `searchBudget` counts additional windmill attempts, from 0 to 32, default 16. Each replaces one binary subdivision with four clockwise runs around a central child. Try lighter centers first in breadth-first parent order, four rotations each. Duplicate and rejected attempts consume budget. The three numbers in a windmill name identify the parent and center by zero-based source index and the left rotation by quarter turns.
- The solver uses the existing [intent ladder](intent.md). An explicit `goals` object replaces inferred weights. An empty object selects the first valid base plan. Without intent the defaults are shape 65, room 50, groups 25 and order 10. The report omits the intent receipt when intent was omitted.
- `candidates[ranking.selected]` supplies the selected scene and traversal. `tilingReport` version 1 records the policy, source order, inner extent, base and selected costs, plan identities, attempts, rejections and fallback. `best-compared` refers only to valid unique candidates in this request. Normalized scores depend on the pool. Use raw costs to compare different pools.
- Only leaves paint. Arrow keys follow traversal and the table keeps source order. The chart commits a fresh layout on each successful push or reset. Adaptive mounts swap rectangles atomically even if animation was requested. Refused updates keep the prior revision. The only supported continuity setting is `"off"`. Retained plan refitting remains future work.

The root spans 564 × 364 logical units at (18, 18) in a 600 × 400 scene. Score the 94% × 91% interior in physical plot pixels. Grid boundaries use 44 fractional bits and a windmill root uses 36. Each accepted tree checks sibling coverage and disjointness, containment, mass totals and root-relative shares. Absolute share error is at most 10⁻⁹ and relative error at most 10⁻⁵ before scene serialization. A rejected windmill leaves the base plans available. An empty base pool fails the request.

## Replay from the experiment directory

```sh
cargo build --locked --release -p semiotic4-network
npm --prefix packages/layout-feed run build
node scripts/pack-treemap-adaptive.mjs
node scripts/check-treemap-adaptive.mts > target/treemap.jsonl
node graduation/native.mts . treemap
```

Open `target/treemap-adaptive.html` locally. The [example source](../examples/treemap-adaptive.html) compares the complete pool, the base pool and ordered strips. The JSONL runner checks release native and WASM bytes, deterministic replay, the author schema and frozen legacy outputs at `bde4a0182`. Its nested Flare measurements supplement the focused scorecard. They have no protected promotion threshold yet.

The companion math-lab checker `verification/network/check_treemap_adaptive.py` reads the JSONL and rebuilds each plan independently. Its witnesses are reconstructed from the request and checked against the serialized scenes. Formal refinement, retained continuity, an extended holdout and approval of a new protected baseline remain open.
