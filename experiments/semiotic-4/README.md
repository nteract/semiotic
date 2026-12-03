# Developing Semiotic 4 alongside Semiotic 3

Semiotic 4 starts with a bounded streaming scatterplot. A native Rust engine applies revisioned commands to live records and exports the resulting chart as standalone SVG or semantic JSON. An independent TypeScript implementation runs the same commands. [RFC 001](../../rfcs/001-semiotic-4-rust-lean-evaluation.md)

Semiotic 4 uses Rust for live chart computation and WASM in the browser. Passing initial data, pushing a row, or pushing a batch uses the same chart owner. TypeScript binds that owner to the browser and frameworks. The original TypeScript scatter implementation serves as a benchmark and conformance reference. [Data and push API](contracts/chart-updates.md) · [Interactive streaming examples](examples/stream-updates/README.md) · [Performance evidence](benchmarks/stream-updates.md)

The animation experiment uses one authored configuration for both existing data and incoming updates. Try a live feed, interrupt a transition, pause the display and compare stationary encodings. [Animation API](contracts/animation.md) · [Interactive harbor review](examples/animation/README.md) · [v3 migration and research](contracts/animation-research.md)

The axis labeling experiment lets authors change the available space, formatting, endpoint requirements, landmarks and rotation cost. The Rust solver selects labels and provides a result that can be replayed in Lean. The downloadable review includes a direct comparison with a released Semiotic chart. [Axis labeling guide](contracts/axis-labels.md) · [Interactive review source](examples/axis-labels/index.html)

To try the engine-free player, build the compiler and player from this directory, serve the example over localhost, and open `http://127.0.0.1:4177/examples/snapshot-scatter.html`. Hover coincident trips, switch renderers, select a row with the keyboard and resize through the layout breakpoint.

```sh
cargo build --release --locked -p semiotic4-scatter
target/release/semiotic4-scatter compile < examples/snapshot-compile.json > target/snapshot-demo.json
npm --prefix packages/snapshot run build
python3 -m http.server 4177 --bind 127.0.0.1
```

The source emitter can also produce editable vanilla, React, Vue and Angular integrations with static, snapshot or dynamic delivery. The matrix guide includes build instructions and an HTML-only static example. [Generated delivery guide](examples/delivery/README.md)

The Rust NetworkFrame experiment compares process Sankey lanes, circular overflow returns and layered DAGs. Open the interactive review to switch between proved objectives and inspect the same flows in both layouts. The downloadable review also runs offline. [Network layout review and reproduction](examples/network-review/README.md)

## Read the chart handbook

