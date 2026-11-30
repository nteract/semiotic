# First extraction of the native retention kernel

On 2026-11-30, Charon and Aeneas translated the actual Rust library into Lean definitions. The first extraction exposed an opaque `Vec::drain` on the eviction path. Rewriting the Rust implementation to shift surviving IDs forward and call `Vec::resize` eliminated all opaque declarations generated for the constructor and command path. A second change to explicit loop indexing also eliminated extractor warnings for that path. This run checks source translation. Lean type-checking, refinement proofs and WebAssembly-target extraction are open.

## Replay

The official Aeneas archive includes the Aeneas binary and dynamic libraries, a matching `charon`/`charon-driver` pair and version files for the Rust and Lean toolchains. The tested host used `aeneas-macos-aarch64.tar.gz`, SHA-256 `2824243aa0288f2c62bb5f2367183da60510f623d952e066acf8fbf61f79c8be`. [Aeneas nightly-2026.11.29-b434e6e](https://github.com/AeneasVerif/aeneas/releases/tag/nightly-2026.11.29-b434e6e)

The bundled Charon reports `0.1.329 (d8d7ce8db0d39b017f79d139ecf838134e22c14e)`. Its Rust channel is `nightly-2026-11-25` and its Lean library expects `leanprover/lean4:v4.36.0`. The probe used native `rustc 1.102.0-nightly (739adecd4 2026-11-24)` and the matching native standard library. Both Rust components were installed into a temporary prefix after checking their archives against the dated manifest. [Charon pin](https://github.com/AeneasVerif/charon/blob/d8d7ce8db0d39b017f79d139ecf838134e22c14e/charon/rust-toolchain) · [Rust distribution manifest](https://static.rust-lang.org/dist/2026-11-25/channel-rust-nightly.toml)

From `experiments/semiotic-4`, run with the absolute paths to the unpacked Aeneas archive and compiler prefix, plus `rg` and `shasum` on the host path.

```sh
PROOF_TOOLS=/path/to/unpacked/aeneas PROOF_RUST=/path/to/rust-nightly \
  sh verification/check-extraction.sh
```

The script verifies the three tool versions, starts at `Retention::new` and `Retention::step`, checks that constructor, command and eviction bodies were generated, rejects translation warnings, opaque declarations and proof placeholders, then prints digests. On the tested host it requires a byte-for-byte match with the checked-in [generated Lean](generated/aarch64-apple-darwin/SemioticRetention.lean). It leaves its LLBC and Lean output in a fresh temporary directory. Charon receives the 2021-edition crate root directly. The library has no production dependencies or Cargo feature flags. To repeat the whole-library extraction, run the same commands from the script with both `--start-from` arguments omitted and `-warnings-as-errors` removed to inspect the known external-definition warning from the derived traits. [Check script](check-extraction.sh)

## Before and after

| Native source | Original `Vec::drain` | Forward shift and `Vec::resize` |
| --- | --- | --- |
| Rust source SHA-256 | `ae409261f0350dfd17a9a0fa7a3935349420ecb4dd18abe55df09113fa9e3895` | `7b7a7d9e47a75c96520b89b147f7c4eb5c63ef121f522e9dcd53c8b4afa3f7a6` |
| Whole-library local axioms | 7 | 3 |
| Constructor and command-path local axioms | 4 | 0 |

Originally, `evict_oldest` obtained the new IDs from the opaque `alloc.vec.Vec.drain`. Aeneas also generated axioms for the drain type and the start/end methods of its range bounds. The revised Lean contains the shift loop body, indexed reads/writes and a `Vec.resize` call, for which the pinned Aeneas library supplies a model and specification. The three remaining whole-library declarations concern derived formatting or equality and disappear when extraction starts from the constructor and command entry points. [Aeneas vector model](https://github.com/AeneasVerif/aeneas/blob/nightly-2026.11.29-b434e6e/backends/lean/Aeneas/Std/Alloc/Vec.lean)

An intermediate `for dest in 0..retained` version (Rust source SHA-256 `4a70b7b6bdbaba7672e0704eb7b553349b195e853861f83497b3f5f83bdb008d`) introduced two warnings about missing `forward_overflowing` and `backward_overflowing` fields in the Lean model of the nightly Rust `Step` trait. The final implementation uses an explicit `while` loop. Its scoped extraction reports zero warnings and produces 219 lines of Lean.

Fresh runs of the final scoped native extraction produced SHA-256 `9b952015cf73da768a9201ae582891c16316afd4d5c9752e585eb66bbb2f0a76` for LLBC and `0a31eb73389e5bfd35d2b1a1b86c8be9051e88ce9bed8ea21156e947aac8cb19` for the Lean source. The check rejected both earlier Rust versions and a deliberately edited reference file.

## Remaining proof work

Write an independent bounded-suffix specification and prove it for the extracted function, including loop termination, index arithmetic and the preserved order of survivors. The generated code imports the Aeneas standard library and uses its loop and machine integer models. Checking generated declarations alone gives no information about all transitive assumptions. A checked theorem and its Lean assumption report are needed before describing retention as proven.

The native test compiler and the Charon nightly differ. This probe used the distributed nightly sysroot for `aarch64-apple-darwin`. The optional Miri/full-MIR sysroot, target-specific behavior, compiled binary equivalence, allocation failure and the WASM interface remain outside this result.
