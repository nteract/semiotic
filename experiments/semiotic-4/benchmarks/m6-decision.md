# M6 decision record · 2026-11-30

**Current engine decision.** Semiotic 4 uses one Rust engine for each live chart family, compiled to WASM for the browser. All generated dynamic integrations use it. The TypeScript scatter implementation is a measurement and conformance control. New interactive chart families target Rust. [Current decision and performance criteria](../contracts/chart-updates.md) · [Streaming evidence](stream-updates.md)

The original M6 evaluation proposed packaging the TypeScript control as a browser backend after measuring full-scene transfers on each update. The subsequent streaming implementation changed that operation to a retained update and superseded that proposal. The tables below preserve the original measurements.

**Delivery recommendation.** Use static SVG and an HTML table for published charts that need no interaction. For streaming data, analytical commands or fluid relayout, use a dynamic host. Offer a compiled snapshot as an opt-in for a fixed scatterplot that needs hit testing, keyboard selection and a complete table in a browser with no engine. The benchmark accounts for both that player and its data. Precompilation alone does not earn it a default.

## What a consumer can run

| Profile | Chart input | Vanilla, React, Vue and Angular | Limits important to adoption |
| --- | --- | --- | --- |
| Static | v2 scatter command capture or basic line/bar chart request | Native SVG with accessible data available before JavaScript. All four targets build. | Read-only. A changed source requires fresh output. |
| Snapshot | Complete v1 numeric-ID scatter, including explicitly empty data | Separate sealed asset and an engine-free SVG/Canvas player. Frameworks and vanilla activate a client subtree over native fallback. | Fixed, uniform scale or two precompiled widths. Hover, keyboard navigation and single selection. Other analytical capabilities reject. |
| Dynamic | Live v2 scatter, basic line/bar | Generated editable vanilla modules and React, Vue and Angular components use optional WASM hosts. The scatter host also has a worker execution mode. | Scatter supports revisioned edits. Line/bar accept new requests. Interactive parity covers these chart families and admitted props. |
| Native | Scatter scene, SVG, point-layer body and sealed artifact; line/bar scene, SVG and frame | Native process can be used from a build system or a Python subprocess. | No Python package or in-process binding has been evaluated. |

React, Vue and Angular are individually installed, built, server-rendered and exercised as external consumers. Static and snapshot consumers contain no WASM asset. The tests open the server output with JavaScript disabled, then check real hover and dismissal, variant resize, update and teardown on the interactive path. Package entry points, source inputs, build instructions and dependencies are recorded in each emitted `integration.json`. [Emitted-source examples](../examples/delivery) · [Packed integration checks](../scripts/check-delivery-consumers.mjs) · [Existing dynamic matrix](../scripts/check-generated-consumers.mjs) · [Compiler format](../contracts/compiled-snapshot.md) · [Player API](../contracts/snapshot-player.md)

## Engine comparison

The baseline is Semiotic v3.15.0 at `71fe19895621e33e8aaaca1aebeae42d9fe5d49a`. The experiment starts this stage from merged M5 at `ef38a0cdc`. The default delivery reference and performance gates were committed at `dcb6f3617` before collecting fixed-data timings. The measurements ran on an Apple M3 Pro, Darwin 25.6 arm64, Node 22.23.2 and Chromium 156.0.8078.4. The raw records include exact package, input and harness digests. [Baseline](../baseline/evaluation.md) · [Frozen delivery protocol](delivery-protocol.md)

With 128 points at a shared 508 × 254 plot, every implementation returned the expected domains and every projected point. Across 50 warm repetitions, v3 rendered SVG plus evidence in 2.297 / 2.658 ms p50/p95. TypeScript prepared a complete semantic scene in 0.109 / 0.216 ms, and Rust/WASM prepared and transferred it in 0.410 / 0.525 ms. V3's timed operation includes SVG production, so the difference cannot establish a language speedup. [A/B/C raw samples and operation boundaries](m6-engine.sample.json)

| Packed dynamic scatter workload | TypeScript (B) | Rust/WASM (C) |
| --- | ---: | ---: |
| Small live chart, total gzip body bytes | 8,349 | 170,053 |
| Cold navigation through usable paint, p50 / p95 ms | 38.3 / 39.9 | 38.3 / 38.9 |
| Keyboard to paint during 10k stream, p95 ms | 34.1 | 34.2 |
| Append to paint at 10k / 50k rows, p95 ms | 47.0 / 223.9 | 63.5 / 282.5 |
| 50k single commit / full scene transfer, p95 ms | 1.9 / 9.2 | 0.3 / 53.8 |

C met the cold and primary interaction envelopes in this replay. Its small live chart cost 161,704 additional compressed bytes. A faster isolated commit did not deliver the required 25% end-user improvement. At 50k, returning the full scene through JSON cost 53.8 ms p95. Both arms held 940 document nodes and 22 listeners at all sampled checkpoints through 4,096 appends into 128 slots. After 32 and 64 mount/dispose cycles both had 27 nodes and 14 listeners. Reachable WASM linear memory fell from 1,310,720 bytes in the bounded stream to zero on disposal. These finite series do not estimate long-run process memory or a reliable p99. [M6 streaming samples](m6-streaming.sample.json) · [Original M3 measurements](browser-results.md)

