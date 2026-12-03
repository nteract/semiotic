# Time-coordinate geometry reference

For a mounted chart, use `mountWaterfall` for cumulative changes and `mountScatterplot` for individual time/value observations. This older example exercises the low-level v3 geometry comparison. [Ordinary charts with initial data and push updates](../../contracts/chart-updates.md)

The waterfall shows cumulative changes in arrival order. Each rectangle begins at the previous ending balance. When a reading leaves the bounded window, its change moves into the starting balance. In the swarm, each circle represents one reading at its actual time and value. Category selects its color, and coincident observations can overlap. These follow Semiotic 3’s realtime XY scene builders. [Waterfall builder](../../../../src/components/stream/xySceneBuilders/waterfallScene.ts) · [Swarm builder](../../../../src/components/stream/xySceneBuilders/swarmScene.ts)

```js
import { createTimeChart } from "@semiotic-experiment/chart-feeds/time"

const chart = await createTimeChart({
  chart: "waterfall", capacity: 6, plot: { width: 380, height: 175 },
  initialValue: 20, data: [{ id: "opening", time: 0, value: 6 }]
})
chart.push({ id: "refund", time: 4, value: -3 })
const scene = chart.push([{ id: "deposit", time: 7, value: 8 }])
console.log(scene.baseline, scene.marks, scene.rows)
chart.dispose()
```

Pass `chart: "swarm"` to use the same interface for points. The owner accepts finite numeric `time`, a nonempty string `id`, an optionally missing or null `value`, and optional string `category`. Missing values stay in the retained table and contribute no mark or change in balance. IDs must be distinct in each window after its oldest row is evicted. Each accepted batch consumes one revision. A missing initial `data` starts at revision zero, and an explicit array starts at revision one. A rejected batch leaves rows, marks, balance and revision intact. Each owner accepts at most 50,000 retained rows, 50,000 incoming rows per batch, 4 MiB per input and 16 MiB per serialized scene.

**Reconstructing a waterfall.** Opening with the entire input history produces the same marks and starting balance as pushing that history in order through the same capacity. Opening with only the retained tail loses the contribution of the evicted readings. Set `initialValue` to the prior scene’s `baseline` when displaying that tail on its own. For instance, if the opening balance is 20 and an evicted change is +6, the next visible rectangle starts at 26. The corresponding swarm needs only its retained rows.

**Geometry and cost.** The profiles use rightward linear time, linear values and exact unpadded extents. Waterfall extends the time domain by half of the outer distinct intervals, uses midpoints of neighboring valid readings as bar boundaries, and applies a configurable pixel `gap`. It includes zero in its value extent and supports `positiveColor` and `negativeColor`. Swarm supports `radius`, `opacity`, a default `fill`, and a `colors` dictionary keyed by category. Themes, formatter callbacks, arbitrary channel accessors, custom symbols, animation, additional orientations and automatic rounded axes are outside these profiles.

Rust owns the deque, evicted change total, configuration and committed frame in one WASM instance per chart. A batch visits its offered rows and the retained window, and emits a complete scene. Extrema and distinct endpoint neighbors take linear scans. The browser example draws Rust’s coordinates and exposes the original values on hover, keyboard focus and in a table. The test executes the existing TypeScript builders and compares every mark’s geometry and supported styles, including irregular and repeated times, missing values, zero deltas, evictions and category fallback.

## Run the examples and parity check

From `experiments/semiotic-4`, run the following commands with the repository’s development tools available.

```sh
node scripts/build-chart-feeds.mjs
node scripts/pack-time-charts.mjs
node scripts/check-time-chart.mjs
```

Open `target/time-charts/index.html` directly. It embeds the WASM owner, JavaScript and both charts. Use **Push readings** to inspect eviction and **Try a duplicate** to exercise rejection. The browser check supports `STREAM_BROWSER=chromium`, `firefox`, and `webkit`. [Example source](./index.html) · [Differential and browser checks](../../scripts/check-time-chart.mjs)
