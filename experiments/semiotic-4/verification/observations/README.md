# Where every scatter observation goes

For a normalized scatter table of any representable length, the Rust projector keeps every row in source order. A row with both coordinates produces one point. A row missing either coordinate produces one omission naming the missing fields. The same projector handles a static scene, a full streaming window and the newly appended suffix of a streaming window. [Rust partition](../../crates/scatter/src/observation.rs) · [Static entry](../../crates/scatter/src/lib.rs) · [Live entry](../../crates/scatter/src/engine.rs)

Consider this five-row input. The table lists IDs `7, 4, 11, 2, 5`. The point layer contains `7, 2`, in that order, and the omissions list contains `4, 11, 5`.

| ID | x | y | Point or omission |
| --- | --- | --- | --- |
| 7 | 3 | 4 | Point |
| 4 | missing | 99 | Missing x |
| 11 | missing | missing | Missing x and y |
| 2 | 8 | 9 | Point |
| 5 | 100 | missing | Missing y |

Only rows 7 and 2 contribute to the static domains, giving x bounds of 3 to 8 and y bounds of 4 to 9. Evicting the first three source rows removes one point and two omissions. If the next appended point changes the scale, the surviving point still carries ID 2 and receives its position from the new projection.

## What Lean checks

| Property | Scope |
| --- | --- |
| Classification and order | The extracted Rust loop terminates and produces precisely the two ordered lists prescribed by the four coordinate-presence cases. The table retains the input vector and its values. A caller supplies a coordinate function that returns normally for each complete pair in its input. [Partition](Partition.lean) |
| Accounting | For every ID, its count across points and omissions equals its count in the source. The two output lengths sum to the input length. With unique source IDs, each admitted ID occurs exactly once across the two outputs. The equality also covers repeated IDs at the level of the internal kernel. [Accounting](Accounting.lean) |
| Domain availability | The static Rust scan initializes both ranges from the first complete pair and folds the remaining complete pairs in source order. Both domains exist exactly when at least one complete pair exists, including when the table is nonempty and consists entirely of omissions. The theorem parameterizes the numeric range update. [Rust scan](../../crates/scatter/src/observation_domain.rs) · [Domain proof](Domain.lean) |
| Exported scene | Composing the extracted partition and point-layer projector preserves the exact table, points, omission reasons, revision, plot and both domains in the in-memory snapshot. The static composition also uses the extracted domain scan, proving domain availability when the coordinate callback needs it. [Source projector](../../crates/scatter/src/projection.rs) · [Snapshot theorems](ObservationContract.lean) |
| Streaming edits | For any evicted prefix and appended batch, dropping each list’s own prefix count and appending its new items gives the same lists as rebuilding at the same geometry. After a scale or viewport change, rebuilding gives the same surviving point IDs in the same order at the new coordinates. This establishes the list law that the patch producer and browser consumer must implement. [Window theorem](ObservationContract.lean) · [Patch producer](../../crates/scatter/src/engine.rs) |

## What still runs

Admission, finite-number normalization, signed zero, numeric extrema and pixel arithmetic run against compiled Rust and an independent TypeScript implementation. The live extrema index uses counted maps. A 1,200-transition test compares its results and patch decisions with fresh scenes. Other checks cross the Rust/WASM serialization boundary and validate emitted JSON, SVG and compiled artifacts. [Native fixtures](../../scripts/check-native-scatter.mts) · [Live differential test](../../crates/scatter/src/engine.rs) · [WASM comparison](../../scripts/check-wasm-parity.mjs)

A packed chart test mixes all four coordinate-presence cases, evicts points and omissions, and changes the plotted range. It checks the six surviving table rows and their values, excludes partial-coordinate outliers from the domains and traverses the three rendered IDs with the keyboard. The test exercises SVG and Canvas on the main thread and in a real worker. The packed static player has its own browser checks. These tests cover the host’s mapping from numeric IDs to authored labels, DOM and keyboard behavior, drawing, and transport. [Streaming browser test](../../scripts/check-streaming-host.mjs) · [Snapshot player](../../scripts/check-snapshot-player.mjs)

The native coordinate fixture retired three repeated assertions for omission count, ID order and missing-field lists. The proof covers every normalized input, and the independent JSON and TypeScript fixture comparisons still exercise the full wire representation. [Rust fixture](../../crates/scatter/tests/coordinates.rs) · [Wire comparison](../../scripts/check-native-scatter.mts)

## Reproduce

Activate the pinned extraction and Lean tools, then run the gate from `experiments/semiotic-4`. The gate extracts the production modules for Apple Silicon and wasm32, checks ten theorem roots per target with nanoda, and re-extracts four deliberate source changes on wasm32. The mutations corrupt a point ID, mislabel a missing field, seed the y range with x, or drop the table at export. Each must break its named theorem. The checks assume the documented extraction and standard-library models and ordinary successful allocation. [Toolchain](../extraction.md) · [Audit roots](ObservationAudit.lean) · [Gate](check.sh)

```sh
bash verification/observations/check.sh --mutation
cargo test --locked -p semiotic-scatter
```
