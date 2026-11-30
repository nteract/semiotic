# Semiotic 3 surface at the evaluation baseline

The comparison uses Semiotic 3.15.0 at `71fe19895621e33e8aaaca1aebeae42d9fe5d49a`. It has **46 JavaScript entry points**, including 42 covered by stable API snapshots, two additional package export keys and three executable names. The proposed dispositions below apply to the pilot. Any public removal still requires a migration story and maintainer review. [Package export map](../../../package.json) · [Public entry derivation](../../../scripts/lib/public-entrypoints.mjs) · [Per-entry declaration snapshots](../../../etc/api-surface)

## Public entry points

Names in the first column are exact `package.json#exports` keys. The source entry for each JavaScript key is recorded by the inventory command below. The declaration snapshots include aliases, helpers and types that the chart catalog omits.

| Export keys | v3 ownership and compatibility concerns | Evaluation disposition |
| --- | --- | --- |
| `.` | Aggregate React package, helpers, contexts and frame APIs | Host adapter for a scoped React compatibility profile |
| `./xy`, `./line`, `./ordinal` | React components, frame lifecycle, geometry, tooltip callbacks and narrow line import | Portable core for bounded scatter; line and static bar breadth checks. Host adapters own callbacks and paint. Other charts deferred |
| `./realtime`, `./realtime/core`, `./realtime/react` | Ring buffer, aggregates, React frames, hooks, push refs and scheduling | Portable core for retention and identity; host adapter for refs, scheduling and subscriptions. Specialized aggregates deferred |
| `./atlas`, `./atlas/core` | React readers including DependencyMatrix, prepared Atlas artifacts and queries | Optional module, deferred |
| `./network`, `./network/zoom`, `./network/perspective`, `./network/perspective/core` | Graph/hierarchy layouts, workers, React charts, camera transforms and context | Deferred. Preserve layout inputs, identity, camera and interaction contracts for later review |
| `./geo` | Projections and React map components | Optional module, deferred |
| `./physics`, `./physics/matter`, `./physics/rapier` | Physics frame, worker ownership, optional engine loaders and migration helpers | Optional modules, deferred |
| `./wordcloud`, `./text`, `./rough` | Text placement, annotation measurement and alternative rendering | Optional modules, deferred. Platform measurement belongs to the host |
| `./value`, `./controls` | React value display and control components | Host adapters, deferred |
| `./themes`, `./themes/core`, `./themes/react`, `./utils`, `./utils/core`, `./utils/react` | Mixed utilities, data, token serialization, contexts and hooks | Portable core candidates for value-level operations. Defer theme/UI parity to host work |
| `./data` | Data preparation and numeric diagnostics | Portable core candidates for admitted numeric and missing-value semantics; other transforms deferred |
| `./server`, `./server/node`, `./server/edge` | Static render APIs with runtime-specific resolution and resource handling | Replacement candidate for the pilot SVG path. Node/edge facades remain v3 comparison surfaces |
| `./access`, `./evidence`, `./artifact`, `./artifact/react` | Access contracts, evidence envelopes, artifact semantics and React inspector | Portable core for applicable semantic projections and evidence; inspector is a host adapter |
| `./ai`, `./ai/core` | Renderable React catalog, deterministic validation and capability metadata | Optional module. Reuse validation and evidence contracts for comparison |
| `./recipes`, `./recipes/core`, `./recipes/react` | Layout functions, composition helpers, React hooks and custom-layout extension points | Optional module, deferred. Prepared geometry and host callbacks need separate capability declarations |
| `./experimental`, `./experimental/vacp`, `./experimental/network-resolution`, `./experimental/network-resolution/react` | Opt-in experimental integrations and React readers | Deferred evaluation |
| `./vite` | Consumer bundler integration | Optional host tooling, deferred |
| `./spec/*`, `./package.json` | Portability schemas/bindings and package metadata | Keep schemas as interoperability references; review package metadata with distribution |
| Binaries `semiotic`, `semiotic-mcp`, `semiotic-ai` | The first two invoke the same MCP server, the last invokes the AI CLI | Deferred integration. Keep v3 protocol and CLI fixture coverage as references |

Each JavaScript entry exposes type, ESM and CommonJS targets. `./server/edge` and `./experimental` have additional conditional mappings. V3 declares React and React DOM 18/19 peers, d3 and topojson dependencies, and opt-in peers for Pretext, Matter, Rapier, Rough.js and World Atlas. The lockfile and build script specify dependency versions and which code is bundled or external. [Package and build artifacts](../../../package-surface.manifest.json) · [Build configuration](../../../scripts/build.mjs) · [Lockfile](../../../package-lock.json)

## Chart families and behavior evidence