The frame explorer connects charts by the questions a reader can ask of each layer. A shipping route can support Places, Connections and Flows at once. The Rust resolver identifies the layers supplying each reading, and Lean checks membership and transfer accounting across several chart types. [Explore frames](http://127.0.0.1:4185/v4/frames) · [Frame API and examples](contracts/semantic-frames.md) The same explorer compares the Hierarchies placement for Tree and Cluster and the Flows placement for Sankey ribbons, with side-by-side drawings and their measured optima. [Compare branch placement](/v4/frames#branch-layout) · [Compare ribbon placement](/v4/frames#flow-ports)

Run these commands at the **repository root** with the repository's Node version and the Rust toolchain available. The handbook builds the real scatter WASM host, renders its cover with the Rust network author, and generates the v3 API reference.

```sh
npm ci
(cd experiments/semiotic-4 && rustup target add wasm32-unknown-unknown)
npm run docs:v4
```

Open [the handbook](http://127.0.0.1:4185/). Quickstart mounts an interactive v4 chart. The chart library, guides, recipes, examples and API pages retain the v3 articles and demonstrations at their original paths. On each versioned reference page the banner identifies the working v4 capabilities and the v3-specific controls. The implementation status directory can be filtered by chart family and support level.

For a static build run `npm run docs:v4:build`. The experiment CI publishes the resulting site as the **semiotic-4-documentation** artifact. Serve the contents of `experiments/semiotic-4/target/docs` over HTTP with an index.html fallback for application routes. From this checkout a production preview is available with `npx vite preview --config vite.docs.config.mjs --mode v4 --port 4185`. The released v3 documentation has its own existing `npm run docs:dev` entry.

The handbook reads the existing chart navigation, example registry and checked-in v4 contracts. Its support records name the behavior and point to the relevant implementation; update them when porting a feature. The API directory links to the generated plain-text index at `/llms.txt`, the full v4 reference at `/llms-full.txt` and the original v3 index at `/v3/llms.txt`. [Chart coverage](../../docs/src/v4/chartSupport.js) · [Feature coverage](../../docs/src/v4/featureSupport.js)

## Where work goes

| Work | Checkout | Branch / PR base |
| --- | --- | --- |
| Semiotic 3 fixes, npm releases, docs and hosted MCP | `../semiotic` | `main` |
| Semiotic 4 contracts, code, proofs and measurement | `../semiotic-4/experiments/semiotic-4` | `experiment/semiotic-4-rust-lean` |

The sibling directories are linked Git worktrees of the same repository. Each has its own branch, index and working files. Start v4 topics from the experiment tip and target `experiment/semiotic-4-rust-lean` when opening a PR. Its dedicated workflow checks native and TypeScript conformance, exported SVG and the native retention proofs. Merge a reviewed v4 change into that branch to make it available for the next topic.

Land a fix that affects released users on `main` first. When v4 needs it, merge the current `main` into the experiment in its own checkout, run the experiment checks, and add a regression fixture for any affected portable behavior. Keep the v3 measurement pinned to `v3.15.0`. Keep a separate evidence file for each new baseline. Merging the pilot into the release line, minting v4 tags, publishing and choosing a migration policy are separate maintainer decisions.

`git worktree list` shows the current paths. To recreate the sibling after removing it, run this from the stable checkout while the local branch exists.

```sh
git worktree add ../semiotic-4 experiment/semiotic-4-rust-lean
```

## Run the scatterplot

From this directory, use Node 22.23.2 and Cargo with the Rust version in `rust-toolchain.toml`. Rustup uses that pin here. The native CLI reads one JSON request on stdin. To render the morning bike trips example and inspect each commit, run

```sh
cargo build --locked -p semiotic4-scatter
target/debug/semiotic4-scatter svg < examples/live-scatter.json > /tmp/bike-trips.svg
target/debug/semiotic4-scatter scene < examples/live-scatter.json
target/debug/semiotic4-scatter trace < examples/live-scatter.json
```

Open the SVG in a browser. At revision 5, the newest seven trips remain. Six have both coordinates and produce marks. Trip 04 stays selected through a correction, the arrival of three more trips and a resize. Trip 07 has a missing travel time and still appears in the table projection. Any host that can pass JSON to a native process can reproduce these outputs. [Example input](examples/live-scatter.json) · [Command and output contract](contracts/live-scatter.md) · [Version 1 snapshot input](contracts/native-scatter.md)

## Generate editable React, Vue and Angular source

Build the native CLIs and emit an example from the experiment directory. Choose a fresh output directory for each invocation. The emitter writes the component, the authored request and a server-rendered fallback. Angular also gets a separate HTML template.

```sh
cargo build --locked -p semiotic4-static -p semiotic4-scatter -p semiotic-motion
export PATH="$PWD/target/debug:$PATH"
semiotic4-static svg < examples/line.json > target/sensor-readings.svg
node packages/source-emitter/cli.mjs react examples/line.json --out target/sensor-react
node packages/source-emitter/cli.mjs vue examples/bar.json --out target/inventory-vue
node packages/source-emitter/cli.mjs angular examples/live-scatter.json --out target/trips-angular
```

An authored request may include a top-level `"animation"` property beside `"version"`, for example `"animation": {"transition": true, "changes": true}`. The emitter validates it with the Rust `motion-trace` binary on your PATH (or `--motion-bin <path>`). Dynamic React, Vue, Angular and vanilla output loads this default from `animation.json`. Set the component’s `animation` input, or call the vanilla handle’s `setAnimation(spec)`, to change cues on an existing chart while preserving the pushed data. Native fallback images and tables, static delivery and compiled snapshots display the committed geometry immediately. [Animation options](contracts/animation.schema.json)

Each framework accepts all three charts. The generated components import the framework adapter and read their data from JSON. Static line and bar share an optional WASM module. The existing scatter entry uses its own module. The native SVG image and accessible table provide the first paint and stay readable if the browser cannot load WASM. To replace a dataset, supply the new request and matching fallback. The CLI refuses to overwrite a directory containing your edits. [Line request](examples/line.json) · [Bar request](examples/bar.json) · [Wire contract and limits](contracts/static-chart.md) · [Limited v3 React API](contracts/v3-react-profile.md)

To try all nine combinations, build both hosts and run the packed-consumer check with Node, TypeScript and Playwright as described below. Serve `target/generated-demos` and open `http://127.0.0.1:4175/`. Each app lets you update the data, resize the plot and inspect individual marks. The output also includes the editable files under `sources/<framework>/<chart>/`.

```sh
rustup target add wasm32-unknown-unknown
npm --prefix packages/browser run build
npm --prefix packages/static-host run build
npm pack ./packages/browser ./packages/static-host --pack-destination target
node scripts/check-generated-consumers.mjs target/semiotic-experiment-scatter-host-0.0.0-experiment.tgz target/semiotic-experiment-static-host-0.0.0-experiment.tgz --out target/generated-demos
node scripts/check-optional-packages.mjs target/generated-demos/packages
python3 -m http.server 4175 --bind 127.0.0.1 --directory target/generated-demos
```

On the local release build with Rust 1.89.0, the line/bar module measured 325,384 bytes (111,954 gzip) and scatter measured 497,410 bytes (162,594 gzip). These are engine assets. The packaging check opens the actual tarballs, inspects the WASM exports and bundles each framework entry independently to verify which engine it imports. The demos intentionally display both engines together. [Packaging check](scripts/check-optional-packages.mjs) · [Consumer examples](examples/generated)

## Run the browser example

From this directory, install the WASM target for the pinned Rust toolchain. The build uses TypeScript 6.0.3 from the repository's development dependencies. In a fresh worktree, `npm exec --package=typescript@6.0.3 -- npm --prefix packages/browser run build` also supplies the compiler. Serve the experiment directory and open `http://127.0.0.1:4174/examples/browser-scatter.html`.

```sh
rustup target add wasm32-unknown-unknown
npm --prefix packages/browser run build
python3 -m http.server 4174 --bind 127.0.0.1
```

Choose SVG or Canvas and switch between the main thread and a dedicated worker. Hover a point, click to select a trip, or focus the chart and move with the arrow keys. Choose **Keep selected trip** to retain its record and coordinates while keeping the chart capacity. The accompanying table includes trips with missing coordinates. Resize the browser to exercise automatic viewport updates. [Browser API and lifecycle](contracts/browser-host.md)

## Run conformance

The native engine uses the Rust standard library. JSON parsing lives in the CLI. The checks below use Node, Cargo, Python 3 for XML parsing and the repository's Ajv development dependency for the request schema.

```sh
node --test packages/control-ts/check-*.mts
node scripts/check-live-schema.mjs
cargo fmt --all --check
cargo test --workspace --locked
cargo build --locked -p semiotic4-scatter
node scripts/check-native-scatter.mts target/debug/semiotic4-scatter
node scripts/check-live-native.mts target/debug/semiotic4-scatter
node scripts/check-chart.mts target/debug/semiotic4-scatter
```

After building the browser package, use the repository's Playwright development dependency and installed Chromium to run the external consumer. The harness installs the tarball into a temporary project and serves its packaged JavaScript and WASM.

```sh
node scripts/check-wasm-parity.mjs target/debug/semiotic4-scatter
npm pack ./packages/browser --pack-destination target
node scripts/check-browser-host.mjs target/semiotic-experiment-scatter-host-0.0.0-experiment.tgz target/debug/semiotic4-scatter
node scripts/check-canvas-host.mjs target/semiotic-experiment-scatter-host-0.0.0-experiment.tgz
node scripts/check-worker-host.mjs target/semiotic-experiment-scatter-host-0.0.0-experiment.tgz target/debug/semiotic4-scatter
node scripts/check-frameworks.mjs target/semiotic-experiment-scatter-host-0.0.0-experiment.tgz --out target/framework-demos
```

The last command installs the framework toolchains, builds production consumers from the packed adapters, opens them in Chromium and saves the apps for local use. With the same static server running, open `/target/framework-demos/react/`, `/target/framework-demos/vue/` or `/target/framework-demos/angular/`. The examples share the morning bike trips dataset and expose the renderer, command and lifecycle controls. [React](examples/frameworks/react/App.tsx) · [Vue](examples/frameworks/vue/App.vue) · [Angular](examples/frameworks/angular/app.ts)

The original retention corpus covers 34 commands across four traces. The live scatterplot corpus adds 58 hand-authored steps with expected receipts and full ordered scenes. The differential runner also replays 360 seeded transitions and checks protocol limits. Separate tests exercise revision exhaustion and parse actual SVG elements to verify mark geometry, clipping, axes, labels, selection and source IDs. [Retention corpus](fixtures/retention-v1.json) · [Live scatterplot corpus](fixtures/live-scatter-v1.json) · [Rust engine](crates/scatter/src/engine.rs) · [TypeScript control](packages/control-ts/live-scatter.mts)

## Library verification

The contributor guide maps each guarantee to the shipping code it covers, records which tests Lean has replaced and ranks the next proof targets. [Library resilience and test retirement](verification/library-resilience.md)

## Baseline and decision gates

The v3.15.0 tag, `main` and the release baseline coincided at `71fe19895621e33e8aaaca1aebeae42d9fe5d49a` at kickoff. The survey covers all 48 export keys and nine discovery families. Four of the seven packed `/core` entries resolved React in both Node module formats. A separate external consumer rendered and checked all 128 scatterplot points, their domains and the accessible SVG label. Its first 50 warm samples measured 2.172 ms p50 and 2.811 ms p95 on an Apple M3 Pro. This measures one v3 workload. [Surface inventory](baseline/surface-inventory.md) · [Machine-readable inventory](baseline/v3.15.0.json) · [Benchmark and raw samples](benchmarks/README.md) · [Evaluation protocol](baseline/evaluation.md)

| Stage | Current evidence and exit |
| --- | --- |
| M0 — Establish comparisons | Source, package surface, first warm SVG measurement, shared retention traces and initial numeric cases recorded. Expand the fixture corpus and capture the browser/streaming workloads before closing M0. [Scatterplot fixtures and v3 discrepancies](contracts/scatter-coordinates.md) |
| M1 — Test verification feasibility | The native verification-feasibility gate passed. Lean checked the order-preserving suffix, revision and selection behavior of actual Rust transitions. A freshly extracted eviction mutant fails verification. [Theorems, assumptions and replay](verification/guarantees.md) |
| M2 — Finish one portable scatterplot | Rust and TypeScript implemented the nine original revisioned commands. Receipts and snapshots match the shared traces. The native CLI exports a clipped, labeled chart and the matching accessible table and navigation data. [Protocol and checks](contracts/live-scatter.md) |
| M3 — Test real consumers | Integration complete. Vanilla JS, React, Vue and Angular use the packed host with SVG or Canvas and main-thread or worker execution. Packed tests cover framework hydration, worker races, responsive sizing and input. The cold-start and streaming comparison records the costs for the adoption decision. [Browser host](contracts/browser-host.md) · [Framework consumers](examples/frameworks/README.md) · [Browser comparison](benchmarks/browser-results.md) |
| M4 — Breadth and source generation | Native and WASM line and bar scenes, editable source for all three frameworks, server fallback and hydration, and a scoped v3 React adapter. The external build checks cover all nine chart/framework combinations and measure which engine each packed adapter imports. [Source emitter](packages/source-emitter) · [Compatibility profile](contracts/v3-react-profile.md) |
| M5 — Proof integration | Checked finite retained-identity traces on native and WASM extractions, including the new `retainSelected` command. The native v1 point-layer projection preserves the fields of its prepared source. Lean and nanoda check both scopes; seeded implementation defects must fail. [Guarantees, coverage boundaries and replay](verification/guarantees.md) |
| M6 — Decision | Measured v3, TypeScript, Rust/WASM and engine-free delivery. The subsequent streaming evaluation selected a single Rust/WASM live engine. Includes the sealed scatter compiler, SVG/Canvas player, vanilla and framework source profiles, measured costs and a migration estimate. [Decision and raw evidence](benchmarks/m6-decision.md) |

Framework adapters own their framework lifecycle and delegate rendering and interaction to the shared host. Generated application source imports those adapters. A Python process can call the native CLIs today. Python package distribution is a later evaluation. [Output surfaces and milestones](../../rfcs/001-semiotic-4-rust-lean-evaluation.md)

## PhysicsFrame

The independent Rust crate implements discrete disk motion and eleven chart profiles. The review displays the published Semiotic chart, replays the Rust trajectory and checks how moving a final disk changes overlap and target fidelity. Each setting carries its own proof scope and scores. [Open the review and reproduce a result](examples/physics-review/README.md) · [Native frame contract](contracts/physics-frame.md) · [Mathematical guarantees](verification/physics/README.md)
## Network layout controls

[Network layout optima and interactive review](contracts/network-optimality.md) · [Author controls and examples](contracts/network-author.md) · [Process Sankey lane optimality, bounds and review](contracts/process-optimality.md)


## Annotations on changing data

The mounted hosts can keep a note attached to a reading while its label moves to uncover new data. The offline example lets you compare a strict collision policy with an explicit overlap allowance. [Annotation API and example](contracts/annotations.md) · [Network and physics subjects](contracts/annotation-frames.md) · [Placement proofs](verification/annotations/README.md)
