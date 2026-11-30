# M6 fixed-data delivery protocol

Frozen on 2026-11-30 from the merged M5 revision `ef38a0cdc`. **B (TypeScript) is reference E.** The M3 results make B the candidate for routine browser interaction. Compare D against B and C, and reassess against the selected dynamic implementation if the engine recommendation changes. Preserve the original engine thresholds and the negative M3 payload result. [Engine criteria](../baseline/evaluation.md) · [M3 results](browser-results.md)

## Fixed workloads

Use one numeric scatter series in source order, CSS plot 480 × 240, default axes and legend, numeric IDs starting at zero, `x=i`, `y=(i*71)%997`. Exclude missing rows from this performance fixture; the conformance suite exercises missing and coincident points. B/C receive identical serialized input data and a single replace command at revision zero. D receives the complete compiled point-layer artifact from those rows and producer-asserted revision one. All three arms must paint the same points on Canvas and expose the complete table. Test actual color at a known mark, row count and values, pointer tooltip, and keyboard selection. No server prerender or image fallback in these vanilla workloads. Include any extra shipped resource in measured bytes.

| Workload | Samples and boundary |
| --- | --- |
| 128 rows | Twenty cold observations per arm in rotating B/C/D order. Launch a fresh Chromium process per navigation, disable HTTP cache, serve gzip level 9 on loopback, no throttling, DPR 1. Time from navigation start through two animation frames after mount. Verify compressed response bodies against all resources actually fetched. Time input loading and activation separately. |
| 10,000 / 50,000 rows | Three fresh processes per arm and size. Record acquisition, decode/validation or engine setup, activation, readiness, GC heap/DOM counters while mounted and after disposal. For each run sample 20 pointer-hit dispatches over known points; report the first user-visible tooltip after a real hover separately. Sample renderer performance metrics while loading for an observed JS heap high-water mark. |
| Ten charts | Three cold navigations per arm. Mount ten independent instances of the 128-row fixture, sharing code and input bytes. Count all resources, report readiness and heap/DOM after mounting and disposal. Verify selection isolation. |
| Two variants | D delivers 320 × 160 and 480 × 240 plots for width below / at least 520 CSS px. Measure extra asset bytes, exercise width switches and inspect selection and focus. Conformance covers gaps, replacement and stale ownership. |
| Native publication | Ten fresh release-mode compiler processes per size after two warmups. Time input to complete artifact output, including process launch and encoding. Report publication plus cold browser readiness separately. |

Use the repository-pinned tools and record actual versions, machine, input and asset hashes, samples, and wall clock. Report nearest-rank p50/p95 for the 20-sample workloads. Small series are descriptive; preserve every sample. Network headers, TLS and WAN effects are outside the compressed-body metric. The first usable paint timestamp measures a paint opportunity. Heap counters do not measure total process/GPU memory. Timings are informational; CI gates semantic agreement and resource isolation.

## Decision rules

The 128-row default-delivery gates are D ≤ E total compressed bytes and D ≤ 1.10 × E median cold readiness, with a demonstrated benefit. Every admitted snapshot must work with engine requests blocked, reject unsupported edits without mutation, preserve accessible values and release ownership. Charge D for every variant and all duplicated display/fallback data. Record negative results. Choose separately among a broad Rust engine, selected Rust modules, a TypeScript engine, or a revised proposal, and among static, snapshot or dynamic delivery for each use case.

For a shared architecture comparison with v3 (A), check 128 deterministic projected points and domains at a 508 × 254 inner plot for A/B/C with the M0 v3 fixture and actual shipped APIs. Report warm preparation/render timings and output boundaries separately. V3's public renderer includes complete SVG/evidence; keep that distinction explicit. For streaming and disposal, replay the previously frozen M3 B/C workload. A and D do not take part in that workload. [Original A workload](v3-scatter-svg.mjs) · [B/C workload](browser-protocol.md)

Supplemental publication timing, added before collecting it on 2026-11-30. In three additional cold navigations per size, the asset server starts a fresh release compiler on the artifact request, checks its output hash, compresses the bytes and serves them immediately. Record navigation through usable paint under that policy. These nine samples describe on-demand publication. The default gates above use precompiled assets.
