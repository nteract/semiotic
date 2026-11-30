# Framework scatterplot consumers

The React, Vue and Angular apps each import their framework's `Scatterplot` component from an independently packed adapter. All three start with the same bike trips, support SVG and Canvas, and can run the Rust owner on the main thread or in a dedicated worker. The controls let you stream a new trip, switch modes, or unmount and remount a chart.

## Build and try the apps

From `experiments/semiotic-4`, build the browser package and run the framework check with Node 22.23.2 or the compatible version documented in the repository. The check uses the repository's Playwright development dependency, installed Chromium, npm and network access to the npm registry for the pinned framework tools.

```sh
npm --prefix packages/browser run build
npm pack ./packages/browser --pack-destination target
node scripts/check-frameworks.mjs target/semiotic-experiment-scatter-host-0.0.0-experiment.tgz --out target/framework-demos
python3 -m http.server 4175 --bind 127.0.0.1 --directory target/framework-demos
```

Open `http://127.0.0.1:4175/react/`, `/vue/` or `/angular/`. The `packages/` folder in the output contains all four tarballs, including their public TypeScript declarations. These are private experimental packages.

## Component API

| Framework | Package | Owner callback or binding | Error callback or binding |
| --- | --- | --- | --- |
| React | `@semiotic-experiment/scatter-react` | `onChartChange={setChart}` | `onChartError={handleError}` |
| Vue | `@semiotic-experiment/scatter-vue` | `@chart-change="chart = $event"` | `@chart-error="handleError"` |
| Angular | `@semiotic-experiment/scatter-angular` | `(chartChange)="chart.set($event)"` | `(chartError)="handleError($event)"` |

Each package exports `Scatterplot`. Angular registers it as the standalone component `semiotic-scatterplot`. Pass a version 2 `request`, optional `renderer` (`svg` or `canvas`), `execution` (`main` or `worker`), and `autoResize`. The default is main-thread SVG. `source` can supply a WASM URL or a compiled module. Main-thread users can also provide an existing `runtime` from `loadScatterRuntime()`. Worker owners compile or instantiate their own module in their worker.

The component mounts after client commit and reports its ready owner. While it waits, the container exposes loading status. An initialization failure displays an alert and emits the error. On cleanup, the component disposes its owner and reports null for a previously ready owner. Replacing the request or a configuration input creates a new owner. Keep the request reference stable when streaming, and call `await owner.dispatch(command)` for live updates. Each dispatch includes the expected revision. A worker receipt acknowledges the commit; `await owner.presented(receipt.revision)` waits for the frame if the receipt contains a revision and the owner exposes `presented`.

## What the check builds

The harness packs each adapter, installs it and the host tarball into a separate temporary application outside the repository, and compiles a production build. React uses a TSX app with React DOM hydration, Vue uses a single-file component with Vue SSR hydration, and Angular uses its AOT compiler, partial-compiled library, static prerendering and hydration. The apps copy the host's ESM tree and binary together under `engine/` and map the public host imports to those files. This preserves asset URLs for both the worker entry and the WASM loader.

The browser check verifies that each framework hydrates the server-rendered chart container, then checks real data, hover positioning after resize, keyboard selection, SVG and Canvas, live updates, and unmounting during a delayed worker load. It also checks that unmounting clears the parent component's chart reference and disables its Add trip control in all three frameworks. In Angular this requires disposing in `ngOnDestroy`, while the parent output listener is still active. The initial server response contains the chart container and controls. Interactive marks and the data table are attached on the client.
