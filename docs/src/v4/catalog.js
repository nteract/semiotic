import { archiveOnly } from "./archive.js"
import navData from "../components/navData.js"
import { EXAMPLE_DEFINITIONS } from "../pages/examples/exampleDefinitions.js"
import { chartSupport } from "./chartSupport.js"
import { getFeatureSupport } from "./featureSupport.js"

export const sections = [
  {
    id: "charts",
    title: "Chart library",
    path: "/catalog/charts",
    description: "Browse chart types by the kind of data you want to show.",
  },
  {
    id: "guides",
    title: "Guides",
    path: "/catalog/guides",
    description: "Work through data, interaction, styling and accessible chart design.",
  },
  {
    id: "examples",
    title: "Examples",
    path: "/catalog/examples",
    description: "Interactive stories built with Semiotic 4, followed by the Semiotic 3 gallery.",
  },
  {
    id: "patterns",
    title: "Recipes & playgrounds",
    path: "/catalog/patterns",
    description: "Adapt a worked pattern or experiment with chart settings.",
  },
  {
    id: "reference",
    title: "API & contracts",
    path: "/catalog/reference",
    description: "Look up frame APIs, data formats, delivery options and layout guarantees.",
  },
]

const contracts = {
  "api-boundaries": "Choosing a Semiotic 4 API",
  "custom-charts": "Custom charts and network layouts",
  "geo-frame": "GeoFrame and geographic charts",
  insights: "Recommending an insight for a reader",
  "visual-literacy": "Helping readers learn to see more",
  "record-views": "Follow a record across five views",
  "chart-metaphors": "Which chart can teach another?",
  continuity: "Following the same records across charts",
  "chart-communication": "Chart answers, grounded annotations and portable views",
  intent: "Reader intent, priorities and chart recommendation",
  "semantic-frames": "Frame membership and proof rules",
  "semantic-scene": "Accessible tables, keyboard navigation and render evidence",
  "native-delivery": "Native rendering, notebook wheels and offline embeds",
  "stream-primitives": "Retention, rollback and worker lifecycles",
  interaction: "Hit testing, brushes and linked identity",
  tooltip: "Tooltip placement and dismissal",
  "temporal-stability": "Measuring layout change between frames",
  "frame-combinations": "What the frame combinations cover",
  animation: "Animation and streaming encodings",
  "motion-annotations": "Reading motion in a still chart",
  annotations: "Annotations and placement",
  "annotation-frames": "Network and physics annotations",
  "animation-research": "Animation research and migration",
  "chart-updates": "Data and push updates",
  "chart-solvers": "Chart geometry and Canvas mounts",
  "chart-furniture": "Axes, legends, themes and chart state on every mount",
  "chart-sizes": "Sizes that follow the plot, and the sparkline mode",
  "line-ingestion": "Event time and windows on a line chart",
  rendering: "Canvas-first rendering",
  "browser-host": "Browser scatter host",
  "static-chart": "Line and bar charts",
  adapters: "Build a framework adapter",
  "host-core": "Keys, errors and updates shared by the browser hosts",
  theming: "Themes and style rules",
  "network-author": "Network layout controls",
  "physics-frame": "Physics charts",
  "axis-labels": "Axis tick labels",
  "v3-react-profile": "Migrating V3 props to JavaScript or React",
  "migration-measurements": "Dashboard performance after migration",
  "compiled-snapshot": "Compile a scatter snapshot",
  "snapshot-player": "Play a compiled snapshot",
  "snapshot-body": "Snapshot contents",
  "live-scatter": "Live scatter protocol",
  "native-scatter": "Native scatter engine",
  "scatter-coordinates": "Scatter coordinates",
  "retention-v1": "Data retention",
  "network-layout": "Network layout model",
  "network-families": "Network families",
  "network-returns": "Circular Sankey returns",
  "formal-claims": "What the proofs cover",
  limits: "Size limits and what happens past them",
  "network-optimality": "Network optimization",
  "process-optimality": "Process Sankey optimization",
  "circular-optimality": "Circular layout optimization",
  "disk-clearance-optimality": "Disk clearance",
  "ordered-network-optimality": "Ordered network layouts",
  "layered-and-shelf-optimality": "Layered and shelf layouts",
  "treemap-adaptive": "Finding the smallest share",
  "treemap-optimality": "Treemap optimization",
}
const guideDescriptions = {
  "api-boundaries": "Choose where to put data, appearance and interaction. Move a preview chart to the current API.",
  "v3-react-profile": "Translate existing chart props for ten families and check the resulting readings.",
  "migration-measurements": "Compare download size, time to inspect a new point and memory after disposal across three browsers.",
  "custom-charts": "Place a graph, draw custom nodes and edges and link each shipment to a second view. Use the same accessors with numeric and categorical plots.",
  "treemap-adaptive": "Compare binary, strip and windmill treemaps under two priorities. See why the smallest leaf changes shape.",
  "geo-frame": "Project GeoJSON, points and routes together. Pan and zoom a live map, join area data, add XYZ tiles or compare radial travel costs.",
  insights: "Try a network puzzle, find the smallest set of views that preserves an answer and discover rate reversals, steps, repeating cycles, series that trade places, blocks of neighboring regions and other patterns in a table.",
  "visual-literacy": "Design for attention, visual learning, trustworthy encodings and memory. Share evidence between annotations, data marks and nested layouts.",
  "record-views": "Compare a matrix, network, intersections, measurements and journeys. Follow a pin through a roster change and choose the next view.",
  "chart-metaphors": "Compare charts as metaphors. Explore which questions survive, which require both charts and which need a new observation.",
  continuity: "Pin a group, follow it through a stream and see which marks can still represent it without adding anyone else.",
  "chart-communication": "Ask whether any or all samples in a line window crossed a threshold, compare readings and follow the citations back to the chart.",
  "motion-annotations": "Compare speed, velocity, paths and torque at rest. Find the smallest drawing that answers a question, then replay a recorded path on demand.",
  animation: "Set per-mark timing, sweep a chart into view, sequence exits and wait for a transition to finish.",
  "axis-labels": "Choose numeric tick values on mounted charts or measure a custom axis with landmarks, rotation and required endpoints.",
  intent: "Choose a chart under uncertainty, find the most useful next question and see how a required observation changes the choice.",
  "semantic-scene": "Inspect accessible tables, keyboard neighbors, omitted rows and AI render evidence for line, bar and scatter charts.",
  "native-delivery": "Download the preview for native SVG, Python notebooks in Jupyter and nteract, offline HTML snapshots or a local MCP container.",
  "stream-primitives": "Use bounded retention, roll back rejected network or physics pushes and manage worker frames.",
  interaction: "Share selection by source ID, snap a brush to bin edges and hit-test scatter marks.",
  tooltip: "Place a tooltip beside a source mark, animate the first hover in a run and dismiss a reading with Escape.",
  "chart-furniture": "Choose numeric ticks on chart-feeds mounts, format labels, theme marks and observe hover, focus and selection. Check which options each chart accepts.",
  "chart-sizes": "Draw any chart at any size with radii and strokes that fit its plot, read what was fitted and what had no room, and set a chart inside a line of text with the sparkline mode.",
  rendering: "See which surface draws marks, motion, annotations and decoration, how browser mounts choose Canvas, and where SVG reference and file output are available.",
  adapters: "Attach a chart in Svelte or a custom element and learn the lifecycle for supporting another environment.",
  "host-core": "Use the same keys, tab stop, tooltip, error type and in-place updates in scatter, line, bar, histogram, heatmap and waterfall charts, the snapshot player and the React, Vue and Angular adapters.",
  theming: "Theme line, bar, scatter, histogram, heatmap and waterfall charts with presets, tokens and modes, let page CSS restyle SVG line, bar and scatter charts, and style individual records with rules.",
  "temporal-stability": "Measure movement, area changes and coincident readings across mounted charts.",
  "formal-claims": "See what is proved for a stated model, what is checked for one result, what is only tested, and whether the pinned certification still stands.",
  limits: "Look up every cap on input, output and search work, and whether a request past it is refused, answered by a cheaper method, truncated or paged.",
}
export const nativeGuides = Object.entries(contracts).map(([slug, title]) => ({
  path: "/v4/reference/" + slug,
  title,
  description: guideDescriptions[slug],
  section: "reference",
  family: "V4 contracts",
  source: "experiments/semiotic-4/contracts/" + slug + ".md",
  support: { status: "available" },
}))

