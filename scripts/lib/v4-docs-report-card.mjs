// Build this alongside the handbook's Rust-classified frame examples. Import only
// source registries here so a clean docs build never needs a prebuilt browser host.
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { pages } from "../../docs/src/v4/catalog.js"
import { chartCapabilities } from "../../experiments/semiotic-4/packages/communication/capabilities.mjs"
import { suggestChartViews } from "../../experiments/semiotic-4/packages/communication/interop.mjs"
import { solverWitnesses } from "../../experiments/semiotic-4/scripts/solver-mount-witnesses.mjs"
import { hasSeriesKey } from "../../experiments/semiotic-4/packages/layout-feed/solver-series.mjs"
import { frameworkCharts } from "../../experiments/semiotic-4/packages/layout-feed/framework-charts.mjs"
import { recordCharts, chartFeedRequest } from "../../experiments/semiotic-4/scripts/chart-feed-requests.mjs"
import { reviewSamples } from "../../experiments/semiotic-4/scripts/review-chart-requests.mjs"
import { nativeCharts, networkChoices, styledNativeCharts } from "../../experiments/semiotic-4/scripts/native-chart-requests.mjs"
import { studies as insightTables } from "../../experiments/semiotic-4/examples/insight-tables.mjs"
import { studies, evaluate } from "../../experiments/semiotic-4/examples/metaphor-atlas.mjs"
import { reviewMigrations } from "./v4-docs-migrations.mjs"
import { checkConsumerInventory, consumerGroup } from "./v4-docs-consumers.mjs"

const base = "experiments/semiotic-4/"
const readRepo = file => JSON.parse(readFileSync(new URL("../../" + file, import.meta.url)))
const read = file => readRepo(base + file)
const capabilities = read("contracts/chart-capabilities.json")
const claims = read("graduation/claims.json").claims
const frames = read("contracts/frame-vocabulary.json").frames
// Ask the detectors which charts they offer for each kind of example table.
const insightKinds = new Map()
for (const { kind, fields, rows } of insightTables) {
  const { views } = suggestChartViews({ rows, fields, insight: { kind, source: "report", visits: [{ weights: {}, skills: [], budget: 0 }] } })
  for (const { component } of views) insightKinds.set(component, (insightKinds.get(component) ?? new Set()).add(kind))
}
const hosts = new Map(frameworkCharts.map(([kind, mount, component]) => [kind, { kind, mount, component }]))
const solverMounts = new Set(solverWitnesses.map(w => w.mount))
const records = new Set(recordCharts.map(([, , component]) => component))
const ordinary = { line: "mountLine", bar: "mountChart", scatter: "mountScatterplot", "connected-scatterplot": "mountConnectedScatterplot" }
const titles = {
  CalendarHeatmapRecipe: "Calendar Heatmap",
  Network: "Network", Plot: "Custom plot", GeoFrame: "GeoFrame", GeoCustomChart: "Custom geography", IntersectionChart: "Intersections",
  ParallelCoordinates: "Parallel coordinates", TrajectoryChart: "Trajectories",
  WeightedMatrix: "Weighted matrix", WeightedNetwork: "Weighted network", Table: "Table"
}

// Exercise the public row-to-request path, including its dense-view fallback.
// The much larger intent scoring registry alone cannot establish either claim.
function recommendations() {
  const results = new Map()
  const rows = [
    { id: "a", day: 1, stock: 8, item: "Ink", sales: 3 },
    { id: "b", day: 2, stock: 2, item: "Paper", sales: 5 }
  ]
  for (const [intent, fields] of [
    ["trend", { x: "day", y: "sales" }],
    ["compare-categories", { category: "item", value: "sales" }],
    ["correlation", { x: "stock", y: "sales" }],
    ["change-detection", { x: "stock", y: "sales", order: "day" }],
    ["lookup", { value: "sales" }]
  ]) {
    recordChoice({ rows, intent, fields: { id: "id", ...fields } })
  }
  for (const [component, input] of Object.entries(networkChoices)) {
    assert.equal(recordChoice(input), component)
  }
  function recordChoice(input) {
    const { intent } = input
    const { suggestions: [view] } = suggestChartViews(input)
    assert(view?.reasons.length && Array.isArray(view.caveats) && (view.request || view.table), "Missing suggestion for " + intent)
    const { suggestions: dense } = suggestChartViews({ ...input, plot: { width: 1, height: 120 } })
    const warning = dense[0]?.table && dense.find(d => d.component === view.component)?.caveats[0]
    let separation
    if (["trend", "compare-categories", "correlation", "change-detection"].includes(intent)) {
      const close = [
        { id: "a", day: 1, stock: 1, item: "Ink", sales: 999 },
        { id: "b", day: 1.001, stock: 1.001, item: "Paper", sales: 1000 },
        { id: "c", day: 3, stock: 3, item: "Tape", sales: 0 }
      ]
      const attempt = suggestChartViews({ ...input, rows: close })
      const witness = attempt.diagnostics.find(d => d.witness)?.witness
      if (attempt.suggestions[0]?.table && attempt.suggestions[1]?.component === view.component &&
          witness?.ids.join(",") === "a,b" && witness.separation < witness.minimum)
        separation = "Rows a and b are " + witness.separation.toFixed(2) + " CSS pixels apart at the default size. " +
          "Below " + witness.minimum + " px the table comes first. The original example keeps the chart first."
    }
    results.set(view.component, { reason: intent + " — " + view.reasons.join(". "), warning, separation })
    return view.component
  }
  return results
}
const suggested = recommendations()

