# RFC 001 — Semiotic 4: Rust engine, Lean verification, and portable outputs

**Status:** Proposed — evaluation only\
**Target branch:** `experiment/semiotic-4-rust-lean`\
**Baseline:** Semiotic 3.15.0, `71fe198` (as reported in the original evaluation; re-confirm at M0)\
**Date:** 2026-11-30\
**Document provenance:** Reconstructed from the preceding RFC delivery summary and architectural discussion. The original workspace file was not recoverable; this is not a byte-identical copy of commit `e37f0756c87443f4311d4681ee1a432e2ebd8a81`. Additional implementation details and numerical gates below are proposals, not previously measured results.

## 1. Decision to evaluate

Semiotic 4 should become a framework-independent visualization engine with a portable scene and semantic representation, explicit runtime contracts, and a progressively verified computational core. Evaluate Rust as the implementation of that core, WebAssembly as a browser delivery mechanism, and Lean as a means of checking correctness of selected production implementations.

This RFC authorizes an isolated experiment, not the replacement of Semiotic 3, a public package release, or a commitment to Rust. The experiment must permit four outcomes:

1. Adopt a broad Rust engine for Semiotic 4.
2. Adopt selected Rust modules behind a framework-neutral host.
3. Adopt a framework-neutral TypeScript engine without a Rust dependency.
4. Revise or stop the proposed architecture.

Framework independence, explicit lifecycle semantics, conformance fixtures, and portable output contracts should remain useful in all outcomes.

## 2. Goals and non-goals

### Goals

- Perform ordinary major-version cleanup: inventory deprecated and underused functionality, consolidate overlapping interfaces, reduce dependency and consumer payload costs, and improve maintainability.
- Support React, Vue, Angular, and vanilla JavaScript without duplicating visualization semantics; allow further adapters such as Svelte later.
- Generate usable application source for React TSX, Vue components, and Angular component/template files.
- Produce static SVG natively without Node, React, or a browser, and support Canvas and SVG browser renderers.
- Preserve data identity, streaming behavior, accessibility, interaction, SSR/CSR semantic parity, and artifact evidence contracts.
- Establish a feasible route to machine-checked guarantees about the actual Rust implementation, not just a separate mathematical model.
- Compare performance, packaging, integration complexity and maintainability against appropriate controls.

### Non-goals for the pilot

No wholesale chart catalog translation, default backend change, public package rename, full compatibility promise, GPU renderer, Python wheels, native Node addon, PDF renderer, or new MCP server. PNG is a follow-up. Advanced statistical and network layouts are later admission candidates. Arbitrary framework-native widgets and callbacks are not automatically portable or verifiable.

## 3. Baseline and architectural inventory

Pin the exact upstream revision, lockfiles, browser versions, package build configuration, and measurement environment at M0. The earlier investigation identified Semiotic 3.15.0 and `71fe198`; verify those locally before claiming reproducibility.

Inventory every public entry point and retained chart family. Record public API usage evidence, dependencies, compatibility constraints, test coverage, current runtime ownership, and candidate migration disposition. Some existing core entry points may still depend on React; verify with dependency graph and packed-consumer tests rather than names alone.

Reuse current fixtures for streaming retention, updates and revisions, ingestion, frame timing, selection after eviction, lifecycle ownership, exact-domain rendering, artifact contracts, numeric auditing, and accessibility. Identify upstream bugs explicitly rather than preserving them accidentally through differential testing.

Each capability receives a disposition: portable core, host adapter, optional module, replacement, deferred evaluation, or proposed removal. Being outside the pilot is not a removal decision. Removal requires separate maintainer review and a migration story. Do not silently drop features to improve benchmark results.

## 4. Architecture

```text
React       Vue       Angular       Vanilla JS       Generated source
  |          |           |               |                 |
  +----------+-----------+---------------+-----------------+
                         |
              TypeScript host runtime
        lifecycle, input, measurement, DOM, paint
                         |
             coarse-grained engine interface
                         |
           +-------------+-------------+
           |                           |
    TypeScript control         Rust core / WASM
           |                           |
           +-------------+-------------+
                         |
           Canonical scene + semantic snapshot
                         |
      +---------+--------+---------+-------------+
      |         |                  |             |
    Canvas   Browser SVG      Native SVG      Access / JSON
```

The native Rust consumer calls the same core directly without a JavaScript host. Framework adapters own integration, not chart computation. Renderers consume scene geometry and semantic references rather than independently recomputing analytical meaning. The diagram is conceptual: native SVG links the Rust core directly.

