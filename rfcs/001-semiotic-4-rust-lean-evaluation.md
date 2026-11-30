# RFC 001 — Semiotic 4: Rust engine, Lean verification, and portable outputs

**Status:** Proposed — evaluation only\
**Target branch:** `experiment/semiotic-4-rust-lean`\
**Demand source:** Maintainer request for the Semiotic 4 evaluation\
**Decision:** Pending; implementation and measurement on the experimental branch\
**Baseline:** Semiotic 3.15.0, `71fe19895621e33e8aaaca1aebeae42d9fe5d49a`\
**Date:** 2026-11-30\
**Revision:** 2 — runtime, compiled artifacts, and framework source emission\
**Implementation reference:** Experiment commit `3540c851cc42d5ca27ca71f98a7f55bcb8456da4`; see the [experiment status](../experiments/semiotic-4/README.md). This revision specifies additional work; it does not report that the browser runtime, player, or emitters already exist.

## 1. Decision to evaluate

Semiotic 4 should become a framework-independent visualization engine with a portable scene and semantic representation, explicit runtime contracts, and a progressively verified computational core. Evaluate Rust as the implementation of that core, WebAssembly as a browser delivery mechanism, and Lean as a means of checking correctness of selected production implementations.

This RFC authorizes an isolated experiment, not the replacement of Semiotic 3, a public package release, or a commitment to Rust. The experiment must permit four outcomes:

1. Adopt a broad Rust engine for Semiotic 4.
2. Adopt selected Rust modules behind a framework-neutral host.
3. Adopt a framework-neutral TypeScript engine without a Rust dependency.
4. Revise or stop the proposed architecture.

Framework independence, explicit lifecycle semantics, conformance fixtures, and portable output contracts should remain useful in all outcomes.

### 1.1 Delivery decision

Evaluate one computational core with three delivery profiles. Framework selection is independent of delivery profile.

| Profile | Delivered to the consumer | Intended use |
| --- | --- | --- |
| `static` | SVG and an optional semantic/HTML companion; PNG is a later backend | Documents, reports, previews, noninteractive embeds |
| `snapshot` | Precomputed scene and semantics plus a shared JavaScript player; no WASM engine | Fixed-data charts with declared hover, selection, keyboard and presentation behavior |
| `dynamic` | Rust/WASM engine, host, specification and data | Data updates, analytical filtering, responsive layout and streaming |

Streaming is a configuration of `dynamic`, with explicit admission and retention policies. React, Vue, Angular and vanilla JavaScript can integrate any admitted profile. Emitting a React or Vue component generates integration source that imports the selected adapter. It does not generate independent implementations of Rust algorithms in each framework.

For fixed-data publication, evaluate `snapshot` as the lightweight interactive option and `static` when interaction is unnecessary. Choose `dynamic` when the application needs new computation. Do not choose a default for the released package until the branch measures complete consumer costs.

In this RFC, **must** defines an acceptance condition within the admitted pilot scope. **Should** identifies a preferred choice that can change with recorded evidence. Interfaces and package names are proposed; existing v3 APIs and experimental native wire formats are unchanged by this document.

## 2. Goals and non-goals

### Goals

- Perform ordinary major-version cleanup: inventory deprecated and underused functionality, consolidate overlapping interfaces, reduce dependency and consumer payload costs, and improve maintainability.
- Support React, Vue, Angular, and vanilla JavaScript without duplicating visualization semantics; allow further adapters such as Svelte later.
- Generate usable application source for React TSX, Vue components, Angular component/template files, and vanilla JavaScript modules, with the delivery profile explicit.
- Compile fixed-data charts into interactive artifacts that run without WASM, and define exactly which operations remain available.
- Produce static SVG natively without Node, React, or a browser, and support Canvas and SVG browser renderers.
- Preserve data identity, streaming behavior, accessibility, interaction, SSR/CSR semantic parity, and artifact evidence contracts.
- Establish a feasible route to machine-checked guarantees about the actual Rust implementation, not just a separate mathematical model.
- Compare performance, packaging, integration complexity and maintainability against appropriate controls.

### Non-goals for the pilot

No wholesale chart catalog translation, default backend change, public package rename, full compatibility promise, GPU renderer, Python wheels, native Node addon, PDF renderer, or new MCP server. PNG is a follow-up. Advanced statistical and network layouts are later admission candidates. Arbitrary framework-native widgets and callbacks are not automatically portable or verifiable. Runtime promotion from a snapshot, animation timelines, arbitrary filter combinations and a general Rust-to-JavaScript compiler are outside the first delivery slice.

## 3. Baseline and architectural inventory

Use the pinned upstream revision, lockfiles and build environment in the [baseline evaluation protocol](../experiments/semiotic-4/baseline/evaluation.md). Record the browser versions and exact measurement environment for each run. Existing kickoff evidence does not close M0: browser and streaming measurements remain outstanding in the referenced status record.

Inventory every public entry point and retained chart family. Record public API usage evidence, dependencies, compatibility constraints, test coverage, current runtime ownership, and candidate migration disposition. Some existing core entry points may still depend on React; verify with dependency graph and packed-consumer tests rather than names alone.

Reuse current fixtures for streaming retention, updates and revisions, ingestion, frame timing, selection after eviction, lifecycle ownership, exact-domain rendering, artifact contracts, numeric auditing, and accessibility. Identify upstream bugs explicitly rather than preserving them accidentally through differential testing.

Each capability receives a disposition: portable core, host adapter, optional module, replacement, deferred evaluation, or proposed removal. Being outside the pilot is not a removal decision. Removal requires separate maintainer review and a migration story. Do not silently drop features to improve benchmark results.

At the implementation reference, the branch contains native retention transitions, target-scoped Lean proofs, a native scatter snapshot CLI, SVG/semantic JSON output, and TypeScript controls. The scatter CLI accepts an externally supplied `sourceRevision`; it is not yet connected to the retention engine's committed payloads. Its current contract is narrower than the complete chart and delivery contracts below. The [native scatter profile](../experiments/semiotic-4/contracts/native-scatter.md), [retention contract](../experiments/semiotic-4/contracts/retention-v1.md), and [guarantee record](../experiments/semiotic-4/verification/guarantees.md) remain authoritative for implemented behavior.

## 4. Architecture

```mermaid
flowchart TD
    Input["Portable spec, data and resources"] --> Native["Native Rust compilation"]
    Input --> Dynamic["Rust/WASM dynamic session"]
    Native --> Artifact["Compiled scene and semantics"]
    Artifact --> Static["Static SVG and semantic output"]
    Artifact --> Player["JavaScript snapshot player"]
    Dynamic --> Host["Browser rendering and accessibility host"]
    Player --> Host
    Host --> Integration["React, Vue, Angular or vanilla integration"]
```

