# Streaming guarantees

A fixed-capacity chart has a simple reference implementation. Concatenate all
accepted rows, take the newest rows that fit, then rebuild the scene. The
proofs below relate the retained chart to that reference for every finite input
history and window size. Rust validates each operation before it enters the
history.

| Guarantee | What it establishes |
| --- | --- |
| Static/push equivalence | Taking the bounded suffix after each batch gives exactly the same ordered rows as taking it once at the end. Empty and oversized batches are included. |
| Scatter scene reconstruction | The evicted source prefix determines exactly which old marks and omissions to drop. Stable geometry can reuse surviving projected marks. With new geometry, reprojecting surviving source rows and appending the new marks gives the full rebuild. |
| Scatter packet size | With incoming identities distinct from old ones, any correct prefix-drop/literal-append packet needs at least `min(capacity, batch length)` new rows. Sending exactly the retained incoming suffix achieves the bound. |
| Indexed extrema | Subtracting evicted observations and adding kept arrivals gives the exact multiplicity of each drawable value. A repeated endpoint survives until the last drawable copy leaves. |
| Histogram and heatmap | For any row classifier (including rows omitted from all bins), any bin and any finite sequence of batches, removing evicted contributions and adding retained arrivals yields the static count in that bin. |
| Waterfall carry | For arbitrary successful batch histories, accumulating expired rows in input order gives the same carry as scanning the expired prefix of the complete history. With signed integer deltas, each visible semantic bar has exactly the two cumulative endpoints it had before eviction. Missing values occupy window capacity and skip a bar. |
| Count packet size | For every pair of finite grids, assigning the final value once to each changed cell reconstructs the target. Every correct packet that assigns individual cells must name each changed cell. The emitted packet achieves the minimum number of assignments, including zero when counts cancel out. |

Both lower bounds count entries in the stated wire formats. Bytes, validation,
browser painting and total running time have separate costs. A domain change
can require reprojecting every surviving drawable point. The count engine must
classify accepted arrivals and remove evicted contributions even if the final
count packet is empty. The bounds apply to fixed-capacity retention and fixed
bin definitions. Waterfall uses an ordered fold. Putting the initial balance
into the sum at a different point can change floating-point rounding. The
universal carry identity preserves operation order for any accumulator.
The exact signed endpoint theorem uses integer arithmetic. The Rust scenes
use binary64 and skip bars whose projected width is zero. Network and physics use their own layout guarantees.

## Replay native traces

From the experiment root, use the pinned environment described in
[the Lean setup](../lean-environment.md). Run

```sh
cargo build --release --locked -p semiotic4-scatter
cargo build --release --locked -p semiotic4-static --example count_trace --example waterfall_trace
python3 verification/streaming/check.py target/release/semiotic4-scatter --out target/streaming-proofs.json
python3 verification/streaming/check-bins.py target/release/examples/count_trace --out target/count-proofs.json
python3 verification/streaming/check-waterfall.py target/release/examples/waterfall_trace --out target/waterfall-proofs.json
```

The replay scripts generate Lean propositions from the actual CLI input,
per-step full scene and packet. They run the repository's axiom audit and
export successful proofs and their dependencies to the independent nanoda
kernel. Each output JSON includes the input and trace bytes as strings,
hashes for those bytes and the generated certificate, and the theorem roots.
The Lean model files contain the universal proofs. These finite receipts
exercise the native binary on defined fixtures.

Scatter fixtures cover rolling extrema, source IDs, missing coordinates,
oversized inputs, selection, stale revisions, static array replacement and
recovery after full refresh. The pixel comparisons use exact rationals on
inputs with exactly representable projected coordinates. The histogram and
heatmap replay independently searches intervals and checks all cells and raw
counts, including null, below-range, upper-bound and overflow observations.
The waterfall replay compares each native push with a fresh full-history native
chart and checks retained identities, signs, baselines and endpoints on
exactly representable fixtures. The separate rounding witness starts at
`2^53` and adds one. The first floating-point bar ends at `2^53`. Its exact
integer endpoint is `2^53 + 1`. After that gain is evicted, the same one-unit
difference appears in the displayed starting balance. Each replay also
corrupts the returned data and requires the kernel to reject each forged
receipt.
