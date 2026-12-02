# Retained scatter updates

At 50,000 rows, the moving-domain scatter transferred 737 bytes for a median single append, down from 5,206,276 bytes for a full scene. The p95 synchronous push fell from 106.1 to 45.9 ms. With the complete HTML table visible, p95 time through two animation frames fell from 265.2 to 218.6 ms. These measurements compare two delivery paths in the same release WASM binary and Canvas host. [Measured cases](stream-updates.sample.json)

## Push and full-scene comparison

Each window starts full. A single update evicts one row. A batch of 16 evicts 16 rows and consumes one revision. In the stable cases the two coordinate values alternate throughout the window. The moving cases set x to the source ID, initialize y to `(id * 71) % 997` and append with y equal to the index in the new stream. The x domain changes on every update. All timings below are milliseconds. Sizes are median uncompressed response bytes.

| Window | Domain | Rows per push | Full / delta bytes | Full / delta synchronous p95 | Full / delta two-frame p95 |
| ---: | --- | ---: | ---: | ---: | ---: |
| 128 | moving | 1 | 12,140 / 715 | 1.6 / 1.0 | 33.5 / 33.4 |
| 10,000 | stable | 1 | 664,662 / 203 | 13.0 / 1.9 | 50.1 / 50.9 |
| 10,000 | moving | 1 | 980,125 / 735 | 14.1 / 3.3 | 66.4 / 49.6 |
| 50,000 | stable | 1 | 3,584,662 / 203 | 95.1 / 33.9 | 264.7 / 199.5 |
| 50,000 | moving | 1 | 5,206,276 / 737 | 106.1 / 45.9 | 265.2 / 218.6 |
| 50,000 | moving | 16 | 5,209,349 / 2,153 | 107.5 / 45.9 | 266.3 / 214.7 |

The 50,000-row rolling single cut response bytes by roughly 7,064× and synchronous p95 time by 2.31×. A 128-row chart was already close to the two-frame measurement floor. At 10,000 rows with stable extrema, less synchronous work yielded similar p95 paint times. The release report contains all 12 cases, nearest-rank p50/p95, native commit and serialization times, and browser WASM commit and output/decode times. [Full report](stream-updates.sample.json)

The full arm disables the optional delta reader and requests a fresh scene after every command. Both arms exercise the public `push(row | rows)` API. The harness checks every revision and the final accessible table row after each push, then checks the complete final mounted snapshots for equality. An independent raw-WASM replay checks every output byte count and final scene hash against the native release binary. The time to generate and validate the initial data, snapshot hashing, and mounting are outside the measured interval. The chart presents synchronously, then waits for two animation frames. This provides a paint opportunity at the browser's refresh cadence. Measuring physical display latency requires separate instrumentation.

## Replay of the original matched M6 harness

The unchanged packed-consumer benchmark uses `dispatch({op:"append", …})` and interleaves a real keyboard selection with each update. The Rust owner serves deltas through this older entry point as well. The TypeScript control uses its existing scene reader. Both arms use the same new Canvas host and complete table. Both check painted points, keyboard selection, revision coherence, 4,096 bounded appends and disposal. These are separate samples from the push comparison. [Original workload](browser-workload.mjs)

| Packed consumer measurement | TypeScript p95 | Rust/WASM p95 | Earlier M6 Rust/WASM p95 |
| --- | ---: | ---: | ---: |
| First usable frame, cold | 41.2 ms | 40.3 ms | 38.9 ms |
| Append through two animation frames, 10,000 rows | 46.7 ms | 46.2 ms | 63.5 ms |
| Append through two animation frames, 50,000 rows | 216.7 ms | 217.3 ms | 282.5 ms |
| Keyboard response, 10,000 rows | 34.0 ms | 34.1 ms | 34.2 ms |
| Explicit full scene read, 50,000 rows | 9.2 ms | 52.8 ms | 53.8 ms |

Total gzip transfer for the packed harness was 10,219 bytes with TypeScript and 177,350 with WASM. The original matched experiment used the same M3 Pro and Chromium version. Separate executions have normal timing variation. The TypeScript arm quantifies the cost of the Rust delivery package. Both static initial data and pushes use the same Rust scene owner in the live chart. A consumer requesting the entire WASM scene on each tick still pays for serialization, copying and parsing. [Earlier M6 report](m6-streaming.sample.json) · [Packed benchmark protocol](browser-protocol.md)