Native compilation and the WASM session use the same Rust core under separately evaluated target configurations. The TypeScript control implements the admitted core contract for comparison. Framework adapters own integration. Renderers consume scene geometry and semantic references rather than independently recomputing analytical meaning. The snapshot player implements only its declared presentation operations; it does not contain a second chart-layout engine.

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
    artifact/          # snapshot projection, artifact validation/encoding
    cli/               # native validation and rendering
  packages/
    control-ts/        # framework-neutral comparison engine
    runtime/           # common host and renderer interfaces
    player/            # immutable-artifact playback; no engine dependency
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

The existing `retention` and `scatter` crates keep their current paths while the boundaries are evaluated. This layout describes responsibilities and possible additions; it does not require reorganizing working code.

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

The complete pilot is intended to support append, batch append, replacement, keyed update, removal, clear, capacity change, selection change and viewport resize. The current retention subset supports single-ID append, capacity change and selection. Extend it with explicit duplicate-ID, missing-ID, overflow, ordering, revision-conflict and rejection rules before claiming the broader command set.

Preserve `retention-v1`: normalized IDs, capacity and revision are `u32`; capacity is positive; zero is a valid ID; live duplicate IDs reject; evicted handles can be reused. Every accepted command advances the revision once, including same-capacity and same-selection commands. Stale-revision checks precede operation validation, which precedes the overflow check. Rejections preserve the entire state. A future changed rule requires a versioned contract and fixture/proof changes. Separate data/configuration/interaction invalidations and scene publication revisions without redefining this accepted-command revision.

Browser interaction identity must include the owner and displayed snapshot. Raw reused handles cannot identify the same logical record across lifetimes. Before M3, define a source-key or incarnation mapping for cross-revision identity; reject stale events when that mapping cannot establish continuity. Within a compiled artifact, entity IDs are scoped to its artifact identity and shared consistently by its variants.

A data commit must survive cancellation of a layout job. Publish scene and semantic output atomically for an identified source revision. A late worker or text measurement result must not publish after its ownership token is revoked. Coalescing may skip a paint, not a committed mutation. A presentation receipt identifies the actual presented revision, which can be newer than the requested revision. Failed or disposed operations must settle rather than leave pending promises.

Pointer and keyboard interaction refer to the actual displayed scene and its stable identities. Do not apply obsolete geometry to a current record by accident. Define reconciliation rules for selection after eviction or replacement. Disposing is idempotent, invalidates runtime handles and settles outstanding work; remounting creates a new owner. Report separately: retention eviction, rejected commands, queue backpressure, dropped or superseded presentation work, and unsupported capability.

Bound host queues and in-flight derivations. Admission failure rejects before a data commit; cancellation after commitment cannot undo it. If transport retries are supported, add request identities and a bounded receipt policy before accepting retries; do not replay a mutation as though it were a new command. Checked counters never wrap. A WASM trap invalidates that instance: revoke its owner, retain any independently held valid snapshot and settle pending operations with a typed error. Restart/replay requires an explicit source/checkpoint policy.

## 7. Canonical scene and semantic contract

The snapshot contains schema version, input/source revision, scene revision, viewport, ordered scene layers, stable mark IDs, geometry, style, clipping, source mappings, semantic encodings, accessible navigation/table projection, diagnostics and declared completeness. Preserve source identities and aggregation membership or a documented bounded reference to them. Do not infer semantic facts from pixels.

Establish exact equality for discrete facts, ordering and identity where the contract requires it. Define tolerances for numeric geometry and measured text, and specify missing/nonfinite values, degenerate domains, rounding, signed zero and error behavior. Native and browser fonts can differ: record text measurement provider and distinguish exact structural parity from tolerated visual variation. Escape untrusted SVG text and attributes; bound inputs and output size.

Renderers may differ in anti-aliasing and platform typography without violating semantic parity. Browser and native exporters must not silently remove content or pretend unsupported features were rendered. Snapshot metadata records what actually happened.

## 8. Output surfaces

### 8.1 Profiles and targets

| Concern | `static` | `snapshot` | `dynamic` |
| --- | --- | --- | --- |
| Browser computation | Display supplied output | Shared JavaScript player | Rust/WASM plus host |
| Browser engine requirement | None | None | Required for the Rust candidate |
| Source data | Frozen | Frozen; exported projection only | Mutable under admitted commands |
| Geometry | Precomputed | Precomputed, with declared camera/variant operations | Recomputed by the core |
| Semantic access | SVG text and supplied HTML/table companion | Exported navigation, descriptions and table | Current navigation, descriptions and table |
| Framework integration | Asset/markup wrapper | Player adapter | Runtime adapter |
| First output backends | Native SVG | Browser SVG first; Canvas before M4 closes | Browser SVG and Canvas |

React, Vue, Angular and vanilla JavaScript are required integration and source-emission targets. Additional frameworks can implement the same lifecycle/event contract later. Framework choice does not change the artifact's analytical meaning or require another engine. Canvas versus SVG is a renderer choice within an admitted browser profile.

Native SVG must be produced without Node, React or a browser. PNG follows the pilot and requires a named rasterizer, font/resource policy and conformance fixtures. A PNG delivery wrapper must provide the required alternative text and accessible data companion; pixels do not supply keyboard navigation or a semantic table. PDF, Python distribution and GPU backends require separate evaluation.

### 8.2 What compilation means

Compilation executes the core against an identified input snapshot and specializes the result for a declared delivery profile, viewport policy, resource environment and capability set. It produces data for shared renderers/players. It does not translate Rust algorithms into framework-specific chart implementations.

The first compiler accepts the existing `native-scatter-v1` input and calls the existing Rust scene preparation function. It adds a versioned artifact envelope or a new CLI command; it must not silently change the existing `scene` and `svg` wire contracts. Retain the existing native input limits of 50,000 rows and 4 MiB until a separately reviewed contract revision changes them. A broader portable `ChartSpec` becomes an admitted source as M2 expands.

A compile request must identify:

1. Source kind/version, exact normalized rows, source revision and the authority that supplied that revision.
2. Requested delivery profile and capabilities, including selection mode and accessible-data requirements.
3. Fixed viewport, scaling policy or a bounded set of precomputed variants.
4. Font/measurement provider, locale, time zone and any other resource inputs used by admitted features.
5. Exported fields, semantic projection and optional source/resume-data policy.
6. Limits on input rows, output bytes, variants, resources and geometry complexity.

