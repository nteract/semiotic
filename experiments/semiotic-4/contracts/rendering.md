# Canvas-first rendering

Most browser charts paint data marks on Canvas. Direct mounts, framework adapters and generated applications use the same default for a given chart. The five [record views](record-views.md) use responsive SVG with a roving tab stop. SVG also supplies annotations, decoration and standalone documents.

## The default for Canvas mounts

| Part of a chart | Surface in a browser |
| --- | --- |
| Data marks: points, bars, line and area paths, cells, nodes, links, bodies | Canvas |
| Motion and animation encodings: transitions, age and staleness, and the cues for arrival, change, trail, flow, texture and data state | Canvas, painted with the marks |
| Annotations: notes, connectors, thresholds, bands | SVG, over or under the marks |
| Decoration: axes, grid lines, tick labels, titles, legends | SVG, or Canvas with the marks |
| Tooltip, data table, status region | HTML |

Four things follow from it.

- **Access does not depend on a mark being an element.** Focus goes to the plot, a cursor moves over the marks, and the HTML table carries every row. [Shared host behaviour](host-core.md)
- **Colors are resolved before they are painted.** Canvas has no cascade. Page CSS can restyle SVG decoration and annotations and cannot restyle marks. [Themes and style rules](theming.md)
- **A hit is tested against the geometry on screen**, as the scatter Canvas host does now, and not by asking the browser which element was painted. [Interaction](interaction.md)
- **Sizes follow the plot on both surfaces.** The Canvas mounts and the SVG that the line, bar and scatter writers produce take their radii and strokes from one Rust table, and a Canvas draws no arc whose radius is at or below zero. [Sizes that follow the plot](chart-sizes.md)

## Where SVG marks belong

SVG marks are right where the delivery needs a document and no drawing surface exists.

| Delivery | Why it is SVG |
| --- | --- |
| The native executables, the Python wrapper and the MCP container | They return a file. |
| Server rendering, email, print and static images | Nothing runs after delivery. |
| First paint, and the fallback when WebAssembly cannot load | The native SVG is shown until the chart mounts and stays if it never does. |
| A line, bar or rectangle host without a 2D context | The mounted chart uses its native SVG and keyboard navigation. |
| A host that asks for it | `renderer: "svg"` selects the reference surface on the dual-renderer hosts listed below. |

In those files a line point, a bar or a rectangle can take focus, so the file is navigable without a script. That stays as it is. [Native rendering](native-delivery.md)

## Where each chart stands

Most browser mounts draw data marks on Canvas. The five [record views](record-views.md) use responsive SVG. The table distinguishes browser mounts from headless geometry providers.

