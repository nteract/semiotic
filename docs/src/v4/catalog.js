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
    title: "Example gallery",
    path: "/catalog/examples",
    description: "Explore complete visualizations and their source code.",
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
  "semantic-frames": "Frame membership and proof rules",
  "frame-combinations": "What the frame combinations cover",
  animation: "Animation and streaming encodings",
  annotations: "Annotations and placement",
  "annotation-frames": "Network and physics annotations",
  "animation-research": "Animation research and migration",
  "chart-updates": "Data and push updates",
  "line-ingestion": "Event time and windows on a line chart",
  "browser-host": "Browser scatter host",
  "static-chart": "Line and bar charts",
  "network-author": "Network layout controls",
  "physics-frame": "Physics layouts",
  "axis-labels": "Axis tick labels",
  "v3-react-profile": "V3 React compatibility",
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
  "network-optimality": "Network optimization",
  "process-optimality": "Process Sankey optimization",
  "circular-optimality": "Circular layout optimization",
  "disk-clearance-optimality": "Disk clearance",
  "ordered-network-optimality": "Ordered network layouts",
  "layered-and-shelf-optimality": "Layered and shelf layouts",
  "treemap-optimality": "Treemap optimization",
}
export const nativeGuides = Object.entries(contracts).map(([slug, title]) => ({
  path: "/v4/reference/" + slug,
  title,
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
  wordcloud: "Text",
  physics: "Physics",
  value: "Value",
}
const corePages = [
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
  if (!byPath.has(page.path))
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
  if (node.path && node.path !== "/" && !Object.hasOwn(chartRedirects, node.path))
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
add({
  path: "/dev/physics-frame",
  title: "Physics frame sandbox",
  section: "patterns",
  family: "Playground",
})
for (const [oldPath, configuration] of Object.entries(chartRedirects)) {
  const page = byPath.get(configuration.split("#")[0])
  const title = oldPath.slice("/charts/".length).replaceAll("-", " ")
  const aliases = oldPath === "/charts/realtime-histogram"
    ? [title, "temporal histogram", "realtime temporal histogram"]
    : [title]
  page.searchTerms = aliases.flatMap((name) => [name, name.replaceAll(" ", "")]).join(" ")
}
export const pages = [...byPath.values()]
export const families = navData
  .find((node) => node.path === "/charts")
  .children.map((node) => ({
    id: node.category,
    title: libraryFamilies[node.category] || node.title,
    count: node.children.filter(({ path }) => byPath.has(path)).length,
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