Compilation validates the whole request before publishing an artifact. Unsupported features, missing required resources, incompatible export policies and exceeded limits produce typed diagnostics. Do not silently drop a capability, truncate rows, change an analytical policy or substitute a different layout. A deliberately admitted omission, such as a row with a missing coordinate, remains in the semantic output and diagnostics.

For a supplied native snapshot, provenance says that the revision was producer-asserted. For a live engine, capture a complete scene/semantic pair tied to committed record payloads. An `atLeastRevision` request must return the actual revision compiled. An exact-revision request must either obtain that revision or return `revision-unavailable`; it must not silently compile a newer state. Historical replay is not required by the pilot. Compilation never mixes current rows with older geometry or unresolved measurements.

Native/tooling compilation is the initial deployment path. Compilation inside a browser that has already loaded the engine is optional later work. It does not add an engine dependency to the resulting snapshot player.

### 8.3 Compiled artifact contract

Reuse the canonical scene and semantic contracts from section 7. The artifact is a versioned envelope around them, not a separate chart grammar. The following logical shape is illustrative; referenced record types must receive schemas and fixtures before implementation claims compatibility.

```ts
interface CompiledArtifact {
  manifest: {
    format: "semiotic-artifact/0.1";
    artifactId: string;
    producer: {
      compilerBuild: string;
      engineBuild: string;
      target: string;
      profileVersion: string;
    };
    source: {
      snapshotId: string;
      sourceRevision: number;
      revisionAuthority: "producer-asserted" | "engine-commit";
    };
    protocols: { scene: string; semantic: string; player: string };
    capabilities: CapabilityDescriptor[];
    viewportPolicy: ViewportPolicy;
    resources: ResourceDescriptor[];
    exportPolicy: ExportPolicy;
    assurance: AssuranceReference[];
  };
  variants: SceneVariant[];
  semantics: SemanticSnapshot;
  interactionData: InteractionData;
  fallback?: StaticFallback;
  resume?: ResumeDescriptor;
}
```

Required structure and loading rules:

- `snapshotId` identifies an immutable, content-bound source snapshot. Supplied snapshots bind the normalized input and preparation/resource profile. Live captures additionally identify the engine owner/session and commit lineage. The compiler assigns `revisionAuthority` from the capture path; an input label or revision number cannot assert a verified engine connection. Retain the source binding through serialization and artifact replacement.
- The manifest, variants, semantic data and interaction records identify the same complete source snapshot. Variant-specific navigation/hit data identifies its variant. All references resolve; IDs are unique within their declared namespace.
- Preserve layer order, clipping, transforms, mark identity, source/omission mappings, selection eligibility, and exported tooltip/table values. Define hit precedence for overlapping marks and the relation between painted and selectable geometry.
- A capability is a versioned operation descriptor with any parameters and restrictions. `interactive: true` is insufficient. Unknown required capabilities or unsupported protocol versions reject. Unknown fields reject unless an explicitly versioned optional extension permits them.
- The artifact contains no executable user code, serialized callbacks, framework nodes, dynamic expressions or `eval` payloads. Host extensions are supplied separately, with declared capabilities and assurance boundaries.
- Start with a readable JSON manifest and JSON scene records. Add typed binary buffers only when measurements justify them; their type, byte order, length and bounds then become wire requirements. Bound parsing, allocation, entity count and resource size before activation.
- Preserve finite binary64 values with a round-trip encoding; canonicalize signed zero according to the numeric profile and represent missing values explicitly. Reject NaN/infinity. Quantization, path simplification, mark merging and reordered compositing are outside the first compiler profile.
- Resource descriptors identify content, type, byte size, digest and resolution policy. The host resolves only declared resources through its configured loader. A missing required font/image is an error or an explicitly selected fallback profile; it cannot silently change layout while retaining a parity claim.
- Define a deterministic, versioned encoding and payload ordering, with test vectors, before publishing the format. Artifact identity must cover the manifest with `artifactId` omitted, every inline body record, and ordered digest references to all external payloads/resources. Self-references use local references so the computed identity is not embedded recursively in hashed content. Fixtures must change each content-bearing component, including scene, semantics, interaction data, fallback and resume payloads, and observe an identity change. Repeated compilation with identical pinned inputs/resources must reproduce it.

An artifact digest identifies content. It is neither a proof of correctness nor evidence of trustworthy origin. Assurance references identify exact producer builds, theorem scopes and tested boundaries; the loader validates structural claims rather than trusting self-reported metadata. The existing native `sourceRevision` alone does not prove correspondence to a retention commit.

### 8.4 Interaction capability boundary

The first snapshot profile freezes data, analytical results and geometry. It has a small presentation state: artifact identity, owner generation, displayed variant, hover/focus, optional selected entity, visibility state and camera transform. Presentation updates have their own receipts/counters; they never advance or fabricate the source engine's revision.

| Operation | Snapshot player | Dynamic session |
| --- | --- | --- |
| Hover and tooltips | Required for exported visible entities and fields | Required pilot behavior |
| Keyboard focus/navigation and data access | Required within exported semantic model | Required pilot behavior |
| Selection/highlighting | Required single selection over eligible exported IDs; richer modes need a capability | Follows admitted engine/host contract |
| Uniform viewport scaling | Required; inverse transform used for input | Supported host behavior |
| Pan/zoom camera | Optional explicit capability; transforms existing scene | Camera or recomputation, explicitly distinguished |
| Show/hide existing series | Optional presentation capability; no new totals/domains/layout | Admitted presentation or analytical operation |
| Choose a precomputed view | Optional bounded variant capability | Supported when admitted |
| Append, update, remove or replace data | Unsupported; supply a new artifact or use the engine | Admitted command set |
| Filter, re-bin, aggregate or change domains | Only an explicitly precomputed result | Requires admitted computation |
| Reflow ticks, labels, paths or layout | Only an explicitly precomputed result | Requires admitted layout and host services |

Visibility changes must not be presented as analytical filtering. Hiding points in a line cannot reconnect paths, close gaps or recalculate summaries. A camera transform does not regenerate axis ticks or change domain values. Tooltips must retain original semantic values after scaling.

Pointer events carry artifact/variant and owner identity; map screen coordinates into scene coordinates before hit testing. Clip regions, draw order, keyboard order and selection eligibility must agree with the declared profile. Events from a disposed owner or superseded variant cannot mutate current presentation state. The same raw handle in a new artifact is not presumed to be the same entity.

