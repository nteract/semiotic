# Native retention guarantees

Lean checks properties of the Charon/Aeneas translation of the Rust `Retention::new` and `Retention::step` functions, including the in-place eviction loop reached by `step`. The checked target is `aarch64-apple-darwin`. The M1 extraction record identifies the original Rust source, toolchain and library assumptions. [Rust source](../crates/retention/src/lib.rs) · [Extraction record](extraction.md) · [Lean environment](lean-environment.md)

| Property | Admitted inputs and checked result | Theorem |
| --- | --- | --- |
| Initialization | Zero capacity rejects. Every positive capacity starts at revision zero with empty IDs and no selection. | [initialize_zero and initialize_positive](proofs/Lifecycle.lean) |
| Eviction | For any count from zero through the number of live IDs, the loop terminates safely, leaves exactly the original ordered sequence with that prefix removed, and clears selection iff it belonged to the removed prefix. Capacity and revision are preserved. | [evict_oldest_spec](proofs/Eviction.lean) |
| Append | At the current revision, for a positive capacity, a window within that bound, a fresh ID and an incrementable revision, success retains the capacity-bounded suffix of the old IDs followed by the new ID. The receipt and committed revision equal the old revision plus one. | [append_spec](proofs/Append.lean) |
| Capacity change | At the current, incrementable revision and for any positive new capacity, success keeps the newest suffix, stores the requested capacity, reconciles selection, and advances the revision once, including same-capacity commands. | [resize_spec](proofs/Resize.lean) |
| Selection | At the current, incrementable revision, selecting a live ID or clearing selection succeeds, acknowledges the next revision and preserves all other state. | [select_spec](proofs/Selection.lean) |
| Revision overflow | At the current maximum revision, every otherwise admissible command returns the overflow rejection with the entire original state. | [overflow_preserves_state](proofs/Selection.lean) |
| Rejections | Any stale command preserves the entire state. At the current revision, a zero capacity, duplicate append or selecting a missing ID returns its specified rejection and preserves state, including at revision exhaustion. | [Lifecycle rejection theorems](proofs/Lifecycle.lean) |

The list suffix and prefix predicates state the expected result independently of Rust's copying strategy. Lean checks the array bounds, integer arithmetic and termination of the forward-copy loop through the Aeneas standard library models. The audit inspects transitive axiom dependencies and permits only `propext`, `Classical.choice` and `Quot.sound`. The compiler, extraction tools, library models and binary caches remain trusted. Real allocation failure, compiled binary equivalence, WASM, scheduling, SVG and floating-point geometry are outside the scope of these theorems. Geometry has separate empirical checks. [Audit](proofs/Audit.lean) · [Coordinate cases](../contracts/scatter-coordinates.md)

## M2 coverage

The M2 replay extracted the same reviewed Lean module from the expanded retention crate and reran the proofs and eviction mutation check. The full Rust source SHA-256 was `4ade7a5fd0690e5d5cccc0fe03dac8c9d19280f71558127f5110821c200b4454`, the scoped LLBC SHA-256 was `29f40781fd219a16b202dc744169b564765af297547532e7a75b508253db17ee`, and the generated Lean SHA-256 was `0a31eb73389e5bfd35d2b1a1b86c8be9051e88ce9bed8ea21156e947aac8cb19`. [Reviewed model](generated/aarch64-apple-darwin/SemioticRetention.lean)

The scatter engine uses the checked retention path for individual appends, capacity changes and selection. M2 adds `Retention::acknowledge` and `Retention::replace_order` for changes to row payloads and whole windows. These methods and the scatter engine's command translation, source-ID mapping, snapshots and SVG have executable conformance tests. The scope of the Lean theorems is the three kernel operations and their initialization described above. [Rust scatter engine](../crates/scatter/src/engine.rs) · [Live command traces](../fixtures/live-scatter-v1.json) · [Live scatterplot contract](../contracts/live-scatter.md)

## Reproduce

Set up the pinned compiler, extractor and Lean libraries using the two records above, then run the command from `experiments/semiotic-4`.

```sh
sh verification/check-proofs.sh --mutation
```

The check regenerates the scoped model, compares it with the reviewed target artifact, and builds each proof with warning-as-error in a fresh directory. Mutation mode changes only a temporary Rust copy, extracts it again and compiles the resulting Lean model before checking whether the eviction proof rejects it. A native five-to-three resize retains `[7, 14, 3]` in the clean implementation. The mutated offset uses the remainder modulo two and retains `[11, 29, 7]`. The re-extracted mutant keeps the loop signature and fails the loop invariant. The experiment branch contains a macOS CI job for the same check. M5 still includes finite command-sequence invariants, target comparisons and deliberately changing a verified feature through its full lifecycle.
