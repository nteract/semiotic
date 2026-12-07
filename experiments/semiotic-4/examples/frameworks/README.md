# Framework scatterplot consumers

The React, Vue and Angular apps each import their framework's `Scatterplot` component from an independently packed adapter. All three start with the same bike trips, support SVG and Canvas, and can run the Rust owner on the main thread or in a dedicated worker. The controls let you push a trip, restore the initial dataset, switch renderers or execution modes, and unmount or remount the chart.

## Build and try the apps

From `experiments/semiotic-4`, build the browser package and run the framework check with Node 22.23.2 or the compatible version documented in the repository. The check uses the repository's Playwright development dependency, installed Chromium, npm and network access to the npm registry for the pinned framework tools.

```sh
npm --prefix packages/browser run build
npm pack ./packages/browser --pack-destination target
node scripts/check-frameworks.mjs target/semiotic-experiment-scatter-host-0.0.0-experiment.tgz --out target/framework-demos
npx --no-install vite preview --outDir target/framework-demos --host 127.0.0.1 --port 4175 --strictPort
```

Open `http://127.0.0.1:4175/react/`, `/vue/` or `/angular/`. The `packages/` folder in the output contains all four tarballs, including their public TypeScript declarations. These are private experimental packages.

## Component API

| Framework | Package | Owner callback or binding | Error callback or binding |
| --- | --- | --- | --- |
| React | `@semiotic-experiment/scatter-react` | `onChartChange={setChart}` | `onChartError={handleError}` |
| Vue | `@semiotic-experiment/scatter-vue` | `@chart-change="chart = $event"` | `@chart-error="handleError"` |
| Angular | `@semiotic-experiment/scatter-angular` | `(chartChange)="chart.set($event)"` | `(chartError)="handleError($event)"` |

Each package exports `Scatterplot`. Angular registers it as the standalone component `semiotic-scatterplot`. Pass a version 2 `request`, optional `renderer` (`svg` or `canvas`), `execution` (`main` or `worker`), and `autoResize`. The default is main-thread Canvas. The `/scatterplot` components also accept `renderer`. `source` can supply a WASM URL or a compiled module. Main-thread users can also provide an existing `runtime` from `loadScatterRuntime()`. Worker owners compile or instantiate their own module in their worker.

The component attaches its owner after client commit. Pass a stable request with `version`, `plot` and `capacity`, and bind your array to `data`. Changing the array replaces the rows on the existing owner. An empty array commits an empty initial dataset. Omitting it starts at revision zero and allows a first push. The chart-change callback supplies `push(row)`, `push(rows)`, `setData(rows)`, and revisioned `dispatch(command)`; `push` and `setData` choose the revision when the command runs. An accepted empty batch consumes one revision. Explicit `request.commands` still supports replay. Changing chart configuration, renderer or execution starts a new owner. Cleanup during asynchronous loading cancels publication and clears an already published owner reference.

## What the check builds

The harness packs each adapter, installs it and the host tarball into a separate temporary application outside the repository, and compiles a production build. React uses a TSX app with React DOM hydration, Vue uses a single-file component with Vue SSR hydration, and Angular uses its AOT compiler, partial-compiled library, static prerendering and hydration. The apps copy the host's ESM tree and binary together under `engine/` and map the public host imports to those files. This preserves asset URLs for both the worker entry and the WASM loader.

The browser check verifies that each framework hydrates the server-rendered chart container, then checks real data, hover positioning after resize, keyboard selection, SVG and Canvas, live updates, and unmounting during a delayed worker load. It also checks that unmounting clears the parent component's chart reference and disables its Add trip control in all three frameworks. In Angular this requires disposing in `ngOnDestroy`, while the parent output listener is still active. The initial server response contains the chart container and controls. Interactive marks and the data table are attached on the client.
