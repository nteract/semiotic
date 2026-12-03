import { EXAMPLE_ROUTE_DEFINITIONS } from "../pages/examples/exampleRouteDefinitions.js"

// Each assessment describes the subject of the original page on this v4 branch.
// Paths point to the implementing code or contract test in the same checkout.
const source = (path) => `experiments/semiotic-4/${path}`
const partial = (available, remaining, file) => ({
  status: "partial",
  available,
  remaining,
  evidence: source(file),
})
const legacy = (remaining) => ({ status: "planned", remaining })

const scatter = "packages/browser/src/view.ts"
const scatterApi = "packages/browser/src/types.ts"
const semantics = "contracts/semantic-scene.md"
const interaction = "contracts/interaction.md"
const nativeDelivery = "contracts/native-delivery.md"
const feeds = "scripts/check-stream-families.mjs"
const timed = "crates/static/src/time_plot.rs"
const network = "crates/network/src/author.rs"
const physics = "crates/physics/src/charts.rs"
const snapshot = "crates/cli/src/compiler.rs"
const delivery = "packages/source-emitter/cli.mjs"
const profile = "packages/react/src/v3-profile.ts"

function annotationSupport(available, remaining) {
  return {
    ...partial(available, remaining, "contracts/annotations.md"),
    related: { href: "/v4/reference/annotations", label: "V4 annotation API and example" },
  }
}

function motionSupport(available, remaining) {
  return {
    ...partial(available, remaining, "packages/animation/src/animation.ts"),
    related: { href: "/v4/reference/animation", label: "V4 animation API" },
  }
}