### Core responsibilities

- Validated and normalized input, stable record identity, bounded storage, revisioned commands.
- Data transformations, grouping, binning, aggregation, missing-value policies and explicit numeric behavior.
- Scales, encodings, layout, clipping, scene construction, spatial indexing and hit testing.
- Deterministic selection and interaction state transitions.
- Semantic output, source mappings, diagnostics, capabilities and evidence suitable for existing artifact contracts.

### Host responsibilities

- Browser and framework lifecycle; DOM and event listener ownership; worker scheduling.
- Font resolution, text measurement, device pixel ratio, platform input, focus and accessibility APIs.
- Canvas painting and browser SVG initially; tooltips, slots, arbitrary custom components and application callbacks.
- Networking, clocks and external resource resolution. These enter the core as explicit data when needed.

Keep the core free of DOM, framework, ambient time, network and AI dependencies. Keep computation in the core where it has portable meaning; platform services must be explicit and versioned. Avoid per-mark JS/WASM crossings and avoid transporting an entire scene on every pointer event.

### Suggested experimental layout

```text
rfcs/001-semiotic-4-rust-lean-evaluation.md
experiments/semiotic-4/
  README.md
  contracts/           # schema, lifecycle, numeric profile, capabilities
  crates/
    core/              # engine state, normalized data, commands
    geometry/          # scale and scene preparation
    wasm/              # browser bindings
    svg/               # native static SVG backend
    cli/               # native validation and rendering
  packages/
    control-ts/        # framework-neutral comparison engine
    runtime/           # common host and renderer interfaces
    react/
    vue/
    angular/
    source-emitter/
  verification/        # Lean specifications, extraction, proofs
  fixtures/            # shared commands and expected properties
  benchmarks/          # workloads, raw results, decision thresholds
  examples/            # real packed consumers
```

Directory names are proposed; adapt to existing repository conventions at M0. Keep all experimental entry points isolated from the stable build and default exports. Do not introduce Rust/WASM startup or dependencies into ordinary v3 consumers.

## 5. Portable specification and extension model

Use a versioned, declarative portable chart specification as the interchange contract, not as a replacement for Semiotic's programmable APIs.

```json
{
  "schemaVersion": "0.1",
  "chart": "scatterplot",
  "data": {
    "idField": "id",
    "records": [
      {"id": "a", "revenue": 42, "growth": 0.12},
      {"id": "b", "revenue": 67, "growth": 0.18}
    ]
  },
  "encoding": {
    "x": {"field": "revenue", "scale": "linear"},
    "y": {"field": "growth", "scale": "linear"}
  },
  "viewport": {"width": 800, "height": 500},
  "streaming": {"capacity": 10000}
}
```

This is an illustrative proposed schema, not an existing public Semiotic API. Use an independently reviewed wire schema and generated or mechanically checked Rust and TypeScript types. Version changes explicitly. Enforce resource limits, stable errors and capability negotiation.

Host-side accessors may prepare typed columns before calling the core. Custom layouts may supply prepared geometry against a declared contract. Custom marks, tooltips and framework-native overlays remain extension points; do not require translating arbitrary JavaScript to Rust. Declare which properties remain verified, which are only conformance-tested, and which are outside the portable profile. Unsupported features produce diagnostics or explicit rejection, never silent omission.

## 6. Runtime and lifecycle contract

Distinguish committed state, completed scene preparation, and presentation. A proposed host API:

```ts
interface EngineHost {
  dispatch(command: Command): Promise<CommitReceipt>;
  snapshot(options?: { atLeastRevision?: Revision }): Promise<Snapshot>;
  presented(revision: Revision): Promise<PresentationReceipt>;
  subscribe(listener: (event: EngineEvent) => void): () => void;
  dispose(): Promise<void>;
}
```

This API is illustrative. A synchronous native implementation need not use promises. The TypeScript facade can expose synchronous operations where explicitly supported, but must not conceal asynchronous initialization behind existing synchronous APIs.

### State transitions

Define a pure transition function with explicit outcomes:

```text
step(state, command) -> Accepted(newState, receipt) | Rejected(error, state)
```

The pilot supports append, batch append, replacement, keyed update, removal, clear, capacity change, selection change and resize. Define duplicate ID, missing ID, invalid capacity, overflow, ordering, revision conflict and rejection policies. Adopt the baseline's retained behavior where appropriate; record deliberate deviations at M0. Distinguish data, configuration, interaction and scene revisions where needed, and specify how they combine into an identified snapshot.