| Chart | Marks today | Motion on Canvas | Access |
| --- | --- | --- | --- |
| Scatterplot, main thread or worker | Canvas by default. SVG with `renderer: "svg"` | Transitions, age, staleness, highlights, change markers, trails and data-state outlines | Cursor over the plot, on both surfaces |
| Compiled snapshot player | Canvas by default. SVG with `renderer: "svg"` | No motion | Cursor over the plot, on both surfaces |
| Line via `mountLine` or a framework Line | Canvas by default, SVG with `renderer: "svg"` | Transitions and shared Canvas motion cues | Plot cursor on Canvas, keyed table |
| Bar and connected scatterplot | Canvas by default, optional SVG | Shared motion frames and cues | Plot cursor and keyed table |
| Histogram, heatmap and waterfall | Canvas by default, optional SVG | Rectangle transitions and shared cues | Plot cursor and keyed table |
| Circle pack | Retained disks on Canvas | Optional crossfade between complete layouts | Plot cursor and keyed data table |
| Treemap | Retained leaf rectangles on Canvas, optional SVG | Rectangle transitions and shared cues | Plot cursor and keyed table |
| Tree | Straight or curved branches in vertical, horizontal or radial trees on Canvas | Optional crossfade between complete layouts | Plot cursor and keyed data table |
| Orbit | Retained rings, links and nodes on Canvas | Optional crossfade between complete layouts | Plot cursor and keyed data table |
| Chord | Retained arcs and ribbons on Canvas | Optional crossfade between complete layouts | Plot cursor and keyed data table |
| Sankey | Horizontal or vertical weighted flows and optional circular returns on Canvas | Optional crossfade between complete layouts | Plot cursor and keyed data table |
| Bubble | Disks sized by the submitted measurement on Canvas | Keyed transitions between complete frames | Plot cursor and keyed data table |
| Quadrant | Threshold regions and observation points on Canvas | Keyed transitions between complete frames | Plot cursor and keyed data table |
| Candlestick | High–low wicks and open–close bodies on Canvas | Keyed transitions between complete frames | Plot cursor and keyed data table |
| Scatterplot matrix | A plot for each pair of fields and a histogram for each field, each on its own Canvas and linked | One crossfade across the lattice | A plot cursor in each panel and one keyed data table |
| Radar | Spokes and source polygons on Canvas | Keyed transitions between complete frames | Plot cursor and keyed data table |
| Record views | Responsive SVG | No Canvas motion | Roving mark focus and keyed data table |
| Other chart solvers (27 mounts) | Native paths, rectangles, points, sectors, polygons with holes and measured text on Canvas | [Keyed transitions](chart-solvers.md#motion-between-frames) with fades for changed map boundaries | Pointer, keyboard cursor and keyed table. [Mounts and input](chart-solvers.md#browser-mounts) |
| Other network layouts | Retained scenes drawn by the application | The engine returns motion frames | Left to the application |
| Physics layouts | Headless owner. Interactive reviews paint the returned disks on Canvas | None, as for network layouts | Left to the application |

## Native output for solver charts

For [all 32 solver charts](chart-solvers.md), the same Rust solver supplies the default browser Canvas geometry and the native SVG. Both use the frame engine for axes, labels, legend placement and mark sizes. The native renderer also returns the paged semantic table for that exact solve. Browser interaction and animation remain separate capabilities. [Download a tested source](/v4/report-card?group=consumers) or follow the [native rendering guide](native-delivery.md).

The browser checks compare the rendered pixels of the SVG plot with the Canvas bitmap, weighting their overlap by opacity and color. For measured words, they compare the text and check for ink inside every box because fonts can vary. A separate test decodes the MCP PNG and checks that removing the plot changes the image.

[GeoFrame](geo-frame.md) and GeoCustomChart also render natively, including portable point, line and polygon layouts. The [five record views](record-views.md) compare grouped IDs, table readings, geometry, color and opacity at their SVG viewBox size. In a browser, the same drawing scales to its container.

The [native guide](native-delivery.md) describes the style settings for each source format. The report card tests a themed example separately from full fidelity. Host fonts, interactive annotations, remote tiles and transient pointer or selection states can still change what appears on screen.

## Choosing a surface

Omit `renderer` for normal browser use. Pass `{ renderer: "svg" }` to the scatter, snapshot, static line/bar, connected scatterplot, histogram, heatmap, waterfall and treemap mounts for their SVG implementation. Framework components that expose these mounts forward the same option. Generated interactive line, bar and scatter applications accept it too. The scene-only mounts in the table use their Canvas painters.

The interactive handbook comparisons and the browser review tools open on Canvas. The handbook links each diagram comparison to its SVG reference. In the standalone tools, **Open SVG reference** loads the same tool with `?renderer=svg`. It draws the original vector geometry independently. Open **Save SVG** in that view to download a standalone drawing with its current colors and type. Measurements and reference comparisons use the vector geometry. The axis reviewer measures text using the browser's SVG font metrics in both views.

The mounts that share one Canvas view, which are the 27 solver mounts and the bubble, quadrant, candlestick, radar, tree, chord, Sankey, circle pack and orbit mounts, keep their Canvas exactly the plot rectangle. Their axes, titles and legend are one SVG drawn under it by the Rust view module, and the Canvas is placed over the plot in percentages of that drawing so both scale together. A chart with nothing to draw around its plot has no SVG. A bitmap follows neither the screen's pixel ratio nor forced colors by itself, so every mount redraws when the ratio changes and draws its cursor, selection ring, text and outlines in system colors while colors are forced. [Axes, legends, themes and chart state](chart-furniture.md)

Native line and bar frames include a scene and an SVG document. Browser mounts use the scene and resolved presentation to paint Canvas marks. Line and bar place the Canvas directly over the plot in the HTML chart frame so responsive scaling keeps the marks aligned with their axes. Annotation underlays sit below it. Foreground notes, chart labels and legends retain their native SVG paint order above it. Downloaded SVG, print and server output and the generated no-script fallback retain the vector document.

The browser checks compare mark positions in the displayed Canvas screenshot and its backing bitmap with an explicit SVG mount before and after a push and resize. They also compare source tooltips and tables. Review tools also compare actual pointer readings on both surfaces. [Mounted chart checks](../scripts/check-canvas-defaults.mjs) · [Review tool checks](../scripts/check-review-canvases.mjs) · [Motion cues](../scripts/check-canvas-cues.mjs)

## Rules for new work

- Start with Canvas for new browser charts. For a specialized surface, compare interaction, update cost and accessibility on its target workload. Name the default, optional renderers and headless capabilities in the handbook.
- Test motion on the surface that draws it. Keep missing Canvas motion visible in the chart’s coverage record.
- Keep public identity, navigation and selection independent of DOM structure. A Canvas plot cursor and a roving SVG focus target both give the keyboard one entry point. Test the reading after updates and resize, including the mark under the pointer and the corresponding table row.
- Annotations and decoration can be SVG in any host.

[Browser scatter host](browser-host.md) · [Animation and streaming encodings](animation.md) · [Line and bar charts](static-chart.md) · [Data and push updates](chart-updates.md)