## Fixed-data delivery

All three packed applications drew identical Canvas pixels and exposed every source value in the table at 128, 10,000 and 50,000 rows. The harness exercised real pointer hover over the topmost mark and keyboard selection. B and C received the same source rows. D received the sealed point layer, semantic values, navigation and presentation, with engine requests blocked. Totals include every compressed HTML, JS, data and WASM response. This workload has no SSR fallback. [Raw measurements](m6-delivery.sample.json) · [Harness revision for this run](https://github.com/nteract/semiotic/commit/ba43574b9)

| Workload | TypeScript B, gzip bytes / ready ms | Rust/WASM C, gzip bytes / ready ms | Snapshot D, gzip bytes / ready ms |
| --- | ---: | ---: | ---: |
| 128 rows, one chart | 9,352 / 39.1 | 170,997 / 38.7 | 12,875 / 38.9 |
| 10,000 rows | 74,607 / 161.9 | 236,252 / 190.0 | 220,372 / 177.6 |
| 50,000 rows | 342,227 / 730.5 | 503,872 / 823.4 | 1,178,582 / 799.6 |
| 128 rows, ten charts sharing assets | 9,352 / 39.7 | 170,997 / 49.6 | 12,875 / 43.7 |
| 128 rows, two compiled widths | — | — | 14,315 / 38.8 |

Ready times are medians of 20 cold processes for a single 128-row chart and three processes for each other cell. On the primary fixture, p95 was 39.8 / 39.5 / 39.8 ms for B/C/D. D passed the 43.0 ms median ceiling. It exceeded B's byte ceiling by **3,523 bytes (37.7%)**. Its JS cost 8,704 gzip bytes, versus 8,246 for B. Its artifact cost 4,074, versus 1,009 for the dynamic request. Both fetched three assets. C made a fourth request for 163,971 bytes of WASM. A replay with the same packages measured 38.9 / 39.1 / 38.4 ms for B/C/D, with identical byte counts. The first run sets the decision. [Independent replay, including pre-GC heap observations](m6-delivery.replay.json)

At 50k, D used 3.44 times B's total bytes. Its isolated validator took 20.6 ms at 10k and 84.5 ms at 50k (medians of three). D runs that work as part of mount. The p95 synchronous pointer dispatch at 50k was 0.3 / 0.3 / 0.8 ms for B/C/D across 60 events per arm. The medians for the first real hover observed through Playwright were 315.5 / 309.2 / 313.2 ms, including driver and locator overhead. [Raw event samples](m6-delivery.sample.json)

At 50k the mounted page's post-GC JS heap was 18.5 / 20.0 / 13.3 MiB for B/C/D. The replay's observed heap high-water readings were 18.5 / 20.0 / 13.2 MiB. CDP samples around long synchronous layout can miss allocation peaks and exclude native DOM, GPU and WASM linear memory. All arms returned to eight document nodes after disposal, two animation frames and collection, including the ten-chart case. Each ten-chart page fetched its code and input just once, while keeping selection independent. The second compiled width cost 1,440 additional compressed bytes; the same logical point stayed selected and focused in both views.

Release compiler medians over ten processes were 1.9 / 17.3 / 82.7 ms for 128 / 10k / 50k rows. When the server launched the compiler, checked its output and gzipped it during the request, median cold readiness was 38.5 / 223.7 / 1,055.9 ms over three navigations per size. A cached publication avoids paying those server costs on each visit. [Publication and navigation samples](m6-delivery.sample.json)

Generated snapshot applications also send an SSR fallback. In the five-row, two-variant gallery, the fetched artifact was 1,135 gzip bytes. The table below includes the fallback SVG and accessible table in the HTML, all fetched JS including framework/runtime and controls, CSS and the artifact. One cold navigation per framework used an uncompressed loopback server. The figures are gzip-9 estimates calculated separately for each observed response. These pages have different fixtures and code from the fixed-data benchmark. Standalone static line, bar and scatter each required one HTML response, estimated at 1,757 / 1,623 / 1,829 gzip bytes. [Actual response inventory and package hashes](m6-framework.sample.json)

| Generated snapshot | HTML incl. fallback | JS | CSS | Artifact | Total gzip bytes |
| --- | ---: | ---: | ---: | ---: | ---: |
| Vanilla | 1,935 | 9,468 | 280 | 1,135 | 12,818 |
| React | 1,960 | 78,291 | 280 | 1,135 | 81,666 |
| Vue | 1,980 | 37,516 | 280 | 1,135 | 40,911 |
| Angular | 2,841 | 67,992 | 278 | 1,135 | 72,246 |

## Assurance, failures and compatibility

- Lean and the independent kernel rechecker cover retention and revisions on aarch64 macOS and wasm32, including finite traces. The native Apple Silicon P09 result preserves fields of an admitted in-memory point layer. The producer revision is supplied by the caller. The artifact carries separate assurance for the target that produced it. Content hashes bind the bytes and do not authenticate the publisher. Parsing, floating-point geometry, painting, framework activation and accessibility have executable checks. The proofs assume the extraction, library models, allocation and compilers. [Guarantee manifest](../verification/guarantees.json) · [Target pins and assumptions](../verification/guarantees.md)
- Adding `retainSelected` needed a new Rust transition, 40 lines of Lean, nine hand-authored trace steps and browser coverage. The recorded cached replay took 73 seconds for two retention targets with six mutations and about 10 seconds for projection with its mutation. The pinned backend required a parametric numeric projection; one alternative kernel checker rejected the Lean object header. Human review time was not instrumented. [Maintenance record](../verification/guarantees.md)
- Unsupported resource or export policies, unsupported versions, malformed references, stale seals, duplicate keys and over-budget inputs fail at admission. Two compiled widths cover all nonnegative widths through a zero lower bound and an open-ended final interval. The player preserves eligible selection across variants, resets it on artifact replacement, and keeps the previous chart on failed or canceled replacement. A new artifact can reuse a numeric ID for another entity. [Artifact checks](../scripts/check-snapshot-artifact.mjs) · [Browser ownership checks](../scripts/check-snapshot-player.mjs)
- V3 covers 48 export keys and nine discovery families. The experimental React compatibility entry admits field-name accessors and specified line/bar props. Grouping, callback accessors, custom components, push-mode parity and the other chart families would require separate contracts. Compiled delivery exports every admitted row, including missing values, and uses built-in fonts and Web Crypto on HTTPS or localhost. There is no live commit capture, snapshot-to-dynamic promotion or third-party font support in the tested profile. CSP variants, WAN/mobile performance, assistive technology user testing and native package distribution remain unmeasured. [V3 inventory](../baseline/surface-inventory.md) · [Compatibility profile](../contracts/v3-react-profile.md)

## Historical M6 migration estimate

These estimates record the options considered at M6. The TypeScript packaging option was retired in the streaming decision. The estimates assumed one engineer familiar with Semiotic, with Rust/proof and accessibility review available. These are effort ranges in engineer-weeks for the admitted scatter slice. They exclude review queues and deployment lead time.

| Opt-in follow-up | Estimated effort | Acceptance decision |
| --- | ---: | --- |
| Package the TypeScript dynamic implementation, define the shared host interface and expose it to the existing adapters | 2–4 weeks | Clean installs in all four hosts, all retained-state traces and worker cancellation/disposal checks, repeat the packed budgets. |
| Distribute the native compiler for named desktop/CI targets, version the artifact and document support and diagnostics | 2–4 weeks | Reproducible installation on each promised target, fixture compatibility, ownership for dependency and proof updates. |
| Pilot a fixed scatter embed in one real application, including fallback, assistive technology and cold mobile loading | 1–2 weeks | A maintainer accepts measured costs and selects a concrete use case for static, snapshot or dynamic delivery. |

The original estimate for all three options was **5–10 engineer-weeks**. A v3-wide rewrite has no defensible estimate from three chart types. Inventory family-specific callbacks, accessors, scales, layouts and compatibility fixtures before estimating another family. Keep v3 on its existing release path. Promote one owned capability at a time. Use the second implementation for differential tests and comparison within its bounded scope. [V3 inventory](../baseline/v3.15.0.json) · [RFC migration rules](../../../rfcs/001-semiotic-4-rust-lean-evaluation.md)

## Replay

Use the repository's pinned Rust 1.89.0, Node 22.23.2, TypeScript 6.0.3, Playwright 1.64.1 with Chromium, esbuild 0.28.2 and Ajv 8.20.0. Run from `experiments/semiotic-4`. Prepare `v3_consumer` using the external 3.15.0 baseline recipe. Use new filenames for the outputs. The fixed-delivery run checks all rows, the whole Canvas pixel digest, real topmost hover, keyboard selection and HTTP bodies. The hosted smoke checks semantic equality without enforcing timing thresholds on shared runners. [V3 consumer setup](README.md) · [Frozen measurement boundaries](delivery-protocol.md)

```sh
rustup target add wasm32-unknown-unknown
cargo build --release --locked -p semiotic4-scatter -p semiotic4-static
npm --prefix packages/browser run build
npm --prefix packages/static-host run build
npm --prefix packages/snapshot run build
npm pack ./packages/browser ./packages/static-host ./packages/snapshot --pack-destination target
host=target/semiotic-experiment-scatter-host-0.0.0-experiment.tgz
snapshot=target/semiotic-experiment-snapshot-0.0.0-experiment.tgz
native=target/release/semiotic4-scatter
NODE_ENV=production node benchmarks/compare-engines.mjs "$v3_consumer" "$host" target/engine-replay.json
node benchmarks/compare-browser.mjs "$host" target/stream-replay.json "$native"
node benchmarks/compare-delivery.mjs "$host" "$snapshot" "$native" target/delivery-replay.json
node benchmarks/summarize-delivery.mjs target/delivery-replay.json
```