A data commit must survive cancellation of a layout job. Publish scene and semantic output atomically for an identified source revision. A late worker or text measurement result must not publish after its ownership token is revoked. Coalescing may skip a paint, not a committed mutation. A presentation receipt identifies the actual presented revision, which can be newer than the requested revision. Failed or disposed operations must settle rather than leave pending promises.

Pointer and keyboard interaction refer to the actual displayed scene and its stable identities. Do not apply obsolete geometry to a current record by accident. Define reconciliation rules for selection after eviction or replacement. Disposing is idempotent, invalidates runtime handles and settles outstanding work; remounting creates a new owner. Report separately: retention eviction, rejected commands, queue backpressure, dropped or superseded presentation work, and unsupported capability.

## 7. Canonical scene and semantic contract

The snapshot contains schema version, input/source revision, scene revision, viewport, ordered scene layers, stable mark IDs, geometry, style, clipping, source mappings, semantic encodings, accessible navigation/table projection, diagnostics and declared completeness. Preserve source identities and aggregation membership or a documented bounded reference to them. Do not infer semantic facts from pixels.

Establish exact equality for discrete facts, ordering and identity where the contract requires it. Define tolerances for numeric geometry and measured text, and specify missing/nonfinite values, degenerate domains, rounding, signed zero and error behavior. Native and browser fonts can differ: record text measurement provider and distinguish exact structural parity from tolerated visual variation. Escape untrusted SVG text and attributes; bound inputs and output size.

Renderers may differ in anti-aliasing and platform typography without violating semantic parity. Browser and native exporters must not silently remove content or pretend unsupported features were rendered. Snapshot metadata records what actually happened.

## 8. Output surfaces

| Surface | Required pilot output |
| --- | --- |
| Framework adapters | React, Vue, Angular, vanilla JS |
| Browser rendering | Canvas and SVG |
| Native artifact | Static SVG from Rust without Node or React |
| Semantic output | JSON, accessible navigation, accessible data table |
| Generated application source | Buildable React TSX, Vue component and Angular component/template |

All outputs consume the same admitted chart configuration and canonical scene semantics. Generated source imports normal framework adapters; it must not contain copied engine algorithms. Build generated outputs in fresh framework applications outside monorepo resolution. Test mount, updates, resize, selection, cleanup, and SSR/hydration behavior appropriate to each framework. When WASM or a worker is unavailable, provide an explicit documented fallback or unsupported result; no silent semantic substitutions.

PNG follows the pilot; PDF, Python and GPU backends require separate evaluation. Native static SVG must be usable independently, not merely a wrapper around a browser screenshot.

## 9. Lean verification of the shipping implementation

