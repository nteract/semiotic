# Running V3 custom network recipes on V4

This is an opt-in test site for the [V4 authoring API](../../contracts/custom-charts.md). Use it to try a migration with the original layouts, controls and data. The normal V3 site and the published V4 packages do not import this adapter.

From the repository root with the docs dependencies and Playwright Chromium installed, prepare the experiment as for the handbook, then run the suite.

```sh
npm run docs:v4:prepare
node_modules/.bin/playwright test -c experiments/semiotic-4/examples/network-recipes/playwright.config.mts
```

To try a page interactively, run the following command and open [Pipeline Explorer](http://127.0.0.1:3000/examples/pipeline-explorer) or [custom layouts](http://127.0.0.1:3000/custom-charts/custom-layouts).

```sh
node_modules/.bin/vite --config experiments/semiotic-4/examples/network-recipes/vite.config.mjs --host 127.0.0.1 --port 3000
```

## What runs where

The [test configuration](vite.config.mjs) swaps the frame imported by V3's NetworkCustomChart. The existing V3 wrapper keeps its props, selection and observation callbacks. The [adapter](recipe.jsx) runs the original layout and projection, then sends its geometry, IDs and contributors to **one V4 Network per chart**. Cards, wires, regions, paths and circles use the ordinary V4 mark compiler, viewport, hit testing and keyboard navigation. The [React frame](RecipeFrame.jsx) supplies the original tooltips, accessibility content, camera controls, SVG artwork and HTML editors. It uses the same V4 layers that a Plot author can use. Arbitrary elements stay in React.

For a new chart start with [Dispatch ports](../../../../docs/src/v4/CustomChartsExample.jsx). A small layout can expose several readings for an edge. No V3 code or imports are needed. A port and its wire can have different labels and geometry and still identify the same shipment in a linked Plot.

## Force controls

For layouts that return positions, use [the mounted simulation](../../contracts/custom-charts.md#running-a-force-simulation). The [browser checks](../../scripts/check-network-motion.mjs) exercise a custom layout, hover a link, drag a node, check the pin during a restart and dispose a running solver. The same checks ran on an Apple M3 Pro Mac in Chromium, Firefox and WebKit with automated pointer input. Phone and assistive technology sessions remain separate.

## Coverage

[The route list](routes.spec.mts) names the expected layouts on **38 pages in 49 states**. It checks the V4 surface, visible content, keyboard reading and dismissal for each expected chart. One literal GoFish diagram has no datum and must expose no targets. The route list includes both Gestalt chapters, six network visualization chapters including a matrix switch, all six GoFish displays, the Atlas acceptance lab, the network view of Plane Day, and the tool path in Insight Forge. Add new mounted examples here, including controls needed to reach them.

The [adapter tests](activation.spec.mts) verify that edges with `interactive: false` or `edgeHitTesting: false` keep their artwork and accessible table rows without becoming plot targets. They also check the minimum V3 camera scale, replacement during initialization, keyboard focus and activation on straight and curved edges, including movement along a wire, the change from hover to focus on the same edge, a corrected datum under a stationary pointer, SVG edge placement and repeated activation of an empty area.

The same run includes [16 original browser suites](playwright.config.mts) with 57 scenarios. These check real node and edge tooltips, selection and layout changes, responsive and mobile layouts, focus retention, accessible alternatives and the pages' existing exports. A mention of NetworkCustomChart in a code block or a static SVG alone does not count as a mounted example.

This exercises compatibility at the page boundary. It does not port V3's layout algorithms, perspective projection, gesture controller, SVG serializers or HTML virtualization into the V4 package. The page's existing server exports still use V3. V4 standalone export includes authored drawings and decoration. DOM controls and pointer-only regions have no exported ink. The adapter accepts translated path targets. Bake scale into coordinates before handing it an externally scaled path. Production deployments, arbitrary V3 imperative refs, visual equality at every state, and physical-device or assistive-technology sessions are separate checks.