## Remaining costs and scope

Rust indexes only drawable coordinate pairs. On insert or eviction it updates reference counts for the affected coordinates, including repeated extrema. Reading an exact endpoint and each count update costs at most logarithmic time in the number of distinct retained values. The patch carries the appended suffix, drop counts for each ordered projection, selection, and changed axis geometry when needed. A skipped revision or arbitrary edit uses the canonical full scene. Replacing a static array that has an unchanged suffix from the prior window uses the same patch, after validating the entire submitted array.

The existing verified identity kernel uses a contiguous vector. A single eviction can scan and shift the window. Multi-row batches validate uniqueness of the resulting ID order. In the 50,000-row moving case the native commit p95 was 0.008 ms for one row and 2.24 ms for a batch of 16 in the delta arm. The browser still renders a complete Canvas surface, maintains the accessible table, and reprojects retained marks when domains change. The range index and patch add state proportional to the number of distinct values and new rows. String handles retain their existing per-session admission limit of 50,000 distinct IDs. These workloads cover numeric-ID scatter on local Chromium. Workers, SVG, mobile browsers, explicit snapshots, other chart families and other hardware have different costs.

## Fixed-bin count maintenance

The histogram and heatmap use a Rust queue holding the bin of each retained record and a dense array of integer counts. Missing or out-of-range records occupy their arrival-order slot, so their later eviction leaves bin counts intact. A histogram uses half-open intervals and can bucket event-time values by supplying time units for `x.start` and `x.step`. A heatmap uses row-major cells and puts values at or beyond the upper edge into the last bin, matching Semiotic's fixed-domain heatmap. Coordinates below the start are omitted. The initial data array and a sequence of pushes ending at the same retained window produce identical counts. The scene also exposes retained, counted and omitted totals.

For each batch, Rust subtracts the evicted records and adds its retained suffix. When a burst exceeds capacity, input validation still covers every row. The patch contains each cell whose final count changed exactly once, in increasing index order. The implementation checks the constant-time bin estimate against the declared floating-point boundaries, with a binary search fallback near rounded boundaries. Setup and a full snapshot scale with the grid. A single push into a full grid can touch at most two counters regardless of grid or window size. Batch bookkeeping scales with the touched cells. A million-cell grid at window capacities of 1, 128, 10,000 and 50,000 produced exactly two writes for an eviction and insertion into different cells. Two independent 300-batch histories compare each result with a full retained-data scan and check equality of the changed-cell set. [Count implementation and tests](../crates/static/src/count.rs)

This profile covers a bounded number of arriving records, a fixed grid and counts. Hopping windows, watermarks, other statistics such as quantiles, and dynamically recomputing bin boundaries require different state. [Original v3 aggregation example](../../../docs/src/pages/features/StreamingAggregationPage.jsx)

## Reproduce

Run from `experiments/semiotic-4` with repository JavaScript dependencies, Chromium for the installed Playwright, and Rust with the `wasm32-unknown-unknown` target. The sample used Node 22.23.2, Rust 1.89.0, Chromium 156.0.8078.4, Playwright 1.64.1, and an Apple M3 Pro. The new comparison runs 20 measured updates per arm after two discarded updates and alternates arm order by case. The smoke subset runs three measured updates at 128 rows and checks parity and reduced output size. Timing thresholds are machine-dependent.

```sh
npm --prefix packages/browser run build
node benchmarks/compare-stream-updates.mjs --smoke target/stream-update-smoke.json
node benchmarks/compare-stream-updates.mjs target/stream-updates.json
cargo build --release --locked -p semiotic4-scatter
npm pack ./packages/browser --pack-destination target --ignore-scripts
node benchmarks/compare-browser.mjs target/semiotic-experiment-scatter-host-0.0.0-experiment.tgz target/stream-updates-m6-browser.json target/release/semiotic4-scatter
```

The M6 replay measured on December 2, 2026 used host tarball SHA-256 `dcff4618a08f71c053d9193f7bb96631008ad75e3d5b9aba3acd531511ec2b12` and original harness SHA-256 `ad9013d261f442a2e066e53efab9d82fd24c4813b9cf64c0892ef11adbf9594a`. The retained-update sample records its own WASM hash and environment. [New comparison harness](compare-stream-updates.mjs) · [Original packed harness](compare-browser.mjs)