// A metaphor applies to a disclosure in a study, never to every rendering of
// that chart. Deliberately omit proposed repairs and unnamed composite views.
const atlas = {
  journeys: { "Sankey · adjacent links": "sankey", "Flow map · endpoints only": "flow-map", "Table · one row per trip": "table" },
  profiles: { "Scatterplot matrix · joined by ID": "scatterplot-matrix", "Table · profiles": "table",
    "Heatmap · first pair": "heatmap", "Parallel coordinates · traceable rows": "parallel-coordinates" },
  overlap: { "Bars + population": "bar", "Table · exclusive membership": "table", "UpSet · exclusive intersections": "intersections" },
  flows: { "Stacked bars · both margins": "stacked-bar", "Sankey · directed ribbons": "sankey",
    "Chord · directed relations": "chord", "Heatmap · ordered pairs": "heatmap" },
  hierarchy: { "Stacked bar · leaf counts": "stacked-bar", "Treemap · normalized leaves": "treemap",
    "Tree · parent links": "tree", "Pie · slices": "pie", "Circle pack · normalized leaf areas": "circlepack" },
  window: { "Waterfall · carried opening": "waterfall", "Line · levels": "line", "Big number · latest": "big-number" },
  distribution: { "Histogram · two bins": "histogram", "Swarm · unlabelled dots": "swarm", "Line · ordered levels": "line" },
  geo: { "Tile map · position": "tile-map", "Distance cartogram · cost radius": "distance-cartogram",
    "Bar · minutes": "bar", "Proportional symbol · time at location": "proportional-symbol-map" },
  network: { "Node-link · directed edges": "force", "Bar · edge count": "bar", "Heatmap · directed adjacency": "heatmap" },
  mechanism: { "Histogram · final bins": "histogram", "Galton board · turn replay": "GaltonBoardChart", "Dot plot · named landings": "dot" }
}

function comparisons() {
  const results = new Map()
  for (const [id, names] of Object.entries(atlas)) {
    const study = studies.find(s => s.id === id)
    assert(study, "Missing atlas study " + id)
    const entries = Object.entries(names).map(([label, chart]) => {
      const index = study.charts.findIndex(view => view.label === label)
      assert(index >= 0, "Missing atlas disclosure " + label)
      return { label, chart, index }
    })
    for (const from of entries) {
      const peers = entries.filter(to => to.chart !== from.chart).map(to => {
        const report = evaluate(study, from.index, to.index)
        const answers = report.answers.map(a => ({ question: study.labels[a.id], role: a.role }))
        return { chart: to.chart, label: to.label, answers }
      })
      if (!results.has(from.chart)) results.set(from.chart, [])
      results.get(from.chart).push({ id, name: study.name, domain: study.domain, limit: study.limit,
        cases: study.cases.length, label: from.label, peers })
    }
  }
  return results
}

// A check names the precise bar for credit and a source a maintainer can inspect.
// Exceptions are scoped here, alongside the evidence, rather than in the UI.
const met = "met", gap = "gap", limited = "limited", unknown = "unknown", na = "na"
const yes = condition => condition ? met : gap
const result = (state, note) => ({ state, note })
// Classify how this build obtains a rating. A reference to a browser test
// records its scope, without implying that this build ran the test.
const registry = new Set(["scene", "lookup", "compare", "rank", "described", "react", "vue", "angular", "portable", "model", "series"])
const exercised = new Set(["ready", "density", "separation", "atlas", "carry", "boundary"])
const check = (id, label, question, evidence, assess) => ({
  id, label, question,
  method: exercised.has(id) ? "example" : registry.has(id) ? "registry" : "review",
  evidence: evidence.startsWith("ai/") ? evidence : base + evidence, assess
})
const group = (id, label, guide, checks) => ({ id, label, guide: "/v4/reference/" + guide, checks })
const furniture = "scripts/check-chart-furniture.mjs"
const owners = "scripts/check-communication-owners.mjs"
const intent = "contracts/intent.md"
const render = "contracts/rendering.md"
const mcp = "ai/mcp-native-render.ts"
const framework = "contracts/chart-furniture.md"
const metaphor = "examples/metaphor-atlas.mjs"
const lessons = {
  bar: "Compare overall and route rates, then read the same values on a line in The ferry paradox.",
  line: "In The ferry paradox, the end of a bar becomes the height of a point at the observed share.",
  "grouped-bar": "Follow one clinic’s shift from a count into a share of that clinic’s total.",
  "stacked-bar": "Compare branch totals, then uncover the hidden pairings in What the stacks forgot.",
  treemap: "Follow Bosc from a ranked bar to a share within a share in Learning to see a hierarchy.",
  sankey: "Swap destinations while branch totals stay fixed in What the stacks forgot."
}
const hostsOnly = c => yes(c.mounted)
const ordinaryHost = c => yes(c.furnished)
const reportSource = c => c.registered ? met : gap
const frameworkStatus = c => c.id === "connected-scatterplot"
  ? result(met, "ConnectedScatterplot is exported from the framework’s /line entry. It keeps arrival order unless orderField names a sequence.")
  : yes(c.adapter)
