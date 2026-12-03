# Semiotic 4 implementation guarantees

Lean and the independent nanoda checker verify retained-identity transitions for two separately extracted Rust targets. The native CLI also exposes a fixed point-layer body whose in-memory projection preserves every prepared observation. The machine-readable record ties each RFC obligation to its status, source revision and SHA-256, checked target, theorem roots or executable tests, and trust assumptions. [Guarantee manifest](guarantees.json) · [Current library coverage and test retirement](library-resilience.md)

The scatter observation gate extends upstream from the prepared point layer. It extracts the Rust code that decides which normalized rows become points or omissions and which complete pairs enter the static domains. This gate records its own target audits and mutation checks. [Observation guarantees](observations/README.md)

| RFC obligation | Checked scope |
| --- | --- |
| P01–P04 | Ordered retention, selection and revision semantics of the shipping ID kernel for append, resize, select, keep-selected, acknowledge and installing a validated replacement order. Rejection preserves every field. |
| P07 | For every finite list of admitted kernel requests, each receipt and post-state obey the transition contract. After successful initialization the final revision equals the count of accepted calls. A positive capacity, bounded size, unique live IDs, and live-or-absent selection hold throughout. [Sequence theorem](proofs/Trace.lean) |
| P09 | For a prepared native v1 point layer, the actual Rust projection preserves the supplied revision, clip, domains, ordered points, omissions and table values. Structural validity transfers from the input. Numeric payloads can have any type. [Projection theorem](proofs/Snapshot.lean) · [Wire contract](../contracts/snapshot-body.md) |
| P05, P06, P08 and delivery | Source-scene construction and partitioning, wire parsing, row payloads, source-ID mapping, browser ownership, and framework activation have executable coverage. M6 also tests content binding, bounded loader admission, engine-free SVG/Canvas playback and artifact replacement. [Artifact checks](../scripts/check-snapshot-artifact.mjs) · [Packed player](../scripts/check-snapshot-player.mjs) · [Generated consumers](../scripts/check-delivery-consumers.mjs) |

All ten live scatter commands use a covered identity-commit path. For batch/replace/remove, the finite-trace theorem takes the candidate identity order after the caller's duplicate screen. Construction of that order, validation in the Rust `BTreeSet`, mutation of the payload map and translation of authored IDs remain conformance-tested. The standalone commit-order theorem establishes the exact surviving suffix even for arbitrary input vectors; the uniqueness guarantee in a composed trace requires the admission boundary. [Commit-order theorem](proofs/Edits.lean) · [Kernel invariants](proofs/KernelStep.lean)

Each retention replay checks the target triple and pointer width in its freshly extracted Charon IR. Apple Silicon uses 64-bit pointers and wasm32 uses 32-bit pointers. The two reviewed Lean files are identical for these roots. Lean and nanoda check all 26 retention theorem roots on each extraction. They also check two native projection roots. The allowed foundational axioms are `propext`, `Classical.choice` and `Quot.sound`. Allocation success, extractor/library semantics and compiler correctness are assumptions. FFI, floating-point layout and behavior of the compiled binary require separate evidence. [Tool pins and extraction](extraction.md) · [Axiom policy](proofs/AxiomPolicy.lean)

## Maintenance exercise

The new live operation `retainSelected` keeps a selected record with its existing ID, values and selection. Without a selection it empties the window. Either accepted command advances the revision once, including a no-op. The change added an extracted Rust operation, a 40-line Lean module covering success/stale/overflow, nine hand-authored trace steps and an end-user button. The sequence proof now covers the operation in any position. Browser tests exercise the button with the packaged WASM in main and worker modes, checking the original values and hover after retention. [Feature proof](proofs/RetainSelected.lean) · [Wire contract](../contracts/live-scatter.md) · [Browser exercise](../scripts/check-browser-host.mjs)

On the local Apple Silicon machine with cached dependencies, the dual-target retention replay and six mutation checks took 73 seconds. The projection replay with a domain-swap mutant took about 10 seconds. These are elapsed checker times. Human review effort has not been measured. The replacement commit reuses the existing eviction loop and allocated vector; duplicate screening keeps its existing complexity. The keep-selected operation also filters the engine's row map. Its latency has not been benchmarked.

The pinned independent checker's text export worked with Lean 4.36. The alternate lean4lean binary rejected this toolchain's object header. The projector moves numeric fields parametrically because the pinned Lean backend could not elaborate a generated concrete `F64` type in isolation. The shipping renderer uses binary64 and the wire checks cover finite extrema. Rust arithmetic, serializer behavior and content identity are outside the projection theorem.

## Replay M5

Prepare the toolchain described in the linked extraction and Lean environment records, including the nightly wasm32 standard library. Run these commands in the experiment directory.

```sh
python3 verification/check-manifest.py
sh verification/check-proofs.sh --mutation
sh verification/check-projection.sh --mutation
```

The negative controls re-extract Rust with a wrong eviction offset, revision increment or selection reconciliation. Each target must reject the defect in its intended proof, and the native witness demonstrates the changed behavior. A separate native projection mutation exchanges the domains; it must still compile and then fail observation equality. [Rust witnesses](mutation-window.rs) · [Mutation checks](check-mutations.sh) · [Lean environment](lean-environment.md)

## Historical M1 scope

At M1, Lean checked properties of the Charon/Aeneas translation of the Rust `Retention::new` and `Retention::step` functions, including the in-place eviction loop reached by `step`. The checked target is `aarch64-apple-darwin`. The M1 extraction record identifies the original Rust source, toolchain and library assumptions. [Rust source](../crates/retention/src/lib.rs) · [Extraction record](extraction.md) · [Lean environment](lean-environment.md)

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

## Historical M2 replay

The M2 replay extracted the same reviewed Lean module from the expanded retention crate and reran the proofs and eviction mutation check. The full Rust source SHA-256 was `4ade7a5fd0690e5d5cccc0fe03dac8c9d19280f71558127f5110821c200b4454`, the scoped LLBC SHA-256 was `29f40781fd219a16b202dc744169b564765af297547532e7a75b508253db17ee`, and the generated Lean SHA-256 was `0a31eb73389e5bfd35d2b1a1b86c8be9051e88ce9bed8ea21156e947aac8cb19`. [Reviewed model](generated/aarch64-apple-darwin/SemioticRetention.lean)

The scatter engine uses the checked retention path for individual appends, capacity changes and selection. M2 adds `Retention::acknowledge` and `Retention::replace_order` for changes to row payloads and whole windows. These methods and the scatter engine's command translation, source-ID mapping, snapshots and SVG have executable conformance tests. The scope of the Lean theorems is the three kernel operations and their initialization described above. [Rust scatter engine](../crates/scatter/src/engine.rs) · [Live command traces](../fixtures/live-scatter-v1.json) · [Live scatterplot contract](../contracts/live-scatter.md)