// The archived route identifies the chart configuration a v3 reader was using.
export const chartRedirects = {
  "/charts/realtime-histogram": "/charts/histogram#time-bins",
  "/charts/realtime-heatmap": "/charts/heatmap#binned-counts",
  "/charts/realtime-line-chart": "/charts/line-chart#time-series",
  "/charts/realtime-waterfall-chart": "/charts/waterfall-chart#running-balance",
  "/charts/realtime-swarm-chart": "/charts/scatterplot#time-and-value",
}

export const playgroundRedirects = {
  "/playground/realtime-line-chart": "/playground/line-chart",
  "/playground/realtime-bar-chart": "/charts/histogram#time-bins",
  "/playground/streaming-sankey": "/playground/sankey-diagram",
}

const chartUpdateQueries = {
  "/charts/histogram": "chart=histogram&bin=time",
  "/charts/heatmap": "chart=heatmap",
  "/charts/line-chart": "chart=line",
  "/charts/waterfall-chart": "chart=waterfall&x=time",
  "/charts/scatterplot": "chart=scatterplot",
}

export function chartUpdateExample(path) {
  const query = chartUpdateQueries[path]
  return query && "/v4-examples/chart-updates/index.html?" + query
}

export const playgroundLinks = {
  "/playground/line-chart": [
    ["Line with initial data and pushes", chartUpdateExample("/charts/line-chart")],
    ["Waterfall with initial data and pushes", chartUpdateExample("/charts/waterfall-chart")],
    ["Archived v3 line and waterfall playground", "/v3/playground/realtime-line-chart"],
  ],
  "/charts/histogram": [
    ["Time-binned histogram playground", chartUpdateExample("/charts/histogram")],
    ["Time and value scatterplot playground", chartUpdateExample("/charts/scatterplot")],
    ["Archived v3 histogram and scatterplot playground", "/v3/playground/realtime-bar-chart"],
  ],
  "/playground/sankey-diagram": [
    ["Inspect the native Sankey layout", "/v4/frames#shipments"],
    ["Push nodes and edges to a v4 network", "/v4/reference/chart-updates"],
    ["Archived v3 Sankey playback controls", "/v3/playground/streaming-sankey"],
  ],
}

