# Developing Semiotic 4

**Facilitators** · [Run the three reader studies and score private responses](READER-STUDIES.md)

**New review** · [Patterns, forecasts and live feeds](ENCODING-REVIEW.md) · [Open the warehouse notebook](http://127.0.0.1:4185/v4/reference/theming)

**Reviewing the new charts?** Open the [user guide](USER-GUIDE.md) or [start with the delivery routes](http://127.0.0.1:4185/v4/reference/adapters?sample=arc&runtime=javascript). Use **Record feedback** below a chart and download your notes before closing the tab.

## Run the docs and examples locally

**Run the docs from `semiotic/`, the folder that contains `docs/` and `experiments/`.** For example, if you keep projects in `~/sites`, type `cd ~/sites/semiotic` in Terminal. If you're already in `semiotic/experiments/` or `semiotic/experiments/semiotic-4/`, the first line below takes you back to the top. The docs and interactive examples share one server.

### Open a handbook you already built

```sh
cd "$(git rev-parse --show-toplevel)"
npm run docs:v4:preview
```

Wait for **Local** to appear. Leave that Terminal window open. In your browser, try any of these pages.

| Open | What to try |
| --- | --- |
| [Handbook](http://127.0.0.1:4185/) | Look for **The chart handbook.** |
| [Quickstart](http://127.0.0.1:4185/v4/quickstart) | Click **Push next reading**. The count should change from 5 to 6. |
| [Runtime dashboard](http://127.0.0.1:4185/v4/examples/runtime-dashboard) | Click **Play**, brush the batch sizes, then switch tabs. The six browser tabs run live. Python, Rust, Node.js and MCP replay checked snapshots. |
| [Adapter gallery](http://127.0.0.1:4185/v4/reference/adapters) | Choose a chart, switch environments and open **Code and data**. |
| [All examples](http://127.0.0.1:4185/catalog/examples) | Pick a story or try [What’s a question worth?](http://127.0.0.1:4185/v4/examples/chart-choice). |
| [Regional dashboard](http://127.0.0.1:4185/features/linked-charts?reading=regional) | Explore the dashboard from your local build. |

If Terminal prints a different port, open the **Local** address it shows. Press **Control+C** in that Terminal window to stop. Next time, repeat the two lines above.

### First visit or missing build

Use Node 22.23.2, npm and Python 3.8 or newer (`python3`). Install [rustup](https://rustup.rs/) for the Rust build tools, then reopen Terminal. From the top-level `semiotic` folder on the v4 branch, run each line and wait for it to finish.

```sh
npm ci
npm run docs:v4:build
npm run docs:v4:preview
```

The first command installs the project dependencies. The second builds the charts and handbook and can take several minutes. On its first run it downloads the Vue, Angular and Svelte build tools into `experiments/semiotic-4/target/dashboard-tools`. The build uses the local Python notebook binding with the compiled binaries. Preview needs only Node and the finished build. The third serves the finished site. Preview uses the last build, so rerun the build after source changes. For live editing, use `npm run docs:v4` in place of the build and preview commands.

| If you see | What to do |
| --- | --- |
| `Missing script: docs:v4:preview` | Check that you are at the top of a checkout containing the v4 changes. |
| `vite: command not found` | Run `npm ci` at the top of the checkout. |
| A missing `target/docs` directory | Run `npm run docs:v4:build` before starting preview. |
| `spawnSync cargo ENOENT` or `cargo: command not found` | Check that `cargo --version` works in a new Terminal after installing rustup. A built preview needs no Cargo. |

### Running a reader session

For participant testing, use the saved [review kit](examples/review-kit/README.md) so everyone sees the same revision. Open Terminal in the **unpacked folder containing `preview.mjs`**, then run `node preview.mjs reader`. Open the full address it prints on port 4173 on that computer. For a phone, follow the kit's network instructions. Keep the facilitator folder private.

## About the experiment

Start with [choosing a Semiotic 4 API](contracts/api-boundaries.md). See the [migration and reader guarantees backlog](BURNDOWN.md) for the first dashboard milestone, remaining work and verification criteria.

Semiotic helps readers learn to see more of their data. Earn attention, make transformations legible, let an annotation become the chart and preserve what a reader has learned as the data changes. Start with the [design principles and review questions for each frame](contracts/visual-literacy.md).

When adding a chart or a recommendation, name the decision it opens up, a familiar cue that can teach it and an encoding failure to check at the target size. Include an update or return visit. Distinguish mathematical guarantees, renderer tests and observations from readers.

[Reading continuity](contracts/continuity.md#follow-a-question-across-views) checks whether the selected records still answer the same question. Each frame supplies its own required facts. A single-record correction can expose a reversed change even when both arrows currently read zero.

[GeoFrame and maps](contracts/geo-frame.md) share a viewport, an accessible table and stable selection across regions, sites and routes. [Try the Baltic ferries](/v4/reference/geo-frame) to follow a port through a change in traffic and compare geography with travel time.

[Observation continuity](contracts/continuity.md) gives frames a shared way to follow the same records across streams, regrouping and drill-down. A pin keeps its original contributors. The next view reports exactly which records can be shown together safely, which would bring in outsiders and which have left the view.

[Proposed transition criteria](../../rfcs/001-semiotic-4-reader-guarantees.md) follow one live reading through ingestion, motion, keyboard access, and an evidence-backed answer. The proposal distinguishes current coverage from the next migration decisions.

To render a line or bar chart for a server or notebook, or embed a compiled scatterplot offline, start with the native distribution. A native archive built from this checkout includes the static, scatter and network executables, the static WASM engine and a standalone HTML example. Build and verify the archive locally with `pnpm task dist`. [Native downloads and usage](contracts/native-delivery.md)

Scatter, line and bar hosts expose retained source identities, drawn marks, missing data and keyboard neighbors through a shared Rust semantic scene. React, Vue and Angular handles expose the same query as vanilla hosts. [Semantic scene and evidence](contracts/semantic-scene.md)

To adopt a single live-chart capability, use the retention, transaction or worker subpath exports. The interaction contracts define the units and tie-breaking rules for hit testing, tooltip placement, linked identity and changes between two layouts. [Streaming primitives](contracts/stream-primitives.md) · [Interaction](contracts/interaction.md) · [Tooltips](contracts/tooltip.md) · [Temporal stability](contracts/temporal-stability.md)

From this directory, run the native and TypeScript contributor checks with the pinned Rust toolchain, Node 22.23.2 and pnpm.

```sh
cargo test --locked
pnpm test
```

Every Rust crate, including physics, belongs to one Cargo workspace and builds into `target/`. `pnpm task test` checks all targets and features with Clippy's correctness and suspicious lints. The retention crate allows `vec_resize_to_zero` because its extracted Lean proof covers that call. Release builds keep arithmetic overflow checks on.

Rust crates, TypeScript hosts, generated policies and the fixed release-WASM graduation corpus live here. The math lab owns Lean sources, extraction tools, independent oracles, solver studies and verified galleries. For a change to a mathematically backed solver, follow the graduation guide to bind the implementation to a checked lab revision and compare it with the baseline on the fixed corpus. [Graduation guide](graduation/README.md) · [Math lab](https://github.com/nteract/semiotic-math-lab) · [Original evaluation proposal](https://github.com/nteract/semiotic-math-lab/blob/main/rfcs/001-semiotic-4-rust-lean-evaluation.md)

Semiotic 4 uses Rust for live chart computation and WASM in the browser. Passing initial data, pushing a row, or pushing a batch uses the same chart owner. TypeScript binds that owner to the browser and frameworks. The original TypeScript scatter implementation serves as a benchmark and conformance reference. [Data and push API](contracts/chart-updates.md) · [Interactive streaming examples](examples/stream-updates/README.md) · [Performance evidence](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/benchmarks/stream-updates.md)

Most Semiotic 4 browser charts use Canvas. The five [record views](contracts/record-views.md) use responsive SVG. SVG supplies annotations, axes, printable exports, first paint and opt-in reference views. The HTML table and keyboard cursor expose the same source readings. [Rendering contract and chart support](contracts/rendering.md)

The motion engine can sweep marks into view, time them by distance or source ID, and let removed marks exit before new ones appear. The mounted handle reports when each run finishes or is interrupted. The harbor review lets you push data, pause the display and inspect the stationary cues. [Transition timing](contracts/animation.md#transition-timing) · [Interactive harbor review](examples/animation/README.md) · [v3 migration](contracts/animation-research.md)

On chart-feeds mounts with numeric axes, request specific tick values or a count of round ticks. Rust chooses labels that fit after formatting. Authors drawing their own axes can also measure rotated labels, protect endpoints and weight landmarks. [Mounted tick example](contracts/chart-furniture.md#ticks-a-request-asks-for) · [Measured axis guide](contracts/axis-labels.md) · [Interactive review source](examples/axis-labels/index.html)

To try the engine-free player, build the compiler and player from this directory, serve the example over localhost, and open `http://127.0.0.1:4177/examples/snapshot-scatter.html`. Hover coincident trips, switch renderers, select a row with the keyboard and resize through the layout breakpoint.

```sh
cargo build --release --locked -p semiotic4-scatter
target/release/semiotic4-scatter compile < examples/snapshot-compile.json > target/snapshot-demo.json
npm --prefix packages/snapshot run build
npx --no-install vite preview --outDir . --host 127.0.0.1 --port 4177 --strictPort
```

The source emitter can also produce editable vanilla, React, Vue and Angular integrations with static, snapshot or dynamic delivery. The matrix guide includes build instructions and an HTML-only static example. [Generated delivery guide](examples/delivery/README.md)

The Rust NetworkFrame experiment compares process Sankey lanes, circular overflow returns and layered DAGs. Open the interactive review to switch between objectives and inspect the same flows in both layouts. Each result says whether its order is proved best for that objective among all row orders, or is the best a bounded search found. The downloadable review also runs offline. [Network layout review and reproduction](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/examples/network-review/README.md)

The layout solvers are certified small and honest large. Inside stated size and work limits a result is proved optimal for its model. Past them the engine returns the interval the best layout must lie in, or a heuristic, and labels which. A proof is about a model and a replay is about one result; the Rust itself is tested. [What the proofs cover](contracts/formal-claims.md) · [Size limits and what happens past them](contracts/limits.md)

[Which chart can teach another?](contracts/chart-metaphors.md) compares existing configurations, explores exact transfer and ranks missing layers. Reproduce the catalog search with `node scripts/compare-metaphors.mjs` after building the static host.

For a worked comparison of two stacked bars and a Sankey, see [the book ledger](examples/book-returns.mjs), [the comparison API](contracts/continuity.md#when-one-chart-explains-another) and the handbook example **What the stacks forgot**.

[Finding the smallest share](contracts/treemap-adaptive.md) compares the same hierarchy under two reading priorities. Build the offline replay to inspect the winning treemaps and their raw costs.

## Contributor workflow

Charts can answer a structured question with cited values, a table, an annotation or a renderable chart. [Chart communication guide](contracts/chart-communication.md)

A chart request can say what the chart is for and which readings matter most. The engine chooses settings the chart already has, reports what it chose and what that cost, and ranks charts for a data shape from the same vocabulary. When the task is unknown, [progressive recommendation](contracts/intent.md#choosing-before-the-task-is-known) minimizes worst-case regret, plans the next question and can require the original pinned records to survive. [Reader intent](contracts/intent.md) · [Insight recommendations across reader visits](contracts/insights.md)

For a chart port or an addition to an existing chart, the [internal chart development guide](internal/ai-development/chart-porting.md) gives scoped assignments, executable acceptance cases and a review checklist for package behavior.

From `experiments/semiotic-4`, use `pnpm task list` to discover the Cargo task runner's build, package and check commands. `pnpm task test` checks formatting, runs Clippy with correctness and suspicious lints denied, and runs the Rust workspace and control-plane tests. `pnpm task wasm` builds the native and release WASM engines, compares scatter and static output, checks the streaming primitives, and packs both browser hosts. `pnpm task browser` exercises the installed tarballs in Chromium, including pointer and keyboard interaction and WCAG-tagged axe audits on scatter, line and bar. `pnpm task fast` runs the three locally. The browser and WASM tasks use the repository's development dependencies, Rust's `wasm32-unknown-unknown` target and Playwright Chromium. An individual command such as `pnpm task check wasm-parity` passes any trailing arguments directly to its check.

Every v4 PR runs the Fast lane. The Rust and browser jobs run in parallel. The browser job uses a version-matched image with the browser system libraries installed. Full documentation, packaging, adapter, streaming and three-browser checks run on the integrated branch and can also be started with the **Semiotic 4 runtime** workflow. Hosting teams can use the fast checks while developing and the complete run before distributing artifacts.

The **Formal lane status** check uses the base branch's path policy. Changes to extracted kernels, checked policies or registered solver inputs automatically run the lab workflow against the candidate commit. This includes source extraction, independent kernel checks and mutation tests. A manual dispatch also supports an explicit formal run. A solver promotion additionally requires the protected lab receipt and perceptual scorecard. After a merge, the **Semiotic 4 standing certification** workflow checks on every push that the pinned receipt still describes the branch, and fails by family when a certified solver has changed since the laboratory read it. [Graduation procedure](graduation/README.md) · [Standing of the receipt](contracts/formal-claims.md#whether-the-certification-still-stands)

The protected v4 branch also runs the complete browser and integration suites in Chromium, Firefox and WebKit. A pull request runs the same suites in Chromium whenever it changes something they build, pack or run, including the toolchain and workflow. The packed chart label check also runs in Firefox and WebKit on those pull requests because fonts can clip differently in each browser. A pull request that only edits prose or graduation policy skips them, and one that edits a contract page runs the handbook job alone. [`tooling/deep-scope.mjs`](tooling/deep-scope.mjs) holds the rule and is read from the base branch, so a change to the rule cannot excuse itself. The deep integration gate checks all six results and fails when a suite the rule required did not succeed. A newer push to a pull request cancels the run it replaces. Native compilation stays on the runner and the browser engines use the pinned Playwright image.

## Read the chart handbook

The public [Semiotic 4 handbook](https://semiotic.nteract.io/v4/) runs alongside the stable edition. Its [plain-text index](https://semiotic.nteract.io/v4/llms.txt) and [complete reference](https://semiotic.nteract.io/v4/llms-full.txt) use the same chart status records and contracts as the pages.

To reproduce the public edition, run `npm run docs:v4:pages` at the repository root, then `node scripts/check-v4-docs-pages.mjs` with Playwright Chromium installed. The build writes `experiments/semiotic-4/target/pages/v4/`. The `documentation` job uploads the verified directory in the `semiotic-4-handbook-pages` Actions artifact. The artifact contains `handbook-v4.tar.gz` with one top-level `v4/` directory, ready to extract into the stable Pages document root. Each catalog route has its own `index.html`, so deep links work on a plain file server.

The frame explorer connects charts by the questions a reader can ask of each layer. A shipping route can support Places, Connections and Flows at once. The Rust resolver identifies the layers supplying each reading. Lean proves the membership and transfer-accounting rules for any finite set of frame declarations, and the laboratory replays the resolver's results for the handbook's charts against them. [Explore frames](http://127.0.0.1:4185/v4/frames) · [Frame API and examples](contracts/semantic-frames.md) The same explorer compares the Hierarchies placement for Tree and Cluster and the Flows placement for Sankey ribbons, with side-by-side drawings and the minimum each attains: the least horizontal branch travel for the given leaf positions, and the fewest ribbon crossings for the given node bands. [Compare branch placement](/v4/frames#branch-layout) · [Compare ribbon placement](/v4/frames#flow-ports)

Follow the [local setup](#run-the-docs-and-examples-locally) at the top of this page. On first use, rustup installs the compiler and WASM target pinned in `experiments/semiotic-4/rust-toolchain.toml`. The handbook builds the real scatter WASM host, renders its cover with the Rust network author, and generates the v3 API reference.

Open [the handbook](http://127.0.0.1:4185/). Quickstart mounts an interactive v4 chart. The chart library, guides, recipes, examples and API pages retain the v3 articles and demonstrations at their original paths. On each versioned reference page the banner identifies the working v4 capabilities and the v3-specific controls. The implementation status directory can be filtered by chart family and support level.

The experiment CI publishes the static build as the **semiotic-4-documentation** artifact. Serve the contents of `experiments/semiotic-4/target/docs` over HTTP with an index.html fallback for application routes. The released v3 documentation has its own `npm run docs:dev` entry.

The handbook reads the existing chart navigation, example registry and checked-in v4 contracts. Its support records name the behavior and point to the relevant implementation; update them when porting a feature. The API directory links to the generated plain-text index at `/llms.txt`, the full v4 reference at `/llms-full.txt` and the original v3 index at `/v3/llms.txt`. [Chart coverage](../../docs/src/v4/chartSupport.js) · [Feature coverage](../../docs/src/v4/featureSupport.js)

## Where work goes

| Work | Repository and PR base |
| --- | --- |
| Released Semiotic 3 library, documentation and hosted MCP | `nteract/semiotic`, `main` |
| Semiotic 4 runtime, hosts, tests and handbook | `nteract/semiotic`, `experiment/semiotic-4-rust-lean` |
| Formal statements, reference oracles, comparative studies and offline galleries | `nteract/semiotic-math-lab`, `main` |

Keep v3 and v4 changes in separate working directories when developing on both branches. From the stable checkout, create a sibling worktree with `git worktree add ../semiotic-4 experiment/semiotic-4-rust-lean`. For an ordinary v4 change, open a topic PR against the experiment branch and run its Rust and Node checks. Land a fix for released users on `main` first and bring it into the v4 branch when applicable.

## Run the scatterplot

From this directory, use Node 22.23.2 and Cargo with the Rust version in `rust-toolchain.toml`. Rustup uses that pin here and installs the `wasm32-unknown-unknown` target it lists. The native CLI reads one JSON request on stdin. To render the morning bike trips example and inspect each commit, run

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

Each framework accepts all three charts. The generated components import the framework adapter and read their data from JSON. Static line and bar share an optional WASM module. The existing scatter entry uses its own module. The native SVG image and accessible table provide the first paint and stay readable if the browser cannot load WASM. To replace a dataset, supply the new request and matching fallback. The CLI refuses to overwrite a directory containing your edits. [Line request](examples/line.json) · [Bar request](examples/bar.json) · [Wire contract and limits](contracts/static-chart.md) · [Dashboard package names and v3 migration](contracts/v3-react-profile.md)

To try all nine combinations, keep the native CLIs above on your path, build both hosts and run the packed-consumer check with Node, TypeScript and Playwright as described below. The resulting packages also support the [staged React and JavaScript dashboard upgrades](contracts/v3-react-profile.md#testing-a-staged-upgrade) from v3 through a clean v4 reinstall. Serve `target/generated-demos` and open `http://127.0.0.1:4175/`. Each app lets you update the data, resize the plot and inspect individual marks. The output also includes the editable files under `sources/<framework>/<chart>/`.

```sh
npm --prefix packages/browser run build
npm --prefix packages/static-host run build
npm pack ./packages/host-core ./packages/browser ./packages/static-host --pack-destination target
node scripts/check-generated-consumers.mjs target/semiotic-experiment-scatter-host-0.0.0-experiment.tgz target/semiotic-experiment-static-host-0.0.0-experiment.tgz --out target/generated-demos
node scripts/check-optional-packages.mjs target/generated-demos/packages
npx --no-install vite preview --outDir target/generated-demos --host 127.0.0.1 --port 4175 --strictPort
```

On the local release build with Rust 1.89.0, the line/bar module measured 325,384 bytes (111,954 gzip) and scatter measured 497,410 bytes (162,594 gzip). These are engine assets. The packaging check opens the actual tarballs, inspects the WASM exports and bundles each framework entry independently to verify which engine it imports. The demos intentionally display both engines together. [Packaging check](scripts/check-optional-packages.mjs) · [Consumer examples](examples/generated)

## Run the browser example

From this directory, rustup installs the pinned Rust toolchain and its WASM target on the first build. The build uses TypeScript 6.0.3 from the repository's development dependencies. In a fresh worktree, `npm exec --package=typescript@6.0.3 -- npm --prefix packages/browser run build` also supplies the compiler. Serve the experiment directory and open `http://127.0.0.1:4174/examples/browser-scatter.html`.

```sh
npm --prefix packages/browser run build
npx --no-install vite preview --outDir . --host 127.0.0.1 --port 4174 --strictPort
```

Choose SVG or Canvas and switch between the main thread and a dedicated worker. Hover a point, click to select a trip, or focus the chart and move with the arrow keys. Choose **Keep selected trip** to retain its record and coordinates while keeping the chart capacity. The accompanying table includes trips with missing coordinates. Resize the browser to exercise automatic viewport updates. [Browser API and lifecycle](contracts/browser-host.md)

## Run conformance

The following checks exercise the Rust engine, its TypeScript control, JSON Schema validation and SVG element geometry. Install the repository's JavaScript development dependencies for Ajv and jsdom.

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

After building the browser package, use the repository's Playwright development dependency and installed Chromium to run the external consumer. The harness installs the tarball into a temporary project, with the `host-core` tarball packed beside it that every host depends on, and serves their packaged JavaScript and WASM.

```sh
node scripts/check-wasm-parity.mjs target/debug/semiotic4-scatter
npm pack ./packages/host-core ./packages/browser --pack-destination target
node scripts/check-browser-host.mjs target/semiotic-experiment-scatter-host-0.0.0-experiment.tgz target/debug/semiotic4-scatter
node scripts/check-canvas-host.mjs target/semiotic-experiment-scatter-host-0.0.0-experiment.tgz
node scripts/check-worker-host.mjs target/semiotic-experiment-scatter-host-0.0.0-experiment.tgz target/debug/semiotic4-scatter
node scripts/check-frameworks.mjs target/semiotic-experiment-scatter-host-0.0.0-experiment.tgz --out target/framework-demos
```

The last command installs the framework toolchains, builds production consumers from the packed adapters, opens them in Chromium and saves the apps for local use. With the same static server running, open `/target/framework-demos/react/`, `/target/framework-demos/vue/` or `/target/framework-demos/angular/`. The examples share the morning bike trips dataset and expose the renderer, command and lifecycle controls. [React](examples/frameworks/react/App.tsx) · [Vue](examples/frameworks/vue/App.vue) · [Angular](examples/frameworks/angular/app.ts)

The original retention corpus covers 34 commands across four traces. The live scatterplot corpus adds 58 hand-authored steps with expected receipts and full ordered scenes. The differential runner also replays 360 seeded transitions and checks protocol limits. Separate tests exercise revision exhaustion and parse actual SVG elements to verify mark geometry, clipping, axes, labels, selection and source IDs. [Retention corpus](fixtures/retention-v1.json) · [Live scatterplot corpus](fixtures/live-scatter-v1.json) · [Rust engine](crates/scatter/src/engine.rs) · [TypeScript control](packages/control-ts/live-scatter.mts)

## Layout kernels and proof evidence

Each solver implements `LayoutKernel` and returns its geometry, invariant status and optimality telemetry. Debug builds and benchmarks with the Cargo feature `semiotic-chart-core/layout-telemetry` expose the selected objective cost, certified lower bound and the solver’s count of evaluated candidates or transitions. A missing objective cost means the solver found no feasible candidate. Bounds are relative to the stated search space. A fixed-order shelf minimum, for example, is a claim about that shelf model. Release WASM omits the internal diagnostic fields and their calculation. Existing chart APIs can still return author-visible scores and layout evidence. [Rust contract](crates/chart-core/src/layout_kernel.rs) · [Graduation procedure](graduation/README.md)

The lab’s guarantee inventory identifies the theorem, assumptions and runtime connection for each result. Historical performance comparisons and milestone decisions are available with their original measurements. [Library resilience](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/library-resilience.md) · [Guarantees](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/guarantees.md) · [Evaluation results](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/benchmarks/m6-decision.md)

## PhysicsFrame

Follow [late arrivals](/v4/reference/adapters?sample=events), [mix ingredients](/v4/reference/adapters?sample=crucible), or try [custom drops and constrained placement](contracts/physics-frame.md). The guide explains what the motion encodes and how to read the same values at rest. [Mathematical guarantees](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/physics/README.md)

## Network layout controls

[Network layout optima and interactive review](contracts/network-optimality.md) · [Author controls and examples](contracts/network-author.md) · [Process Sankey lane optimality, bounds and review](contracts/process-optimality.md)


## Annotations on changing data

The mounted hosts can keep a note attached to a reading while its label moves to uncover new data. The offline example lets you compare a strict collision policy with an explicit overlap allowance. [Annotation API and example](contracts/annotations.md) · [Network and physics subjects](contracts/annotation-frames.md) · [Placement proofs](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/annotations/README.md)

## Assemble a native preview

After the native downloads and MCP container workflows pass for the same protected v4 branch commit, run `pnpm task stage-preview FULL_COMMIT_SHA EMPTY_DIRECTORY`. The command downloads the two native archives, both notebook wheels and the Linux Docker archive from their successful push runs. It verifies their manifests, checks the embedded source commit in each native archive and extracts the installable JavaScript package tarballs, standalone scatter HTML and static WASM from the tested Linux build. The resulting directory contains the assets and one `SHA256SUMS` manifest. Publish them together under the GitHub prerelease tag `semiotic4-preview-FULL_COMMIT_SHA` and include the two workflow links printed by the command. [Native artifact usage](contracts/native-delivery.md)
