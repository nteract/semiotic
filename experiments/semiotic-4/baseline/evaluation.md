# Comparison protocol at kickoff

## Reproduction pins

Arm A uses Semiotic 3.15.0 at `71fe19895621e33e8aaaca1aebeae42d9fe5d49a`. Its Git tree is `d594a3004bfa31333cbfaff7fbb3bbdd253064fc`. Resolve source paths in this inventory at that revision when the branches diverge. The release build command is `npm run dist:prod` using the tracked `scripts/build.mjs`, Node 22.23.2 and npm 10.9.8. The baseline SHA-256 of `package-lock.json` is `0950f2e40fb3c5079d10b3d4ee9ac69a3c8060a841b68d752da547e5577a6ea1`.

The initial native conformance run used Rust 1.89.0, aarch64-apple-darwin on macOS 26.6.2, build 25G83. The v3 benchmark records its own package hashes, consumer dependency versions, timing boundary and environment with the samples. The baseline checkout's Playwright browser pins are Chromium 156.0.8078.4 (revision 1248), Firefox 157.0 (1555) and WebKit 27.2 (2370 for this host). M3 adds a packed Chromium comparison between arms B and C. [Warm scatterplot benchmark](../benchmarks/README.md) · [M3 browser evidence](../benchmarks/browser-results.md)

Arm B is a framework-neutral TypeScript implementation of the admitted contracts. Arm C uses the same host with Rust/WASM and also supplies a native renderer. Both must expose identical retained records, accessible rows, visible marks and interaction behavior for a workload to count toward the adoption comparison. Keep React and the other framework dependencies itemized for each consumer. Compare B to C to assess language and transport costs. Compare A to B to assess architectural changes.

## Gates adopted for the experiment

The following criteria are set before optimizing either engine. Amend a criterion in a dated decision entry with rationale and preserve the earlier result. Raw distributions, fixtures, packed artifact hashes and hardware belong with each measurement.

| Gate | Decision rule |
| --- | --- |
| Correctness | All admitted conformance cases and clean consumer builds pass. Inspect actual marks, semantics and source identities. Report omissions, unsupported extensions and resource-limit rejections. |
| Payload | For a small static chart in the same framework, compare total incremental compressed application bytes including JS, WASM and worker assets. Require C ≤ B, or record the compensating benefit and its cost for maintainer review. |
| Responsiveness | Use the packed vanilla browser consumer as the primary comparison. Compare cold first usable render for a small scatterplot and p95 interaction latency during a 10k-point bounded stream. Target C ≤ 1.10 × B on each. Capture cold network requests and first paint that contains the expected marks and supports interaction. |
| High-volume value | At 10k and 50k live points, report commit and presentation latency separately. Look for a reduction of at least 25% in elapsed time or memory, or a documented native deployment or implementation-verification benefit with acceptable browser costs. |
| Lifetime | Measure steady-state bounded ingestion and repeated mount/dispose. Record heap and WASM linear memory separately, retained objects after disposal and the observation window. Investigate sustained growth before an adoption recommendation. |
| Verification | Extract actual candidate source, prove the RFC's discrete obligations, audit assumptions, reject seeded defects and repeat the exercise after a real feature change. Each claim identifies the covered target and code. |

Freeze exact streaming traces, run counts, memory observation windows and browser environment before collecting cross-arm performance data. Collect p50/p95/p99 where sample counts support them. Distinguish cold starts, warm calls and sustained throughput. The kickoff SVG sample supplies an arm A measurement for one workload. It cannot establish a Rust performance advantage. [Full evaluation scope](../../../rfcs/001-semiotic-4-rust-lean-evaluation.md)
