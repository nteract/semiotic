# Event time and windowed values on a line chart

The ordinary `mountLine` accepts initial rows, subsequent pushes, or both. Set `eventTime` when observations arrive out of timestamp order. Set `aggregate` when each plotted point should summarize a time interval. The Rust owner applies both settings to initial and pushed rows in arrival order.

## Recovering a connection

Use `createLineReplay` from `@semiotic-experiment/static-host` when the producer can replay an immutable ordered log. Give the stream a new identity if its history or initial request changes. Start from the same initial data and options each time.

```js
import { createLineReplay, mountLine } from "@semiotic-experiment/static-host"

const chart = mountLine(element, { capacity: 120, eventTime: { lateness: 5000 }, animation: false })
const reader = await createLineReplay(chart, "meters:7")
await reader.apply({ stream: "meters:7", offset: 1, op: "push",
  rows: [{ id: "a", x: 1000, y: 3 }, { id: "b", x: 8000, y: 6 }] })
chart.select("a")
const checkpoint = reader.checkpoint()
```

Keep the same reader across a socket reconnect. Request `reader.offset + 1`. Await each delivery before requesting another. A previously accepted offset returns `"duplicate"`, even if the sender changed its payload. Never reuse an accepted offset for a correction. A gap, overlapping write, invalid batch or different stream rejects without advancing the cursor. Retry a rejected batch at the same offset. Use this reader as the only data writer.

For a cold restart, mount a fresh chart and pass the saved checkpoint as the third argument. Replay from offset 1 including each flush and replacement. The reader restores the selected ID when it reaches the saved offset. Wait for `reader.recovered` before showing the recovered answer or saving another checkpoint. If the saved ID cannot be selected at the checkpoint, recovery fails. Discard that chart and restart with the matching request and log. No rows are stored in the checkpoint. Visible marks alone cannot reconstruct held events, closed windows or the ordering boundary. If the log is incomplete, fetch the missing prefix or restart from a complete authoritative snapshot under a new stream identity.

Use `op: "replace"` with the complete corrected input in arrival order to start a fresh ingestion generation. Supply stable IDs on every row. A surviving selection follows its ID. Eviction clears it. Replacement recalculates the watermark and late count from that input. Use `op: "flush"` without rows only at an actual ordering boundary. A network disconnect alone should leave the tail held. Start replay with presentation active. If presentation pauses while restoring the checkpoint, resume it and retry the same offset. The reader remembers an in-flight write so the retry can select the point without adding the batch twice.

The [packed browser exercise](../scripts/check-mounted-line-ingestion.mjs) cuts off a local HTTP response during a correction. The client requests offset 2 again, ignores the overlapping first batch and keeps the corrected reading selected. A separate cold replay checks a held event, a late arrival, a replacement, a flush and eviction.

