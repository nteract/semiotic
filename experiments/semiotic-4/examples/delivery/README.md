# Generated chart delivery

Run the source emitter from the experiment directory with the two native CLI binaries on `PATH`. The output directory must be new. It contains editable source, the native first paint and an `integration.json` manifest declaring the entry, assets, dependencies and binding names. The default delivery profile is `dynamic`, preserving the M4 command. The dynamic profile uses Rust/WASM for initial data and pushes. [Chart update contract](../../contracts/chart-updates.md)

```sh
cargo build --release -p semiotic4-scatter -p semiotic4-static
export PATH="$PWD/target/release:$PATH"
node packages/source-emitter/cli.mjs react examples/snapshot-compile.json --profile snapshot --out target/my-snapshot
node packages/source-emitter/cli.mjs vanilla examples/bar.json --profile static --out target/my-bar
node target/my-bar/build.mjs target/standalone-bar
```

| Profile | Admitted input | Browser behavior |
| --- | --- | --- |
| `static` | v3 line or bar, v2 scatter | A native SVG image and semantic table render in the initial HTML, including missing values. Vanilla can ship just the HTML file. A framework page can hydrate through its own runtime. |
| `snapshot` | Frozen v1 point input in the compiler request | A native SVG from the first compiled variant and its table render on the server. After mount, the JS player fetches and verifies the separate content-addressed artifact. It picks a compiled viewport variant, reconciles accessible state and supports hover, keyboard and selection. |
| `dynamic` | v3 line or bar, v2 scatter | The live browser host attaches after mount. Line and bar use the static-chart WASM package. Scatter uses the scatter WASM package. |

All three profiles emit vanilla, React, Vue or Angular source. The snapshot compiler currently accepts numeric record IDs, point data and its declared viewport policies. Compiling a new dataset produces a new asset. Line, bar, streaming scatter commands and arbitrary relayout require another delivery profile. [Compiler contract](../../contracts/compiled-snapshot.md)

## Use the emitted source

For vanilla, install the private runtime tarball named by `integration.json` in the generated directory or a parent. The static profile has zero dependencies. Run `node build.mjs <new-output-directory>` inside the generated directory and serve the result over HTTP. The build stages the exact module tree and runtime asset URLs used by the entry. The static HTML has no script.

In React, import the named `GeneratedChart` export. In Vue, import the default component from `GeneratedChart.vue`. In Angular, add the standalone `GeneratedChartComponent` to the parent's imports and use its declared selector. Install the packages in the integration manifest and configure the application compiler to import JSON modules. Dynamic line, bar and scatter applications and compiled scatter snapshots mount on Canvas by default. Pass `renderer="svg"` to a generated component or `renderer: "svg"` in the vanilla mount options for an SVG surface.

For snapshots, copy the hashed JSON file listed in `integration.json.assets` to the page's served directory, or bind its public URL through `artifactUrl`. Preserve the bytes exactly. Each component starts loading after mount, keeps the fallback visible until verification finishes, and cancels outstanding work on teardown. Replacing the URL keeps the previous live chart until the new one validates. The player exposes a visible alert and emits the framework's error event if loading fails.

| Framework | Snapshot interaction state | Load errors |
| --- | --- | --- |
| Vanilla, React | `onChange(state)` | `onError(error)` |
| Vue | `@change` | `@error` |
| Angular | `(chartChange)` | `(chartError)` |

## Build and try the matrix

Use the experiment's pinned Node and TypeScript toolchains, root Playwright installation and Chromium browser. Build and pack all three private experiment packages. The checker installs each consumer outside the workspace with its declared engine dependencies and the pinned framework build tools.

```sh
npm --prefix packages/snapshot run build
npm --prefix packages/browser run build
npm --prefix packages/static-host run build
npm pack ./packages/snapshot ./packages/browser ./packages/static-host --pack-destination target
node scripts/check-delivery-consumers.mjs \
  target/semiotic-experiment-snapshot-0.0.0-experiment.tgz \
  target/semiotic-experiment-scatter-host-0.0.0-experiment.tgz \
  target/semiotic-experiment-static-host-0.0.0-experiment.tgz \
  --out target/delivery-demos
npx --no-install vite preview --outDir . --host 127.0.0.1 --port 4177 --strictPort
```

Open `http://127.0.0.1:4177/target/delivery-demos/`. The index links to each framework and delivery profile. The `standalone/` directory contains the individual deployable vanilla outputs and `sources/` contains the generated source. The existing `scripts/check-generated-consumers.mjs` check covers dynamic React, Vue and Angular with the two host tarballs. [M4 generated consumers](../../scripts/check-generated-consumers.mjs)

The gallery's `transfers.json` records every completed HTTP response on each initial navigation in a fresh Chromium context through the first chart and network idle. This includes the HTML with its native fallback, the script chunks actually loaded, CSS, and the initial artifact or WASM. The capture ends before demo interactions. It records the uncompressed response bodies sent over loopback and estimates gzip level 9 separately for each body. The static gallery pages contain three charts, while each snapshot page contains one five-row scatterplot. Use the single-chart vanilla pages for HTML-only measurements. [Recorded framework sample](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/benchmarks/m6-framework.sample.json)