const generated = partial(
  "The source emitter produces scatter, line and bar integrations for vanilla JavaScript, React, Vue and Angular.",
  "The install commands on this page use the released v3 package. The v4 preview distributes the static host, snapshot player and streaming primitives as downloads. Build the framework packages from the v4 checkout.",
  delivery,
)
const streaming = partial(
  "Scatter, line, bar, histogram, heatmap, waterfall, network and physics accept initial data and later pushes.",
  "Methods vary by owner. Record updates, removal by ID and selection are explicit scatter commands; other owners expose their own row or collection updates.",
  "scripts/check-stream-updates.mjs",
)
const compatible = partial(
  "The React compatibility adapter translates a subset of v3 LineChart and BarChart props into v4 requests.",
  "The rest of the v3 component and prop reference describes the released library. The adapter accepts flat rows, field-name accessors and its documented line or bar profile.",
  profile,
)
const semanticChart = partial(
  "Scatter, line and bar share keyboard navigation, paged data tables and a semanticScene() query. Each query identifies drawn and omitted rows and reports geometry for plotted marks. React, Vue and Angular expose it through the chart handle.",
  "The v3 chart description helpers, Chartability audit and hierarchical navigation components shown here have their own APIs. Other v4 chart families need their own semantic scene adapters.",
  semantics,
)
const server = partial(
  "The preview's bounded Node renderer accepts native line and bar sources and returns SVG, render evidence and a semantic scene. The scatter compiler can also export a static SVG or a read-only snapshot.",
  "The v3 component registry and its server-rendered chart catalog still use the v3 renderer. The native Node entry point is available from the v4 checkout.",
  nativeDelivery,
)
const activities = partial(
  "The physics owner accepts the eleven recipe profiles and returns a simulated trace with scored terminal placements.",
  "The live v3 simulation controls, application callbacks and process instrumentation in this guide need a browser integration.",
  physics,
)
const originalExample = legacy(
  "This example runs on the v3 library. Its composed chart, interactions and data bindings have yet to be ported to v4.",
)
const entries = {
  "/getting-started": generated,
  "/migration": compatible,
  "/choose": partial(
    "The v4 engine has scatter, line, bar, count and time plots, network layouts and physics recipes.",
    "This chooser includes additional v3 charts. Check the implementation note on the chart you select.",
    feeds,
  ),
  "/tasks": partial(
    "The scatter owner can correct and remove records by ID. The bar profile draws signed category totals.",
    "The task packets, agent-facing diagnostics and publication workflows on these pages use v3.",
    "scripts/check-live-native.mts",
  ),
  "/tasks/compare-category-totals": partial(
    "The bar profile draws one signed total per category with a zero baseline, row labels and a table.",
    "The v3 task’s AI-generated config, validation report and publication evidence require the released tooling.",
    "crates/static/src/scene.rs",
  ),
  "/tasks/update-live-chart": partial(
    "Scatter can update or remove one source ID and retain selection across a revision.",
    "The task’s v3 line-chart ref methods and task packet use a different interface. The v4 line owner accepts row pushes.",
    scatterApi,
  ),
  "/tasks/correct-published-chart": partial(
    "Recompiling a corrected point dataset produces a new sealed snapshot and content digest.",
    "The correction task’s editorial annotations and artifact-policy report use v3.",
    snapshot,
  ),

  "/features": streaming,
  "/features/axes": partial(
    "The measured label solver selects tick labels for the available width, formatter, landmarks, endpoint rules and permitted rotations.",
    "The broad v3 axis prop surface on this page spans more charts. The measured solver has its own authoring API.",
    "packages/axis-labels/author.mjs",
  ),
  "/features/tooltips": partial(
    "Hover or focus a mark to read its values. Scatter, line, bar, compiled scatter snapshots and the retained rectangle chart hosts place the tooltip beside the mark, taking available space into account after resize. Escape dismisses it.",
    "The v3 tooltip callback, custom content and tooltip configuration examples require the v3 components.",
    "contracts/tooltip.md",
  ),
  "/features/interaction": partial(
    "Scatter supports painted-mark hit testing. snapBins() maps brush endpoints to bin boundaries. createLinkedSelection() shares a selected source ID across charts that subscribe to the same scope.",
    "The brush gestures, configurable callbacks and named selection clauses on this page use the v3 components. In v4 the author wires the brush gesture and subscribers.",
    interaction,
  ),
  "/features/controls": legacy(
    "The v3 control components for brushing, filtering and dragging markers still need a v4 component API.",
  ),
  "/features/responsive": partial(
    "Scatter can observe its container width and resize the plot. The sealed point player can select a precompiled viewport variant.",
    "Responsive options on v3 frame and chart components require their own migration.",
    "scripts/check-browser-host.mjs",
  ),
  "/features/composition": legacy(
    "ChartGrid, ContextLayout and the other v3 composition components still need v4 equivalents.",
  ),
  "/features/linked-charts": partial(
    "createLinkedSelection() shares one selected source ID across subscribed charts. Give the group a dataset scope and match incoming IDs to each chart's own rows.",
    "LinkedCharts, named selection clauses, shared legends and multi-user selection policies use v3.",
    interaction,
  ),
  "/features/legends": partial(
    "Scatter scenes carry a single series label, fill and point radius for the legend.",
    "The configurable groups, layout, placement and interactive legend controls on this page belong to v3.",
    scatterApi,
  ),
  "/features/style-rules": legacy(
    "The v3 rule language for conditional mark styles, labels and annotations still needs a v4 interpreter.",
  ),
  "/features/fill-patterns": motionSupport(
    "V4 can texture rectangular marks and restrict the texture to pending observations. The pattern remains visible under reduced motion.",
    "The v3 pattern descriptors, theme-level fills and splitting a line or area at a projection boundary still use the original renderer.",
  ),
  "/features/data-states": motionSupport(
    "The v4 dataState channel labels stable mark IDs as pending, projected or settled. Pending and projected records have distinct stationary outlines.",
    "The theme-level overrides and automatic line or area splitting in this v3 example require adaptation.",
  ),
  "/features/perspective": legacy(
    "The v3 perspective presets, extrusion and depth rendering still need v4 equivalents.",
  ),
  "/features/realtime-encoding": motionSupport(
    "V4 encodes age by time or rank, highlights arrivals, and reports source freshness on both initial and pushed data.",
    "The v3 pulse and decay props and the StalenessBadge component shown on this page belong to v3. In v4, configure the highlight, age and stale channels.",
  ),
  "/features/motion-encodings": motionSupport(
    "The v4 animation API uses stable mark IDs for transitions, position trails, route flow and stationary change cues.",
    "Event-time replay, process history and simulation clocks depend on the source or physics model. The field-level v3 motion accessors on this page need adaptation.",
  ),
  "/features/physics-encoding": activities,
  "/features/streaming-aggregation": partial(
    "Line charts support event-time ordering and tumbling or hopping windows with count, sum, mean, min or max. Histograms and heatmaps can update counts, sums or means as records arrive or leave.",
    "The custom aggregation callbacks and React hooks on the archived page use v3.",
    "contracts/line-ingestion.md",
  ),
  "/features/chart-container": legacy(
    "ChartContainer, its action bar, notifications and loading treatment still need v4 components.",
  ),
  "/features/chart-states": partial(
    "The scatter engine reports retained, drawn and omitted rows; the line and bar frames preserve missing rows in their data tables.",
    "The v3 loading, empty and error placeholders and their customization props have yet to be ported.",
    scatterApi,
  ),
  "/features/chart-modes": legacy(
    "The v3 chart mode presets for display contexts and their automatic presentation defaults still need v4 components.",
  ),
  "/features/streaming-system-model": partial(
    "The preview's stream-primitives package exposes bounded ID retention, worker admission, frame recovery and attachment lifecycle decisions. Network and physics feeds keep their last accepted layout after a rejected push.",
    "The archived Stream Frame components and their callbacks still use v3. The v4 primitives can be adopted independently by an existing chart host.",
    "contracts/stream-primitives.md",
  ),
  "/features/performance": partial(
    "The v4 benchmark exercises retained Rust owners, WASM updates, browser frame timing and fixed-bin count changes.",
    "Renderer-specific advice for v3 hooks, reusable accessors and MCP rasterization applies to v3.",
    "contracts/chart-updates.md",
  ),
  "/features/push-api": streaming,
  "/features/when-physics": activities,
  "/features/physics-process-guide": activities,
  "/features/mobile-visualization": partial(
    "Scatter supports container-width resizing; the point snapshot player can select a variant for a small viewport.",
    "The v3 phone mode, touch policy and standard mobile control panel still need v4 equivalents.",
    "packages/snapshot/src/surface.ts",
  ),
  "/features/mobile/controls": legacy(
    "The touch controls for zoom, selection, focus navigation and resetting a chart on this page use the v3 mobile component API.",
  ),
  "/features/mobile/recipes": legacy(
    "Viewport-specific recipe transforms and the mobile policy shown here still need a v4 implementation.",
  ),
  "/using-ssr": server,
  "/ssr-gallery": server,
  "/server/studio": legacy(
    "The interactive server-rendering studio uses the v3 component registry, server API and export controls.",
  ),
  "/server/chart-clinic": legacy(
    "The chart diagnosis, repair suggestions and MCP workflow in Chart Clinic run on the v3 tooling.",
  ),
  "/server/themes": legacy("The themed server-rendered showcase relies on the v3 theme registry."),
  "/server/dashboards": legacy(
    "Server dashboard layouts and composed v3 chart panels still need v4 equivalents.",
  ),
  "/server/email": partial(
    "The source emitter produces static HTML with a data table and SVG image for the three mounted chart profiles.",
    "The v3 email templates and client-specific output in this preview still require the v3 server renderer.",
    "packages/source-emitter/delivery.mjs",
  ),
  "/server/export": partial(
    "Native scatter, line and bar export SVG. A compiled scatter snapshot can be opened offline as one HTML file. The preview MCP container can return native line and bar renders as SVG or PNG.",
    "The v3 export dashboard and full set of embed presets remain specific to v3.",
    nativeDelivery,
  ),
  "/api": compatible,
  "/api/charts": compatible,
  "/api/typedoc": compatible,
  "/dev/physics-frame": activities,
  "/custom-charts": legacy(
    "The custom chart wrappers, glyph authoring tools and decoration kit work with v3 frames.",
  ),
  "/custom-charts/overview": legacy(
    "The custom chart wrappers, glyph authoring tools and decoration kit work with v3 frames.",
  ),
  "/custom-charts/intelligence": legacy(
    "Registering custom chart capabilities with the observation and suggestion engines is a v3 workflow.",
  ),
  "/custom-charts/custom-layouts": partial(
    "The network engine can compare supplied candidate layouts with declared quality measures.",
    "The v3 custom layout callbacks, composite glyphs and scene decoration API on this page still require v3.",
    network,
  ),
  "/custom-charts/glyph-marks": legacy(
    "The v3 glyph-mark authoring and composition API still needs v4 support.",
  ),
  "/custom-charts/recipe-kit": legacy(
    "The shared primitives from the v3 recipe decoration kit still need v4 equivalents.",
  ),
  "/custom-charts/examples": legacy(
    "These custom-chart examples render through v3 frame wrappers and scene callbacks.",
  ),

  "/artifacts": legacy(
    "V3 artifact contracts record purpose, obligations and publication findings. The v4 point snapshot format serves a separate playback purpose.",
  ),
  "/artifacts/overview": legacy(
    "The v3 editorial artifact contract, policy assessment and obligation tracking remain specific to v3.",
  ),
  "/artifacts/benchmark": legacy(
    "The editorial artifact assessment and its benchmark fixtures belong to v3.",
  ),
  "/artifacts/governance": legacy(
    "This policy and contribution guide governs the v3 editorial artifact contract.",
  ),
  "/accessibility": semanticChart,
  "/accessibility/overview": semanticChart,
  "/accessibility/audit": legacy(
    "The Chartability audit, checklist and programmatic audit report belong to the v3 tooling.",
  ),
  "/accessibility/descriptions": partial(
    "Mounted scatter, line and bar expose named plots, labeled values and paged tables. Each semantic scene page also reports the count, minimum and maximum of finite values in each numeric column.",
    "V3’s multilevel generated descriptions and ChartContainer description controls still need v4 equivalents.",
    semantics,
  ),
  "/accessibility/navigation": partial(
    "On a mounted scatter, line or bar, arrows follow reading order and Shift with an arrow follows the corresponding plot axis. Missing rows stay in the accessible table. A compiled scatter snapshot can include this spatial navigation.",
    "The hierarchical AccessibleNavTree for networks, maps and grouped views is a v3 component.",
    semantics,
  ),
  "/accessibility/anchoring-complex-charts": legacy(
    "The linked overview and detail examples use v3 cross-chart highlighting and accessibility components.",
  ),

  "/annotations": annotationSupport(
    "Use one annotation layer for callouts, ranges, groups and statistical subjects on mounted charts.",
    "The archived components, editorial review tools and custom React rules on this page use v3.",
  ),
  "/annotations/overview": annotationSupport(
    "Mounted v4 line and bar charts accept identified notes, thresholds, bands and plot-relative text on initial data and pushes.",
    "The archived JSX examples and full styling vocabulary use v3.",
  ),
  "/annotations/design-guidance": annotationSupport(
    "Choose anchored text, leaders, highlights, enclosures and signed comparisons with a shared placement policy.",
    "The archived examples and editorial tooling use v3.",
  ),
  "/annotations/text-layout": annotationSupport(
    "The SVG layer measures browser text, wraps lines and rechecks note positions when the plot is resized.",
    "The Pretext API and its font configuration on this page use v3.",
  ),
  "/annotations/advanced": annotationSupport(
    "The v4 solver handles overlapping marks and labels. Trends, forecasts, uncertainty envelopes and anomalies use the shared annotation layer.",
    "Custom React rules, editorial workflows and all v3 frame-specific callbacks are outside this surface.",
  ),
  "/annotations/provenance-lifecycle": annotationSupport(
    "Stable-ID, latest-reading and sticky anchors follow the current window. Retracted and superseded notes are filtered.",
    "The full editorial lifecycle, freshness clock and provenance exchange tools on this page use v3.",
  ),

  "/intelligence": partial(
    "AI consumers can read the same mark geometry, retained source IDs and omission counts as the chart. The native line and bar renderer returns this evidence with its SVG.",
    "The suggestion, analysis and conversational APIs in this edition of the intelligence guide belong to v3.",
    semantics,
  ),
  "/intelligence/observation-hooks": partial(
    "observeSemanticPages() reads the retained rows, mark geometry and render evidence of a scatter, line or bar chart a page at a time. The iterator rejects if the chart changes between pages.",
    "The React observation hooks and derived findings in this article use v3. The v4 iterator reads a single committed revision on demand.",
    semantics,
  ),
  "/intelligence/capabilities": legacy(
    "The v3 capability registry and its component coverage matrix describe the released chart APIs.",
  ),
  "/intelligence/suggestions": legacy(
    "The v3 suggestion engine selects chart types and props from data and intent.",
  ),
  "/intelligence/scale": legacy(
    "Scale-aware chart suggestions and their ranked alternatives still need a v4 suggestion interface.",
  ),
  "/intelligence/interrogation": legacy(
    "Conversational chart interrogation, question handling and answer grounding on this page use v3.",
  ),
  "/intelligence/reader-grounding": partial(
    "For scatter, line and bar, check the semantic scene to find which source rows produced marks, which coordinates were missing and where visible marks were placed.",
    "The v3 agent-reader package adds its own findings and policy. Native evidence accounts for the returned scene, including only its own annotation layers.",
    semantics,
  ),
  "/intelligence/data-pitfalls": legacy(
    "The Data Pitfalls request builder, findings bridge and chart recommendations target v3.",
  ),
  "/intelligence/conference-demo": legacy(
    "This demonstration uses the v3 analysis and chart suggestion pipeline.",
  ),
  "/intelligence/conversation-arc": legacy(
    "Conversation telemetry, annotation provenance and variant discovery in this workflow use v3.",
  ),
  "/intelligence/temporal-lifecycle": legacy(
    "The observation lifecycle API, freshness rules and finding history on this page use v3.",
  ),
  "/intelligence/serialization": legacy(
    "The chart-intelligence serializer and round-trip contract on this page belong to v3.",
  ),
  "/intelligence/variant-discovery": legacy(
    "The variant discovery engine and recommendation workflow still need a v4 equivalent.",
  ),
  "/intelligence/capability-authoring": legacy(
    "Custom capability descriptors and the shared intent taxonomy target the v3 registry.",
  ),
  "/intelligence/audience-profiles": legacy(
    "Audience-aware chart suggestions and stored reader profiles belong to the v3 intelligence package.",
  ),
  "/intelligence/cli-mcp": partial(
    "The native CLIs read JSON and emit chart geometry, SVG and render evidence. In the preview MCP container, renderChart accepts a nativeSource for LineChart or BarChart. The scatter CLI also compiles read-only snapshots.",
    "The wider semiotic-ai command and component registry on this page belongs to v3. Native MCP requests use the explicit line or bar source contract.",
    nativeDelivery,
  ),

  "/interoperability": legacy(
    "The adapters indexed here translate external specifications to the v3 chart and scene APIs.",
  ),
  "/interoperability/overview": legacy(
    "The adapters indexed here translate external specifications to the v3 chart and scene APIs.",
  ),
  "/interoperability/portability-spec": legacy(
    "The portable intermediate representation, metadata and Vega-Lite round trip on this page use the v3 interoperability tools.",
  ),
  "/interoperability/vacp": legacy(
    "The VACP import, validation and adaptation path on this page uses v3.",
  ),
  "/interoperability/hra-wpp": legacy(
    "The HRA/WPP typology pilot, bridge and workshop kit target the v3 interoperability contract.",
  ),
  "/interoperability/vega-lite": legacy(
    "Importing and exporting Vega-Lite specifications with the documented translator requires v3.",
  ),
  "/interoperability/observable-plot": legacy(
    "Translating Observable Plot specifications with this adapter requires v3.",
  ),
  "/interoperability/flint-chart": legacy(
    "The Flint Chart adapter generates v3 component configurations.",
  ),
  "/interoperability/mermaid": legacy(
    "The Mermaid parser and configuration adapter on this page produce v3 network charts.",
  ),
  "/interoperability/gofish": legacy(
    "The GoFish DisplayList conversion and supported mark targets use v3.",
  ),
  "/interoperability/arrow": legacy(
    "The Apache Arrow table adapter and field mapping on this page use the v3 data API.",
  ),
  "/interoperability/data-quality-bridge": legacy(
    "Connecting data-quality reports to chart alerts and provenance still requires the v3 bridge.",
  ),
  "/interoperability/generative-ui": legacy(
    "The generative UI validation and trust workflow on this page target v3 chart schemas.",
  ),

  "/theming": legacy("ThemeProvider, theme presets and semantic design tokens remain v3 APIs."),
  "/theming/styling": partial(
    "Scatterplots can color observations by category, and waterfalls can distinguish positive and negative changes by color.",
    "The cross-chart style callbacks and v3 theme cascading rules remain specific to v3.",
    timed,
  ),
  "/theming/theme-provider": legacy(
    "The shared React ThemeProvider and chart theme inheritance on this page require v3.",
  ),
  "/theming/semantic-colors": legacy(
    "Semantic color roles, theme dimensions and their automatic mapping to marks remain v3 APIs.",
  ),
  "/theming/theme-explorer": legacy(
    "The theme preset editor and live theme previews use the v3 theme registry.",
  ),

  "/cookbook": legacy(
    "These recipes use the v3 chart components. Individual recipes identify any corresponding v4 chart profile.",
  ),
  "/cookbook/homerun-map": legacy(
    "The custom field geometry and baseball event replay use v3 StreamXYFrame.",
  ),
  "/cookbook/canvas-interaction": partial(
    "The v4 scatter Canvas host supports hit-testing, keyboard selection, tooltips and an accessible table.",
    "The cookbook’s v3 component callbacks and Canvas mark customization require adapting to the v4 host.",
    "scripts/check-canvas-host.mjs",
  ),
  "/cookbook/uncertainty-visualization": legacy(
    "The uncertainty bands, intervals and custom visual encodings in this recipe use v3.",
  ),
  "/cookbook/marginal-graphics": legacy(
    "Marginal distributions and the v3 frame-level marginal graphics options still need a v4 equivalent.",
  ),
  "/cookbook/slope-chart": legacy(
    "The slope chart wrapper and endpoint labels in this recipe require v3.",
  ),
  "/cookbook/marimekko-chart": legacy(
    "The variable-width ordinal bars and custom Marimekko layout belong to the v3 recipe.",
  ),
  "/cookbook/swarm-plot": legacy(
    "The category swarm with custom marks in this recipe uses v3 StreamOrdinalFrame. A v4 Scatterplot can use timestamps for x.",
  ),
  "/cookbook/ridgeline-plot": legacy(
    "The ridgeline density layout and grouped ordinal rendering in this recipe require v3.",
  ),
  "/cookbook/dot-plot": legacy(
    "The ordinal dot layout and custom mark styling in this recipe require v3.",
  ),
  "/cookbook/timeline": legacy(
    "The timeline layout and interval marks shown in this recipe use v3.",
  ),
  "/cookbook/radar-plot": legacy(
    "The radial axes and radar polygons shown in this recipe require v3.",
  ),
  "/cookbook/isotype-chart": legacy(
    "The repeated pictogram marks and isotype chart wrapper shown in this recipe use v3.",
  ),

  "/recipes": legacy(
    "These complete recipes run on the v3 chart and layout components. Recipe pages identify any matching v4 building blocks.",
  ),
  "/recipes/kpi-card-sparkline": legacy(
    "The KPI card, sparkline component and composition shell in this recipe are v3 APIs.",
  ),
  "/recipes/time-series-brush": legacy(
    "The linked overview/detail brush and MinimapChart component in this recipe require v3.",
  ),
  "/recipes/network-explorer": partial(
    "The v4 network owner lays out a graph and accepts additional nodes and links.",
    "The v3 network explorer’s controls, selection and coordinated details are part of the application recipe.",
    "packages/layout-feed/index.mjs",
  ),
  "/recipes/kstreams": legacy(
    "The Kafka topology adapter, bridge nodes and custom rendering in this recipe use v3.",
  ),
  "/recipes/benchmark-dashboard": legacy(
    "The grouped bar chart, multi-chart layout and dashboard controls in this recipe require v3.",
  ),
  "/recipes/streaming-migration-map": legacy(
    "The streaming geographic flow projection and migration paths in this recipe require v3.",
  ),
  "/recipes/geographic-grid-maps": legacy(
    "The geographic grid transforms and custom map renderer in this recipe use v3.",
  ),
  "/recipes/rosling-bubble-chart": legacy(
    "The bubble size channel, time controls and Rosling-style playback in this recipe use v3.",
  ),
  "/recipes/satellites-in-space": legacy(
    "The custom satellite layout, marks and controls in this recipe use v3.",
  ),
  "/recipes/word-trails": legacy(
    "The word-trail recipe uses a custom v3 ordinal layout and glyphs.",
  ),
  "/recipes/net-ensemble": legacy(
    "The ensemble graph transformation and custom network rendering in this recipe use v3.",
  ),
  "/recipes/adjacency-flow": legacy(
    "The adjacency-flow transformation and custom network marks in this recipe use v3.",
  ),
  "/recipes/transit-diagram": legacy(
    "The transit line routing, station decoration and source selection in this recipe use v3.",
  ),
  "/playground": legacy(
    "These playground controls run against the v3 chart components. Each playground identifies any corresponding v4 engine.",
  ),
  "/playground/line-chart": partial(
    "mountLine draws a single series from initial rows and pushed observations. The v4 playground compares fresh and updated charts.",
    "The additional series, curve options and style controls in this v3 playground exceed that profile.",
    "packages/static-host/src/types.ts",
  ),
  "/playground/bar-chart": partial(
    "The v4 bar profile draws one signed value per category and accepts row pushes.",
    "The full v3 playground UI, grouping, stacking and style options still require the v3 component.",
    "packages/static-host/src/types.ts",
  ),
  "/playground/scatterplot": partial(
    "V4 draws keyed points in SVG or Canvas and supports hover, keyboard selection and bounded pushes.",
    "The v3 playground generates v3 props. Custom visual encodings and callbacks need a v4 integration.",
    scatter,
  ),
  "/playground/connected-scatterplot": partial(
    "mountConnectedScatterplot draws one path through a series of x/y points in arrival order. It accepts initial data and later pushes.",
    "This playground generates v3 code with an order accessor and controls for point radius, grid and hover.",
    "scripts/check-connected-scatterplot.mjs",
  ),
  "/playground/force-directed-graph": partial(
    "The network engine returns force layouts and can assess clearance and movement against authored goals.",
    "The force simulation UI and v3 component configuration in this playground still use v3.",
    "crates/network/src/families/geometry.rs",
  ),
  "/playground/sankey-diagram": partial(
    "A v4 Sankey accepts initial nodes and edges and can recompute its layout when a batch of nodes and edges is pushed.",
    "The layout and update contract run in v4. The mounted controls and animated playback in the archived playground use v3.",
    "contracts/chart-updates.md",
  ),
  "/playground/bubble-chart": legacy(
    "The bubble-size channel, component and interactive controls in this playground require v3.",
  ),
  "/playground/stacked-area-chart": legacy(
    "The stacking, area marks and v3 chart options in this playground still need a v4 equivalent.",
  ),
  "/playground/donut-chart": legacy(
    "The donut layout, arc marks and slice controls in this playground require v3.",
  ),
  "/playground/treemap": partial(
    "The network engine computes treemap rectangles and can compare shape balance and ordering goals.",
    "This playground configures the v3 component. Its UI and mark decoration options require a v4 port.",
    "crates/network/src/families/treemap_optimal.rs",
  ),
  "/playground/circle-pack": partial(
    "The network engine computes circle-pack geometry and can evaluate a bounded layout profile.",
    "This playground’s interactive options and v3 component props require a v4 port.",
    "crates/network/src/circlepack_optimal.rs",
  ),
  "/playground/orbit-diagram": partial(
    "The network engine computes orbit positions and measures clearance in its disk-layout profile.",
    "The rotating orbit presentation and this playground's v3 controls require a v4 browser implementation.",
    "crates/network/src/families/disk_clearance.rs",
  ),
  "/playground/statistical-annotations": annotationSupport(
    "Line annotations support fitted trends, prediction intervals, uncertainty envelopes and anomaly bands.",
    "The archived playground UI and v3 high-level chart props use v3.",
  ),
  "/playground/forecast": legacy(
    "Forecast generation and anomaly overlays in this playground use v3.",
  ),
  "/playground/choropleth-map": legacy(
    "Geographic projection, region geometry and choropleth interaction in this playground still require v3.",
  ),
  "/playground/distance-cartogram": legacy(
    "The distance cartogram transformation and map interactions in this playground still require v3.",
  ),
  "/playground/animation": motionSupport(
    "V4 animates mounted scatter, line, bar, histogram, heatmap and waterfall charts. Network and physics owners can supply motion frames for their renderers.",
    "This playground still runs v3. Its pie and stacked-area demonstrations and interpolation of a changing Sankey ribbon are outside the v4 motion profiles.",
  ),
  "/examples": originalExample,
  ...Object.fromEntries(EXAMPLE_ROUTE_DEFINITIONS.map(({ path }) => [path, originalExample])),
}

