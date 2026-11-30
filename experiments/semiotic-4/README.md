# Developing Semiotic 4 alongside Semiotic 3

Semiotic 4 starts with a bounded streaming scatterplot. The first executable piece owns the ordered identities of live records, their selection and a commit revision. Rust and an independent TypeScript control process the same commands. The source RFC records the proposed architecture and the alternatives to evaluate. [RFC 001](../../rfcs/001-semiotic-4-rust-lean-evaluation.md)

## Where work goes

| Work | Checkout | Branch / PR base |
| --- | --- | --- |
| Semiotic 3 fixes, npm releases, docs and hosted MCP | `../semiotic` | `main` |
| Semiotic 4 contracts, code, proofs and measurement | `../semiotic-4/experiments/semiotic-4` | `experiment/semiotic-4-rust-lean` |

The sibling directories are linked Git worktrees of the same repository. Each has its own branch, index and working files. Use the v4 checkout for day-to-day experiment work. A short-lived v4 topic branch can be created from the experiment tip in another worktree. When collaboration moves to a remote, target the experiment branch for those PRs. Its dedicated workflow runs the native and TypeScript contract checks.

Land a fix that affects released users on `main` first. When v4 needs it, merge the current `main` into the experiment in its own checkout, run the experiment checks, and add a regression fixture for any affected portable behavior. Keep the v3 measurement pinned to `v3.15.0`. Keep a separate evidence file for each new baseline. Merging the pilot into the release line, minting v4 tags, publishing and choosing a migration policy are separate maintainer decisions.

`git worktree list` shows the current paths. To recreate the sibling after removing it, run this from the stable checkout while the local branch exists.

```sh
git worktree add ../semiotic-4 experiment/semiotic-4-rust-lean
```

## Run the first slice

From this directory, use Node 22.23.2 and Cargo with the Rust version in `rust-toolchain.toml`. Rustup uses that pin here. The native library has zero runtime crate dependencies. Cargo fetches the locked test dependencies to read the JSON fixtures. The Node control runs directly.

```sh
node --test packages/control-ts/check-retention.mts
cargo fmt --all --check
cargo test --workspace --locked
```

The four traces contain 34 commands. They exercise a full window, a duplicate at the eviction boundary, reuse of evicted IDs, shrinking and growing capacity, deselection and stale writes. Each step specifies the receipt and complete state. Separate tests exercise the last representable revision. Four native mutations demonstrated that the corpus catches wrong eviction order, stale selection, skipped revisions and a wrong offset when shrinking by multiple rows. The crate stores normalized integer handles. The pilot still needs authored source IDs, record values and their mapping into marks. [Lifecycle contract](contracts/retention-v1.md) · [Fixture corpus](fixtures/retention-v1.json) · [Rust implementation](crates/retention/src/lib.rs) · [TypeScript control](packages/control-ts/retention.mts)

## Baseline and decision gates

The v3.15.0 tag, `main` and the release baseline coincided at `71fe19895621e33e8aaaca1aebeae42d9fe5d49a` at kickoff. The survey covers all 48 export keys and nine discovery families. Four of the seven packed `/core` entries resolved React in both Node module formats. A separate external consumer rendered and checked all 128 scatterplot points, their domains and the accessible SVG label. Its first 50 warm samples measured 2.172 ms p50 and 2.811 ms p95 on an Apple M3 Pro. This measures one v3 workload. [Surface inventory](baseline/surface-inventory.md) · [Machine-readable inventory](baseline/v3.15.0.json) · [Benchmark and raw samples](benchmarks/README.md) · [Evaluation protocol](baseline/evaluation.md)

| Stage | Current evidence and exit |
| --- | --- |
| M0 — Establish comparisons | Source, package surface, first warm SVG measurement, shared retention traces and initial numeric cases recorded. Expand the fixture corpus and capture the browser/streaming workloads before closing M0. [Scatterplot fixtures and v3 discrepancies](contracts/scatter-coordinates.md) |
| M1 — Test verification feasibility | The actual native constructor and command handler now extract through Charon/Aeneas, including eviction. Prove that accepted append retains the specified suffix in order, and show a seeded defect fails that check. Record tools, assumptions and unsupported operations. This gate precedes expanding the Rust implementation. [Extraction record and reproduction](verification/extraction.md) |
| M2 — Finish one portable scatterplot | Add record values, batch append, replace/update/remove/clear, geometry, semantic snapshots and native SVG. Match the TS control on the same fixture inputs. |
| M3 — Test real consumers | Bind WASM behind one host. Mount the scatterplot in vanilla JS, React, Vue and Angular. Exercise pointer and keyboard interaction, resize, disposal, worker races, accessible data, Canvas/SVG and cold startup. |
| M4–M6 — Test breadth and decide | Add line gaps and bar baselines, then emit buildable React TSX, Vue SFCs and Angular component/template files. Build them in fresh consumers. Complete proofs, compare costs and choose broad Rust, selected Rust modules, a TypeScript engine, or a revised proposal. |

Framework adapters will own DOM lifecycle, measurement and framework callbacks. Generated application source will import those adapters. The candidate Rust core will produce geometry, stable source references and semantics for all of them. A future Python binding or CLI consumer can use the native boundary once its data contract is stable. Python distribution is a later evaluation. [Output surfaces and milestones](../../rfcs/001-semiotic-4-rust-lean-evaluation.md)
