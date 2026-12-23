# Choosing a Semiotic 4 API

Start with the data you have and the change the chart needs to survive. For example, if a shipment moves to a different destination, keep its ID and update its endpoints. The link, tooltip and selected mark can still refer to the same shipment. The layout and artwork can change independently.

| Task | Start here | Reason |
| --- | --- | --- |
| Render a complete line or bar request | [`mountChart`](static-chart.md) or `StaticChart` | The same request works for a native frame, server fallback and live browser view. |
| Keep receiving observations | [`mountLine`](line-ingestion.md) or [`mountScatterplot`](browser-host.md) | They own ingestion, replacements and recovery. Use the stable observation IDs when correcting a value. |
| Draw a custom graph or plot | [`mountNetwork` or `mountPlot`](custom-charts.md) | Start with the standard layout and change one mark or supply a layout. A field name reads an own property. A callback receives the datum and index. |
| Show a total beside its records | [Bar contributors](chart-solvers.md#publishing-grouped-and-stacked-bars) | Keep input identities with the reduction. A category label and a row ID can be different. Publish contributors only when the reader should have access to them. |
| Match a design system | [Use a preset or a versioned theme](theming.md) | Colors, patterns, selection and typography have independent settings. The renderer can identify an invalid field. |
| Reuse existing V3 props | [Convert them once when the input changes](v3-react-profile.md) | The optional converter produces a request for the regular renderer. It needs neither React nor WASM. |

## Where settings belong

* Keep the transferable request serializable. Use the chart's schema version. For example, `version: 3` on a static line request identifies the wire format. It says nothing about the version of the React library.
* Put browser callbacks, engine source and fallback frames on the host. JavaScript accessors and layout functions execute at the authoring boundary. They do not travel inside JSON.
* In React, Vue and Angular, keep a mounted chart when the request still means the same thing. Feed data through one input. Framework integration earns its place by handling updates, cleanup, focus and hydration.
* Keep domain-specific drawing in a mark or layout function. Use the ordinary chart for navigation, readings, export, linked selection and interaction. Check the rendered marks, including edges, when porting an example. Reproducing a screenshot alone leaves those behaviors untested.

## Moving from an earlier preview

| Earlier use | Current use |
| --- | --- |
| `attachStaticChart(element, request, options)` | `mountChart(element, request, options)`. Ship a host and its matching WASM together. The host propagates a rejected direction cue without silently stripping it and retrying. |
| `mountNetwork(element, { nodes, edges, layout })` | `mountNetwork(element, { data: { nodes, edges }, layout })`. Pass the graph itself to `push` or `reset`. The same request works for `renderNetwork`. |
| Unversioned theme | Use `"classic"` for the old palette or `{ version: 1, extends: "classic", colors: { … } }` for explicit overrides. See the [theme fields](theming.md). |
| Hatch in `fill` or grid in `fillPattern` | Use a color in `fill` and a texture in `pattern`. Use `cell: "dot"` for round grid marks. Set `pattern: "none"` to clear a previous rule’s pattern while keeping the color. |
| `@semiotic/react/v3` and nested `portable` settings | Convert props with `@semiotic/migrate/v3`, then pass `request` to `@semiotic/react/static`. For a new chart omit the converter entirely. |

The private preview packages cover a dashboard subset. The [custom chart examples](custom-charts.md) still use the experimental chart feeds. The [migration guide](v3-react-profile.md) lists the five converted profiles, supported fields and refusals. The [remaining work](../BURNDOWN.md) tracks release evidence separately.