const nativeStyles = new Map(styledNativeCharts)
const publishedByMcp = c => yes(c.nativeMcp)

const familyComparisons = new Set(["connected-scatterplot", "histogram", "grouped-bar", "stacked-bar"])
const rubric = [
  consumerGroup,
  group("access", "Access", "chart-furniture", [
    check("keyboard", "Keyboard", "Can a reader reach a mark, hear its reading and dismiss the tooltip using the keyboard?", framework, hostsOnly),
    check("rows", "Table selection", "Can a reader select the same mark from a paged table and see selection reflected back?", "packages/host-core/src/keyed-table.ts", hostsOnly),
    check("contrast", "System colors", "Does the browser host follow the system highlight in forced colors?", render,
      c => c.record ? result(met, "The SVG uses the system text and highlight colors for unselected and selected groups.") : ordinaryHost(c)),
    check("audit", "Accessibility audit", "Is there an automated accessibility audit of the interactive chart?", furniture,
      c => c.ordinary && c.id !== "connected-scatterplot" ? result(met, "The host fixture supports an axe audit with --audit.") :
        c.mounted ? met : unknown),
    check("reader", "Reader study", "Has a study shown that readers can complete this chart’s task with a screen reader?", "contracts/visual-literacy.md",
      () => result(unknown, "Keyboard and automated accessibility checks cannot establish task completion by readers."))
  ]),
  group("observe", "AI evidence", "chart-communication", [
    check("scene", "Source scene", "Does a registered owner expose a paged semantic scene with a stated evidence basis?", "packages/communication/capabilities.mjs",
      c => c.registered ? result(met, c.basis + " evidence for " + c.unit + ".") : gap),
    check("lookup", "Lookup", "Can an agent retrieve a reading by identity from the chart’s declared question set?", "packages/communication/capabilities.mjs", c => yes(c.questions.includes("lookup"))),
    check("compare", "Comparison", "Are both comparison and extreme-value questions declared for this reading?", "packages/communication/capabilities.mjs",
      c => yes(["compare", "extreme"].every(q => c.questions.includes(q)))),
    check("observe", "Live state", "Can an observer subscribe to the mount’s current focus, hover and selection?", framework, hostsOnly),
    check("answer", "Grounded callout", "Can a mounted answer target a mark and refuse an outdated source revision?", "scripts/check-chart-answers.mjs",
      hostsOnly)
  ]),
  group("intent", "Intent", "intent", [
    check("rank", "Ranked choice", "Can the Rust recommender check the data requirements and score this option for a task?", "contracts/chart-capabilities.json",
      c => c.ranked ? result(met, "Scored for " + c.tasks.join(", ") + ".") : gap),
    check("receipt", "Explain intent", "Can the runtime take intent and report the settings it considered?", intent, c => yes(c.mounted || c.network)),
    check("adapt", "Adjust defaults", "Can intent change an unstated setting, beyond describing a fixed encoding?", intent, c => {
      if (c.network) return result(met, "Intent can weight layout goals on profiles that compare candidates.")
      if (c.id === "histogram") return result(met, "Intent can choose the layout when a category is supplied.")
      if (["stacked-area", "stacked-bar", "likert"].includes(c.id)) return result(met, "A parts priority can turn on normalization.")
      return c.mounted ? result(gap, "This chart reports fixed or absent choices.") : gap
    }),
    check("ready", "Ready request", "Can suggestChartViews turn rows and field bindings into this view with reasons and caveats?", "packages/communication/interop.mjs",
      c => c.suggestion ? result(met, c.suggestion.reason) : gap)
  ]),
  group("craft", "Custom design", "theming", [
    check("theme", "Theme", "Does the mount accept a shared theme?", framework, hostsOnly),
    check("rules", "Style rules", "Can a rule style an individual reading from its data?", "contracts/theming.md",
      c => c.id === "scatter" ? result(limited, "Point colors can vary by category. This host does not accept styleRules.") :
        c.record ? result(met, "Rules apply to aggregate readings by ID, index, label or value.") : ordinaryHost(c)),
    check("notes", "Annotations", "Can an author attach a mark-aware overlay to the browser chart?", "contracts/annotations.md", hostsOnly),
    check("geometry", "Custom geometry", "Can an author replace the geometry in the mounted chart while keeping interaction and source identity?", "contracts/geo-frame.md",
      c => c.authored ? result(met, "Use a mark callback for one or more shapes per reading. A network layout can also replace node positions.") :
        c.id === "scatter" ? result(limited, "customMark can return a named symbol or a polygon per point.") :
        c.id === "geo-custom-chart" ? result(met, "The layout callback replaces projected marks while preserving the geographic source.") :
        c.mounted ? result(gap, "Colors, style rules and overlay labels alone do not replace data geometry.") : gap)
  ]),
  group("frames", "Frames", "semantic-frames", [
    check("described", "Layer reading", "Does the handbook classify a documented example by the facts on each layer?", "fixtures/frames/handbook.json",
      c => c.layers.length ? result(met, c.reading) : gap),
    check("witness", "Runtime evidence", "Can a running owner report frame evidence computed from the data or trace?", "contracts/semantic-frames.md", c => {
      if (c.network || c.physics || c.staticHost) return result(met, c.staticHost ? "The static host exposes semanticFrames()." : "The native frames command inspects the layout or simulation.")
      if (c.record || c.geo) return result(limited, "The frame report declares layer facts. It does not independently verify them against the data.")
      return gap
    }),
    check("selection", "Shared selection", "Can a view publish selection and accept another view’s selection by ID?", "contracts/interaction.md", hostsOnly),
    check("contributors", "Automatic linking", "Given identified source records, can this mount link them across charts without a members callback?", "contracts/continuity.md",
      c => ["bar", "grouped-bar", "stacked-bar"].includes(c.id)
        ? result(met, "Use prepareV3Bars with trace.publishContributors and stable source IDs. Totals alone need a mapping.")
        : ["box", "dot", "swarm", "violin"].includes(c.id)
          ? result(met, "Supply sample IDs unique across groups. Box marks retain tied rank witnesses, densities the group and individual marks their sample.")
        : ["treemap", "circlepack", "tree", "orbit"].includes(c.id)
          ? result(met, "Each node retains the IDs of its descendant leaves. Use a mapping for records aggregated inside a leaf.")
        : c.id === "tile-map" ? result(limited, "A basemap tile identifies a location. Supply an application mapping to associate it with records.")
        : ["scatter", "waterfall"].includes(c.id) ? result(met, "Set idField to a stable record key. Generated positions cannot identify records.")
        : ["line", "connected-scatterplot"].includes(c.id)
          ? result(met, "Supply observation IDs. Map aggregate windows separately when the source records are available.")
        : c.id === "difference" ? result(met, "Each span keeps the IDs of both endpoint rows, including spans divided at a crossing.")
        : c.id === "plot" ? result(met, "Each plotted reading retains its source row ID or declared member IDs.") :
        ["dependency-forest", "network", "force"].includes(c.id) ? result(met, "A node retains incident edge IDs. Each edge retains its own ID.")
        : ["boundary-loom", "resolution-atlas"].includes(c.id)
          ? result(met, "Thresholds preserve the underlying edge or member ID.")
        : ["geo-frame", "geo-custom-chart", "choropleth", "proportional-symbol-map", "flow-map", "distance-cartogram"].includes(c.id)
          ? result(met, "Copies and clipped pieces follow one geographic record. Reference rings have no contributors.")
        : ["area", "bump", "stacked-area", "multi-axis-line", "likert", "swimlane", "bubble", "candlestick",
            "quadrant", "radar", "pie", "donut", "funnel", "gauge", "word-cloud"].includes(c.id)
          ? result(met, "Each reading follows its source row ID. Supply a mapping for records aggregated inside that row.")
        : ["sankey", "chord", "process"].includes(c.id)
          ? result(met, "Nodes retain incident transfer IDs in both directions. A Sankey or process link represents one transfer. Use a mapping to follow only outgoing records.")
        : c.id === "motif-braid" ? result(met, "Each prefix retains the IDs of all trajectories that share it.")
        : c.record || c.count || c.id === "scatterplot-matrix" ? result(met, "Use contributorFrame() with stable IDs and the continuity reader.")
          : c.mounted ? result(limited, "The shared continuity reader needs a contributor mapping from the application.") : gap)
  ]),
  group("metaphor", "Metaphor", "chart-metaphors", [
    check("atlas", "Paired example", "Does the atlas compare a named disclosure of this chart with another view over a finite family of tables?", metaphor, c => yes(c.studies.length)),
    check("carry", "Shared answer", "Can both views recover at least one identical answer across every case in a mapped study?", "packages/communication/metaphors.mjs",
      c => c.studies.length ? yes(c.roles.has("shared")) : unknown),
    check("boundary", "Counterexample", "Is there a concrete answer that moves out of reach in one direction or needs both charts?", metaphor,
      c => c.studies.length ? yes(["gained", "lost", "joint"].some(r => c.roles.has(r))) : unknown)
  ]),
  group("literacy", "Literacy", "visual-literacy", [
    check("lesson", "Teaching example", "Does a handbook lesson take a reader from this encoding to another while keeping a named observation in view?", "contracts/visual-literacy.md",
      c => lessons[c.id] ? result(met, lessons[c.id]) : unknown),
    check("skills", "Reader skills", "Does a built-in insight planner model the effort and reading skills this encoding requires?", "contracts/insights.md",
      c => ["bar", "grouped-bar", "stacked-bar", "line"].includes(c.id) ?
        result(met, "The ferry study models bars, paired bars, share stacks and mix lines. This is specific to the rate reversal task.") :
        insightKinds.has(c.component) ?
          result(met, "The planner offers this chart for these patterns: " + [...insightKinds.get(c.component)].join(", ") + ".") : gap),
    check("reuse", "Mark as annotation", "Does a worked example let a mark become an annotation or a standalone encoding of the same reading?", "contracts/visual-literacy.md",
      c => c.id === "stacked-bar" ? result(met, "Enlarge the plum change arrow while retaining its signed reading and sources.") : unknown),
    check("density", "Density warning", "When this suggestion is too dense, does it warn the author and put the table first?", "packages/communication/interop.mjs",
      c => c.id === "table" ? na : c.suggestion?.warning ? result(met, c.suggestion.warning) :
        c.suggestion ? unknown : result(gap, "The built-in field binding path does not produce this view.")),
    check("separation", "Mark separation", "At normal plot size, does a failed comparison put exact values first and identify the two rows and their pixel separation?", "packages/communication/field-views.mjs",
      c => c.id === "table" ? na : c.suggestion?.separation ? result(met, c.suggestion.separation) : gap),
    check("legibility", "Encoding check", "Has a test checked that readers can distinguish the intended comparison at the delivered size?", "contracts/visual-literacy.md",
      () => result(unknown, "A visible mark alone gives no minimum perceptible difference for a reader."))
  ]),
  group("mcp", "MCP", "native-delivery", [
    check("mcpInput", "Native request", "Does the developer MCP renderChart tool accept a matching v4 nativeSource for this component?", mcp, publishedByMcp),
    check("mcpImage", "Image formats", "Can that tool produce both SVG and PNG from the native request?", "ai/mcp-server.ts", publishedByMcp),
    check("mcpAnswer", "Answer a question", "Can nativeAnswer return an answer grounded in the source scene through MCP?", mcp, publishedByMcp),
    check("mcpIntent", "Intent to chart", "Can a single native MCP call turn raw fields and a task into a chosen v4 chart without an authored chart request?", mcp,
      c => c.nativeMcp && c.suggestion ? result(met, c.suggestion.reason) : gap)
  ]),
  group("render", "Rendering", "rendering", [
    check("canvas", "Canvas marks", "Can the browser mount draw data marks on Canvas?", render, ordinaryHost),
    check("svg", "SVG marks", "Can the interactive mount draw the actual marks in SVG, beyond axes or overlays?", render, c => yes(c.authored || c.record || c.dual)),
    check("size", "Size limits", "Do browser tests check what fits in small plots, including explicit refusals or crowding?", "scripts/check-chart-sizes.mjs", ordinaryHost),
    check("server", "Server output", "Can a native command produce a standalone SVG without a browser?", render,
      c => c.nativeSvg ? result(met, (c.network ? "semiotic4-network" : c.id === "scatter" ? "semiotic4-scatter" : "semiotic4-static") + " svg") : gap),
    check("nativeStyle", "Styled snapshot", "Does a themed request preserve a chosen mark color in native SVG and produce a PNG through developer MCP?", "tooling/check-native-views.mts",
      c => yes(nativeStyles.has(c.component))),
    check("artifact", "Native comparison", "Is there a test comparing native output with the corresponding browser representation?", "tooling/xtask/src/main.rs",
      c => c.nativeSvg ? result(met, !c.mounted ? "Native and headless WASM layout anchors and relationships match." :
        c.id === "force" ? "Native and headless WASM share node anchors and relationships. The Network mount lists both nodes and links." :
        c.id === "process" ? "Native SVG and Canvas tests compare inventory, gaps and curved transfers at two sizes. Native and headless WASM tables agree on lane anchors, inventory levels and timed links." :
        c.record ? "Tests compare grouped readings, anchors, order, color and opacity at the SVG’s intrinsic size." :
        c.owner === "solver" ? "Native SVG and Canvas share a solver. The fixture compares plot ink, readings and navigation." :
        c.network && !c.dual ? "Native readings and relationships match the Canvas mount." :
          "Native readings match the same fixture on SVG and Canvas mounts.") :
        c.registered ? unknown : gap),
    check("frozenExport", "Direction in exported images", "Does a native SVG or PNG preserve the browser’s frozen direction cue, including when it must be withheld?", "tooling/check-native-views.mts",
      c => ["line", "connected-scatterplot"].includes(c.id) ?
        result(met, "Native SVG, WASM and MCP PNG honor direction at the requested size. Tests compare Canvas and SVG wings, omitted cues and decoded PNG pixels. Browser-only annotations can change placement.") : na),
    check("fidelity", "Full fidelity", "Has one fixture demonstrated the same readings, geometry, labels, styles and annotations across browser renderers, all framework adapters, Rust, Python, Node and MCP?", render,
      c => ["line", "bar", "scatter"].includes(c.id) ?
        result(unknown, "Regional orders compares packed SVG and Canvas with native evidence and the MCP rasterizer at two widths in light and dark themes. The same fixture has yet to cover all adapters and language bindings.") :
        familyComparisons.has(c.id) ?
        result(unknown, "Packed browser marks and readings are compared with native evidence and PNG at two widths in light and dark themes. The same fixture has yet to cover all adapters and language bindings.") :
        c.nativeSvg ? result(unknown, "Individual parity checks do not establish this whole chain.") : gap)
  ]),
  group("adapters", "Frameworks", "adapters", [
    ...["React", "Vue", "Angular"].map(name => check(name.toLowerCase(), name,
      "Is there a " + name + " component for this chart, directly or through its matching static host?", "tooling/adapter-charts.test.mts", frameworkStatus)),
    check("svelte", "Svelte", "Can the Svelte action attach this chart’s mount?", "packages/dom-adapters/src/svelte.ts", hostsOnly),
    check("web-components", "Web Components", "Can a custom element own this chart’s mount?", "packages/dom-adapters/src/web-components.ts", hostsOnly),
    check("hydrate", "Hydration", "Can a reader see a chart and its table before JavaScript starts, then interact with the same data after hydration?", "packages/source-emitter/delivery.mjs",
      c => c.id === "connected-scatterplot" ? result(gap, "The framework fixtures serve a placeholder until the browser mounts the path and table.") :
        c.emitted ? result(limited, "The React and JavaScript upgrades keep server images and tables through failed loads and corrections. Other adapters need separate recovery checks.") : c.adapter ? unknown : gap)
  ]),
  group("change", "Updates", "chart-updates", [
    check("replace", "Live updates", "Can new data be presented without remounting the chart?", "contracts/chart-updates.md", hostsOnly),
    check("increment", "Incremental input", "Can the mount accept an arrival or patch without resending the full dataset?", "contracts/chart-updates.md",
      c => yes(c.authored || c.record || c.ordinary || c.count || c.id === "waterfall" || c.id === "geo-frame" || c.id === "geo-custom-chart" || (c.network && c.mounted))),
    check("retain", "Bounded window", "Does the mount offer a bounded window with defined eviction behavior?", "contracts/chart-updates.md",
      c => yes(c.record || c.ordinary || c.count || c.id === "waterfall")),
    check("displacement", "Landmarks", "Can an author measure movement of the same marks across revisions without providing a separate geometry mapping?", "contracts/temporal-stability.md",
      c => c.mounted ? result(met, "captureLayout and layoutStability compare plot-local reading boxes on the same mount. Reset starts a new generation.") :
        c.network ? result(limited, "networkStability accepts rectangular and circular nodes with stable IDs in the same coordinate system.") : gap),
    check("motion", "Motion", "Does the mounted chart expose transitions or motion cues for data updates?", "contracts/animation.md", c => yes(c.dual || c.transitions)),
    check("frozen", "Frozen direction", "Can the browser chart show the latest step without playback and suppress the cue if it would cover another mark?", "scripts/check-connected-scatterplot.mjs",
      c => ["line", "connected-scatterplot"].includes(c.id) ? result(met, "Opt in with direction. The host checks the final segment against data, labels and the plot edge on Canvas and SVG.") :
        c.id === "table" ? na : result(gap, "Separate, author-supplied motion overlays do not count as a built-in cue.")),
    check("reduce", "Reduced motion", "Can this moving chart honor a reduced-motion preference?", "scripts/check-animation-hosts.mjs", c => c.dual || c.transitions ? met : na),
    check("series", "Series identity", "Can the reader highlight a named series and keep its palette slot through reorder and insertion?", furniture,
      c => c.series ? met : c.id === "histogram" ? result(gap, "The histogram category key is static.") : na)
  ]),
  group("experience", "Author tools", "chart-communication", [
    check("compact", "Sparkline", "Can an author request a compact, named image with a tooltip and no extra tab stops?", "scripts/check-chart-sizes.mjs", ordinaryHost),
    check("typed", "Typed mount", "Is there a typed JavaScript mount and a handle for this chart?", framework, hostsOnly),
    check("example", "Runnable fixture", "Does a packaged browser test open this chart from a working request?", furniture,
      c => c.mounted ? result(met, c.mount + " · " + c.fixture) : gap),
    check("emit", "Source export", "Can the source emitter create a runnable application for this request?", "packages/source-emitter/cli.mjs", c => yes(c.emitted)),
    check("portable", "Portable spec", "Can the communication API export this chart as a portable source view?", "packages/communication/capabilities.mjs", c => yes(c.portableSource)),
    check("firstTry", "First attempt", "Has an evaluation measured whether developers or agents can get the intended chart right on their first attempt?", "contracts/visual-literacy.md",
      () => result(unknown, "A working fixture alone does not measure ease of use."))
  ]),
  group("trust", "Assurance", "formal-claims", [
    check("identity", "Owner check", "Does the public-owner test check this representation against its actual source, aggregate or layout?", owners, reportSource),
    check("pixels", "Visible marks", "Is a packaged browser check available for actual mark pixels or the SVG marks and their interaction?", furniture, hostsOnly),
    check("model", "Lean model", "Does the claims registry identify a theorem for this layout family or a specific operation it uses?", "graduation/claims.json", c => {
      if (c.modules.length) return result(c.relatedModel ? limited : met, c.modules.join(", ") +
        ". This identifies model scope only. Check the runtime revision and certificate separately.")
      return result(unknown, "No model is mapped here. Generic engine proofs do not certify a whole chart.")
    })
  ])
]