const aliases = {
  "/features/small-multiples": "/features/linked-charts",
  "/features/custom-charts": "/custom-charts/overview",
  "/features/gofish-layouts": "/interoperability/gofish",
  "/features/accessibility": "/accessibility/overview",
  "/features/styling": "/theming/styling",
  "/features/theming": "/theming/theme-provider",
  "/features/observation-hooks": "/intelligence/observation-hooks",
  "/features/capabilities": "/intelligence/capabilities",
  "/features/suggestions": "/intelligence/suggestions",
  "/features/interrogation": "/intelligence/interrogation",
  "/features/serialization": "/intelligence/serialization",
  "/features/vega-lite": "/interoperability/vega-lite",
  "/features/mobile": "/features/mobile-visualization",
  "/intelligence/vega-lite": "/interoperability/vega-lite",
  "/intelligence/portability-spec": "/interoperability/portability-spec",
  "/intelligence/observable-plot": "/interoperability/observable-plot",
  "/intelligence/data-quality-bridge": "/interoperability/data-quality-bridge",
  "/intelligence/generative-ui": "/interoperability/generative-ui",
  "/api/mark": "/api/charts",
}

export const featureSupport = Object.freeze(entries)

export function getFeatureSupport(path) {
  const canonical = path.replace(/\/+$/, "") || "/"
  return featureSupport[aliases[canonical] ?? canonical]
}
