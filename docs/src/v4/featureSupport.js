import { archiveOnly } from "./archive.js"
import { chartSupport } from "./chartSupport.js"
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

// An archived recipe or playground can use a chart that now has a v4 mount.
function mountedChart(path, remaining) {
  return { ...chartSupport[path], remaining, related: { href: path, label: "V4 chart support" } }
}

const scatter = "packages/browser/src/view.ts"
const scatterApi = "packages/browser/src/types.ts"
const semantics = "contracts/semantic-scene.md"
const communication = "contracts/chart-communication.md"
const communicationGuide = { href: "/v4/reference/chart-communication", label: "V4 chart communication guide" }
const archivedBridge = remaining => ({ ...legacy(remaining), related: communicationGuide })
const interaction = "contracts/interaction.md"
const nativeDelivery = "contracts/native-delivery.md"
const feeds = "scripts/check-stream-families.mjs"
const custom = {
  ...partial(
    "Use mountPlot with numeric or categorical axes, or mountNetwork with built-in or custom positions. Compose paths, shapes and text while the chart keeps the table, tooltips, selection and linked legend.",
    "Arbitrary JSX and HTML controls remain in v3.",
    "contracts/custom-charts.md",
  ),
  related: { href: "/v4/reference/custom-charts", label: "Try custom charts and network layouts" },
}
const physics = "crates/physics/src/charts.rs"
const snapshot = "crates/cli/src/compiler.rs"
const delivery = "packages/source-emitter/cli.mjs"
const profile = "packages/dashboard/migrate/v3-profile.ts"

function annotationSupport(available, remaining) {
  return {
    ...partial(available, remaining, "contracts/annotations.md"),
    related: { href: "/v4/reference/annotations", label: "V4 annotation API and example" },
  }
}

function intentSupport(available, remaining) {
  return {
    ...partial(available, remaining, "contracts/intent.md"),
    related: { href: "/v4/reference/intent", label: "V4 reader intent and recommendation" },
  }
}