Unsupported commands return `unsupported-capability` without changing state. Typed APIs should exclude them from a snapshot session, and runtime validation must reject untyped/wire attempts. The player must never fetch WASM or recompute analytical results to satisfy such a request. Application callbacks can observe events and render supplied tooltip content; they cannot silently broaden the portable profile.

### 8.5 Responsive output

The viewport policy is explicit:

- **`fixed`:** retain the compiled dimensions and declare overflow behavior.
- **`scale`:** uniformly scale the existing viewport, including typography, with declared aspect ratio, alignment and letterboxing. No new text measurement or layout occurs.
- **`variants`:** choose from a bounded, precompiled set using deterministic, nonoverlapping width intervals and a declared out-of-range policy. Publish scene and semantic navigation together.
- **Dynamic relayout:** run the engine to compute geometry for a new size; unavailable in a snapshot session.

The first player must support `fixed` and `scale`. A narrow/wide variant pair is a follow-on fixture within the evaluation. Variants must preserve logical entity identities or provide explicit mappings/omissions. Preserve eligible selection and focus through a switch; otherwise clear selection and move focus to the declared chart fallback, with an accessible notification. Do not select the same numeric handle from a different entity lifetime.

Limit variant count and total bytes. Do not enumerate the Cartesian product of every filter, breakpoint and interaction state. Such a request must exceed a declared budget or require dynamic execution.

### 8.6 Four API operations

| Operation | Contract | Result |
| --- | --- | --- |
| `compile(request)` | Evaluate an admitted source and compile a complete fixed snapshot under a profile | Artifact, diagnostics, source identity and resource manifest |
| `mount(element, input, options)` | Activate a `snapshot` player or `dynamic` session, selected explicitly; accept an `AbortSignal` before starting work | Profile-specific session with readiness, events and disposal |
| `emit(request)` | Generate integration source for a framework **and** delivery profile | Files, dependency/import manifest, asset references and build instructions |
| `render(request)` | Produce static output from identified prepared geometry or an admitted source | SVG initially, semantic companion and diagnostics |

There are separate compiler, player and dynamic-runtime entry points. The conceptual mount input is a discriminated union; each narrow entry accepts only its own member. A convenience entry must not make the engine an implicit dependency of snapshot applications.

```ts
type MountInput =
  | { mode: "snapshot"; artifact: CompiledArtifact }
  | { mode: "dynamic"; spec: AdmittedSpec; source: DataSource };

// Proposed interfaces; these are not currently published imports.
const { artifact } = await compiler.compile({
  source: { kind: "native-scatter-v1", input: snapshotInput },
  delivery: "snapshot",
  capabilities: ["hover", "tooltip", "single-selection", "keyboard", "table"],
  viewport: { mode: "scale", fit: "contain" },
  export: { fields: ["id", "x", "y"], resume: "omit" }
});

const lifetime = new AbortController();
const session = await player.mount(
  element,
  { mode: "snapshot", artifact },
  { signal: lifetime.signal }
);
// The adapter calls lifetime.abort() on teardown, even before mount resolves.

const sourceBundle = await compiler.emit({
  target: "react", // also "vue", "angular", or "vanilla"
  delivery: "snapshot",
  artifact,
  componentName: "RevenueGrowthChart"
});

const staticOutput = await compiler.render({
  source: artifact,
  variant: "default",
  format: "svg",
  semanticCompanion: true
});
```

The example omits required limits/resource descriptors for readability. Descriptor defaults must be explicit in the admitted profile. Failure rejects with a typed error containing a stable code, source/operation identity, relevant path and recoverability; no partially successful artifact is published. `emit` must validate requested capabilities against its input artifact or dynamic profile. `render` must not silently compute a different domain or clear an incomplete-output diagnostic.

A snapshot session exposes readiness, capability inspection, presentation commands, event subscription and disposal. Dynamic sessions additionally expose section 6's data-command, snapshot and presentation contracts. Replacing an artifact validates and atomically activates the incoming artifact under a fresh owner generation while preserving its content-bound artifact/snapshot identities. This is not a data mutation or a newly invented source identity. Identical-artifact replacement may be an explicitly documented no-op. Cross-artifact state transfer requires an explicit compatible identity mapping, otherwise presentation state resets.

### 8.7 Framework source emission

| Target | Generated integration | Required behavior |
| --- | --- | --- |
| React | TSX component and asset/import declarations | Stable owner, prop handling, events and effect cleanup |
| Vue | Single-file component and asset/import declarations | Reactive inputs, event forwarding and unmount cleanup |
| Angular | Component/template and asset/import declarations | Input changes, output events and destruction cleanup |
| Vanilla | ES module, mounting example and asset/import declarations | Explicit mount/update/dispose without a framework |

For `static`, emit a wrapper around the asset and required semantic content. For `snapshot`, import only the player adapter and artifact assets. For `dynamic`, import the runtime adapter and a declared engine loader. The artifact's geometry and semantics remain the same across frameworks; framework-specific wrappers may differ.

Source bundles must identify generated files, dependencies and tested versions, required assets, public inputs/events, startup policy and build/run instructions. Escape literals, validate identifiers and keep generated paths within the selected output directory. Do not stringify functions or copy scale, aggregation, layout or retention algorithms into emitted files. Extension slots and application callbacks are host bindings with explicit portability limits.

Build generated output in fresh packed consumers outside monorepo resolution. Verify actual marks and the declared accessible content for every profile. For interactive profiles, additionally verify tooltips, keyboard navigation, resize behavior, admitted input changes, events and cleanup. Snapshot consumers must remain functional when engine/WASM requests are blocked. Test framework-specific remount and teardown behavior, including repeated mount/cleanup cycles.

