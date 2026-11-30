# Extracting the retention kernel

## M5 replay on native and WASM

`check-proofs.sh` runs Charon twice with the target passed directly to rustc. It checks the target triple, 8-byte native or 4-byte WASM pointer width, Aeneas preset, overflow-check flag and absence of errors in each LLBC file. The proof runner then compares the generated Lean source with the reviewed file for that target and checks the proofs in separate fresh directories. The roots are the shipping `Retention::new`, `step`, `retain_selected`, `acknowledge` and the admitted replacement commit `commit_order`, including reachable helpers. The public replacement wrapper validates duplicate IDs using Rust's standard library before calling the proved commit. [Source](../crates/retention/src/lib.rs) · [Target checks](check-llbc-target.py) · [Guarantee scopes](guarantees.md)

Install the WASM standard library for the extraction nightly as well as the target used by the application build. The `PROOF_RUST` and `PROOF_TOOLS` setup below supplies rustc and the extractor. Sourcing the pinned [Lean environment](lean-environment.md) supplies Lean, leanexport and the Rust-based external checker nanoda.

```sh
rustup target add --toolchain nightly-2026-11-25 wasm32-unknown-unknown
sh verification/check-proofs.sh --mutation
```

For one translation, use `sh verification/check-extraction.sh /path/to/new-output wasm32-unknown-unknown` (the default target is Apple Silicon). The generated retention definitions coincide for this pair of targets. The LLBCs contain distinct target and layout information. Aeneas models `usize` through Lean's opaque `System.Platform.numBits`, whose contract permits both 32 and 64. This scope covers the extracted operations under the scalar and standard library models. wasm code generation, binary execution and JavaScript bindings have separate conformance checks.

The mutation run builds three isolated Rust kernels. A public native trace distinguishes all three from the clean kernel. For each target, the runner re-extracts each mutant, verifies its target metadata, compiles the generated definitions and requires a proof-goal diagnostic inside the named theorem. Clean theorem roots and their dependencies are exported as text and rechecked by nanoda with the three permitted foundation axioms. [Mutations and witnesses](check-mutations.sh) · [External checker configuration](nanoda.json)

## Native feasibility record

On 2026-11-30, Charon and Aeneas translated the actual Rust library into Lean definitions. The first extraction exposed an opaque `Vec::drain` on the eviction path. Rewriting the Rust implementation to shift surviving IDs forward and call `Vec::resize` eliminated all opaque declarations generated for the constructor and command path. A second change to explicit loop indexing also eliminated extractor warnings for that path. This record documents the original source translation. The native model now has machine-checked retention and transition theorems. [Proofs and trust boundary](guarantees.md)

### Original toolchain

The official Aeneas archive includes the Aeneas binary and dynamic libraries, a matching `charon`/`charon-driver` pair and version files for the Rust and Lean toolchains. The tested host used `aeneas-macos-aarch64.tar.gz`, SHA-256 `2824243aa0288f2c62bb5f2367183da60510f623d952e066acf8fbf61f79c8be`. [Aeneas nightly-2026.11.29-b434e6e](https://github.com/AeneasVerif/aeneas/releases/tag/nightly-2026.11.29-b434e6e)

The bundled Charon reports `0.1.329 (d8d7ce8db0d39b017f79d139ecf838134e22c14e)`. Its Rust channel is `nightly-2026-11-25` and its Lean library expects `leanprover/lean4:v4.36.0`. The probe used native `rustc 1.102.0-nightly (739adecd4 2026-11-24)` and the matching native standard library. Both Rust components were installed into a temporary prefix after checking their archives against the dated manifest. [Charon pin](https://github.com/AeneasVerif/charon/blob/d8d7ce8db0d39b017f79d139ecf838134e22c14e/charon/rust-toolchain) · [Rust distribution manifest](https://static.rust-lang.org/dist/2026-11-25/channel-rust-nightly.toml)

From `experiments/semiotic-4`, run with the absolute paths to the unpacked Aeneas archive and compiler prefix, plus `rg` and `shasum` on the host path.

```sh
PROOF_TOOLS=/path/to/unpacked/aeneas PROOF_RUST=/path/to/rust-nightly \
  sh verification/check-extraction.sh
```

The original feasibility run verified the three tool versions, started at `Retention::new` and `Retention::step`, checked constructor, command and eviction bodies, rejected translation warnings, opaque declarations and proof placeholders, then printed digests. Charon receives the 2021-edition crate root directly. The library has no production dependencies or Cargo feature flags. To inspect the whole library, omit the extraction roots and remove `-warnings-as-errors` to inspect warnings from derived traits. [Check script](check-extraction.sh)

## Before and after

| Native source | Original `Vec::drain` | Forward shift and `Vec::resize` |
| --- | --- | --- |
| Rust source SHA-256 | `ae409261f0350dfd17a9a0fa7a3935349420ecb4dd18abe55df09113fa9e3895` | `7b7a7d9e47a75c96520b89b147f7c4eb5c63ef121f522e9dcd53c8b4afa3f7a6` |
| Whole-library local axioms | 7 | 3 |
| Constructor and command-path local axioms | 4 | 0 |

Originally, `evict_oldest` obtained the new IDs from the opaque `alloc.vec.Vec.drain`. Aeneas also generated axioms for the drain type and the start/end methods of its range bounds. The revised Lean contains the shift loop body, indexed reads/writes and a `Vec.resize` call, for which the pinned Aeneas library supplies a model and specification. The three remaining whole-library declarations concern derived formatting or equality and disappear when extraction starts from the constructor and command entry points. [Aeneas vector model](https://github.com/AeneasVerif/aeneas/blob/nightly-2026.11.29-b434e6e/backends/lean/Aeneas/Std/Alloc/Vec.lean)

An intermediate `for dest in 0..retained` version (Rust source SHA-256 `4a70b7b6bdbaba7672e0704eb7b553349b195e853861f83497b3f5f83bdb008d`) introduced two warnings about missing `forward_overflowing` and `backward_overflowing` fields in the Lean model of the nightly Rust `Step` trait. The final implementation uses an explicit `while` loop. Its scoped extraction reports zero warnings and produces 219 lines of Lean.

Fresh runs of the final scoped native extraction produced SHA-256 `9b952015cf73da768a9201ae582891c16316afd4d5c9752e585eb66bbb2f0a76` for LLBC and `0a31eb73389e5bfd35d2b1a1b86c8be9051e88ce9bed8ea21156e947aac8cb19` for the Lean source. The check rejected both earlier Rust versions and a deliberately edited reference file.

## Refinement checks

The native proof runner re-extracts this source, compares it with the reviewed native model, and compiles the extracted module and proofs in a fresh directory. It audits transitive assumptions for each claimed theorem. The original extraction-only check remains available for inspecting the full translation. [Theorem coverage and replay](guarantees.md)

The original native Cargo tests used stable Rust 1.89.0. Charon used the pinned nightly sysroot for `aarch64-apple-darwin`. The M5 replay above adds WASM-target extraction. Equivalence of compiled binaries, allocation failure and WASM bindings remain outside the retention proof.