For a dashboard, save the [linked checkpoint](interaction.md#reopening-linked-charts) alongside the line checkpoint at the same accepted boundary. Rebuild each chart from the consistent source before reattaching the group. A truncated response must leave the previous checkpoint intact. The [four-view exercise](../scripts/check-linked-recovery.mjs) retries from offset 1 after a cold restart, restores a selected transfer and follows its corrected sender across three other views.

### When the log has expired

A gap does not tell you whether history is gone. Retry a broken response at the first missing offset. If the producer confirms expiry (for example, HTTP 410), obtain a **complete new initial dataset** under a fresh stream identity. The producer and client must agree that the next delivery for this identity starts at offset 1.

```js
const snapshot = { stream: "meters:8", rows: [
  { id: "a", x: 10000, y: 18 }, { id: "b", x: 18000, y: 20 }
] }
const first = await reader.resync(snapshot)
// first is { stream: "meters:8", offset: 0, selected: null }
await reader.apply({ stream: reader.stream, offset: 1, op: "push",
  rows: [{ id: "c", x: 24000, y: 14 }] })
```

- Keep the same fields, series, scale and ingestion settings. Use complete observations in arrival order, including the tail awaiting release. An empty array starts an empty stream. Never infer the snapshot from pixels, a table page, aggregated windows or a partial response.
- The new stream replaces the line in place. The chart clears selections, previews and authored notes even when a new observation reuses an old ID. Its live region announces the change. Use a same-stream `replace` for a correction that should preserve the reading.
- A rejected snapshot leaves the old stream and cursor in place. Wait for any preceding write, resume a paused presentation and retry with valid rows. Deliveries and snapshots require distinct string IDs within each batch, including rows that would be discarded as late. The reader refuses any stream name it has already used.
- Save the new initial rows alongside the new log at the producer. After resync, `recovered` describes the **current stream**. For a cold restart, mount those initial rows, use the new checkpoint and replay that stream from offset 1. The old history and its selections have been abandoned.

For a linked dashboard, [stage a complete replacement](interaction.md#replacing-a-linked-dashboard) from the same snapshot. Keep the old cursor and dashboard until the replacement succeeds. Start the new log at offset 1 only after acceptance. The [packed line check](../scripts/check-mounted-line-ingestion.mjs) compares the held tail, late count and selection after cold replay in SVG and Canvas. The [four-view check](../scripts/check-linked-recovery.mjs) exercises HTTP expiry and a reused transfer ID.

## When a value changes

Use `curve: "stepAfter"` for counts that hold until a known change. If a station opens with 12 bikes and receives six at minute 10, the count at minute 7 is still 12.

```js
const bikes = mountLine(element, {
  curve: "stepAfter",
  data: [{ id: "Opening", time: 0, value: 12 }, { id: "Delivery", time: 10, value: 18 }]
})
await bikes.ready
await bikes.push({ id: "Rentals", time: 20, value: 15 })
```

| Curve | Where the change from 12 to 18 occurs |
| --- | --- |
| `linear` (default) | Gradually between minutes 0 and 10 |
| `stepBefore` | At minute 0 |
| `step` | At minute 5 |
| `stepAfter` | At minute 10 |

Each path follows the displayed order within its series. A missing coordinate breaks it. Bends add no selectable points or table rows. With `sort: "x"`, equal times keep their input order. A step between equal times is vertical. The optional `direction` arrow requires a linear path.

## Smooth curves and direct labels

`monotoneX` limits overshoot along x. Use `monotoneY` for the mirrored case. `cardinal` and `catmullRom` pass through the observations, while `basis` smooths the path away from the interior points. Curves restart after a gap. Two readings make a straight line. All marks, table entries and links keep the original measurements.

```js
import { mountLine, zonedTime } from "@semiotic/static-host"

const start = Date.parse("2026-11-01T06:00Z")
const inventory = mountLine(element, {
  curve: "monotoneX", directLabel: true, sort: "x",
  series: ["Station", "Park"], fillArea: ["Station"], areaOpacity: 0.2,
  units: { x: zonedTime("America/Chicago", start, start + 86400000) },
  data: [
    { id: "a", series: "Station", x: start, y: 12 },
    { id: "b", series: "Station", x: start + 1800000, y: 18 },
    { id: "c", series: "Station", x: start + 5400000, y: 15 },
    { id: "d", series: "Park", x: start, y: 8 },
    { id: "e", series: "Park", x: start + 5400000, y: 10 }
  ]
})
await inventory.ready
```

Set `fillArea: true` to fill each series independently to zero. A list selects names from `series`. Opacity defaults to 0.3. For stacked totals, use the stacked area chart. The direct label picks the largest drawable x for each series, including across gaps. Ties keep the first reading. Use `directLabel: { position: "start", fontSize: 12 }` for the smallest x. Labels use a separate margin and replace the legend unless you also set `legend: true`.

The two later Station readings show 01:30 with offsets −05:00 and −06:00. `zonedTime` freezes the browser or server’s time rules for up to ten years. Pass `undefined` as the zone to use its local zone. The request stores the offset and transitions so native exports reproduce those labels. Provide an interval that covers upcoming pushes. Outside it, or for fractional milliseconds, the chart shows epoch milliseconds. Use a fresh request to extend the interval. Raw coordinates stay in epoch milliseconds.

## Several regions on one timeline

```js
import { mountLine } from "@semiotic-experiment/static-host"

const sales = mountLine(element, {
  series: ["North", "South"], seriesField: "region", sort: "x",
  data: [
    { id: "n1", region: "North", time: 1, value: 7 },
    { id: "s2", region: "South", time: 2, value: 6 },
    { id: "n2", region: "North", time: 2, value: null },
    { id: "n3", region: "North", time: 3, value: 5 }
  ]
})
await sales.ready
await sales.push({ id: "s1", region: "South", time: 1, value: -2 })
```

The refund sorts before the second sale in South. North has two points separated by a gap. To hide a region, pass the other rows to `setData`. The declared series list stays, so each region keeps its color. Use distinct IDs across the table. The capacity counts arrivals across all regions. Without `seriesField`, the key comes from each row’s `series` field.

A missing `y` keeps its time and sorts with the readings around it. A late reading joins the run on its side of the gap, and no path passes over the missing observation. A row with no `x` has no time to sort by, so it stays where it arrived and readings do not move across it. Semiotic 3 sorts each run between gaps separately and leaves a late reading after the gap. [The converter](v3-react-profile.md#choosing-the-same-order) keeps that picture for a converted chart. [Combined replay](../scripts/check-line-canvas.mjs)

Automatic direction and fitted annotations require a single series.

## Windowing one or more lines

**Source rows.** A flat observation can supply `{x,y}` or `{time,value}`. The presence of `x` and `y` takes precedence on each axis, including an explicit null that marks a gap. Choose other fields with `xField` and `yField`. Numeric strings are accepted, and x can also be a JavaScript Date, an ISO calendar date, or an ISO timestamp with a timezone. A provided string `id` is preserved. An omitted ID becomes `@semiotic:line:<index>`, using the zero-based source position among accepted rows. Use distinct authored IDs outside this generated sequence when mixing both forms. Failed pushes preserve the next index. A successful `clear()` restarts it at zero. The lower-level static owner still expects normalized, identified rows.

```js
import { mountLine } from "@semiotic-experiment/static-host"

const chart = mountLine(element, {
  title: "Sensor load",
  axes: { x: { label: "Time (ms)" }, y: { label: "Mean load" } },
  eventTime: { lateness: "2s", latePolicy: "drop" },
  aggregate: { window: "tumbling", size: "10s", stat: "mean", retain: 60 },
  data: [{ id: "sample-1", x: 1000, y: 60 }]
})

await chart.push([{ id: "sample-3", x: 8000, y: 90 }, { id: "sample-2", x: 7000, y: 30 }])
const frame = await chart.flush()
// frame.scene.rows[0] has x=5000, y=60 and window.count=3.
chart.dispose()
```

**Ordering.** The chart holds observations until their time is at or before the largest time seen minus `lateness`. Equal timestamps keep their arrival order. `flush()` releases the tail and establishes an ordering boundary at its largest timestamp. Subsequent older observations increment `scene.ingestion.lateCount`. The default `drop` policy discards them. The `keep` policy releases them immediately, so the raw line may turn back. A missing timestamp on a raw observation passes through to the usual line omission handling.

**Aggregation.** Tumbling windows partition the time axis into intervals aligned to zero. Hopping windows overlap and advance by `hop`. For example, `{ window: "hopping", size: "1m", hop: "15s", stat: "max" }` includes an event at 30 seconds in the four minute-wide windows beginning at −15, 0, 15 and 30 seconds. Each window includes its lower endpoint and excludes its upper endpoint. The displayed point sits at the midpoint. Its optional `window` field gives the start, end, observation count and partial status. The window also records the minimum and maximum released input values in `sampleRange`, independently of the plotted statistic. Pointer and keyboard tooltips and the data table show that range. The chart-answer API can use it to check any or all contributing samples against a strict threshold. [Window threshold questions](chart-communication.md#did-a-sample-in-this-window-exceed-a-threshold)

The supported statistics are `mean` (default), `sum`, `min`, `max` and `count`. Each uses events with finite numeric `x` and `y`. A window stays partial until a released observation reaches its upper edge. `retain` caps the number of most recent windows by their start time. `capacity`, when set, also caps displayed rows. Both modes accept numeric milliseconds and the existing duration grammar such as `"500ms"` or `"1m 30s"` at the JavaScript entry point.

### Which region gets each reading?

Use one event clock across regions. A new high timestamp from South can release buffered readings from North. IDs must be unique across the ledger. Each window keeps separate statistics, sample ranges and contributors by series.

```js
const byRegion = mountLine(element, {
  series: ["North", "South"], seriesField: "region",
  eventTime: { lateness: 2 },
  aggregate: { size: 10, stat: "sum", retain: 2, contributors: true },
  data: [
    { id: "n", region: "North", x: 12, y: null },
    { id: "s", region: "South", x: 11, y: 0 }
  ]
})
const { scene } = await byRegion.flush()
```

South has a measured zero. North has an explicit gap because it supplied a time and no value in an otherwise empty interval. Gaps have no counted members. No points are synthesized for silent regions. Named window IDs include the series, for example `window:10:South`. The single-line ID remains `window:10`.

`retain` counts distinct window starts across the chart. `capacity` counts displayed rows and must fit at least one row per declared series when aggregating. Eviction removes the entire oldest start. Even with `latePolicy: "keep"`, late arrivals cannot rebuild an incomplete total at an evicted start. A hopping observation can still contribute to newer retained windows.

Pass `series: "region"` to `traceWindows` with the same arrivals and lateness. To hide a region, replace the data and replay the visible rows using the same declared series order. Trace the filtered ledger. [Combined replay and recovery test](../scripts/check-live-dashboard.mjs)

### Which window owns a boundary observation?

For an admitted observation with a time and value, a tumbling grid counts it once. A hopping grid counts it once in each interval whose reported bounds satisfy `start <= time && time < end`. A timestamp exactly at the right edge therefore belongs to the next tumbling window. These rules apply to released observations, before the retention limit discards old windows. Consumers can check the assignment against `details.window` in a semantic row.

The Rust owner computes each start from its integer grid index and the hop. An integral number of hops ends at the corresponding indexed edge. For other widths the end is the start plus the requested width. Both endpoints are the binary64 numbers actually exposed to readers. For example, with `size: 0.1`, the timestamp `0.6` belongs to `window:0.5`, whose right edge is `6 * 0.1` (`0.6000000000000001`). An observation at that edge belongs to the next window. Integer milliseconds are convenient when a particular decimal boundary must be exactly representable.

The owner rejects unrepresentable grids with `unrepresentableWindow` and rolls the batch back. This includes a required index outside the safe integer range, indistinguishable adjacent starts in the visited windows, or a nonfinite endpoint. The [Lean proofs and replay instructions](https://github.com/nteract/semiotic-math-lab/tree/77e20479e06a302164c94f52c32095f91eccaf52/experiments/semiotic-4/verification/window-ownership) specify the assumptions for half-open membership and count conservation. CI checks native and WASM results against an independent scan. Floating-point sums and means have separate numerical behavior.

### Following a window to its observations

Set `contributors: true` in `aggregate` to keep the IDs behind each window. A window then has `sourceIds`, in the order they were counted, in `scene.rows` and in the details of its semantic row. The plotted line and every statistic stay the same. [`linkCharts`](interaction.md#cross-highlighting-by-source-record) reads these IDs without a mapping, so pointing at a window marks its observations in the other charts. A line that generated its own IDs still needs a mapping.

The observations that no window counted are not in the chart. `traceWindows` reads them from your ledger and says why each was left out.

```js
import { readTrace, traceWindows } from "@semiotic-experiment/communication"

const { scene } = await chart.push([])
const trace = traceWindows(samples, { scene, time: "x", value: "y", aggregate: "mean", unit: "ms", revision, lateness: 2000 })
readTrace(trace).follow("sample-2") // Its value and window, or the reason below
```

| Reason | The observation |
| --- | --- |
| `missingValue`, `missingTime` | Has no value, or a value and no time |
| `held` | Waits for later arrivals or a flush. It has not been counted yet |
| `late` | Falls inside a drawn window and was dropped, because it came after that time was released |
| `noWindow` | Falls inside no drawn window. Its window passed the `retain` limit, or it was dropped and nothing else fell there |

* `aggregate` and `lateness` repeat the line's own settings, with `lateness` in milliseconds. The trace refuses a ledger that disagrees with the chart on a counted record, a total, the latest time, or the number held. Read `scene` and the ledger at the same moment. While an animation is paused, `push([])` can be ahead of the picture.
* A hopping window shares its observations with its neighbors. `follow` then returns every window in `groups`, and `group` only when there is one. Such a trace links charts as usual. It cannot be [joined](continuity.md#following-a-total-to-its-records) into a larger total or have a `rest`, since a record would count twice.
* A trace of tumbling sums works in [`explainTotalChange`](chart-communication.md#explain-a-change-in-totals). A replayed ledger can show that a late record moved a window's lead.
* Every observation needs a distinct ID while its ID is held or in a drawn window. A repeat rejects the push with `duplicateId`, and so does a retry that arrives too late to be counted, which would otherwise be dropped and raise the late count for a record the chart already has. The windows together name up to 50,000 IDs, counting one again in each window that holds it. Beyond that the push is refused with `tooManyContributors`, so set `retain`. Answers and tables leave the IDs out. The frame includes them, so keep it private if its readers should not see them.

**Reading progress.** `chart.push([])` returns the current frame. Its `scene.ingestion` fields report held events, late arrivals, the largest event time seen by the reorder buffer, and the last release boundary. A rejected batch preserves the displayed rows, pending observations and all window statistics. `clear()` resets the plot and those counters together. The owner supports up to 50,000 held events, 50,000 retained windows, and 1,000 hopping windows per observation.

**Current coverage.** Session windows, percentile or distinct sketches, uncertainty bands, idle advancement, future-clock checks, and callbacks for individual late observations are open ports from Semiotic 3. Unknown configuration fields fail validation. Direct native JSON requests use numeric milliseconds.
