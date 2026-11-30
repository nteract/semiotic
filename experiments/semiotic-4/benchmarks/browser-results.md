# M3 browser integration and cost

On an Apple M3 Pro with Chromium 156.0.8078.4, the Rust/WASM chart reached its first usable Canvas paint opportunity in 40.4 ms at the median. The TypeScript control took 37.1 ms. The Rust/WASM application transferred 169,206 gzip bytes across three requests; the TypeScript application transferred 8,330 across two. Both displayed the same verified scatterplot, table and selection behavior. [Raw samples, asset hashes and environment](m3-browser.sample.json) · [Workload and timing boundaries](browser-protocol.md)

| Measurement | TypeScript p50 / p95 | Rust/WASM p50 / p95 |
| --- | ---: | ---: |
| Cold navigation to usable paint opportunity | 37.1 / 41.6 ms | 40.4 / 41.3 ms |
| Keyboard selection to paint opportunity during a 10k-row stream | 33.4 / 34.0 ms | 33.2 / 34.1 ms |
| Append to paint opportunity, 10k live rows | 45.9 / 47.0 ms | 62.1 / 63.6 ms |
| Append to paint opportunity, 50k live rows | 211.1 / 213.9 ms | 248.1 / 276.2 ms |
| Prepare and return a full semantic scene, 50k live rows | 4.7 / 8.8 ms | 39.7 / 43.8 ms |

The cold median was 8.9% higher with WASM, and the primary 10k keyboard p95 was 0.3% higher. Both fell inside the predeclared 10% envelope on this machine. The compressed-payload gate failed by 160,876 bytes. At 50k rows the Rust commit itself was faster (0.3 ms p95 versus 1.9 ms), but preparing and transferring the full scene across the JSON boundary took longer and the user-visible append also took longer. These readings support continued evaluation of scene transfer and package size before any broad adoption decision. [Evaluation gates](../baseline/evaluation.md)

The bounded-ingestion run kept 128 rows through 4,096 appends. At each sampled checkpoint both arms had 940 document nodes and 22 event listeners. The WASM owner retained 1,310,720 bytes of linear memory while mounted and zero reachable linear-memory bytes after disposal. After 32 and 64 mount/use/dispose cycles, both arms had 27 document nodes and 14 listeners. JS heap readings varied and are included with the raw data. The observation covers this finite workload.

## Reproduce

Run from the experiment directory with Node 22.23.2, the pinned Rust toolchain, TypeScript 6.0.3, esbuild 0.28.2, Playwright 1.64.1 and its Chromium binary. The comparison installs the host and control tarballs into a fresh local consumer, bundles and serves the two applications with gzip, and opens 20 fresh browser processes per arm for cold samples. Use a new output filename for a replay.

```sh
cargo build --locked -p semiotic4-scatter
npm --prefix packages/browser run build
npm pack ./packages/browser --pack-destination target
node benchmarks/compare-browser.mjs target/semiotic-experiment-scatter-host-0.0.0-experiment.tgz target/browser-replay.json
```

Cold timings include loading the fixture and the renderer from loopback and an opportunity to paint after mount. Warm event timings use a keyboard event dispatched to the actual chart. Dedicated-worker and framework tests measure correctness separately. No v3 browser, wide-area network, mobile GPU or framework-specific timing is inferred from these runs.