function profile(entry, chartFrames, studiesByChart) {
  const { profile: id, component, route, owner } = entry
  const page = pages.find(p => p.path === route)
  const host = hosts.get(id === "circlepack" ? "circle-pack" : id === "force" ? "network" : id)
  const ordinaryMount = ordinary[id]
  const mount = host?.mount ?? ordinaryMount
  const mounted = Boolean(mount)
  const record = records.has(component)
  const ranked = capabilities.charts.find(c => c.id === id)
  if (ranked?.source) assert.equal(ranked.source.component, component, "Intent and communication names disagree for " + id)
  const authored = id === "plot" || id === "network" || id === "force"
  const network = owner === "network"
  const physics = owner === "physics"
  const count = ["histogram", "heatmap"].includes(id)
  // Each native fixture runs through the packaged engine, WASM and the MCP server.
  const nativeSvg = Object.hasOwn(nativeCharts, component)
  const nativeMcp = nativeSvg
  const emitted = ["line", "bar", "scatter"].includes(id)
  const staticHost = ["line", "bar", "connected-scatterplot"].includes(id)
  const layers = Object.entries(chartFrames).flatMap(([path, example]) =>
    path.split("#")[0] === route ? example.matches.map(m => ({ ...m, path })) : [])
  const studies = studiesByChart.get(id) ?? []
  const roles = new Set(studies.flatMap(s => s.peers.flatMap(p => p.answers.map(a => a.role))))
  const sharedModel = ["stacked-area", "stacked-bar", "flow-map"].includes(id)
  const family = network ? id : physics ? "physics" : sharedModel ? "chart-solvers" : null
  const modules = (claims[family] ?? []).map(m => m.module)
  const fixture = host ? "scripts/chart-feed-requests.mjs" : id === "scatter" ? "scripts/check-browser-host.mjs" :
    id === "connected-scatterplot" ? "scripts/check-connected-scatterplot.mjs" : "scripts/check-static-host.mjs"
  if (host) assert(chartFeedRequest(host.kind)[0], "Missing mount fixture for " + component)
  const tasks = Object.keys(ranked?.tasks ?? {})
  const features = {
    ...entry, id, authored, network, physics, count, record, mounted, nativeMcp, nativeSvg, emitted, staticHost, tasks,
    suggestion: suggested.get(component),
    registered: Boolean(entry.basis), ranked: Boolean(ranked), adapter: Boolean(host || staticHost || id === "scatter"),
    geo: ["geo-frame", "geo-custom-chart", "choropleth", "proportional-symbol-map", "tile-map", "flow-map", "distance-cartogram"].includes(id),
    layers, reading: chartFrames[route]?.reading, studies, roles, modules, relatedModel: physics || sharedModel,
    ordinary: Boolean(ordinaryMount), furnished: mounted && !record, mount, fixture,
    dual: Boolean(ordinaryMount || count || id === "waterfall" || id === "treemap"),
    series: Boolean(host && (authored || hasSeriesKey(host.kind) || ["radar", "bubble", "quadrant", "scatterplot-matrix"].includes(host.kind)))
  }
  const motionCheck = solverMounts.has(mount) ? "solver" :
    ["mountGeoFrame", "mountGeoCustomChart", "mountBubble", "mountQuadrant", "mountRadar", "mountCandlestick"].includes(mount) ? "specialized" :
    ["mountScatterplotMatrix", "mountNetwork", "mountPlot", "mountTree", "mountCirclePack", "mountChord", "mountSankey", "mountProcess", "mountOrbit"].includes(mount) ? "scene" : null
  features.transitions = Boolean(motionCheck)
  const outcomes = {}
  for (const { checks } of rubric) for (const { id, assess } of checks) {
    const value = assess(features)
    outcomes[id] = typeof value === "string" ? { state: value } : value
  }
  if (motionCheck) outcomes.reduce.evidence = base + "scripts/check-" + motionCheck + "-motion.mjs"
  if (id === "scatter") outcomes.geometry.evidence = base + fixture
  if (authored) for (const key of ["geometry", "series", "contributors", "increment", "svg"]) outcomes[key].evidence = base + "scripts/check-custom-charts.mjs"
  const title = titles[component] ?? page?.title
  assert(title, "Unmapped chart " + component)
  // The primary test for a standalone mount is its own fixture. The
  // connected scatterplot has a separate exercise across all three frameworks.
  if (ordinaryMount) {
    for (const key of ["pixels", "example", "audit"]) outcomes[key].evidence = base + fixture
    for (const name of ["react", "vue", "angular"]) outcomes[name].evidence = base +
      (id === "connected-scatterplot" ? "scripts/check-framework-chart-feeds.mjs" : "packages/" + name + "/src/index.ts")
  }
  if (id === "connected-scatterplot") outcomes.hydrate.evidence = base + "scripts/check-framework-chart-feeds.mjs"
  if (familyComparisons.has(id)) outcomes.fidelity.evidence = base + "scripts/check-family-rendering.mjs"
  if (emitted) {
    outcomes.hydrate.evidence = base + "scripts/check-upgrade-dashboard.mjs"
    outcomes.fidelity.evidence = base + "scripts/check-dashboard-rendering.mjs"
  }
  if (record) {
    for (const key of ["contrast", "answer", "audit"]) outcomes[key].evidence = base + furniture
    for (const key of ["theme", "rules", "notes", "receipt"]) outcomes[key].evidence = base + "contracts/record-views.md"
  }
  const sample = reviewSamples.find(row => (row.input?.chart ?? row.component) === component)
  if (sample?.prepare) {
    const note = "The gallery prepares " + sample.prepare + " on a shared browser mount. Scores for a dedicated component remain separate."
    for (const runtime of ["javascript", "react", "vue", "angular", "svelte", "web-components"]) {
      outcomes["consumer-read-" + runtime] = { state: limited, note, evidence: "scripts/lib/check-v4-review.mjs" }
    }
  }
  if (id === "network") outcomes.server = result(limited, "The built-in arc, radial and force layouts render through semiotic4-network. Browser layout functions and custom marks stay in the browser.")
  if (nativeSvg) {
    outcomes.artifact.evidence = base + "scripts/check-chart-answers.mjs"
    outcomes.server.evidence = base + "tooling/check-native-views.mts"
  }
  if (nativeMcp) {
    for (const key of ["mcpInput", "mcpImage", "mcpAnswer", "mcpIntent"]) {
      if (outcomes[key].state === met) outcomes[key].evidence = base + "tooling/check-native-views.mts"
    }
  }
  return {
    id, title, component, family: page?.family ?? (record ? "Record views" : features.geo ? "Geographic" : "Reference"),
    href: page?.path ?? (authored ? "/v4/reference/custom-charts" : record ? "/v4/reference/record-views" : features.geo ? "/v4/reference/geo-frame" : "/v4/reference/chart-communication"),
    ...(sample && { review: "/v4/reference/adapters?sample=" + sample.id }),
    surface: mounted ? "Mounted" : entry.basis ? "Headless" : sample?.prepare ? "Recipe" : ranked ? "Suggestion" : "V3 only",
    owner, mount, adapterName: host?.component ?? (id === "connected-scatterplot" ? "ConnectedScatterplot" : undefined), fixture: mounted ? base + fixture : undefined, basis: entry.basis, unit: entry.unit,
    ...(nativeSvg && { nativeSource: nativeCharts[component], styledSource: nativeStyles.get(component) }),
    layers, tasks, studies, outcomes
  }
}