Use a verification-guided development approach. Establish independent Lean specifications, then attempt to connect actual Rust source to them using Charon and Aeneas. See the [Aeneas project](https://github.com/AeneasVerif/aeneas), [Charon](https://github.com/AeneasVerif/charon), and [Lean](https://lean-lang.org/). Pin exact toolchain versions and supported constructs at M1; do not assume arbitrary Rust, dependencies, unsafe code, concurrency or floating-point operations can be extracted.

```text
Reviewed behavioral requirements -> Independent Lean specification
                                         ^
Rust implementation -> Charon -> Aeneas -> Lean implementation model
                                         |
                            machine-checked refinement proofs
```

Start with discrete logic, not the geometry or renderer. The implementation must be the actual code exercised by native and WASM consumers, or the coverage claim must say otherwise. Design simple owned state and explicit error paths within the supported subset. Avoid proof-only duplicate implementations that are never called by production. Keep FFI, platform services, allocation failure, worker scheduling and external dependencies outside the initial proof boundary unless specifically modeled and justified.

### Required initial theorems

| Guarantee | Obligation |
| --- | --- |
| Retention | After an accepted append, contents equal exactly the specified capacity-bounded suffix in order. |
| Resize | Shrinking retains the specified records; growth preserves records and order. |
| Rejection | Specified invalid commands leave state and revision unchanged. |
| Revisions | Accepted commands update exactly the required revision fields; stale commands cannot mutate current state. |
| Selection | Selected identities refer only to live records; unrelated changes preserve still-valid selections. |
| State coherence | Initialization establishes invariants and each admitted transition preserves them. |

Prove termination or totality for the admitted operations as supported by the model; specify integer overflow and representability assumptions. Composition over arbitrary finite command sequences follows by induction. This proves safety properties of the modeled transition system, not unrestricted liveness or freedom from all runtime failures. Recovery and eventual presentation require additional scheduling and resource assumptions.

Structural scene validation is a subsequent target: valid IDs, references, ordering, and source mappings. Numerical geometry requires explicit machine-arithmetic semantics or a justified error bound. Proving a theorem about real numbers is not proving an `f64` implementation. Keep rendering, fonts, accessibility platform behavior and aesthetic quality in empirical or human review boundaries.

### CI and proof integrity

- Fresh extraction from exact shipping sources and feature configurations; fail on unexpected generated diffs.
- Machine-check all admitted theorems with the pinned Lean toolchain; prohibit `sorry`, `admit`, unauthorized axioms and unreviewed trusted shortcuts in covered proofs.
- Inspect theorem statements and transitive assumptions; prevent weakening preconditions, narrowing supported input domains or redefining correctness to match a bug without review.
- Link each theorem to source revision, module/function, target configuration, extraction artifact, specification version, assumptions and status in a guarantee manifest.
- Verify native and WASM target coverage separately. Shared source alone does not establish target equivalence; compiler and bindings remain trust boundaries.
- Maintain differential and integration testing. A proof of a model plus conformance testing is distinct from proof of implementation refinement; report the distinction honestly.
- Mutation tests: deliberately insert an eviction-order bug, revision bug or selection reconciliation defect and demonstrate that the relevant proof or conformance gate rejects it. Restore clean source afterward.

A verified property is an externally meaningful behavioral obligation, not a percentage of lines covered. A public guarantee manifest distinguishes proven implementation properties, proven specifications with tested conformance, ordinary tests and unverified behavior.

## 10. Pilot and breadth checks

Implement a bounded streaming scatterplot as a vertical slice. Exercise stable record IDs, missing values, append/batch/replace/update/remove/clear/capacity commands, linear axes, labels, legends, clipping, resizing, pointer hit testing, keyboard navigation, accessible data access, native SVG and semantic export. Run the same trace through React, Vue, Angular and vanilla JS. Include multiple mounted charts and teardown during in-flight work.

Adversarial fixtures include empty/single-valued domains, duplicate IDs, invalid inputs, missing/nonfinite values, extreme magnitudes, out-of-order/stale messages, buffer eviction during selection, capacity shrink, repeated disposal, late worker replies, text measurements after remount, and repeated update/resize races. Fixture traces contain expected discrete states plus independently checked properties rather than only snapshots of existing implementation output.

Then implement a basic line chart (path ordering, missing-data gaps) and static bar chart (categorical order, negative/zero baseline). These are breadth checks for the scene and packaging boundaries, not a commitment to port the entire chart catalog. Network layouts, specialized statistics and advanced annotations follow only after the adoption decision.

## 11. Comparative evaluation

Use three arms with equivalent admitted behavior and workloads:

- **A:** pinned Semiotic 3.15.0, the existing consumer experience.
- **B:** framework-neutral TypeScript control, with the same pilot contracts and host architecture as C.
- **C:** Rust/WASM implementation, plus native Rust output.

Do not credit Rust for savings from eliminating React dependencies, removing a feature or reducing scope. Compare B vs C to isolate implementation-language effects; A vs B reveals architectural benefits. Record deliberate differences and unsupported behavior.

### Measurements

Measure packed consumer apps, not just internal build artifacts. Include complete compressed JS, WASM, worker assets, framework adapter incremental cost, required resources, cold network requests, initialization and first usable paint. Distinguish warm and cold paths and lazy loading. Measure throughput, p50/p95/p99 commit and paint latency, interaction latency, long-duration memory, peak memory, repeated mount/dispose, worker cancellation, native SVG speed and SSR/hydration behavior. Use fixed seeds, repeat runs, record environment and raw results. Report total and incremental costs with framework dependencies identified.

Use small static chart, 10k/50k point streaming, burst updates, repeated resize/selection and multi-chart lifecycle workloads. Avoid comparing unequal retention, geometry, event behavior or semantic features. WASM module splitting and JS tree shaking are not equivalent; measure small-chart payload and repeated shared runtime costs. Evaluate CSP, browser compatibility, offline asset loading, native distribution, debugging and cross-language API overhead.

### Proposed starting thresholds (freeze or revise at M0 before optimization)

These are illustrative targets, not achieved measurements or original exact RFC thresholds:

- All required conformance fixtures and clean consumer builds pass; no silent feature loss.
- Basic chart total incremental compressed payload no worse than the TS control without a documented compensating benefit.
- Cold first usable render and p95 interaction latency within 10% of the TS control under the declared primary workload; explain any exceptions.
- Rust delivers a material end-to-end win, e.g. at least 25% improvement in one important high-volume workload or memory metric, or a compelling verification/native deployment advantage with acceptable browser costs.
- No unbounded growth in repeated mount/dispose and bounded streaming tests within the declared observation window.
- Required initial Lean implementation theorems pass, mutation checks reject seeded defects, and a real feature change updates the specification/proofs and implementation without weakening guarantees.

Measure proof maintenance time, toolchain fragility, human review effort, extraction limitations, extra code and build costs. Record dissent and negative results. Decide on a broad core only if the overall benefits outweigh migration and ongoing maintenance costs; otherwise adopt selected modules or the TS control.

## 12. Delivery milestones and decision gates

| Stage | Deliverables and exit criteria |
| --- | --- |
| M0 — Baseline and scope | Pin source and environment; feature inventory; portable fixture corpus; measured baseline; numeric/lifecycle contracts; frozen evaluation thresholds. |
| M1 — Verification feasibility | Extract representative actual Rust buffer/state code into Lean; prove initial retention and transition properties; document trusted boundary, toolchain and supported subset; demonstrate a deliberate defect is rejected. Stop or revise if extraction is not practical. |
| M2 — Portable engine | TS control and Rust core implement the same commands; native SVG and semantic snapshots; shared trace and rejection comparisons pass. |
| M3 — Host and adapters | WASM loader, coarse-grained bindings, worker/lifecycle ownership, browser Canvas/SVG and React/Vue/Angular/vanilla integration; clean packed consumers and async race fixtures. |
| M4 — Breadth and source generation | Basic line and bar; generated buildable source for all three frameworks; SSR fallback behavior; limited v3 compatibility profile; confirm optional-feature packaging. |
| M5 — Proof integration | Required implementation theorems; fresh extraction; assumption/guarantee manifest; mutation checks; real feature maintenance exercise; target-specific coverage claims. |
| M6 — Decision | Reproducible comparative results, known gaps, migration estimate, maintenance evidence, and explicit recommendation among four outcomes. |

M1 is the first stop point: do not launch a broad Rust migration before extracting and proving representative shipping code. M3 provides a second stop point for integration and cold-start costs. At M6, do not merge experimental internals into stable paths merely because the pilot works. Promotion requires an explicit maintainer decision and a migration/release plan.

## 13. Implementation and migration rules

Prefer independent specifications and executable v3 reference behavior to mechanical translation. Keep the stable package and MCP deployment unaffected. Preserve compatibility through a deliberately scoped React adapter; expose differences rather than faking support. Avoid permanently maintaining two growing implementations of every algorithm; once adopted, designate the authoritative implementation for each capability and keep controls bounded to evaluation or conformance needs.

For Rust, consider Serde for wire types and wasm-bindgen for coarse-grained bindings, subject to toolchain and packaging experiments. Start with safe Rust and simple data representations. Keep unsupported third-party algorithms behind unverified boundaries with explicit contracts. Optimize buffers, typed arrays and scene deltas only after measuring transfer and allocation costs. Do not expose internal dependency types in the portable API.

AI-generated contributions must identify modified contracts, affected guarantees, fixture coverage, assumptions and performance consequences. CI rejects missing obligations, not merely syntax errors. Changes to specifications or allowed axioms require separate human review. Preserve conventional unit, integration, accessibility, visual, fuzz and performance tests where proof does not establish real-world behavior.

## 14. Final evaluation report

The branch must produce a concise decision record with baseline revision, scope, implementation status, capability matrix, raw benchmark references, measured regressions/wins, proof coverage and assumptions, failure cases, compatibility impact, estimated remaining migration effort and maintainer recommendation. No release or default-backend change is implied by this RFC.

The desired outcome is not simply Rust code or a Lean build. It is a portable visualization substrate whose mathematical and semantic guarantees can survive changes in implementation, framework and rendering environment. The experiment is successful if it establishes whether that goal is attainable at an acceptable cost—even if the best implementation turns out to be TypeScript or a hybrid.
