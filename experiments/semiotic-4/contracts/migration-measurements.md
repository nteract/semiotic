# Reading a new observation in a three-chart dashboard

On 29 December 2026, all 18 combinations of browser, viewport and renderer drew and identified the new observation. V4 had a lower median delay in every pair. The initial download was 2.76 to 2.78 times as large. The worker added a little latency in most runs and showed no consistent memory benefit. For this workload, start with direct scatter. Measure the worker again under the application's actual ingestion rate and interaction load.

## Cost of opening the page

| Renderer | JS and WASM, gzip bytes |
| --- | ---: |
| Released 3.15.3 with React 19.3.1 | 306,622 |
| V4 JavaScript with direct scatter | 847,539 |
| V4 JavaScript with worker scatter | 851,925 |

Each run opened a fresh headless browser. The [harness](../scripts/measure-migration-dashboard.mjs) records the JS and WASM files the local server actually delivered, including worker requests. It compresses each response separately with Node gzip. These are estimates of compressed payloads. They exclude headers, data, HTML, styles and convenience code injected by Playwright. V3 uses a minified production bundle with React and its family imports. V4 loads the packed JavaScript module trees and engines as shipped in the plain application. A bundler, a warmed cache, a different set of charts or React already present in the application changes the comparison.

## Latency and memory

The line shows 30 readings. The bar panel shows four totals. Both stay visible while scatter receives 22 separate pushes after an initial 512 points. The first two pushes warm up the chart. Each recorded time starts at push and ends when a frame has ink at the new position and a pointer there produces the new ID in the tooltip. The probes occupy two previously empty bands. This includes frame scheduling, Canvas readback and tooltip work. It measures neither startup nor sustained throughput.

The desktop ran at 1280 × 900 and 1×, the narrow viewport at 390 × 844 and 2×. Both ran on the same Apple M3 Pro, Darwin 25.6.0, Node 22.23.2 and Playwright 1.64.1. **A physical phone is still unmeasured.** The narrow viewport exercises layout and pixel density on desktop hardware.

| Engine | Width | Renderer | Median ms | p95 ms | Empty MiB | Mounted MiB | Disposed MiB |
| --- | ---: | --- | ---: | ---: | ---: | ---: | ---: |
| Chromium 156.0.8078.4 | 1280 | v3 | 50.25 | 51.4 | 254 | 341 | 341 |
| Chromium 156.0.8078.4 | 1280 | direct | 17.6 | 18.8 | 254 | 334 | 335 |
| Chromium 156.0.8078.4 | 1280 | worker | 18.6 | 20.1 | 253 | 339 | 339 |
| Chromium 156.0.8078.4 | 390 | v3 | 50.2 | 51 | 250 | 340 | 340 |
| Chromium 156.0.8078.4 | 390 | direct | 17.7 | 19 | 250 | 335 | 336 |
| Chromium 156.0.8078.4 | 390 | worker | 18.75 | 19.7 | 250 | 341 | 340 |
| Firefox 157.0 | 1280 | v3 | 25 | 26 | 915 | 1061 | 1059 |
| Firefox 157.0 | 1280 | direct | 9 | 10 | 913 | 1061 | 1060 |
| Firefox 157.0 | 1280 | worker | 9 | 11 | 912 | 1070 | 1067 |
| Firefox 157.0 | 390 | v3 | 25 | 27 | 906 | 1057 | 1056 |
| Firefox 157.0 | 390 | direct | 10 | 11 | 909 | 1058 | 1056 |
| Firefox 157.0 | 390 | worker | 10 | 11 | 911 | 1068 | 1065 |
| WebKit 27.2 | 1280 | v3 | 50 | 51 | 106 | 111 | 111 |
| WebKit 27.2 | 1280 | direct | 18 | 19 | 106 | 110 | 110 |
| WebKit 27.2 | 1280 | worker | 19 | 20 | 107 | 110 | 110 |
| WebKit 27.2 | 390 | v3 | 51 | 51 | 106 | 111 | 111 |
| WebKit 27.2 | 390 | direct | 18.5 | 20 | 107 | 110 | 110 |
| WebKit 27.2 | 390 | worker | 19 | 20 | 107 | 110 | 110 |

Each row is one browser launch with 20 measured pushes. The p95 is the 19th ordered sample. Memory is summed resident set size for the browser process and its descendants, sampled before loading the libraries, after the final hover and one second after unmount or disposal. The harness checks that canvases are removed and releases its chart references. The page remains loaded and garbage collection is unscheduled. Shared pages may count twice. Processes managed outside the tree, particularly WebKit services on macOS, may be missing. Compare within an engine. A retained process footprint alone cannot diagnose leaks.

## Repeat the comparison

Build the [regional upgrade archive](v3-react-profile.md#compatibility-across-releases) and use its extracted directory. From `experiments/semiotic-4` with Playwright browsers and esbuild available, run the following on an idle machine.

```sh
consumer=$(mktemp -d)
npm install --prefix "$consumer" --ignore-scripts --no-audit --no-fund semiotic@3.15.3 react@19.3.1 react-dom@19.3.1
node scripts/measure-migration-dashboard.mjs "$consumer" target/regional-upgrade > target/migration-results.json
```

The [recorded samples](../evidence/migration-dashboard-2026-12-29.json) include every timing. For the [physical-device session](../REGIONAL-SESSION.md#device-profile), keep browser and OS fixed, alternate the three builds, tap the new points and record the ID and elapsed time. Record process and graphics memory only where the platform exposes them. Report missing counters and thermal or background interruptions.