export function chartConfigurations(profiles, path) {
  if (!profiles[path]) return []
  return [
    [path, profiles[path]],
    ...Object.entries(profiles).filter(([href]) => href.startsWith(path + "#")),
  ]
}

const libraryFamilies = {
  xy: "XY & time",
  categorical: "Categorical",
  network: "Network",
  geo: "Geographic",
  wordcloud: "Text and Values",
  physics: "Physics",
  value: "Text and Values",
}
export const runtimeDashboard = {
  path: "/v4/examples/runtime-dashboard",
  title: "Runtime dashboard",
  description: "Run a bindery shift in ten environments. Stream orders through a process Sankey and brush batch sizes to follow the same transfers across views.",
  searchTerms: "JavaScript React Vue Angular Svelte web components Python Rust Node MCP linked brushing streaming",
  section: "examples",
  family: "Semiotic 4 stories",
  support: {
    status: "available",
    available: "Six live browser hosts and four build-time native renders use the same transfer records.",
    related: { label: "Build a framework adapter", href: "/v4/reference/adapters" }
  }
}
export const chartChoice = {
  path: "/v4/examples/chart-choice",
  title: "What’s a question worth?",
  description: "Choose a chart for bike trips. See how a reader’s goal changes the recommendation and how to describe that goal in code.",
  searchTerms: "network comparative advantage intent chart suggestion recommendation decision minimax regret opportunity cost economics",
  section: "examples",
  family: "Semiotic 4 stories",
  support: {
    status: "available",
    available: "Explore how different charts answer the same question. Preview alternatives and compare their scores.",
    related: { label: "Chart suggestion", href: "/v4/reference/intent" }
  }
}
export const hierarchyStory = {
  path: "/v4/examples/learning-hierarchy",
  title: "Learning to see a hierarchy",
  description: "Follow one variety of pear from a ranked bar into a treemap. Turn the arrows into a chart and find out why one extra crate can move a whole market.",
  searchTerms: "fruit orchard treemap annotations arrows layout stability hierarchy stacked bars memory visual literacy",
  section: "examples",
  family: "Semiotic 4 stories",
  support: {
    status: "available",
    available: "Shared readings drive the bars, stacks, arrows and treemap. Compare a fresh layout with one that reuses previous cuts within a stated shape allowance.",
    related: { label: "Visual literacy", href: "/v4/reference/visual-literacy" }
  }
}
export const ferryStory = {
  path: "/v4/examples/the-ferry-paradox",
  title: "The ferry paradox",
  description: "Find out how a ferry line can lead on each route and still fall behind overall. Explore how the reader’s priorities change the chart.",
  searchTerms: "Simpson reversal weighted average rates literacy insight arrangement readers story recommendation",
  section: "examples",
  family: "Semiotic 4 stories",
  support: {
    status: "available",
    available: "Change the reader’s priorities, recall and chart skills across four visits. Hold the logbook fixed and try a common route mix.",
    related: { label: "Insight recommendations", href: "/v4/reference/insights" }
  }
}
export const stackStory = {
  path: "/v4/examples/what-the-stacks-forgot",
  title: "What the stacks forgot",
  description: "Open up two stacked bars to find a Sankey. Reroute 100 library books, keep the bars still and discover the one number that restores all four ribbons.",
  searchTerms: "chart metaphor analogy comparison flow stacked bar library annotations proof compareViews",
  section: "examples",
  family: "Semiotic 4 stories",
  support: {
    status: "available",
    available: "Compare branch totals and book routes, then test three annotations against all four routes.",
    related: { label: "Observation continuity", href: "/v4/reference/continuity" }
  }
}
export const nativeExamples = [chartChoice, hierarchyStory, ferryStory, stackStory, runtimeDashboard]
export const dataTable = {
  path: "/v4/charts/data-table",
  title: "Data Table",
  description: "Sort rows, inspect column distributions and trends, and show comparisons inside cells.",
  section: "charts",
  family: libraryFamilies.value,
  support: { status: "available", available: "React data table with keyboard-accessible column summaries." }
}
const corePages = [
  dataTable,
  ...nativeExamples,
  {
    path: "/v4/frames",
    title: "Frames",
    description:
      "Find charts that share a way of reading data and see which layers support each frame.",
    section: "guides",
    family: "Getting started",
    support: { status: "available" },
  },
  {
    path: "/v4/quickstart",
    title: "Quickstart",
    section: "guides",
    family: "Getting started",
    support: { status: "available" },
  },
  {
    path: "/v4/report-card",
    title: "Chart report card",
    description: "Compare chart capabilities and inspect the evidence for access, intent, AI, MCP, rendering and more.",
    section: "guides",
    family: "Getting started",
    support: { status: "available" },
  },
  {
    path: "/v4/status",
    title: "Implementation status",
    section: "guides",
    family: "Getting started",
    support: { status: "available" },
  },
  ...nativeGuides,
]
const byPath = new Map(corePages.map((page) => [page.path, page]))
function add(page) {
  if (!archiveOnly.has(page.path) && !byPath.has(page.path))
    byPath.set(page.path, {
      ...page,
      support: chartSupport[page.path] ?? getFeatureSupport(page.path),
    })
}
function sectionOf(path) {
  if (path === "/charts" || path.startsWith("/charts/")) return "charts"
  if (path === "/examples" || path.startsWith("/examples/") || path === "/blog") return "examples"
  if (/^\/(cookbook|recipes|playground)(\/|$)/.test(path)) return "patterns"
  if (
    /^\/(api|frames|artifacts|interoperability|intelligence|server)(\/|$)/.test(path) ||
    path === "/using-ssr"
  )
    return "reference"
  return "guides"
}
function visit(node, family) {
  const group = libraryFamilies[node.category] || family
  if (node.path && node.path !== "/" && !Object.hasOwn(chartRedirects, node.path) && !Object.hasOwn(playgroundRedirects, node.path))
    add({
      path: node.path,
      title: node.path === "/frames" ? "Semiotic 3 frame components" : node.title,
      section: sectionOf(node.path),
      family: group,
    })
  node.children?.forEach((child) => visit(child, group))
}
navData.forEach((node) => visit(node, node.title))
for (const example of EXAMPLE_DEFINITIONS) {
  // The gallery registry also includes examples beyond the shorter v3 sidebar.
  byPath.delete(example.path)
  add({
    path: example.path,
    title: example.title,
    section: "examples",
    family: "Worked examples",
    description: example.description,
  })
}
add({ path: "/blog", title: "Semiotic blog", section: "examples", family: "Articles" })
add({
  path: "/features/small-multiples",
  title: "Small multiples",
  section: "guides",
  family: "Features",
})
for (const [oldPath, configuration] of Object.entries({ ...chartRedirects, ...playgroundRedirects })) {
  const page = byPath.get(configuration.split("#")[0])
  const title = oldPath.split("/").at(-1).replaceAll("-", " ")
  const aliases = oldPath === "/charts/realtime-histogram"
    ? [title, "temporal histogram", "realtime temporal histogram"]
    : [title]
  page.searchTerms = [page.searchTerms, ...aliases.flatMap((name) => [name, name.replaceAll(" ", "")])].filter(Boolean).join(" ")
}
export const pages = [...byPath.values()]
export const families = navData
  .find((node) => node.path === "/charts")
  .children.filter(node => node.category !== "wordcloud").map((node) => ({
    id: node.category,
    title: libraryFamilies[node.category] || node.title,
    count: pages.filter(p => p.section === "charts" && p.family === libraryFamilies[node.category]).length,
  }))
export const pageByPath = new Map(pages.map((page) => [page.path, page]))
export const statusLabels = {
  available: "Available in v4",
  partial: "Partial in v4",
  planned: "V3 only",
}
export const sourceUrl = (path) =>
  "https://github.com/nteract/semiotic/blob/experiment/semiotic-4-rust-lean/" +
  path.split("/").map(encodeURIComponent).join("/")
