# Rollback of a streaming line push

A rejected push can occur after the line has drained buffered observations, evicted visible rows or updated a window. The next push must see the last accepted state. The Rust feed records the changed rows and keys while staging an update. It publishes the frame and its semantic evidence together after preparation succeeds. [Feed implementation](../../crates/static/src/feed.rs)

## A failed push and a clean retry

Consider a line showing ten-millisecond window sums, with ten milliseconds of allowed lateness and two retained windows. Seed it with observations `(time, value)` of `(1, 3)`, `(11, 2)` and `(21, 4)`. A push of `[(31, 1e308), (32, 1e308), (50, 2)]` advances the event-time frontier and releases observations. The two large readings land in the same window and the push returns `windowSumOverflow`.

Retry with `[(31, 4), (32, -1), (50, 2)]`. The visible windows starting at 20 and 30 have sums 4 and 3. Flushing releases the reading at 50 and leaves sums 3 and 2. The packed browser check compares both entire frames to a second chart that received only the corrected batch. It also observes the table and pending-event indicator before the retry. [Mounted WASM check](../../scripts/check-mounted-line-ingestion.mjs)

## What the proofs cover

| Shipping Rust | Guarantee and assumptions |
| --- | --- |
| Transaction coordinator | Given a staging operation whose journal restores the pre-call state, any ordinary staging or preparation error returns the original state and frame evidence. Success retains the prepared candidate and returns its output. For every finite sequence of pushes, flushes and clears, the receipts and final state agree with a specification that can refer directly to the pre-call state. After rejection, any subsequent sequence behaves as it would have before that call. The proof quantifies over implementations of the Rust transaction trait satisfying its inverse law. [Coordinator](../../crates/static/src/transaction.rs) · [Trace and retry proofs](transaction/TransactionSpec.lean) |
| Retained rows | Given the sequence behavior of four bulk vector edits, appending under a capacity keeps exactly the newest suffix in order. With no configured capacity, a combined length above 50,000 rejects before editing. Undo restores the exact original sequence, including an evicted prefix or all rows replaced by aggregates. A compiled probe exercises the four standard-library edits with owned values on both targets. [Row policy](../../crates/static/src/row_window.rs) · [Proofs](rows/RowWindowSpec.lean) · [Compiled probe](rows/bulk_probe.rs) |
| Event-time journal | For any finite sequence of keyed edits, the first edit records the original value or absence. Repeated edits at the same key reuse that entry. Restoring the entries recovers every original lookup. The theorem assumes keyed replacement returns the previous value, cloning preserves it and iteration delivers the saved entries. The extracted four-field restore applies the scalar checkpoint and each collection’s rewind to the corresponding field. When those rewinds recover the held observations, raw-ID membership and window statistics, the whole streaming state is restored. The scalar checkpoint includes the event-time frontier and counters, tie-breaking sequence and latest aggregate time. [Journal proofs](journal/JournalSpec.lean) · [Four-field restore](../../crates/static/src/line_stream/stream_state.rs) · [Collection adapters](../../crates/static/src/line_stream/journal_tables.rs) |

The extracted coordinator and undo policies leave a concrete integration obligation. The feed must journal every mutable field, pass the matching record on each path and use collection operations that obey those laws. Native tests exercise the actual maps and sets, failure after staging, retained-row admission, report-size rejection after eviction, frame evidence and recovery. They also check that aggregate rollback keeps the raw-ID index empty. The packed test checks that an ID drained from a previous batch still counts as present later in the same push. Serde decoding, floating-point arithmetic, SVG/JSON encoding, allocation failures, panics and browser effects lie outside the source-extracted rollback guarantee. [Concrete journal tests](../../crates/static/src/line_stream/rollback_tests.rs) · [Public feed tests](../../crates/static/tests/line_ingestion.rs)

The combined proof joins the extracted row operations, sparse journal loop, four-field restore, and transaction coordinator. It quantifies over any finite history, all intermediate ordinary errors and every future retry. Its premises say which mutations the adapter recorded and which storage operations it invokes. The proofs of the inverse then recover the entire logical data state, prior evidence, and the sequence of future frames and errors. [Composed theorems](FeedRollback.lean)

## Reproduce

From `experiments/semiotic-4`, activate the pinned Lean and extraction toolchains. Each proof gate extracts the production Rust for Apple Silicon and wasm32 and rechecks its audited theorem roots with nanoda. The mutation mode makes a deliberate change to a temporary source copy and checks that it breaks the intended proof. [Lean environment](../lean-environment.md) · [Toolchain and targets](../extraction.md)

```sh
bash verification/rollback/check.sh --mutation
cargo test --locked -p semiotic4-static --test line_ingestion
cargo test --locked -p semiotic4-static --lib line_stream::rollback_tests
```