The discovery manifest groups **66 names in nine families**. Its 65 JSON-schema components are joined by `PhysicsCustomChart`, whose programmable layout accepts a function. The React surface also includes the four XY, ordinal, network and geo custom-chart wrappers, lower-level frames, aliases and composition APIs. The inventory command prints every discovered name. The rows identify behaviors to compare and representative existing test sources. [Discovery manifest](../../../ai/surface-manifest.json) · [Chart specs](../../../src/components/charts/shared/chartSpecs.ts) · [Custom layouts](../../../src/components/charts/custom)

| Family | Disposition and existing coverage |
| --- | --- |
| XY (15) | Scatterplot supplies the streaming pilot. LineChart supplies path-order and gap breadth checks. Defer the other 13. [Streaming scatter scene](../../../src/components/stream/StreamXYFrame.streamingScatter.test.tsx) · [Line behavior](../../../src/components/charts/xy/LineChart.test.tsx) |
| Ordinal (16) | Static BarChart supplies the categorical breadth check. Defer the other 15. [Bar behavior](../../../src/components/charts/ordinal/BarChart.test.tsx) · [Exact-domain consumer](../../../consumer-contracts/fixtures/bar-axis-exact.json) |
| Network (10) | Defer layouts, graph readers and workers. [Force-directed chart](../../../src/components/charts/network/ForceDirectedGraph.test.tsx) · [Packed Atlas consumer](../../../scripts/fixtures/packed-example-consumer/run-atlas-examples.mjs) |
| Geo (4) | Defer projections and map lifecycle. [Hydration](../../../src/components/charts/geo/hydration.test.tsx) |
| Realtime (6) | Reuse bounded stream behavior as a comparator. Defer specialized chart APIs. [Realtime lifecycle](../../../src/components/charts/realtime/RealtimeLineChart.lifecycle.test.tsx) · [Packed temporal consumer](../../../scripts/fixtures/packed-typescript-consumer/src/realtime-temporal.tsx) |
| Physics (11) | Defer simulation, events and custom layout. [Retained event state](../../../src/components/charts/physics/EventDropChart.retainedState.test.tsx) |
| Value (1) | Defer BigNumber's separate value contract. [Value tests](../../../src/components/charts/value/BigNumber.test.tsx) |
| Word cloud (1) | Defer font-dependent placement and interaction. [Word cloud contracts](../../../src/components/wordcloud/wordCloud.contracts.test.tsx) |
| Recipe (2) | Defer CalendarHeatmapRecipe and ParallelCoordinatesRecipe alongside the wider programmable recipe catalog. [Custom chart kit](../../../src/components/recipes/customChartKit.test.ts) · [Packed composition consumer](../../../scripts/fixtures/packed-typescript-consumer/src/composition-types.tsx) |

The portable fixture corpus can reuse oldest-first append/resize and stable survivor order, bounded ingestion idempotency, geometry/domain revision consumption, retained focused data after eviction, lifecycle scheduling, numeric diagnostics, accessible static output and artifact revisions. V3 tests sometimes exercise React refs, object identity or asynchronous paint, so their assertions need explicit translation into data, commit or presentation outcomes. [Retention](../../../src/components/realtime/RingBuffer.test.ts) · [Ingestion](../../../src/components/stream/PipelineStore.ingestIdempotent.test.ts) · [Revisions](../../../src/components/stream/revisionConsumption.contract.test.ts) · [Focus and eviction](../../../src/components/stream/streamingInteraction.test.tsx) · [Frame timing](../../../src/components/stream/frameLifecycle.contract.test.tsx) · [Numeric audit](../../../src/components/data/numericFieldProfiler.test.ts) · [Accessibility](../../../src/components/server/staticAccessibility.test.tsx) · [Artifact revisions](../../../src/components/artifact/artifactRevision.test.ts)

## Packed core entry observations

Fresh Node 22.23.2 processes imported and required each public `/core` entry from a v3 tarball. Both formats resolved `react` and `react/jsx-runtime` during initialization of `./network/perspective/core`, `./recipes/core`, `./realtime/core` and `./utils/core`. Realtime also resolved `react-dom` in both formats and `react-dom/server` in CommonJS. Neither format resolved a React peer during initialization of `./ai/core`, `./atlas/core` or `./themes/core`. The TS comparison engine therefore needs an explicit dependency boundary even for helpers with a `/core` public path.

Run the following with the **pinned v3 checkout as the working directory**, the lockfile dependencies installed, and fresh `npm run dist:prod` and `npm run build:mcp` outputs. Substitute the path to the experiment checkout. The probe checks the repository's source/artifact fingerprints, packs locally, unpacks in a temporary consumer and resolves its dependencies from the installed tree. Each core entry and format receives a separate process.

```sh
node /path/to/experiment/experiments/semiotic-4/baseline/inspect-v3.mjs
```

The JSON includes source owners, stable API status, a sample literal package reference from repository docs and consumer fixtures where found, chart families, CLI names and the observed runtime imports. Absence of a reference in those sampled directories is inconclusive. External adoption, bundle sizes after tree shaking, deferred imports, clean framework installations and human migration costs require separate evidence. No removal recommendation follows from these counts.
