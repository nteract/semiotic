# Reproducing the Lean proof environment

On Apple Silicon macOS, run from `experiments/semiotic-4` with the repository's Node 22.23.2, Bash, Git, curl, Python 3, ripgrep and the Xcode command line tools. The cache directory can be reused across runs. Allow roughly 6 GB for the toolchain, source checkouts, downloaded archives and compiled modules.

```sh
proof_cache=$(mktemp -d)
bash verification/setup-lean.sh "$proof_cache"
. "$proof_cache/env.sh"
```

The script verifies the SHA-256 of the official Lean 4.36.0 compiler archive and Aeneas's corresponding Apple Silicon Lean build archive. It checks out Aeneas commit `b434e6e83413c88a359dd15a2068885ccc4744c2` and the precise revisions in its Lake manifest, including mathlib `fc4f59e577feb1a4956671bc04ac18aaaf8cd842`. Lake's mathlib cache client retrieves the compiled dependencies imported by the backend and the network layout proof. The final smoke check loads Aeneas with the pinned compiler. These compiler, library and binary-cache artifacts form part of the verification environment. [Lean release](https://github.com/leanprover/lean4/releases/tag/v4.36.0) · [Aeneas release](https://github.com/AeneasVerif/aeneas/releases/tag/nightly-2026.11.29-b434e6e) · [Lake manifest](https://github.com/AeneasVerif/aeneas/blob/b434e6e83413c88a359dd15a2068885ccc4744c2/backends/lean/lake-manifest.json)

Sourcing `env.sh` selects the compiler and adds the current directory and built libraries to Lean's import path. Proof checkers can compile fresh copies of a generated model and its dependent theorems together in any temporary directory. Generated `.olean` files belong in that directory. Fresh source extraction also needs the Charon and Rust tools described in the extraction record. [Extraction record](extraction.md)

CI selects its setup by proof dependency. Rust source extraction uses the full environment above. Network and frame proofs use `--mathlib-only` with the same pinned manifest and the transitive dependencies of their actual imports. The measured axis suite uses `--kernel-only` and sources `kernel-env.sh`. Each suite checks its proofs with Lean and the independent nanoda kernel. [Workflow](../../../.github/workflows/semiotic-4.yml)