function themeSupport(available, remaining) {
  return {
    ...partial(available, remaining, "contracts/theming.md"),
    related: { href: "/v4/reference/theming", label: "V4 themes and style rules" },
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
  "The v3 adapter orders LineChart segments within each series and ranks horizontal or vertical bars by magnitude. The converter also handles Scatterplot sizeBy and sizeRange, grouped and stacked bars, connected paths, box and violin samples, ungrouped histogram bins and regular heatmap cells. prepareV3Bars can trace contributors, filters and missing amounts for each revision.",
  "The rest of the v3 component and prop reference describes the released library. The adapter accepts flat rows, field-name accessors and the documented subset of each chart’s props.",
  profile,
)
const furniture = "contracts/chart-furniture.md"
const furnitureGuide = { href: "/v4/reference/chart-furniture", label: "Axes, legends, themes and chart state" }
const semanticChart = partial(
  "Mounted charts share keyboard navigation, a paged data table and a semanticScene() query. In a live table, Up and Down move between readings. Enter or Space selects the corresponding mark. The table reflects selection from the plot and keeps missing readings available. Each query identifies drawn and omitted rows and reports geometry for plotted marks. One polite status line speaks the reading under the keyboard cursor and each change of selection, and a Canvas chart draws its cursor and text in system colors while colors are forced. React, Vue and Angular expose the handle.",
  "The v3 chart description helpers, Chartability audit and hierarchical navigation components shown here have their own APIs. The v4 communication package also reads retained waterfall observations, occupied bins, network node anchors and physics body positions. Their keyboard and table presentation depends on the host.",
  semantics,
)
const server = partial(
  "The native renderer covers 52 mounted chart types and two headless layouts from explicit sources. Custom plot and network callbacks run in JavaScript. The report card offers a default and a styled request for each. The bounded Node renderer returns SVG, evidence and a semantic scene. Developer MCP also returns PNG and can select a chart or table from field bindings.",
  "The v3 component registry and its server-rendered chart catalog still use the v3 renderer. The native Node entry point is available from the v4 checkout.",
  nativeDelivery,
)
const activities = partial(
  "The physics owner accepts the five measured recipes and a custom chart and returns a simulated trace with scored terminal placements.",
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
  "/features/axes": {
    ...partial(
      "On chart-feeds mounts such as bubble and grouped bar, axes.y.ticks accepts an explicit list or a count of round numeric ticks. Rust fits the formatted labels to the plot. An explicit list keeps as many labels as fit, with endpoints breaking ties. A count selects a whole grid. Band axes keep their category labels.",
      "Histogram, heatmap and waterfall use built-in tick positions and accept units for dates and currency. The line, bar, connected scatterplot and scatterplot mounts accept axis visibility settings only. For rotations, landmarks or contextual formats in v4, use the measured axis adapter on a host-drawn axis.",
      furniture,
    ),
    related: furnitureGuide,
  },
  "/features/tooltips": partial(
    "Hover or focus a mark to read its values. Every mounted chart and the compiled scatter snapshot place the tooltip beside the mark, taking available space into account after resize. Escape dismisses it. A mount's tooltip option is false for no tooltip, or a function that receives the reading and returns the text to show. The tooltip's data-semiotic-hover-run attribute is first on the reading that starts a run of hovers and continuing after, so a stylesheet can animate it in once.",
    "Tooltips with markup or components, multi-point tooltips and the other tooltip configuration examples require the v3 components. A v4 tooltip function returns text.",
    "contracts/tooltip.md",
  ),
  "/features/interaction": partial(
    "Every mounted chart reports the mark its reader hovers, focuses and selects through onChange and subscribe, and select(id) sets the selection from code. Its state says whether a hover began a run of hovers or continues one. A click, Enter or Space selects a mark. Scatter supports painted-mark hit testing. Set brush: true on a numeric axis to let a reader draw, move and resize a range with a pointer or move its ends as sliders. The application reads state().brushed in the units of the axes, and brush() sets it. On parallel coordinates, axes.y.brush gives each measure its own brush. A scatterplot matrix takes brush as a member of its own and links its panels. snapBins() maps brush endpoints to bin boundaries. createLinkedSelection() shares a selected source ID across charts that subscribe to the same scope and takes a brush's extent as an interval.",
    "The per-event callbacks on this page use the v3 components. A v4 brush on one chart does not dim the marks outside it. linkCharts() with a brush option veils them in the linked charts. A radar chart and a gauge take no brush. A circular brush and a lasso stay in v3.",
    interaction,
  ),
  "/features/controls": legacy(
    "The v3 control components for filtering and dragging markers still need a v4 component API. For a brush, v4 takes brush: true on an axis of the chart request.",
  ),
  "/features/responsive": partial(
    "Scatter can observe its container width and resize the plot. The sealed point player can select a precompiled viewport variant.",
    "Responsive options on v3 frame and chart components require their own migration.",
    "scripts/check-browser-host.mjs",
  ),
  "/features/small-multiples": {
    status: "available",
    available: "Give each chart the same axis range, then arrange them with createLinkedDashboard().replaceGrid(). When you reorder the panels, keyboard focus follows the same day at the same depot.",
    evidence: source(interaction),
    related: { href: "/v4/reference/interaction", label: "Read the v4 guide" },
  },
  "/features/composition": {
    status: "available",
    available: "Use replaceGrid() to give an overview a full row or a fixed-width context panel. Try Overview beside grid, then narrow the window. Choose above or below for phones independently of the desktop side.",
    evidence: source(interaction),
    related: { href: "/v4/reference/interaction", label: "Read the v4 guide" },
  },
  "/features/linked-charts": partial(
    "linkCharts() traces marks and legend entries across mounted charts. Hover or focus to preview and click to lock several entries. Shared records, containment and partial overlap have customizable outlines. Regional bars retain their contributing orders. Use observeLinkedAnswers() to read several displayed charts together. Check the totals shows the signed orders behind each day and region. You can include IDs and amounts when saving the filtered SVG. When a chart’s rows are totals, traceRecords() and joinTraces() lead each mark to the records behind it, including the ones that decide a median. A live line can keep the IDs behind each window, traceWindows() explains the late, held and missing ones, and rankTrace() ranks rows and keeps the rest together. createLinkedSelection() links a pin, hover and filters. Give each control a clause. Choose intersect, union or crossfilter and use predicateFor() to keep each control’s alternatives available. Give linkCharts() a brush option of intersect, union or crossfilter and every linked chart whose axes carry a brush joins. The rows inside the brushes are marked in the other charts, the rest are veiled, links.state() lists the rows that pass and checkpoint() saves the brushes. linkCharts() also comes from @semiotic-experiment/chart-feeds/linked, and the scatterplot matrix is built with it.",
    "The LinkedCharts component and multi-user selection policies use v3. Parallel coordinates do not join a linked brush.",
    interaction,
  ),
  "/features/legends": {
    ...partial(
      "On 16 charts, legend: { interaction: \"highlight\" } lets readers preview or lock multiple entries while preserving the scale and totals. linkCharts() connects these legends automatically and can mount a shared key for other charts. Surviving names keep their palette slots. The default legend is static. On 14 of them, legend: { interaction: \"filter\" } lets readers take a series out of the drawing, which is solved again from the rest, and the handle's hide() does the same from code.",
      "Configurable groups and placement still use v3, as does a filter on radar, Plot, Network and process charts or one shared between linked charts. A v4 heatmap lists five stops of its color scale with legend: true, and has no continuous ramp.",
      furniture,
    ),
    related: furnitureGuide,
  },
  "/features/style-rules": themeSupport(
    "Use styleRules to test a source field or axis. Later matches win for each property. Fills, outlines, opacity, patterns and data states share one rule list. The warehouse shows the exact settings for a moving boundary.",
    "Use annotations for boxed labels and chart interaction for cursors. Available fields depend on the reading. Standalone scatter and physics particles have their own styling APIs.",
  ),
  "/features/fill-patterns": themeSupport(
    "The warehouse opens with the shaded square grids from v3. Edit a theme with custom polygon cells, triangles, dots, diamonds, crosses, density and hatch angles. Filled paths include areas, stacks, sectors, regions, rectangles and network nodes. The same descriptor works in a rule and a theme.",
    "A bar snapshot fits whole cells. The other shapes clip a repeating tile to their edges. Custom callbacks and pictograms in the archived examples stay in v3.",
  ),
  "/features/data-states": themeSupport(
    "Use a placeholder while waiting for the first answer. Mark a provisional reading pending and a forecast projected. The warehouse shows a state key, tooltips, a table and the change when a month closes.",
    "Supply estimates as real observations and set the boundary in source units. A state does not create extra observations or extend an axis into the future.",
  ),
  "/features/perspective": {
    ...partial(
      "Try the warehouse route and Sankey in flat, isometric, pixel, dimetric, military and cabinet views. Tree, orbit, chord and circle pack also support setPerspective. Authored networks can vary node height, elevation and upright orientation.",
      "A solved connected layout tilts as one piece in the browser. Native layouts and the rectangular treemap remain flat.",
      "contracts/custom-charts.md",
    ),
    related: { href: "/v4/reference/theming", label: "Turn the warehouse route" },
  },
  "/features/realtime-encoding": motionSupport(
    "Stock in the warehouse example combines arrivals, rank decay, transitions and a freshness indicator. The shared clock can pulse only pending interiors and keep them readable under reduced motion.",
    "Age and highlight need independently timed marks. Connected layouts share a transition clock and support texture and stale. Native snapshots show a single instant.",
  ),
  "/features/motion-timing": motionSupport(
    "Set transition.easing to four Bézier control points, travel to choose duration by distance, or front to sweep across arriving marks. Use marks for timing by ID and exitFirst to let exits finish before survivors move and new marks appear. Await chart.animation.finished() for the active run or subscribe with chart.animation.onTransitionEnd(listener).",
    "Function-valued easing, mixOklab and ChartContainer swaps use the v3 API. In v4 the application can draw a custom cursor from chart state and style a tooltip entrance with its data-semiotic-hover-run attribute.",
  ),
  "/features/motion-encodings": motionSupport(
    "The v4 animation API uses stable mark IDs for transitions, position trails, route flow and stationary change cues. The motion annotation reader can also limit overlapping arrows, mark rotation and replay measured paths.",
    "Event-time replay, process history and simulation clocks depend on the source or physics model. The field-level v3 motion accessors on this page need adaptation. The Canvas scatterplot paints transitions, age, staleness, highlights, trails, change markers and data-state outlines. The shared painter also supports flow on directed paths and texture on rectangles.",
  ),
  "/features/physics-encoding": activities,
  "/features/streaming-aggregation": partial(
    "Line charts support event-time ordering and tumbling or hopping windows with count, sum, mean, min or max. Histograms and heatmaps can update counts, sums or means as records arrive or leave.",
    "The custom aggregation callbacks and React hooks on the archived page use v3.",
    "contracts/line-ingestion.md",
  ),
  "/features/chart-container": legacy(
    "ChartContainer, its action bar, notifications and content swap still need v4 components. A chart's loading, empty and failed statements come from chartPlaceholder. Within one chart, a transition's sequence: \"exitFirst\" lets the marks that leave go before the ones that arrive.",
  ),
  "/features/chart-states": partial(
    "chartPlaceholder holds a chart's room and says whether it is loading, has nothing to show or could not be shown, in the page's own colors and to assistive technology. The scatter engine reports retained, drawn and omitted rows; the line and bar frames preserve missing rows in their data tables.",
    "The placeholder is called from code, not set by loading and emptyContent props, and custom loading or empty elements are the application's own.",
    furniture,
  ),
  "/features/chart-modes": {
    ...partial(
      "Every mounted chart takes mode: \"sparkline\": a 120 by 24 plot with no axes or legend, set inside a line of text as one image named by its title and summary. Each member it sets gives way to one the request states, and a tooltip function makes the chart readable again. At every size, radii and strokes follow the plot from one table in Rust, and the handle's sizes reports what was fitted and what had no room.",
      "The v3 primary and context modes, and the sparkline's strip layout for a distance cartogram, still use v3.",
      "contracts/chart-sizes.md",
    ),
    related: { href: "/v4/reference/chart-sizes", label: "Sizes and the sparkline mode" },
  },
  "/features/streaming-system-model": partial(
    "The preview's stream-primitives package exposes bounded ID retention, worker admission, frame recovery and attachment lifecycle decisions. Network and physics feeds keep their last accepted layout after a rejected push.",
    "The archived Stream Frame components and their callbacks still use v3. The v4 primitives can be adopted independently by an existing chart host.",
    "contracts/stream-primitives.md",
  ),
  "/features/performance": partial(
    "The v4 benchmark exercises retained Rust owners, WASM updates, browser frame timing and fixed-bin count changes.",
    "Renderer-specific advice for v3 hooks, reusable accessors and MCP rasterization applies to v3. V4 browser charts default to Canvas. The rendering contract lists the mounts that also accept SVG.",
    "contracts/chart-updates.md",
  ),
  "/features/push-api": streaming,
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
  "/server/themes": themeSupport(
    "The native renderer draws themed line and bar SVG from six built-in presets or an authored theme, with the same output as the browser module.",
    "The showcase on this page renders the v3 component catalog with the v3 theme registry.",
  ),
  "/server/dashboards": legacy(
    "Server dashboard layouts and composed v3 chart panels still need v4 equivalents.",
  ),
  "/server/email": partial(
    "The source emitter produces static HTML with a data table and SVG image for the three mounted chart profiles.",
    "The v3 email templates and client-specific output in this preview still require the v3 server renderer.",
    "packages/source-emitter/delivery.mjs",
  ),
  "/server/export": partial(
    "The current v4 checkout exports 54 chart types as native SVG and offers PNG through developer MCP. Download a tested request from the chart report card. A compiled scatter snapshot can also be opened offline as one HTML file. The pinned preview MCP container supports native line and bar images.",
    "The v3 export dashboard and full set of embed presets remain specific to v3.",
    nativeDelivery,
  ),
  "/api": compatible,
  "/api/charts": compatible,
  "/api/typedoc": compatible,
  "/custom-charts": custom,
  "/custom-charts/overview": custom,
  "/custom-charts/intelligence": legacy(
    "Registering custom chart capabilities with the observation and suggestion engines is a v3 workflow.",
  ),
  "/custom-charts/custom-layouts": custom,
  "/custom-charts/glyph-marks": custom,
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
    "Every mounted chart exposes a named plot, labeled values and a paged table. Each semantic scene page also reports the count, minimum and maximum of finite values in each numeric column.",
    "V3’s multilevel generated descriptions and ChartContainer description controls still need v4 equivalents.",
    semantics,
  ),
  "/accessibility/navigation": partial(
    "On a mounted scatter, line or bar, arrows follow reading order and Shift with an arrow follows the corresponding plot axis. Missing rows stay in the accessible table. A compiled scatter snapshot can include this spatial navigation. On the other mounted charts the plot is one tab stop, the arrow keys move a cursor through the readings in the table's order, and Enter or Space selects one.",
    "The hierarchical AccessibleNavTree for networks, maps and grouped views is a v3 component.",
    semantics,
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
    "Build the v4 communication package from source to ask a chart for text, a table, cited values, annotations or a quantitative answer chart. The same request can serve an agent, a screen-reader interface or a visual host.",
    "The v3 React hooks, dashboard planners and demonstrations on these pages use their own interfaces.",
    communication,
  ),
  "/intelligence/observation-hooks": partial(
    "Read semanticScene() on the current chart. Depending on its owner, rows represent retained readings, occupied bins, network node anchors or physics body positions. observeChartAnswer checks revisions while traversing pages. A mounted chart's onChange and subscribe report the hovered, focused and selected marks, and the framework components pass them on as onChartState in React, the chart-state event in Vue and the chartState output in Angular.",
    "The typed onObservation event stream and the React hooks shown here use v3.",
    communication,
  ),
  "/intelligence/capabilities": intentSupport(
    "chartCapabilities() describes each registered chart's observation unit, question support, relations and source-transfer capability. frameCapabilities() lists the supported readings and their required facts. The chart registry gives each of 48 v4 charts a familiarity, accuracy and precision rubric, the readings it carries, what it requires of data and a score for each analytical task. For 40 of them the scores match the v3 descriptors of the same charts. The table and seven chart solvers have no v3 descriptor, and their scores are v4's own.",
    "The registry covers the charts v4 draws. The v3 matrix covers the wider v3 component catalog, its chart variants and its adjustments for scale and data quality.",
  ),
  "/intelligence/suggestions": intentSupport(
    "The recommend command ranks 48 v4 charts for a declared data shape and a stated intent. Each recommendation shows its score in three parts (tasks, reader priorities and audience) with the reasons in words. Charts that cannot draw the data are listed with why, and stretch charts are a separate list. With no stated task it ranks by data shape and says the purpose is unknown. suggestChartViews() still returns an executable line or bar request beside the exact table for a trend or a category comparison.",
    "The recommender is a native binary reached through the semiotic4-communicate CLI, with no browser build. It returns chart IDs and reasons; only suggestChartViews() returns a ready request. The v3 dashboard planner and wider component-ranking catalog retain their v3 APIs.",
  ),
  "/intelligence/scale": partial(
    "The v4 suggestion checks the supplied plot width, occupied CSS pixels and row count. When bars would be narrower than a pixel, or plotted line samples outnumber horizontal pixels, it offers the table first.",
    "The broader v3 ranking and per-component switches shown in the examples use the v3 engine.",
    communication,
  ),
  "/intelligence/interrogation": partial(
    "Ask a structured overview, table, lookup, comparison or extreme question. On a windowed line, ask whether any or all contributing samples exceeded a threshold. Answers carry source identity, revision, citations and coverage. A network owner exposes incident links and can expose containment. Network and physics owners list supported measures through readingCapabilities().",
    "Natural-language interpretation and the original v3 imperative interrogation surface need their own host integration.",
    communication,
  ),
  "/intelligence/reader-grounding": partial(
    "answerChart() can ground a supplied page. observeChartAnswer() reads more pages from an owner. A consumer can inspect the cited row, coverage and basis to distinguish a plotted measurement, an occupied bin and a layout position.",
    "The original v3 agent-reader evaluation, task policies and v3-specific response shape are separate.",
    communication,
  ),
  "/intelligence/data-pitfalls": partial(
    "bindExternalFinding() takes a provider's message and a cited row with its expected values. The result identifies whether the witness matches the current source and revision.",
    "The Data Pitfalls service request builder, provider-specific interpretation and recommendation chain shown here remain v3 experiments. A matching witness establishes the row that the provider discussed.",
    communication,
  ),
  "/intelligence/conference-demo": archivedBridge(
    "The staged conference story runs v3. The v4 guide includes executable examples of chart questions, citations and answer views.",
  ),
  "/intelligence/conversation-arc": partial(
    "createChartConversation() retains a bounded turn history. Ask a question, then refresh that turn against the current chart to see its answer and revision change.",
    "The v3 conference dialogue, editorial sequencing and narratives are separate experiences.",
    communication,
  ),
  "/intelligence/temporal-lifecycle": partial(
    "Refreshing a turn distinguishes an unchanged, revised, retracted or unavailable answer. Answer annotations can be resolved against the current observation before the host draws them.",
    "The full v3 editorial freshness, scheduling and notification policies shown here remain v3-specific.",
    communication,
  ),
  "/intelligence/serialization": partial(
    "translateChart() serializes and reconstructs the bounded v4 static line/bar profile, retaining source order, IDs, selected values and labels. Unsupported fields and invalid input return explicit diagnostics.",
    "The v3 general component-config serializer uses the released component registry and v3 schemas.",
    communication,
  ),
  "/intelligence/variant-discovery": partial(
    "Discover chart and table alternatives from intent, field roles and audience. The visual suggestions contain executable native requests. Frame readings explain which facts support each kind of reading.",
    "The v3 variant catalog and its ranked chart-specific presets use the v3 capability API.",
    communication,
  ),
  "/intelligence/capability-authoring": intentSupport(
    "Register an owner, question support and observation unit for each v4 chart. Frame readings declare their required facts. A chart's recommendation entry is data in the chart registry: its requirements with the reason each gives when unmet, its readings, its rubric, and a task score chosen by conditions on the declared data shape.",
    "The registry is compiled into the recommender. An application cannot register its own chart with it at run time. V3 capability authoring uses a separate schema and component catalog.",
  ),
  "/intelligence/audience-profiles": intentSupport(
    "A chart request and a recommendation request accept an audience with the v3 profile's member names: familiarity per chart, adoption targets with a direction, weight and reason, an exposure level and a reception modality. Familiarity and targets move recommendation scores and are named in each reason. A chart the audience does not know well can appear as a stretch pick. For suggestChartViews(), choose visual, screen-reader or agent; agents and screen-reader hosts receive the exact table first.",
    "An audience changes no chart setting, and its reception modality is carried and scores nothing. V3 dashboard policies and sonification require the v3 tools or an application-provided policy.",
  ),
  "/intelligence/cli-mcp": partial(
    "The source-built semiotic4-communicate CLI supports capabilities, answers, conversion, suggestions, recommendations, frame readings and external findings. The native MCP renderChart tool can return the source view or a quantitative answer chart with evidence.",
    "The downloadable native preview predates the communication commands. The broader MCP component and tool catalog on this page uses v3.",
    communication,
  ),

  "/interoperability": partial(
    "The v4 communication contract separates portable chart input, rendered evidence and cited responses. Transfer results expose their source, target, diagnostics and declared losses.",
    "The published v3 adapters on these pages each support different source formats and chart families.",
    communication,
  ),
  "/interoperability/overview": partial(
    "Move bounded chart requests through JSON, exchange an explicit Vega-Lite profile, or construct a chart from selected Arrow columns. Use cited answers to exchange a reading of an existing chart.",
    "Rendering an arbitrary third-party grammar and importing a full v3 application each require a separate adapter.",
    communication,
  ),
  "/interoperability/portability-spec": partial(
    "translateChart() reports success, lossy transfer or refusal. Native static JSON can reconstruct an admitted line or bar request. Crossing to or from a Vega-Lite renderer requires explicit acceptance of its losses. A v4 chart request accepts the portable purpose shape and the audience profile's member names under intent.",
    "IDID v0.1 capability and annotation metadata have their own v3 schemas. The v4 static-request format has a separate version.",
    communication,
  ),
  "/interoperability/vacp": archivedBridge(
    "The VACP resolver and role-mapping adapter on this page target v3. V4 applications can describe source evidence and return cited readings through the chart communication contract.",
  ),
  "/interoperability/hra-wpp": archivedBridge(
    "The HRA/WPP typology, partner review and kidney pilot remain v3 research assets. A downstream v4 adapter can retain a provider and bind its typed row witness as an external finding.",
  ),
  "/interoperability/vega-lite": partial(
    "Import or export a Vega-Lite unit chart containing inline values for one quantitative line or vertical categorical bar series. The adapter preserves row IDs when supplied, reports projected columns and changed reading order, and requires explicit permission for renderer differences.",
    "The broader v3 translator covers additional charts. Layered specs, remote data, transforms and unsupported scales receive a refusal in v4.",
    communication,
  ),
  "/interoperability/observable-plot": archivedBridge(
    "The Observable Plot specification adapter on this page targets v3. A v4 integration can bind the underlying measurements directly to a portable static chart.",
  ),
  "/interoperability/flint-chart": archivedBridge(
    "Flint Chart source translation and its dialect-specific diagnostics use v3. A downstream v4 producer can emit an admitted chart request and inspect the rendered evidence.",
  ),
  "/interoperability/mermaid": archivedBridge(
    "Mermaid text parsing and graph conversion remain v3. V4 network owners accept authored graph inputs and expose committed node positions and incident relations.",
  ),
  "/interoperability/gofish": archivedBridge(
    "The GoFish DisplayList interpreter and mark reconstruction remain v3 experiments. A v4 scene reader can inspect source-linked geometry supplied by a registered owner.",
  ),
  "/interoperability/arrow": partial(
    "chartFromArrow() projects fields from a caller-decoded Arrow table into a native line or bar request. It reads only selected vectors, preserves null measurements and rejects integers that cannot be represented safely.",
    "IPC decoding, Parquet ingestion and the originating query engine remain with the caller. This path materializes selected rows.",
    communication,
  ),
  "/interoperability/data-quality-bridge": partial(
    "An external provider can attach its own attributed message to a source ID, revision, row ID and cell values. A witness mismatch or stale source keeps the finding from acquiring a chart citation.",
    "The dbt and Great Expectations adapters and check-taxonomy mappings shown here use v3.",
    communication,
  ),
  "/interoperability/generative-ui": partial(
    "The v4 source profile checks allowed chart inputs before reconstruction. Grounded answers report their evidence and refuse unavailable claims. An external finding retains its provider attribution.",
    "The v3 generative-UI builder, schema registry and assessment tooling on this page are separate. Applications choose and authorize their own model and tool execution.",
    communication,
  ),

  "/theming": themeSupport(
    "Every mounted chart's request takes a preset name or a version 1 theme document with tokens and modes. The engine resolves it once for SVG, canvas, WASM and Python and reports the resolved theme with the scene. update({ theme }) on the handle replaces it on a mounted chart.",
    "ThemeProvider is a v3 React API; a v4 theme travels with each request. The unmounted network and physics owners return geometry and carry no look.",
  ),
  "/theming/styling": themeSupport(
    "Scatterplots color observations by category and can take those colors from the theme's categorical palette. Line and bar style rules restyle individual records. Histograms with categories use the categorical palette, as do the series, parts and rows of the other mounted charts. Waterfalls and candlesticks color gains and losses from the theme's success and danger roles.",
    "The style callbacks on this page are v3 functions. V4 rules are declarative, so the same list works natively, in the browser and from Python.",
  ),
  "/theming/theme-provider": themeSupport(
    "A v4 theme can paint through the cascade. Each color is written as a custom property with the resolved value as its fallback, under the v3 property names, so a stylesheet on a parent element restyles SVG-rendered line, bar and scatter charts.",
    "The React ThemeProvider and useTheme hook require v3. In v4, pass the theme on each request or call update({ theme }) on the chart handle. Mounted charts paint the resolved colors on Canvas by default.",
  ),
  "/theming/semantic-colors": themeSupport(
    "The v4 theme has the same roles: primary, secondary, success, warning, danger, error, info, neutral, focus and annotation, with categorical, sequential and diverging palettes. A style rule or a scatter color can name a role.",
    "A single series takes the primary color automatically; other roles apply where a rule or a request names them. A heatmap or a choropleth fills from the sequential palette, or from the diverging one when its values cross zero.",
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
  "/cookbook/swarm-plot": mountedChart(
    "/charts/swarm-plot",
    "The recipe’s custom marks and StreamOrdinalFrame configuration use v3.",
  ),
  "/cookbook/ridgeline-plot": mountedChart(
    "/charts/violin-plot",
    "Set orientation: \"horizontal\" and ridge on mountViolin for one-sided densities on a shared scale. The recipe’s binned curves and StreamOrdinalFrame configuration use v3.",
  ),
  "/cookbook/dot-plot": mountedChart(
    "/charts/dot-plot",
    "The recipe’s custom ordinal marks and frame props use v3.",
  ),
  "/cookbook/timeline": legacy(
    "The timeline layout and interval marks shown in this recipe use v3.",
  ),
  "/cookbook/radar-plot": mountedChart(
    "/charts/radar-chart",
    "The recipe’s custom radial axes and StreamOrdinalFrame drawing code use v3.",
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
  "/recipes/time-series-brush": partial(
    "rangeView prepares an overview and a detail of the same readings and puts a range control on the overview. A reader sets the range by dragging or with three keyboard sliders, and the detail holds the readings inside it.",
    "The MinimapChart component in this recipe is a v3 API. The v4 detail does not clip a line at the edge of the range. Custom handles and labels on the ends stay with the application. For a brush on one chart, such as a line brushed along x, set axes.x.brush.",
    "contracts/custom-charts.md",
  ),
  "/recipes/network-explorer": partial(
    "The v4 network owner lays out a graph and accepts additional nodes and links.",
    "The v3 network explorer’s controls, selection and coordinated details are part of the application recipe.",
    "packages/layout-feed/index.mjs",
  ),
  "/recipes/kstreams": legacy(
    "The Kafka topology adapter, bridge nodes and custom rendering in this recipe use v3.",
  ),
  "/recipes/benchmark-dashboard": mountedChart(
    "/charts/grouped-bar-chart",
    "The multi-chart dashboard, benchmark controls and composition code use v3.",
  ),
  "/recipes/streaming-migration-map": mountedChart(
    "/charts/flow-map",
    "The animated migration paths and streaming controls belong to the archived recipe.",
  ),
  "/recipes/geographic-grid-maps": legacy(
    "The geographic grid transforms and custom map renderer in this recipe use v3.",
  ),
  "/recipes/rosling-bubble-chart": mountedChart(
    "/charts/bubble-chart",
    "The playback controls and animated interpolation between years belong to the archived recipe.",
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
    "mountLine draws linear, stepped or smooth paths for named series from initial rows and pushed observations. The legend, table and tooltips identify each series. The v4 playground compares fresh and updated charts.",
    "Some style controls in this playground still require v3.",
    "packages/static-host/src/types.ts",
  ),
  "/playground/bar-chart": partial(
    "The v4 bar profile draws one signed value per category and accepts row pushes.",
    "The full v3 playground UI, grouping, stacking and style options still require the v3 component.",
    "packages/static-host/src/types.ts",
  ),
  "/playground/scatterplot": partial(
    "V4 draws keyed points in SVG or Canvas and supports hover, keyboard selection and bounded pushes.",
    "The v3 playground generates v3 props. Custom visual encodings and callbacks need a v4 integration. Scatterplots default to Canvas. Request SVG with the renderer option.",
    scatter,
  ),
  "/playground/connected-scatterplot": partial(
    "mountConnectedScatterplot draws one x/y path in arrival order or by orderField. It accepts a title, axis labels and extents, a frozen direction cue and later pushes. Exported SVG and PNG can show the same step.",
    "This playground generates v3 code with an order accessor and controls for point radius, grid and hover.",
    "scripts/check-connected-scatterplot.mjs",
  ),
  "/playground/force-directed-graph": partial(
    "The network engine returns force layouts. On a mounted network, use simulation to tune link distance, repulsion, strength and iteration count.",
    "The archive uses the v3 control panel. The v4 handle exposes restart, step and pause.",
    "crates/network/src/families/geometry.rs",
  ),
  "/playground/sankey-diagram": mountedChart(
    "/charts/sankey-diagram",
    "The interactive controls and animated playback on this page run in v3.",
  ),
  "/playground/bubble-chart": mountedChart(
    "/charts/bubble-chart",
    "The v3 playground generates accessor props and offers a category color legend.",
  ),
  "/playground/stacked-area-chart": mountedChart(
    "/charts/stacked-area-chart",
    "The archived playground generates v3 props and offers curved interpolation.",
  ),
  "/playground/donut-chart": mountedChart(
    "/charts/donut-chart",
    "The archived playground and its generated component props use v3.",
  ),
  "/playground/treemap": mountedChart(
    "/charts/treemap",
    "The archived playground generates v3 component props and controls leaf decoration.",
  ),
  "/playground/circle-pack": mountedChart(
    "/charts/circle-pack",
    "The archived playground uses v3 component props and depth-based coloring.",
  ),
  "/playground/orbit-diagram": mountedChart(
    "/charts/orbit-diagram",
    "The archived playground’s revolution style and speed controls use v3.",
  ),
  "/playground/statistical-annotations": annotationSupport(
    "Line annotations support fitted trends, prediction intervals, uncertainty envelopes and anomaly bands.",
    "The archived playground UI and v3 high-level chart props use v3.",
  ),
  "/playground/forecast": legacy(
    "Forecast generation and anomaly overlays in this playground use v3.",
  ),
  "/playground/choropleth-map": mountedChart(
    "/charts/choropleth-map",
    "The archived playground runs v3. The v4 mount takes the same projection names in its geo option.",
  ),
  "/playground/distance-cartogram": mountedChart(
    "/charts/distance-cartogram",
    "The archived playground’s configurable projection and component props use v3.",
  ),
  "/playground/animation": motionSupport(
    "V4 animates mounted scatterplots, connected scatterplots, lines, bars, histograms, heatmaps, waterfalls and treemaps. Network and physics owners can supply motion frames for their renderers.",
    "This playground still runs v3. Its pie and stacked-area demonstrations and interpolation of a changing Sankey ribbon are outside the v4 motion profiles.",
  ),
  "/examples": originalExample,
  ...Object.fromEntries(EXAMPLE_ROUTE_DEFINITIONS.filter(({ path }) => !archiveOnly.has(path)).map(({ path }) => [path, originalExample])),
}

const aliases = {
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
