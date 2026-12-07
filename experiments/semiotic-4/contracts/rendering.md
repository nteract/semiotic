# Canvas-first rendering

Semiotic 4 is canvas-first, as Semiotic 3 is. A chart mounted in a browser paints its data marks on Canvas. SVG is for annotations and decoration, and for delivery that needs a document. This page states the rule, records where each chart stands against it, and gives the order in which the gaps close. Closing them comes before adding chart types.

## The rule

| Part of a chart | Surface in a browser |
| --- | --- |
| Data marks: points, bars, line and area paths, cells, nodes, links, bodies | Canvas |
| Motion and animation encodings: transitions, age and staleness, and the cues for arrival, change, trail, flow, texture and data state | Canvas, painted with the marks |
| Annotations: notes, connectors, thresholds, bands | SVG, over or under the marks |
| Decoration: axes, grid lines, tick labels, titles, legends | SVG, or Canvas with the marks |
| Tooltip, data table, status region | HTML |

Three things follow from it.

- **Access does not depend on a mark being an element.** Focus goes to the plot, a cursor moves over the marks, and the HTML table carries every row. [Shared host behaviour](host-core.md)
- **Colors are resolved before they are painted.** Canvas has no cascade. Page CSS can restyle SVG decoration and annotations and cannot restyle marks. [Themes and style rules](theming.md)
- **A hit is tested against the geometry on screen**, as the scatter Canvas host does now, and not by asking the browser which element was painted. [Interaction](interaction.md)

## Where SVG marks belong

SVG marks are right where the delivery needs a document and no drawing surface exists.

| Delivery | Why it is SVG |
| --- | --- |
| The native executables, the Python wrapper and the MCP container | They return a file. |
| Server rendering, email, print and static images | Nothing runs after delivery. |
| First paint, and the fallback when WebAssembly cannot load | The native SVG is shown until the chart mounts and stays if it never does. |
| A line chart in a browser without a 2D context | The mounted chart uses its native SVG and keyboard navigation. |
| A host that asks for it | `renderer: "svg"` stays available wherever a Canvas renderer exists. |

In those files a line point, a bar or a rectangle can take focus, so the file is navigable without a script. That stays as it is. [Native rendering](native-delivery.md)

## Where each chart stands

Scatterplots, ordinary line charts, and compiled snapshots now default to Canvas. The following table tracks the remaining chart families.

| Chart | Marks today | Motion on Canvas | Access |
| --- | --- | --- | --- |
| Scatterplot, main thread or worker | Canvas by default. SVG with `renderer: "svg"` | Transitions, age, staleness, highlights, change markers, trails and data-state outlines | Cursor over the plot, on both surfaces |
| Compiled snapshot player | Canvas by default. SVG with `renderer: "svg"` | No motion | Cursor over the plot, on both surfaces |
| Line via `mountLine` or a framework Line | Canvas by default, SVG with `renderer: "svg"` | Transitions and shared Canvas motion cues | Plot cursor on Canvas, keyed table |
| Bar and connected scatterplot | SVG by default | None. Motion is drawn in SVG | Focus on SVG marks |
| Histogram, heatmap and waterfall | SVG only | None. Motion is drawn in SVG | Focus on SVG marks |
| Circle pack | Retained disks on Canvas | Immediate updates | Plot cursor and keyed data table |
| Treemap | Retained leaf rectangles in SVG | SVG | Focus on leaf marks and keyed data table |
| Tree | Retained nodes and straight branches on Canvas | Immediate updates | Plot cursor and keyed data table |
| Orbit | Retained rings, links and nodes on Canvas | Immediate updates | Plot cursor and keyed data table |
| Chord | Retained arcs and ribbons on Canvas | Immediate updates | Plot cursor and keyed data table |
| Forward Sankey | Retained nodes and weighted links on Canvas | Immediate updates | Plot cursor and keyed data table |
| Bubble | Disks sized by the submitted measurement on Canvas | Complete-frame replacement | Plot cursor and keyed data table |
| Quadrant | Threshold regions and observation points on Canvas | Complete-frame replacement | Plot cursor and keyed data table |
| Candlestick | High–low wicks and open–close bodies on Canvas | Complete-frame replacement | Plot cursor and keyed data table |
| Scatterplot matrix | Paired observations and marginal bins on Canvas | Complete-frame replacement | Plot cursor and keyed data table |
| Radar | Spokes and source polygons on Canvas | Complete-frame replacement | Plot cursor and keyed data table |
| Other network layouts | Retained scenes drawn by the application | The engine returns motion frames | Left to the application |
| Physics layouts | No mounted host. The examples draw SVG | None, as for network layouts | Left to the application |

The React, Vue and Angular `Scatterplot` exported from each package root takes `renderer`. The ordinary Line adapters accept the same renderer choice.

Every engine already returns geometry beside or in place of SVG: the scatter scene, the line and bar frame, the rectangle packets, and the network and physics scenes. The missing part is the painter in each host.

## Order of work

1. **Cues on Canvas (complete).** The shared painter draws highlights, change markers, trails, flow particles, texture and data-state outlines from the same motion frame on SVG and Canvas. Both scatter hosts paint cues with their Canvas marks. [Packed Canvas cue check](../scripts/check-canvas-cues.mjs)
2. **Scatterplot and snapshot player default to Canvas (complete).** Pass `renderer: "svg"` for SVG. The React, Vue and Angular scatterplot components accept the same option.
3. **Line, bar and connected scatterplot.** Ordinary line charts paint on Canvas and use one plot cursor. The generic static host can render a line with the explicit Canvas option and retains its SVG default for static integrations. Bar and connected scatterplot still default to SVG. Native SVG supplies the first paint.
4. **Histogram, heatmap and waterfall.** The same change for the rectangle packets.
5. **Network and physics.** Mounted hosts that paint the returned scene and its motion frames.

A step is done when a browser check, on Canvas, hovers a real mark and reads its tooltip, moves through marks by keyboard, dismisses with Escape, reads the table, and samples a motion encoding part-way through. [Canvas host check](../scripts/check-canvas-host.mjs) · [Animation host check](../scripts/check-animation-hosts.mjs)

## Rules for new work

- A new chart or mark type paints on Canvas in the browser. One that ships with SVG marks says so in its handbook record and lists Canvas as remaining.
- A motion encoding is available when it paints on Canvas. An encoding that exists only as SVG is recorded as a gap.
- Nothing new may need marks to be elements in a mounted chart. That rules out a tab stop per mark, CSS selectors on marks and DOM hit testing.
- Annotations and decoration can be SVG in any host.

[Browser scatter host](browser-host.md) · [Animation and streaming encodings](animation.md) · [Line and bar charts](static-chart.md) · [Data and push updates](chart-updates.md)
