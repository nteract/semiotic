# Incremental streaming primitives

`@semiotic-experiment/stream-primitives` is an independently packable workspace package with subpath exports. A consumer can adopt a worker policy without loading a layout engine. Build with `node scripts/build-stream-primitives.mjs` from the v4 workspace.

| Subpath | Use |
| --- | --- |
| `/retention` and `/retention.wasm` | A private Rust identity window per chart, with explicit capacity, selection and optimistic revision checks |
| `/transaction` | A transactional JSON feed for Rust layout engines implementing the feed ABI |
| `/worker` | Worker admission, reply consumption and presentation waiting decisions |
| `/frame` | Validate full and delta frame revisions, request recovery frames and defer while paused |
| `/attachment` | Bind a possibly asynchronous mount to an independently disposable host surface |
| `/linked` | Share pin, hover and [per-control filters](interaction.md#filter-several-views-together) across chart hosts |

## Retention

```ts
import { createRetention } from "@semiotic-experiment/stream-primitives/retention"
const ids = await createRetention(128)
const revision = ids.append(17, 0)
ids.select(17, revision)
ids.dispose()
```

Each owner instantiates the compiled `semiotic-retention` crate with capacity 1–50,000. IDs are unsigned 32-bit integers. Append drops oldest IDs to respect the bound, clearing selection if evicted. `append`, `select` and `resize` return the new revision or throw an error such as `{code: "staleRevision"}`. Rejected operations preserve the entire window. Omit the expected revision to operate on the current state. `snapshot()` copies the ID window on demand. The engine never receives the caller's chart data. The host adapter adds capacity and ABI checks around the [retention transition contract](retention-v1.md).

## Transactional chart feeds

```ts
import { createTransactionalFeed } from "@semiotic-experiment/stream-primitives/transaction"
const feed = await createTransactionalFeed({ ...layout, nodes: [], edges: [] }, { source: networkModule })
feed.push({ nodes, edges })  // throws if the Rust owner rejects the batch
const acceptedReport = feed.snapshot()
feed.dispose()
```

The supplied network or physics WASM engine must implement the retained `feed_open(handle)` / `feed_push(handle)` / `feed_close(handle)` ABI, including Rust-side validate-before-commit or rollback. The wrapper shares one instance of a compiled module between its feeds. Each feed has its own handle, which `dispose` gives back, and a module without `feed_close` is refused as `incompatibleWasm`. If a call stops the engine, every feed that shared it reports `engineFault` and is opened again. The wrapper keeps the last accepted serialized report and guards use after disposal. Rust owns the rollback guarantee for engine state. Network and physics chart constructors use this same path.

## Transport and lifecycle

V3’s shared `ModuleWorkerSession`, used by force, ProcessSankey and physics, imports the same generated admission policy as the v4 worker. The 65th simultaneously pending request rejects before posting. Aborting or resolving a request releases its slot. Existing requests retain their result and error channels. Physics captures original main-thread datums only after posting succeeds, so an admission rejection cannot overwrite a previous datum. The v4 frame and attachment decisions can be adopted separately.

The lab-backed transitions apply to the retention, rollback, worker and attachment models. Browser scheduling, WASM marshalling, worker crashes and callbacks remain integration-test responsibilities. The separate linked-identity and hit-testing helpers have executable contracts. Those contracts are checked by the Rust, WASM and browser suites. The streaming package tests use actual compiled retention and network modules. Tests for the browser/worker and mounted framework packages continue to exercise lifecycle behavior under asynchronous completion.