SSR must produce a useful static fallback with stable identity and a declared client activation policy. A framework can hydrate its own wrapper while the player owns an isolated subtree. Attaching the player to native SVG is a separately tested activation path. Do not call arbitrary native SVG compatible with framework hydration: React, for example, expects matching server/client React output ([React hydration contract](https://react.dev/reference/react-dom/client/hydrateRoot)).

### 8.8 Packaging and loading

| Entry responsibility | Allowed dependency direction |
| --- | --- |
| Contracts/semantic records | No framework, DOM or engine dependency |
| Snapshot player | Contracts plus admitted rendering/input support; no engine/compiler dependency |
| Dynamic runtime | Contracts, host and explicitly selected engine/worker loader |
| Native compiler | Rust core, artifact projection and export backends |
| Source emitter | Contracts and templates; build-time tooling |
| Framework adapters | Separate player/runtime imports plus framework peer |

Separate packages or subpath exports are both acceptable; packed dependency graphs decide whether the boundary works. A snapshot adapter must not import a broad barrel that includes the engine. Its distributed dependency closure must contain no mandatory WASM asset or hidden engine fallback, and its network trace must show no engine request. Static delivery requires no Semiotic browser JavaScript.

Share player code and immutable resources across multiple charts while keeping ownership, interaction state and cleanup isolated. Pin engine/worker/binding versions together. Define worker and asset URLs through the host loader so bundlers, offline hosting and content-security policies can be tested. Do not assume JavaScript tree shaking also removes unused WASM features.

Count the player, artifact JSON/buffers, semantic rows, fonts/images, variants, styles and framework integration in delivery costs. A large precomputed scene may cost more bytes than an engine plus compact input data. A small player file alone cannot establish a bundle-size improvement.

### 8.9 Exported data and accessibility

Compilation uses an explicit field allowlist. Export only fields required by declared geometry, tooltips, provenance, navigation and accessible-data capabilities; omit unrelated source columns. Apply the policy consistently to semantic sidecars, generated source, fallback markup and any resume payload. Record admitted omissions or transformations.

If an export policy removes information required by a requested capability, reject that combination or require the caller to choose a different capability profile. Do not silently remove accessible data while claiming semantic equivalence. Tables may paginate/virtualize their presentation, but the declared data remains reachable without a pointer and in a defined order.

Raw source/resume data is a separate opt-in payload. Geometry, labels and aggregates can reveal values even when original rows are omitted; this export policy is data minimization, not a confidentiality guarantee. Neither compilation nor mounting automatically retrieves absent source data.

### 8.10 Readiness, failure and optional promotion

Mounting validates versions, references, limits, required capabilities and resources before activation. Keep a supplied static fallback visible until the scene and required interaction/accessibility surfaces are ready. Report display readiness separately from full interaction readiness when they differ. Settle pending operations on failure or disposal. Revoke the owner before cleanup so late loads and events cannot reactivate it.

`mount` observes its `AbortSignal` from before initialization through the entire owner lifetime. An already aborted signal prevents loading/activation. Aborting before readiness rejects the pending mount with a typed cancellation and revokes its owner; aborting after readiness disposes the session. Each adapter creates its lifetime controller before calling mount and aborts on teardown, including teardown before a session is returned. Late completions must check ownership before touching the element. The mount promise resolves only when the profile's required surfaces are ready, and never leaves an abandoned initialized instance.

Promotion from `snapshot` to `dynamic` is specified for future compatibility but deferred from the first slice. It requires an explicit host request and engine loader. A scene is not a resumable engine state: the host must supply a compatible spec, normalized source data, identity mapping and resources, or use an explicitly exported resume payload.

When implemented, promotion must validate the source relationship, prepare a complete dynamic snapshot, transfer only compatible selection/focus, and atomically switch ownership. The snapshot stays usable during preparation; its latest eligible presentation state is reconciled at handoff, while pending commands settle under a declared policy. Cancellation or failure retains the existing player. Do not reconstruct hidden source data from geometry, silently fetch missing data, or change owners before successful readiness. Measure promotion's additional bytes and latency separately from snapshot startup.

## 9. Lean verification of the shipping implementation

Use a verification-guided development approach. Establish independent Lean specifications, then attempt to connect actual Rust source to them using Charon and Aeneas. See the [Aeneas project](https://github.com/AeneasVerif/aeneas), [Charon](https://github.com/AeneasVerif/charon), and [Lean](https://lean-lang.org/). Pin exact toolchain versions and supported constructs at M1; do not assume arbitrary Rust, dependencies, unsafe code, concurrency or floating-point operations can be extracted.

Write the behavioral specification independently in Lean. Extract the actual Rust implementation with Charon and translate it through Aeneas into a Lean implementation model. Check refinement theorems connecting that model to the reviewed specification. Each link has its own version, assumptions and source identity.

Start with discrete logic, not the geometry or renderer. The implementation must be the actual code exercised by native and WASM consumers, or the coverage claim must say otherwise. Design simple owned state and explicit error paths within the supported subset. Avoid proof-only duplicate implementations that are never called by production. Keep FFI, platform services, allocation failure, worker scheduling and external dependencies outside the initial proof boundary unless specifically modeled and justified.

### 9.1 Theorem families and current scope

The [native guarantee record](../experiments/semiotic-4/verification/guarantees.md) reports proofs for a subset on `aarch64-apple-darwin`. That evidence does not cover WASM, compiled binary equivalence, allocation failure, browser scheduling, SVG serialization or floating-point geometry. Keep these qualifications as the implementation expands. The following IDs organize obligations; they do not turn pending features into proved ones.

| ID | Obligation | Status at the implementation reference |
| --- | --- | --- |
| P01 | Accepted append retains the exact capacity-bounded suffix in order. | Native single-ID append/eviction subset proved; batches and record payloads pending. |
| P02 | Capacity changes retain the specified records; invalid commands preserve complete state. | Native capacity and supported rejection subset proved; additional commands pending. |
| P03 | Accepted commands advance the specified revision; stale/overflow rejection and precedence match the contract. | Native command revision subset proved; scene counters and host transport pending. |
| P04 | Selection remains eligible and reconciles correctly through admitted changes. | Native optional single-handle selection and eviction cleanup proved; browser focus and broader selection pending. |
| P05 | Structural scene/delta operations preserve valid IDs, references, ranges and ordering. | Conformance evidence only; implementation theorem is a follow-on. |
| P06 | Records partition into declared marks/omissions or groups, with exact count conservation. | Tested cases only; implementation theorem is a follow-on. |
| P07 | Initialization and every admitted transition preserve invariants over all finite supported command traces. | Pending composition theorem; extend whenever the command set expands. |
| P08 | Revoked owner generations cannot publish state or derived output. | Pending browser/worker integration; prove the Rust-owned guard if inside the verified boundary and test host conformance. |
| P09 | Compiled projection preserves the declared observations of a complete source snapshot. | New obligation; compiler and theorem pending. |

P01–P04 and P07 are required for the completed admitted state-machine claim. P09 is required before advertising verified preservation by the compiled-artifact path. A tested prototype can precede those claims. No row is a guarantee about operations outside its recorded supported domain.

Prove termination or totality for the admitted operations as supported by the model; specify integer overflow and representability assumptions. Composition over arbitrary finite command sequences follows by induction. This proves safety properties of the modeled transition system, not unrestricted liveness or freedom from all runtime failures. Recovery and eventual presentation require additional scheduling and resource assumptions.

Structural scene validation is a subsequent target: valid IDs, references, ordering, and source mappings. Numerical geometry requires explicit machine-arithmetic semantics or a justified error bound. Proving a theorem about real numbers is not proving an `f64` implementation. Keep rendering, fonts, accessibility platform behavior and aesthetic quality in empirical or human review boundaries.

### 9.2 Compiled-artifact preservation

For P09, start at a validated, fully prepared scene/semantic snapshot, after numerical scene preparation. Independently define the observations promised by a compile profile: source snapshot identity, ordered mark IDs/layers, unchanged geometry/coordinate payloads, provenance, omissions, accessible entity/navigation references, included tooltip/table values, selection eligibility and capabilities. The actual Rust projection must establish:

```text
ValidSnapshot(S) and SupportedProfile(P) and WithinBounds(S, P)
  imply compileProjection(S, P) terminates with A,
        ValidArtifactStructure(A), and
        Observe(A) = Project(P, Observe(S)).
```

This is a theorem schema, not a checked proof. `Observe`, `Project` and admissibility predicates must express the reviewed contract independently of compiler control flow. State allocation/resource assumptions explicitly. Initially, carry numeric coordinates unchanged as opaque values; P09 does not prove layout mathematics or justify precision-changing optimizations.

The first source may be the prepared scene and semantic result of the native scatter function. The raw-row-to-scene numeric computation remains outside P09. P09 preserves the declared revision identity; it cannot establish an unimplemented connection between caller-supplied rows and a retention commit. Once live capture is integrated, that connection receives its own contract and evidence.

Separate the following assurance stages in the manifest and evaluation report:

| Stage | Initial assurance requirement |
| --- | --- |
| Core state computation | Actual-source P01–P04/P07 within the declared target and operation subset |
| Snapshot projection | Actual-source P09 for the admitted in-memory artifact structure |
| Serialization and loading | Round trips, malformed input, resource/version mismatch and numeric edge-case tests |
| JavaScript player | Shared semantic fixtures, model-based event traces, real pointer/keyboard and lifecycle tests |
| Framework adapters | Shared conformance plus each framework's ownership/update/cleanup tests |
| Emitted integration source | Parse/typecheck/build and behavior checks in fresh consumers |

An in-memory projection theorem does not prove the serializer, decoder, JavaScript player or framework runtime. A native retention theorem covers the admitted retained-state transitions; it does not establish the pending payload/scene linkage or a JavaScript player's selection behavior. An optional abstract player proof must be labeled “model proved; implementation conformance tested” until implementation refinement is established. Mapping screen coordinates to a hit-tested entity remains a separate obligation from proving behavior after receiving a valid entity ID.

Artifacts distinguish `sourceGuarantees`, `preservedArtifactGuarantees` and `testedPlaybackBehavior`. Each reference names exact code/specification versions, target, assumptions and exclusions. A claim that excluded fields do not appear in serialized output needs coverage of serialization or an explicit tested boundary; it is not a general privacy theorem.

### 9.3 CI and proof integrity

- Fresh extraction from exact shipping sources and feature configurations; fail on unexpected generated diffs.
- Machine-check all admitted theorems with the pinned Lean toolchain; prohibit `sorry`, `admit`, unauthorized axioms and unreviewed trusted shortcuts in covered proofs.
- Inspect theorem statements and transitive assumptions; prevent weakening preconditions, narrowing supported input domains or redefining correctness to match a bug without review.
- Review AI-generated statements and definitions as well as tactics. Pin the accepted axiom set, inspect transitive dependencies and use independent rechecking appropriate to the pinned Lean version; follow the [Lean proof-validation guidance](https://lean-lang.org/doc/reference/latest/ValidatingProofs/).
- Link each theorem to source revision, module/function, target configuration, extraction artifact, specification version, assumptions and status in a guarantee manifest.
- Verify native and WASM target coverage separately. Shared source alone does not establish target equivalence; compiler and bindings remain trust boundaries.
- Maintain differential and integration testing. A proof of a model plus conformance testing is distinct from proof of implementation refinement; report the distinction honestly.
- Mutation tests: deliberately insert an eviction-order bug, revision bug or selection reconciliation defect and demonstrate that the relevant proof or conformance gate rejects it. Restore clean source afterward.

A verified property is an externally meaningful behavioral obligation, not a percentage of lines covered. A public guarantee manifest distinguishes proven implementation properties, proven specifications with tested conformance, ordinary tests and unverified behavior.

## 10. Pilot and breadth checks

Implement a bounded streaming scatterplot as a vertical slice. Exercise stable record IDs, missing values, append/batch/replace/update/remove/clear/capacity commands, linear axes, labels, legends, clipping, resizing, pointer hit testing, keyboard navigation, accessible data access, native SVG and semantic export. Run the same trace through React, Vue, Angular and vanilla JS. Include multiple mounted charts and teardown during in-flight work.

Adversarial fixtures include empty/single-valued domains, duplicate IDs, invalid inputs, missing/nonfinite values, extreme magnitudes, out-of-order/stale messages, buffer eviction during selection, capacity shrink, repeated disposal, late worker replies, text measurements after remount, and repeated update/resize races. Fixture traces contain expected discrete states plus independently checked properties rather than only snapshots of existing implementation output.

Then implement a basic line chart (path ordering, missing-data gaps) and static bar chart (categorical order, negative/zero baseline). These are breadth checks for the scene and packaging boundaries, not a commitment to port the entire chart catalog. Network layouts, specialized statistics and advanced annotations follow only after the adoption decision.

### 10.1 Compiled delivery slice

Build a bounded delivery slice from the existing scatter groundwork:

1. Compile `native-scatter-v1` into the versioned artifact envelope, preserving rows, marks, omissions and supplied provenance. Verify existing native SVG output remains compatible.
2. Mount it in a vanilla JavaScript SVG player with no engine/WASM dependency. Add hover/tooltips, single selection, keyboard navigation and accessible data access.
3. Implement fixed dimensions and uniform scaling. Exercise clips, overlaps, missing rows and pointer coordinates after scaling. Add Canvas parity before closing the browser renderer milestone.
4. Mount the same artifact through React, Vue and Angular adapters. Build emitted integrations for static, snapshot and dynamic profiles as each profile is admitted.
5. Test malformed artifacts, unknown required capabilities, dangling references, mismatched revisions, recycled handles across artifacts, repeated teardown and late resource completions.
6. Demonstrate that attempted data replacement, domain changes and analytical filtering return typed unsupported results in the snapshot player. Test real tooltip content and keyboard behavior with engine/WASM requests blocked.
7. Measure complete payload, readiness, interaction cost and memory for one small chart, one large chart and multiple charts. A narrow/wide pair follows; promotion and animation remain deferred.

The current point-layer SVG is sufficient to start artifact plumbing, but it does not close full scatterplot or accessibility parity. Axes, captions, legends, clipping and the full semantic/navigation contract remain explicit work in M2/M3. Declare chart/profile completeness in every emitted artifact and fixture.

## 11. Comparative evaluation

Use three engine-comparison arms with equivalent admitted behavior and workloads:

- **A:** pinned Semiotic 3.15.0, the existing consumer experience.
- **B:** framework-neutral TypeScript control, with the same pilot contracts and host architecture as C.
- **C:** Rust/WASM implementation, plus native Rust output.

Do not credit Rust for savings from eliminating React dependencies, removing a feature or reducing scope. Compare B vs C to isolate implementation-language effects; A vs B reveals architectural benefits. Record deliberate differences and unsupported behavior.

Add **D: precomputed artifact plus JavaScript player** as a delivery comparison. Compare D against B/C only for equivalent fixed-data interactions, using the same renderer and semantic requirements. D cannot satisfy streaming or analytical update workloads and cannot replace the B-versus-C language comparison. Native compile time is reported separately from browser startup; repeated publication also reports end-to-end compilation and delivery cost.

### Measurements

Measure packed consumer apps, not just internal build artifacts. Include complete compressed JS, WASM, worker assets, framework adapter incremental cost, required resources, cold network requests, initialization and first usable paint. Distinguish warm and cold paths and lazy loading. Measure throughput, p50/p95/p99 commit and paint latency, interaction latency, long-duration memory, peak memory, repeated mount/dispose, worker cancellation, native SVG speed and SSR/hydration behavior. Use fixed seeds, repeat runs, record environment and raw results. Report total and incremental costs with framework dependencies identified.

Use small static chart, 10k/50k point streaming, burst updates, repeated resize/selection and multi-chart lifecycle workloads. Avoid comparing unequal retention, geometry, event behavior or semantic features. WASM module splitting and JS tree shaking are not equivalent; measure small-chart payload and repeated shared runtime costs. Evaluate CSP, browser compatibility, offline asset loading, native distribution, debugging and cross-language API overhead.

### Adopted engine thresholds

The [baseline protocol](../experiments/semiotic-4/baseline/evaluation.md) records the adopted criteria below. Preserve them; amendments require a dated decision with rationale and the earlier results retained. These are acceptance targets, not achieved cross-arm measurements. Freeze outstanding traces, run counts and observation windows before collecting comparison results.

- All required conformance fixtures and clean consumer builds pass; no silent feature loss.
- Basic chart total incremental compressed payload no worse than the TS control without a documented compensating benefit.
- Cold first usable render and p95 interaction latency within 10% of the TS control under the declared primary workload; explain any exceptions.
- Rust delivers a material end-to-end win, e.g. at least 25% improvement in one important high-volume workload or memory metric, or a compelling verification/native deployment advantage with acceptable browser costs.
- No unbounded growth in repeated mount/dispose and bounded streaming tests within the declared observation window.
- Required initial Lean implementation theorems pass, mutation checks reject seeded defects, and a real feature change updates the specification/proofs and implementation without weakening guarantees.

Measure proof maintenance time, toolchain fragility, human review effort, extraction limitations, extra code and build costs. Record dissent and negative results. Decide on a broad core only if the overall benefits outweigh migration and ongoing maintenance costs; otherwise adopt selected modules or the TS control.

### Compiled delivery measurements and gates

| Workload | Required evidence |
| --- | --- |
| Fixed 128-row scatter | Complete compressed payload, cold visible marks, interaction readiness, semantic parity |
| Fixed 10k/50k-row scatter | Artifact decode/validation time, hit testing, peak/retained memory, all artifact/resource bytes |
| Ten mounted charts | Shared-player amortization, instance isolation, cleanup and total page cost |
| Narrow/wide variants | Additional payload, deterministic selection, focus/selection continuity and gaps in coverage |
| Explicit promotion, if later implemented | Additional loading/initialization cost, correspondence, handoff and failure preservation |

Declare a dynamic reference E (B or C) before the delivery measurements and report comparisons against both candidates. For the 128-row fixture, propose D ≤ E total incremental compressed payload and D ≤ 1.10 × E cold interaction-ready latency, with at least one useful measured benefit before recommending snapshot delivery as a default. Freeze or amend these new thresholds before collecting cross-profile results. The final default recommendation must pass against the dynamic implementation actually selected; if that choice changes, reassess the gate against the selected implementation. Use the same framework, network/device conditions, visible marks, accessible content and overlapping capabilities. Report distributions and sample counts rather than treating noise as improvement.

Hard gates are semantic/interaction conformance, explicit unsupported results, bounded resource use, no engine dependency or fetch, complete generated consumer builds, and honest assurance metadata. Test no-WASM delivery through both package/dependency inspection and a browser network assertion. Count source/fallback duplication and all viewport variants. Large artifacts may fail the economic case while small embeds succeed; record the useful operating range instead of promising universal savings.

## 12. Delivery milestones and decision gates

| Stage | Deliverables and exit criteria |
| --- | --- |
| M0 — Baseline and scope | Preserve recorded source/environment pins and adopted A/B/C criteria. Finish browser/streaming baselines, fixture scope and numeric/lifecycle contracts. Freeze D workloads, resource budgets and delivery thresholds before measuring D. |
| M1 — Verification feasibility | Native retention feasibility is recorded as passed at the implementation reference. Preserve reproducible extraction, theorems, assumptions and mutation evidence. Re-evaluate unsupported features and additional targets before expanding the claim. |
| M2 — Portable engine and compiler | Complete the admitted TS/Rust command/payload contract, scatter scene and semantics. Add the artifact schema, native compiler envelope, typed rejection and deterministic encoding. Shared state/scene/artifact fixtures pass. |
| M3 — Browser hosts and adapters | First demonstrate conformance of the bounded vanilla snapshot player with engine requests blocked. Add WASM dynamic execution, ownership/races, SVG/Canvas and React/Vue/Angular adapters for both profiles. Packed consumers verify pointer, keyboard, accessibility, scaling and disposal. |
| M4 — Breadth and source generation | Basic line and bar; build emitted static/snapshot/dynamic integrations in React, Vue, Angular and vanilla consumers. Verify SSR/activation policy, scoped v3 compatibility, optional packaging and the bounded variant fixture. |
| M5 — Proof integration | Complete P01–P04/P07 for the admitted commands and target claims; implement P09 before claiming verified compilation. Fresh extraction, assumption manifests, mutation checks and a real feature maintenance exercise pass. Keep player/serialization coverage separately labeled. |
| M6 — Decision | Reproducible A/B/C engine comparison and D delivery comparison, known gaps, migration estimate and maintenance evidence. Record engine adoption and delivery-profile recommendations separately. |

M1 is the first stop point: do not launch a broad Rust migration on the strength of a separate proof model. The native result clears only its recorded feasibility scope. M3 provides a second stop point for integration and cold-start costs. At M6, promotion into stable paths requires an explicit maintainer decision and a migration/release plan.

### 12.1 Acceptance checklist for the delivery addition

- The same admitted input produces matching scene identities, values and omissions through native rendering, artifact playback and dynamic execution within the declared numeric/measurement policy.
- Every claimed framework/profile combination builds and demonstrates its admitted behavior in a fresh consumer; no untested combination appears as supported.
- Snapshot playback and generated snapshot integrations operate without engine/WASM dependencies or requests, including during unsupported-operation attempts.
- Scaling, optional variants, recycled IDs, failure, cancellation, remount and disposal preserve the defined interaction/ownership rules.
- Export policy and accessible-data requirements are checked together; missing required values fail explicitly.
- Artifact encoding, validation, versions, limits and resource integrity have fixtures and clear failure diagnostics.
- P09 and the guarantee manifest establish the exact verified-preservation claim; JavaScript/platform conformance remains separately reported.
- Total-byte and readiness measurements use the declared fixed-data scope, include all resources, and meet frozen gates or document a maintainer-reviewed exception.

## 13. Implementation and migration rules

Prefer independent specifications and executable v3 reference behavior to mechanical translation. Keep the stable package and MCP deployment unaffected. Preserve compatibility through a deliberately scoped React adapter; expose differences rather than faking support. Avoid permanently maintaining two growing implementations of every algorithm; once adopted, designate the authoritative implementation for each capability and keep controls bounded to evaluation or conformance needs.

For Rust, consider Serde for wire types and wasm-bindgen for coarse-grained bindings, subject to toolchain and packaging experiments. Start with safe Rust and simple data representations. Keep unsupported third-party algorithms behind unverified boundaries with explicit contracts. Optimize buffers, typed arrays and scene deltas only after measuring transfer and allocation costs. Do not expose internal dependency types in the portable API.

Retain v3's programmable authoring separately from the portable interchange subset. JavaScript accessors can normalize data before an engine call; their errors reject before commitment. Custom React/Vue/Angular components and callbacks stay in their host bindings. Importing a v3 configuration must produce a capability report that identifies portable, host-only and unsupported features. Omitting `data` to select push mode and supplying `data: []` remain distinct in any compatibility adapter. A snapshot artifact always represents an explicit frozen dataset, including an explicitly empty one.

Delivery and engine choices remain separable. If Rust is valuable for native compilation but loses the browser comparison, evaluate native Rust compilation plus the snapshot player and a TypeScript dynamic runtime. If only discrete kernels justify Rust, retain that bounded scope. If precomputed geometry is too large, choose dynamic delivery for that workload. Generating independent engine algorithms for four frameworks would multiply implementation/proof maintenance and is outside this proposal.

AI-generated contributions must identify modified contracts, affected guarantees, fixture coverage, assumptions and performance consequences. CI rejects missing obligations, not merely syntax errors. Changes to specifications or allowed axioms require separate human review. Preserve conventional unit, integration, accessibility, visual, fuzz and performance tests where proof does not establish real-world behavior.

## 14. Final evaluation report

The branch must produce a concise decision record with baseline revision, scope, implementation status, framework/profile capability matrix, raw benchmark references, measured regressions/wins, proof coverage and assumptions, failure cases, compatibility impact, estimated remaining migration effort and maintainer recommendation. Include example emitted projects, representative compiled artifacts, the guarantee manifest, and a workload-based recommendation for static, snapshot and dynamic delivery. Separate the engine-language decision from the delivery decision. No release or default-backend change is implied by this RFC.

The desired outcome is not simply Rust code or a Lean build. It is a portable visualization substrate whose mathematical and semantic guarantees can survive changes in implementation, framework and rendering environment. The experiment is successful if it establishes whether that goal is attainable at an acceptable cost—even if the best implementation turns out to be TypeScript or a hybrid.

## 15. Evidence and revision record

Repository statements above refer to experiment commit [`3540c851cc42d5ca27ca71f98a7f55bcb8456da4`](https://github.com/nteract/semiotic/commit/3540c851cc42d5ca27ca71f98a7f55bcb8456da4), with the v3 baseline pinned separately. Consult these records for current contracts and evidence:

- [Experiment status and commands](../experiments/semiotic-4/README.md).
- [Adopted comparison protocol](../experiments/semiotic-4/baseline/evaluation.md).
- [Retention v1 behavior](../experiments/semiotic-4/contracts/retention-v1.md).
- [Native scatter wire profile](../experiments/semiotic-4/contracts/native-scatter.md) and [coordinate contract](../experiments/semiotic-4/contracts/scatter-coordinates.md).
- [Native proof scopes and assumptions](../experiments/semiotic-4/verification/guarantees.md) and [extraction record](../experiments/semiotic-4/verification/extraction.md).

Primary toolchain/platform references are [Aeneas](https://github.com/AeneasVerif/aeneas), [Charon](https://github.com/AeneasVerif/charon), [Lean proof validation](https://lean-lang.org/doc/reference/latest/ValidatingProofs/), and [React hydration](https://react.dev/reference/react-dom/client/hydrateRoot). Pin versions when implementing; these references do not establish coverage for Semiotic by themselves.

**Revision 2, 2026-11-30:** Extend the existing experimental RFC with separate static/snapshot/dynamic profiles, a native compiled-artifact contract, a WASM-free player boundary, four source-emission targets, P09 and delivery-specific acceptance gates. Preserve the implemented native contracts and adopted 10%/25% engine-evaluation criteria. Additional interfaces and guarantees remain proposed. The architecture decision is pending the branch's evaluation.

The subsequent M6 evaluation records measured results and a recommendation for maintainer review. It includes the implemented capability matrix, raw engine and delivery comparisons, proof boundaries, failures and migration estimate. [M6 decision record](../experiments/semiotic-4/benchmarks/m6-decision.md)
