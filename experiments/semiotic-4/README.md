# Developing Semiotic 4 alongside Semiotic 3

Semiotic 4 starts with a bounded streaming scatterplot. The native Rust crate owns record retention, selection and commit revisions. A separate scene builder prepares an ordered snapshot of rows for native SVG and semantic JSON. Both have independent TypeScript controls. The source RFC records the proposed architecture and the alternatives to evaluate. [RFC 001](../../rfcs/001-semiotic-4-rust-lean-evaluation.md)

## Where work goes

| Work | Checkout | Branch / PR base |
| --- | --- | --- |
| Semiotic 3 fixes, npm releases, docs and hosted MCP | `../semiotic` | `main` |
| Semiotic 4 contracts, code, proofs and measurement | `../semiotic-4/experiments/semiotic-4` | `experiment/semiotic-4-rust-lean` |

The sibling directories are linked Git worktrees of the same repository. Each has its own branch, index and working files. Use the v4 checkout for day-to-day experiment work. A short-lived v4 topic branch can be created from the experiment tip in another worktree. When collaboration moves to a remote, target the experiment branch for those PRs. Its dedicated workflow runs native and TypeScript conformance and checks the native retention proofs.

Land a fix that affects released users on `main` first. When v4 needs it, merge the current `main` into the experiment in its own checkout, run the experiment checks, and add a regression fixture for any affected portable behavior. Keep the v3 measurement pinned to `v3.15.0`. Keep a separate evidence file for each new baseline. Merging the pilot into the release line, minting v4 tags, publishing and choosing a migration policy are separate maintainer decisions.

`git worktree list` shows the current paths. To recreate the sibling after removing it, run this from the stable checkout while the local branch exists.

```sh
git worktree add ../semiotic-4 experiment/semiotic-4-rust-lean
```

## Run the scatterplot

From this directory, use Node 22.23.2 and Cargo with the Rust version in `rust-toolchain.toml`. Rustup uses that pin here. The native CLI reads one versioned snapshot on stdin. These commands emit the same scene as JSON and as an SVG file you can open in a browser.

```sh
cargo run --quiet --locked -p semiotic4-scatter -- scene < examples/scatter.json
cargo run --quiet --locked -p semiotic4-scatter -- svg < examples/scatter.json > /tmp/semiotic4-scatter.svg
```

The example contains eight records. Seven produce circles. Record 20 stays in the accessible data projection with an omission identifying its missing y value. The snapshot profile accepts normalized IDs, numeric x/y and a plot size. The CLI is usable from any language that can supply JSON on stdin. [Example input](examples/scatter.json) · [Wire profile and limits](contracts/native-scatter.md)

## Run conformance

The native retention and coordinate libraries use only the Rust standard library. JSON parsing lives in the CLI. Use Python 3 for the cross-engine check, which also parses the exported SVG as XML.

```sh
node --test packages/control-ts/check-retention.mts packages/control-ts/check-scatter.mts
cargo fmt --all --check
cargo test --workspace --locked
cargo build --locked -p semiotic4-scatter
node scripts/check-native-scatter.mts target/debug/semiotic4-scatter
```

The four traces contain 34 commands. They exercise a full window, a duplicate at the eviction boundary, reuse of evicted IDs, shrinking and growing capacity, deselection and stale writes. Each step specifies the receipt and complete state. Separate tests exercise the last representable revision. Four native mutations demonstrated that the corpus catches wrong eviction order, stale selection, skipped revisions and a wrong offset when shrinking by multiple rows. The crate stores normalized integer handles. The static scene maps those handles into marks and omissions. A streaming host still needs to associate record payloads with committed mutations. [Lifecycle contract](contracts/retention-v1.md) · [Fixture corpus](fixtures/retention-v1.json) · [Rust implementation](crates/retention/src/lib.rs) · [TypeScript control](packages/control-ts/retention.mts)

## Baseline and decision gates

The v3.15.0 tag, `main` and the release baseline coincided at `71fe19895621e33e8aaaca1aebeae42d9fe5d49a` at kickoff. The survey covers all 48 export keys and nine discovery families. Four of the seven packed `/core` entries resolved React in both Node module formats. A separate external consumer rendered and checked all 128 scatterplot points, their domains and the accessible SVG label. Its first 50 warm samples measured 2.172 ms p50 and 2.811 ms p95 on an Apple M3 Pro. This measures one v3 workload. [Surface inventory](baseline/surface-inventory.md) · [Machine-readable inventory](baseline/v3.15.0.json) · [Benchmark and raw samples](benchmarks/README.md) · [Evaluation protocol](baseline/evaluation.md)

| Stage | Current evidence and exit |
| --- | --- |
| M0 — Establish comparisons | Source, package surface, first warm SVG measurement, shared retention traces and initial numeric cases recorded. Expand the fixture corpus and capture the browser/streaming workloads before closing M0. [Scatterplot fixtures and v3 discrepancies](contracts/scatter-coordinates.md) |
| M1 — Test verification feasibility | The native verification-feasibility gate passed. Lean checked the order-preserving suffix, revision and selection behavior of actual Rust transitions. A freshly extracted eviction mutant fails verification. [Theorems, assumptions and replay](verification/guarantees.md) |
| M2 — Finish one portable scatterplot | The static snapshot now produces native SVG point geometry and semantic JSON. Connect streaming mutations to record values, add the remaining commands and complete axes, labels and clipping cases. |
| M3 — Test real consumers | Bind WASM behind one host. Mount the scatterplot in vanilla JS, React, Vue and Angular. Exercise pointer and keyboard interaction, resize, disposal, worker races, accessible data, Canvas/SVG and cold startup. |
| M4–M6 — Test breadth and decide | Add line gaps and bar baselines, then emit buildable React TSX, Vue SFCs and Angular component/template files. Build them in fresh consumers. Complete proofs, compare costs and choose broad Rust, selected Rust modules, a TypeScript engine, or a revised proposal. |

Framework adapters will own DOM lifecycle, measurement and framework callbacks. Generated application source will import those adapters. The candidate Rust core will produce geometry, stable source references and semantics for all of them. A future Python binding or CLI consumer can use the native boundary once its data contract is stable. Python distribution is a later evaluation. [Output surfaces and milestones](../../rfcs/001-semiotic-4-rust-lean-evaluation.md)