export function buildReportCard(chartFrames) {
  const registered = chartCapabilities({ includeFrames: true })
  const entries = [...registered,
    { component: "BigNumber", profile: "big-number", route: "/charts/big-number", questions: [] },
    { component: "Table", profile: "table", questions: [] }]
  const comparisonsByChart = comparisons()
  const charts = entries.map(entry => profile(entry, chartFrames, comparisonsByChart))
    .sort((a, b) => a.title.localeCompare(b.title, "en"))
  const ids = new Set(charts.map(c => c.id))
  checkConsumerInventory(charts)
  const migration = reviewMigrations(charts, readRepo("ai/schema.json").tools)
  const checks = rubric.flatMap(g => g.checks)
  assert.equal(new Set(rubric.map(g => g.id)).size, rubric.length, "Duplicate report group")
  assert.equal(new Set(checks.map(c => c.id)).size, checks.length, "Duplicate report check")
  for (const id of Object.keys(lessons)) assert(ids.has(id), "Missing chart lesson " + id)
  for (const chart of charts) {
    for (const check of checks) {
      assert([met, gap, unknown, na].includes(chart.outcomes[check.id]?.state) ||
        (chart.outcomes[check.id]?.state === limited && chart.outcomes[check.id].note),
        "Missing outcome or unqualified limitation for " + chart.id + "/" + check.id)
    }
  }
  assert.equal(ids.size, charts.length, "Duplicate chart profile")
  for (const component of suggested.keys()) assert(charts.some(c => c.component === component), "Missing suggestion " + component)
  for (const { id } of capabilities.charts) assert(ids.has(id), "Missing intent candidate " + id)
  for (const key of comparisonsByChart.keys()) assert(ids.has(key), "Missing atlas chart " + key)
  for (const [, mount, component] of frameworkCharts) assert(charts.some(c => c.mount === mount), "Missing adapter " + component)
  for (const { path } of pages.filter(p => p.path.startsWith("/charts/"))) {
    assert.equal(charts.filter(c => c.href === path).length, 1, "Report needs exactly one entry for " + path)
  }
  return {
    version: 1,
    migration,
    scope: "V4 experiment · Ratings describe this checkout’s contracts and checks. They do not certify a release or a CI run.",
    methods: { registry: "Registry", example: "Computed example", review: "Source review", consumer: "Consumer test" },
    states: { met: "Met", limited: "Limited", gap: "Gap", unknown: "Unverified", na: "Not applicable" },
    groups: rubric.map(({ checks, ...group }) => ({ ...group, checks: checks.map(({ assess, ...check }) => check) })),
    frames: frames.map(({ id, question }) => ({ id, question })), charts
  }
}
