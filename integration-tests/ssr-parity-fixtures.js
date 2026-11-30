// Portable seeds are shared with source-renderer contracts. See
// consumer-contracts/manifest.json for provenance and behavioral expectations.
// The Vite adapter converts these static JSON requires into imports.
const consumerSeed0 = require("../consumer-contracts/fixtures/bar-axis-exact.json")
const consumerSeed1 = require("../consumer-contracts/fixtures/line-mixed-area.json")
const consumerSeed2 = require("../consumer-contracts/fixtures/area-semantic-gradient.json")
const consumerSeed3 = require("../consumer-contracts/fixtures/line-band.json")
const consumerSeed4 = require("../consumer-contracts/fixtures/pie-start-angle.json")
const consumerSeed5 = require("../consumer-contracts/fixtures/donut-start-angle.json")
const consumerSeed6 = require("../consumer-contracts/fixtures/swimlane-value-extent.json")
const consumerSeed7 = require("../consumer-contracts/fixtures/line-vertical-bands.json")
const consumerSeed8 = require("../consumer-contracts/fixtures/line-bottom-legend-axis-gutter.json")

const consumerSeeds = {
  "bar-axis-exact": consumerSeed0,
  "line-mixed-area": consumerSeed1,
  "area-semantic-gradient": consumerSeed2,
  "line-band": consumerSeed3,
  "pie-start-angle": consumerSeed4,
  "donut-start-angle": consumerSeed5,
  "swimlane-value-extent": consumerSeed6,
  "line-vertical-bands": consumerSeed7,
  "line-bottom-legend-axis-gutter": consumerSeed8,
}

// Shared SSR/CSR parity fixtures.
//
// The Playwright spec uses these props for `renderChart(component, props)`;
// the browser fixture renders the same component+props through the live HOC.
// Keep this module React-light: callers pass their React instance so graphics
// fixtures can create React nodes without coupling this file to either the
// browser bundle or Playwright's Node runtime.

const xyData = [
  { x: 0, y: 1 },
  { x: 1, y: 4 },
  { x: 2, y: 2 },
  { x: 3, y: 5 },
  { x: 4, y: 3 },
]

const groupedXyData = [
  { x: 0, y: 10, series: "A" },
  { x: 1, y: 14, series: "A" },
  { x: 2, y: 12, series: "A" },
  { x: 3, y: 18, series: "A" },
  { x: 0, y: 6, series: "B" },
  { x: 1, y: 8, series: "B" },
  { x: 2, y: 13, series: "B" },
  { x: 3, y: 11, series: "B" },
]

// BumpChart: four teams whose ranks cross over three periods, so both the
// line and ribbon (area) modes exercise real crossings + magnitude spread.
const bumpData = [
  { period: "Q1", team: "North", score: 42 },
  { period: "Q1", team: "South", score: 38 },
  { period: "Q1", team: "East", score: 51 },
  { period: "Q1", team: "West", score: 29 },
  { period: "Q2", team: "North", score: 46 },
  { period: "Q2", team: "South", score: 50 },
  { period: "Q2", team: "East", score: 48 },
  { period: "Q2", team: "West", score: 35 },
  { period: "Q3", team: "North", score: 61 },
  { period: "Q3", team: "South", score: 47 },
  { period: "Q3", team: "East", score: 52 },
  { period: "Q3", team: "West", score: 54 },
]

const bumpLongNames = {
  North: "Northern Territories",
  South: "Southern Highlands Region",
  East: "Eastern Seaboard",
  West: "Western Plains",
}

// Minute bins on epoch-millisecond times, labeled by an index-aware format
// (a full first label, short ones after it) the way `adaptiveTimeTicks` does.
// The server used to thin these ticks more densely than the browser.
const epochHistogramStart = 1_700_000_000_000
const epochHistogramData = Array.from({ length: 20 }, (_value, i) => ({
  timestamp: epochHistogramStart + i * 60000,
  value: 50 + Math.round(Math.sin(i / 3) * 30),
}))
function contextTimeTickFormat(value, index) {
  const date = new Date(Number(value))
  const minutes = String(date.getUTCMinutes()).padStart(2, "0")
  return index === 0
    ? `${date.toISOString().slice(0, 10)} ${String(date.getUTCHours()).padStart(2, "0")}:${minutes}`
    : `:${minutes}`
}

const temporalHistogramData = [
  { time: 0, value: 5, kind: "Errors" },
  { time: 350, value: 7, kind: "Warnings" },
  { time: 1200, value: 4, kind: "Errors" },
  { time: 1850, value: 6, kind: "Warnings" },
  { time: 2600, value: 8, kind: "Errors" },
]

const bubbleData = [
  { x: 1, y: 4, size: 12, category: "Alpha" },
  { x: 2, y: 7, size: 22, category: "Beta" },
  { x: 3, y: 5, size: 16, category: "Alpha" },
  { x: 4, y: 9, size: 28, category: "Gamma" },
]

const candlestickData = [
  { day: 1, open: 12, high: 18, low: 10, close: 16 },
  { day: 2, open: 16, high: 20, low: 14, close: 15 },
  { day: 3, open: 15, high: 24, low: 13, close: 22 },
  { day: 4, open: 22, high: 26, low: 19, close: 21 },
]

const connectedScatterData = [
  { x: 10, y: 20, order: 1 },
  { x: 20, y: 42, order: 2 },
  { x: 32, y: 34, order: 3 },
  { x: 42, y: 62, order: 4 },
  { x: 54, y: 48, order: 5 },
]

const differenceData = [
  { x: 0, actual: 12, target: 10 },
  { x: 1, actual: 14, target: 16 },
  { x: 2, actual: 19, target: 15 },
  { x: 3, actual: 17, target: 18 },
  { x: 4, actual: 23, target: 20 },
]

const scatterplotMatrixData = [
  { speed: 8, power: 4, range: 6, kind: "Alpha" },
  { speed: 5, power: 7, range: 4, kind: "Beta" },
  { speed: 9, power: 6, range: 8, kind: "Alpha" },
  { speed: 3, power: 8, range: 2, kind: "Beta" },
]

const chainReactionTasks = [
  { id: "brief", label: "Brief", lane: "Product", dependencies: [], status: "done", completed: 1, progress: 1 },
  { id: "privacy", label: "Privacy review", lane: "Product", dependencies: ["brief"], status: "blocked", blocker: "Legal", progress: 0.8 },
  { id: "schema", label: "Schema", lane: "Data", dependencies: ["privacy"], status: "waiting", progress: 0.25 },
  { id: "ingest", label: "Ingest", lane: "Data", dependencies: ["schema"], status: "waiting", progress: 0 },
]

const heatmapData = [
  { xBin: "A", yBin: "Q1", value: 12 },
  { xBin: "B", yBin: "Q1", value: 19 },
  { xBin: "C", yBin: "Q1", value: 6 },
  { xBin: "A", yBin: "Q2", value: 22 },
  { xBin: "B", yBin: "Q2", value: 9 },
  { xBin: "C", yBin: "Q2", value: 31 },
  { xBin: "A", yBin: "Q3", value: 8 },
  { xBin: "B", yBin: "Q3", value: 27 },
  { xBin: "C", yBin: "Q3", value: 14 },
]

function denseNumericHeatmapData(n = 70) {
  const rows = []
  for (let x = 0; x < n; x++) {
    for (let y = 0; y < n; y++) {
      rows.push({ x, y, value: (x * 3 + y) % 17 })
    }
  }
  return rows
}

const radarData = [
  { name: "Alpha", attribute: "speed", value: 80 },
  { name: "Alpha", attribute: "power", value: 55 },
  { name: "Alpha", attribute: "range", value: 40 },
  { name: "Alpha", attribute: "armor", value: 30 },
  { name: "Beta", attribute: "speed", value: 45 },
  { name: "Beta", attribute: "power", value: 75 },
  { name: "Beta", attribute: "range", value: 60 },
  { name: "Beta", attribute: "armor", value: 70 },
]

const waterfallData = [
  { step: "Opening", value: 120 },
  { step: "New sales", value: 45 },
  { step: "Returns", value: -18 },
  { step: "Discounts", value: -12 },
  { step: "Other", value: 8 },
]

const multiAxisData = [
  { x: 0, temp: 20, humidity: 40 },
  { x: 1, temp: 22, humidity: 55 },
  { x: 2, temp: 18, humidity: 60 },
  { x: 3, temp: 24, humidity: 48 },
]

const cartogramPoints = [
  { id: "Alpha", lon: 0, lat: 45, cost: 0 },
  { id: "Beta", lon: 20, lat: 55, cost: 60 },
  { id: "Gamma", lon: -5, lat: 50, cost: 45 },
  { id: "Delta", lon: 15, lat: 42, cost: 20 },
]

const quadrantData = [
  { x: 20, y: 80, segment: "risk" },
  { x: 70, y: 85, segment: "growth" },
  { x: 75, y: 30, segment: "watch" },
  { x: 30, y: 25, segment: "low" },
  { x: 55, y: 50, segment: "center" },
]

const categoryData = [
  { region: "AMER", value: 42 },
  { region: "EMEA", value: 33 },
  { region: "APAC", value: 51 },
]

const groupedCategoryData = [
  { region: "AMER", segment: "Enterprise", value: 26 },
  { region: "AMER", segment: "SMB", value: 16 },
  { region: "EMEA", segment: "Enterprise", value: 18 },
  { region: "EMEA", segment: "SMB", value: 15 },
  { region: "APAC", segment: "Enterprise", value: 28 },
  { region: "APAC", segment: "SMB", value: 23 },
]

const funnelData = [
  { step: "Visited", value: 100 },
  { step: "Activated", value: 52 },
  { step: "Paid", value: 24 },
]

const likertLevels = ["Strongly Disagree", "Disagree", "Neutral", "Agree", "Strongly Agree"]
const likertData = [
  { question: "Clarity", level: "Strongly Disagree", value: 4 },
  { question: "Clarity", level: "Disagree", value: 8 },
  { question: "Clarity", level: "Neutral", value: 12 },
  { question: "Clarity", level: "Agree", value: 28 },
  { question: "Clarity", level: "Strongly Agree", value: 18 },
  { question: "Trust", level: "Strongly Disagree", value: 6 },
  { question: "Trust", level: "Disagree", value: 10 },
  { question: "Trust", level: "Neutral", value: 16 },
  { question: "Trust", level: "Agree", value: 22 },
  { question: "Trust", level: "Strongly Agree", value: 14 },
]

const swimlaneData = [
  { lane: "Design", phase: "Plan", value: 18 },
  { lane: "Design", phase: "Build", value: 28 },
  { lane: "Engineering", phase: "Plan", value: 14 },
  { lane: "Engineering", phase: "Build", value: 34 },
  { lane: "Research", phase: "Plan", value: 22 },
  { lane: "Research", phase: "Build", value: 19 },
]

const statisticalData = [
  { category: "Alpha", value: 20 },
  { category: "Alpha", value: 24 },
  { category: "Alpha", value: 29 },
  { category: "Alpha", value: 32 },
  { category: "Alpha", value: 38 },
  { category: "Beta", value: 14 },
  { category: "Beta", value: 18 },
  { category: "Beta", value: 22 },
  { category: "Beta", value: 28 },
  { category: "Beta", value: 35 },
  { category: "Gamma", value: 30 },
  { category: "Gamma", value: 33 },
  { category: "Gamma", value: 37 },
  { category: "Gamma", value: 42 },
  { category: "Gamma", value: 47 },
]

const networkNodes = [{ id: "a" }, { id: "b" }, { id: "c" }]
const networkEdges = [
  { source: "a", target: "b", value: 5 },
  { source: "b", target: "c", value: 3 },
]

const chordEdges = [
  { source: "Product", target: "Support", value: 8 },
  { source: "Support", target: "Success", value: 5 },
  { source: "Success", target: "Product", value: 3 },
  { source: "Product", target: "Sales", value: 6 },
]

const hierarchy = {
  name: "root",
  children: [
    { name: "alpha", value: 10 },
    { name: "beta", value: 7 },
    { name: "gamma", value: 4 },
  ],
}

// ProcessSankey fixture: a tiny 4-node temporal flow. Inline timestamps
// (ms since epoch) keep the spec-side mirror byte-identical.
const psNodes = [
  { id: "Alice", category: "Person", xExtent: [1767657600000, 1767657600000] },
  { id: "Bob", category: "Person", xExtent: [1769472000000, 1769472000000] },
  { id: "Eng", category: "Team" },
  { id: "Release", category: "Milestone", xExtent: [1776384000000, 1779494400000] },
]
const psEdges = [
  { id: "alice-eng", source: "Alice", target: "Eng", value: 8, startTime: 1769904000000, endTime: 1771632000000 },
  { id: "bob-eng", source: "Bob", target: "Eng", value: 5, startTime: 1771977600000, endTime: 1774569600000 },
  { id: "eng-rel", source: "Eng", target: "Release", value: 13, startTime: 1776384000000, endTime: 1778889600000 },
]
const psDomain = [1767225600000, 1779494400000]

const geoAreas = [
  {
    type: "Feature",
    properties: { name: "Region A", value: 100 },
    geometry: {
      type: "Polygon",
      coordinates: [[[-10, 40], [10, 40], [10, 50], [-10, 50], [-10, 40]]],
    },
  },
  {
    type: "Feature",
    properties: { name: "Region B", value: 200 },
    geometry: {
      type: "Polygon",
      coordinates: [[[10, 40], [30, 40], [30, 50], [10, 50], [10, 40]]],
    },
  },
  {
    type: "Feature",
    properties: { name: "Region C", value: 150 },
    geometry: {
      type: "Polygon",
      coordinates: [[[-10, 50], [10, 50], [10, 60], [-10, 60], [-10, 50]]],
    },
  },
]

const geoPoints = [
  { city: "Alpha", lon: 0, lat: 45, magnitude: 30 },
  { city: "Beta", lon: 20, lat: 55, magnitude: 60 },
  { city: "Gamma", lon: -5, lat: 50, magnitude: 45 },
  { city: "Delta", lon: 15, lat: 42, magnitude: 20 },
]

const geoFlows = [
  { source: "Alpha", target: "Beta", value: 50 },
  { source: "Alpha", target: "Gamma", value: 30 },
  { source: "Gamma", target: "Delta", value: 25 },
]

function graphicsProps(React) {
  const h = React.createElement
  return {
    backgroundGraphics: h(
      "g",
      null,
      h("rect", {
        x: 0,
        y: 0,
        width: 320,
        height: 150,
        fill: "#fff7ed",
        stroke: "#fb923c",
        strokeWidth: 2,
      }),
      h("text", { x: 10, y: 22, fill: "#9a3412", fontSize: 12 }, "SSR-BG")
    ),
    foregroundGraphics: h(
      "g",
      null,
      h("line", {
        x1: 0,
        y1: 0,
        x2: 320,
        y2: 150,
        stroke: "#7c3aed",
        strokeWidth: 2,
        strokeDasharray: "4 4",
      }),
      h("text", { x: 230, y: 18, fill: "#5b21b6", fontSize: 12 }, "SSR-FG")
    ),
  }
}

const calloutAnnotations = [
  { type: "callout", x: 3, y: 5, label: "Peak", dx: -36, dy: -38, color: "#7c3aed" },
  { type: "text", x: 1, y: 4, label: "Lift", dx: 8, dy: -10, color: "#0f766e" },
]

const deferredAnnotations = [
  { type: "callout", x: 2, y: 2, label: "Deferred context", dx: 24, dy: 38, color: "#0f766e", _annotationDeferred: true },
]

const statusAnnotations = [
  {
    type: "callout",
    x: 1,
    y: 4,
    label: "Contested (?)",
    dx: 34,
    dy: -34,
    color: "#dc2626",
    opacity: 0.7,
    strokeDasharray: "2 3",
    lifecycle: { status: "disputed" },
  },
]

const geoAnnotations = [
  { type: "callout", coordinates: [20, 55], label: "Beta", dx: 24, dy: -24, color: "#7c3aed" },
]

const customWaffleData = [
  { category: "Alpha", value: 42 },
  { category: "Beta", value: 31 },
  { category: "Gamma", value: 17 },
  { category: "Delta", value: 10 },
]

const customIsotypeRows = [
  { id: "amer", region: "North America", share: 34, exactness: "reported" },
  { id: "emea", region: "Europe / Middle East", share: 23, exactness: "estimated" },
  { id: "apac", region: "Asia Pacific", share: 18, exactness: "reported" },
]

const customNetworkNodes = [
  { id: "recipes", label: "Recipes", kind: "server", group: "meaning", x: 0.22, y: 0.52 },
  { id: "audit", label: "Audit", kind: "chip", group: "evidence", x: 0.52, y: 0.24 },
  { id: "reader", label: "Reader", kind: "person", group: "reception", x: 0.78, y: 0.62 },
  { id: "fallback", label: "Fallback", kind: "bolt", group: "access", x: 0.48, y: 0.78 },
]

const customNetworkEdges = [
  { source: "recipes", target: "audit", value: 3, label: "declares" },
  { source: "audit", target: "reader", value: 2, label: "proves" },
  { source: "recipes", target: "fallback", value: 1, label: "requires" },
  { source: "fallback", target: "reader", value: 2, label: "supports" },
]

const transitModeNodes = [
  { id: "alpha", label: "Alpha source", glyph: "A", stationColor: "#8f2d56", lineColor: "#d1495b" },
  { id: "beta", label: "Beta source", glyph: "B", stationColor: "#176b87", lineColor: "#277da1" },
  { id: "gamma", label: "Gamma source", glyph: "G", stationColor: "#527a3b", lineColor: "#43aa8b" },
  { id: "junction", label: "Junction", glyph: "+", stationColor: "#6d4c91" },
  { id: "interchange", label: "Interchange", glyph: "I", stationColor: "#6d4c91", transfer: true },
  { id: "terminal", label: "Terminal", glyph: "T", stationColor: "#315a75" },
]

const transitModeEdges = [
  { source: "alpha", target: "junction" },
  { source: "beta", target: "junction" },
  { source: "junction", target: "interchange" },
  { source: "gamma", target: "interchange" },
  { source: "interchange", target: "terminal" },
]

const lineageHullNodes = [
  { id: "orders", label: "Orders", x: 0, y: -0.75, partition: "topic-source", semantic: "source", subtopologyId: "ingest" },
  { id: "validate", label: "Validate", x: 1, y: -0.75, partition: "processor", semantic: "filter", subtopologyId: "ingest" },
  { id: "customers", label: "Customers", x: 0, y: 0.75, partition: "topic-source", semantic: "source", subtopologyId: "enrich" },
  { id: "join", label: "Join customer", x: 1, y: 0.75, partition: "processor", semantic: "join-this", subtopologyId: "enrich" },
  { id: "aggregate", label: "Aggregate", x: 2, y: 0.45, partition: "processor", semantic: "aggregate", subtopologyId: "enrich" },
  { id: "publish", label: "Publish", x: 2, y: -0.75, partition: "processor", semantic: "sink", subtopologyId: "output" },
  { id: "warehouse", label: "Warehouse", x: 3, y: -0.75, partition: "topic-sink", semantic: "sink", subtopologyId: "output" },
]

const lineageHullEdges = [
  { source: "orders", target: "validate", edgeType: "internal" },
  { source: "customers", target: "join", edgeType: "internal" },
  { source: "validate", target: "aggregate", edgeType: "cross-subtopology" },
  { source: "join", target: "aggregate", edgeType: "internal" },
  { source: "aggregate", target: "publish", edgeType: "cross-subtopology" },
  { source: "publish", target: "warehouse", edgeType: "internal" },
]

// Synthetic journeys exercise a long shared prefix, nested splits, repeated
// vertices, a journey ending at a shared prefix, and an independent root.
function makeMotifBraidProjection() {
  const journeys = [
    { id: "direct", path: ["home", "catalog", "cart", "checkout", "done"],
      control: [100, 85, 60, 35, 10], treatment: [100, 90, 75, 60, 40] },
    { id: "retry", path: ["home", "catalog", "cart", "redirect", "cart", "done"],
      control: [60, 45, 30, 20, 12, 6], treatment: [50, 42, 25, 18, 10, 5] },
    { id: "help", path: ["home", "catalog", "cart", "redirect", "help", "exit"],
      control: [40, 32, 24, 16, 8, 4], treatment: [30, 24, 18, 12, 6, 0] },
    { id: "browse", path: ["home", "catalog"],
      control: [30, 15], treatment: [20, 10] },
    { id: "search", path: ["home", "catalog", "search", "catalog", "cart", "done"],
      control: [45, 35, 25, 20, 15, 10], treatment: [40, 30, 24, 18, 12, 8] },
    { id: "email", path: ["email", "landing", "checkout", "done"],
      control: [25, 20, 15, 10], treatment: [30, 28, 24, 20] },
  ]
  const groups = ["control", "treatment"].flatMap((partition) =>
    journeys.map((journey) => ({
      id: `group:${partition}:${journey.id}`,
      occurrenceId: `${partition}:${journey.id}`,
      partition,
      nodePath: journey.path,
      entityCount: journey[partition][0],
      stepEntityCounts: journey[partition],
      signature: journey.path.join(">"),
    })),
  )
  return {
    atlas: {
      spec: { comparison: { partitions: ["control", "treatment"] } },
      provenance: { sourceRevision: "synthetic-braid-traffic-v1" },
      analysisRevision: "synthetic-braid-traffic-analysis-v1",
    },
    groups,
    signatureOrder: journeys.map((journey) => journey.path.join(">")),
    ribbons: [],
    capsules: [],
    profile: { templates: [], sections: [], cells: [] },
    differences: [],
    prefixForest: { kind: "observed-prefix", rootIds: [], nodes: [], order: [] },
    sceneSeeds: {
      nodes: groups.map((group) => ({
        id: group.id, partition: group.partition, signature: group.signature,
      })),
      edges: [],
    },
  }
}

function makeMotifBraidParityProps(recipes) {
  if (typeof recipes.motifBraidLayout !== "function") {
    throw new Error("recipes.motifBraidLayout is required for the Motif Braid SSR/CSR fixture")
  }
  const braid = makeMotifBraidProjection()
  return {
    nodes: braid.sceneSeeds.nodes,
    edges: braid.sceneSeeds.edges,
    layout: recipes.motifBraidLayout,
    layoutConfig: { braid },
    nodeIDAccessor: "id",
    sourceAccessor: "source",
    targetAccessor: "target",
    colorScheme: Object.fromEntries(braid.signatureOrder.map((signature, index) => [
      signature, ["#4e79a7", "#b75b08", "#39783a", "#8f6091", "#c74749", "#387f7d"][index]
    ])),
    width: 900,
    height: 940,
    margin: { top: 16, right: 16, bottom: 16, left: 16 },
    title: "Synthetic motif braid · traffic at each step",
    description:
      "Six synthetic journey types share steps, split, revisit vertices, or end early. Squares mark each depth; strand widths taper with per-step traffic on one scale across both panels.",
  }
}

const customGeoPoints = [
  { city: "Seattle", lon: -122.3321, lat: 47.6062, group: "north", powerMW: 260 },
  { city: "Denver", lon: -104.9903, lat: 39.7392, group: "central", powerMW: 145 },
  { city: "Chicago", lon: -87.6298, lat: 41.8781, group: "central", powerMW: 225 },
  { city: "Atlanta", lon: -84.388, lat: 33.749, group: "south", powerMW: 90 },
]

function transparentRectNode({ x, y, width, height, datum, id, group }) {
  return {
    type: "rect",
    x,
    y,
    w: width,
    h: height,
    datum,
    group,
    _transitionKey: String(id),
    style: { fill: "rgba(0,0,0,0)", stroke: "rgba(0,0,0,0)", opacity: 0 },
  }
}

function unitizeFixture(value, unit, maxUnits) {
  const full = Math.floor(Math.max(0, value) / unit)
  const remainder = (Math.max(0, value) / unit) - full
  const units = Array.from({ length: Math.min(full, maxUnits) }, (_, index) => ({ index, fraction: 1 }))
  if (remainder > 0 && units.length < maxUnits) {
    units.push({ index: units.length, fraction: remainder })
  }
  return units
}

function makeWaffleLayout(React) {
  const h = React.createElement
  return (ctx) => {
    const totalUnits = ctx.config.unitCount || 100
    const columns = ctx.config.columns || 10
    const gap = ctx.config.gap || 2
    const labelBand = 30
    const rows = Math.ceil(totalUnits / columns)
    const cell = Math.min(
      (ctx.dimensions.width - (columns - 1) * gap) / columns,
      (ctx.dimensions.height - labelBand - (rows - 1) * gap) / rows,
    )
    const total = ctx.data.reduce((sum, d) => sum + Number(d.value || 0), 0) || 1
    const counts = ctx.data.map((d, i) => {
      if (i === ctx.data.length - 1) {
        const used = ctx.data
          .slice(0, -1)
          .reduce((sum, prev) => sum + Math.round((Number(prev.value || 0) / total) * totalUnits), 0)
        return Math.max(0, totalUnits - used)
      }
      return Math.round((Number(d.value || 0) / total) * totalUnits)
    })
    const nodes = []
    let cursor = 0
    ctx.data.forEach((datum, categoryIndex) => {
      const color = ctx.resolveColor(datum.category, datum)
      for (let i = 0; i < counts[categoryIndex]; i++) {
        const unitIndex = cursor + i
        const col = unitIndex % columns
        const row = Math.floor(unitIndex / columns)
        nodes.push({
          type: "rect",
          x: col * (cell + gap),
          y: row * (cell + gap),
          w: cell,
          h: cell,
          datum: {
            ...datum,
            share: Number(datum.value || 0) / total,
            unit: i + 1,
          },
          pointId: `${datum.category}-${i}`,
          style: { fill: color, stroke: "#ffffff", strokeWidth: 0.5, opacity: 0.94 },
        })
      }
      cursor += counts[categoryIndex]
    })
    const overlays = h(
      "g",
      null,
      h("text", { x: 0, y: ctx.dimensions.height - 8, fill: "#334155", fontSize: 12, fontWeight: 700 }, "Custom waffle layout"),
      h("text", { x: ctx.dimensions.width, y: ctx.dimensions.height - 8, fill: "#475569", fontSize: 11, textAnchor: "end" }, `${totalUnits} units`),
    )
    return { nodes, overlays }
  }
}

function makeIsotypeColumnLayout(React, recipes) {
  const h = React.createElement
  const {
    isotypeInk: GLYPH_INK,
    isotypePaper: GLYPH_PAPER,
    isotypeGhost: GLYPH_GHOST,
    isotypeServerGlyph: SERVER_GLYPH,
  } = recipes
  return (ctx) => {
    const signSize = 16
    const rowGap = 4
    const labelWidth = 118
    const unitsPerRow = 10
    const maxShare = Math.max(...ctx.data.map((d) => d.share), 1)
    const nodes = ctx.data.flatMap((row, rowIndex) => {
      const rowTop = rowIndex * (ctx.dimensions.height / ctx.data.length)
      const rowHeight = ctx.dimensions.height / ctx.data.length
      const color = row.exactness === "reported" ? "#2563eb" : "#d97706"
      const units = unitizeFixture(row.share, 2, 40)
      return [
        transparentRectNode({
          x: 0,
          y: rowTop + 4,
          width: ctx.dimensions.width,
          height: rowHeight - 8,
          datum: row,
          id: row.id,
          group: "isotype-region",
        }),
        ...units.map((unit) => ({
          type: "glyph",
          x: labelWidth + (unit.index % unitsPerRow) * (signSize + 2) + signSize / 2,
          y: rowTop + 18 + Math.floor(unit.index / unitsPerRow) * (signSize + rowGap) + signSize,
          size: signSize,
          glyph: SERVER_GLYPH,
          color,
          accent: GLYPH_PAPER,
          fraction: unit.fraction < 1 ? unit.fraction : undefined,
          ghostColor: unit.fraction < 1 ? GLYPH_GHOST : undefined,
          style: {},
          // The visible signs are not the interaction target. The row-level
          // transparent rect above carries the column/row datum.
          datum: null,
        })),
      ]
    })
    return {
      nodes,
      overlays: h(
        "g",
        null,
        ...ctx.data.flatMap((row, rowIndex) => {
          const rowTop = rowIndex * (ctx.dimensions.height / ctx.data.length)
          const rowHeight = ctx.dimensions.height / ctx.data.length
          const color = row.exactness === "reported" ? "#2563eb" : "#d97706"
          const shareWidth = ((ctx.dimensions.width - labelWidth - 24) * row.share) / maxShare
          return [
            h("text", { key: `${row.id}-label`, x: 0, y: rowTop + 22, fill: GLYPH_INK, fontSize: 12, fontWeight: 800 }, row.region.toUpperCase()),
            h("rect", { key: `${row.id}-bar`, x: labelWidth, y: rowTop + rowHeight - 15, width: shareWidth, height: 4, fill: color, opacity: 0.45 }),
            h("text", { key: `${row.id}-share`, x: ctx.dimensions.width - 2, y: rowTop + 22, fill: color, fontSize: 16, fontWeight: 900, textAnchor: "end" }, `${row.exactness === "reported" ? "" : "≈"}${row.share}%`),
          ]
        }),
        h("text", { x: 0, y: ctx.dimensions.height - 3, fill: "#64748b", fontSize: 9, fontWeight: 800 }, "EACH SERVER SIGN = 2% SHARE · PARTIAL SIGNS USE GLYPH FRACTION + GHOST COLOR"),
      ),
    }
  }
}

function edgeEndpointId(endpoint) {
  if (typeof endpoint === "string") return endpoint
  if (endpoint && typeof endpoint === "object") return endpoint.id
  return null
}

function makeGlyphNetworkLayout(React, recipes) {
  const h = React.createElement
  const {
    isotypePaper: GLYPH_PAPER,
    isotypeServerGlyph: SERVER_GLYPH,
    isotypeNetworkGlyphs: NETWORK_GLYPHS,
  } = recipes
  return (ctx) => {
    const positions = new Map()
    ctx.nodes.forEach((node) => {
      const raw = node.data || node
      positions.set(node.id, {
        x: raw.x * ctx.dimensions.width,
        y: raw.y * ctx.dimensions.height,
      })
    })
    const edgePath = (source, target) => {
      const dx = target.x - source.x
      const dy = target.y - source.y
      const bend = Math.max(24, Math.min(70, Math.hypot(dx, dy) * 0.22))
      const c1 = { x: source.x + dx * 0.35, y: source.y - bend + dy * 0.1 }
      const c2 = { x: source.x + dx * 0.65, y: target.y + bend - dy * 0.1 }
      return `M${source.x},${source.y} C${c1.x},${c1.y} ${c2.x},${c2.y} ${target.x},${target.y}`
    }
    const sceneEdges = ctx.edges.map((edge) => {
      const source = positions.get(edgeEndpointId(edge.source))
      const target = positions.get(edgeEndpointId(edge.target))
      if (!source || !target) return null
      return {
        type: "curved",
        pathD: edgePath(source, target),
        datum: edge.data,
        style: { stroke: "#64748b", strokeWidth: Math.max(1.5, (edge.value || 1) * 1.2), fill: "none", opacity: 0.72 },
      }
    }).filter(Boolean)
    const sceneNodes = ctx.nodes.map((node) => {
      const p = positions.get(node.id)
      const raw = node.data || node
      return {
        type: "glyph",
        id: node.id,
        cx: p.x,
        cy: p.y,
        size: raw.kind === "person" ? 32 : 36,
        glyph: NETWORK_GLYPHS[raw.kind] || SERVER_GLYPH,
        color: ctx.resolveColor(raw.group || node.id),
        accent: GLYPH_PAPER,
        datum: raw,
        style: {},
      }
    })
    const labels = ctx.nodes.map((node) => {
      const p = positions.get(node.id)
      return {
        text: node.data?.label || node.id,
        x: p.x,
        y: p.y + 34,
        fontSize: 10,
        fill: "#334155",
        fontWeight: 700,
        anchor: "middle",
      }
    })
    const arrows = ctx.edges.map((edge, index) => {
      const source = positions.get(edgeEndpointId(edge.source))
      const target = positions.get(edgeEndpointId(edge.target))
      if (!source || !target) return null
      const mx = (source.x + target.x) / 2
      const my = (source.y + target.y) / 2
      const angle = Math.atan2(target.y - source.y, target.x - source.x) * 180 / Math.PI
      return h("path", {
        key: `arrow-${index}`,
        d: "M-7 -5 L5 0 L-7 5",
        transform: `translate(${mx} ${my}) rotate(${angle})`,
        fill: "none",
        stroke: "#0f172a",
        strokeWidth: 2,
        strokeLinejoin: "round",
      })
    }).filter(Boolean)
    return {
      sceneNodes,
      sceneEdges,
      labels,
      overlays: h(
        "g",
        null,
        h("rect", { x: 8, y: 8, width: ctx.dimensions.width - 16, height: ctx.dimensions.height - 16, fill: "none", stroke: "#cbd5e1", strokeDasharray: "5 5" }),
        ...arrows,
      ),
    }
  }
}

function makeTransitModesLayout(React, recipes) {
  const h = React.createElement
  const transitLayout = recipes.transitDiagramLayout
  if (typeof transitLayout !== "function") {
    throw new Error("SSR parity fixture requires transitDiagramLayout")
  }
  const modes = ["primary", "compact", "minimap"]
  const shiftPath = (pathD, dx, dy) =>
    pathD.replace(
      /(-?\d*\.?\d+(?:e[+-]?\d+)?),(-?\d*\.?\d+(?:e[+-]?\d+)?)/gi,
      (_, rawX, rawY) => `${Number(rawX) + dx},${Number(rawY) + dy}`,
    )
  const renderStation = ({ station, x, y, radius, interchange, mode }) => {
    const size = radius + (mode === "primary" ? 3 : 1.5)
    return h(
      "g",
      { transform: `translate(${x} ${y})`, "data-transit-glyph": station.id },
      h("rect", {
        x: -size,
        y: -size,
        width: size * 2,
        height: size * 2,
        rx: interchange ? size : 2,
        fill: station.stationColor,
        stroke: "#fff",
        strokeWidth: 1.5,
      }),
      h(
        "text",
        {
          y: 0.5,
          fill: "#fff",
          fontSize: mode === "primary" ? 8 : 6.5,
          fontWeight: 900,
          textAnchor: "middle",
          dominantBaseline: "middle",
        },
        station.glyph,
      ),
    )
  }

  return (ctx) => {
    if (ctx.nodes.length === 0) return { sceneNodes: [], sceneEdges: [] }
    const gap = 12
    const titleHeight = 24
    const panelWidth = (ctx.dimensions.width - gap * (modes.length - 1)) / modes.length
    const panelHeight = ctx.dimensions.height - titleHeight
    const sceneNodes = []
    const sceneEdges = []
    const labels = []
    const overlayGroups = []

    modes.forEach((mode, index) => {
      const dx = index * (panelWidth + gap)
      const result = transitLayout({
        ...ctx,
        dimensions: {
          width: panelWidth,
          height: panelHeight,
          plot: { x: 0, y: 0, width: panelWidth, height: panelHeight },
        },
        config: {
          ...ctx.config,
          mode,
          lineMode: "source-rooted",
          sourceColorAccessor: "lineColor",
          renderStation,
          padding: 24,
          cornerRadius: 7,
          labelFontSize: 9,
        },
      })
      sceneEdges.push(
        ...(result.sceneEdges || []).map((edge) => ({
          ...edge,
          pathD: shiftPath(edge.pathD, dx, titleHeight),
        })),
      )
      sceneNodes.push(
        ...(result.sceneNodes || []).map((node) =>
          "cx" in node
            ? { ...node, cx: node.cx + dx, cy: node.cy + titleHeight }
            : node,
        ),
      )
      labels.push(
        ...(result.labels || []).map((label) => ({
          ...label,
          x: label.x + dx,
          y: label.y + titleHeight,
        })),
      )
      overlayGroups.push(
        h(
          "g",
          { key: mode, "data-transit-mode": mode },
          h("rect", {
            x: dx,
            y: 0,
            width: panelWidth,
            height: ctx.dimensions.height,
            fill: "none",
            stroke: "#cbd5e1",
            strokeDasharray: "4 4",
          }),
          h(
            "text",
            {
              x: dx + panelWidth / 2,
              y: 15,
              fill: "#334155",
              fontSize: 10,
              fontWeight: 900,
              textAnchor: "middle",
            },
            mode.toUpperCase(),
          ),
          result.overlays
            ? h("g", { transform: `translate(${dx} ${titleHeight})` }, result.overlays)
            : null,
        ),
      )
    })

    return {
      sceneNodes,
      sceneEdges,
      labels,
      overlays: h("g", { className: "transit-mode-parity" }, ...overlayGroups),
    }
  }
}

function makeGeoIsotypeLayout(React, recipes) {
  const h = React.createElement
  const {
    isotypePaper: GLYPH_PAPER,
    isotypeGhost: GLYPH_GHOST,
    isotypeServerGlyph: SERVER_GLYPH,
  } = recipes
  return (ctx) => {
    const nodes = ctx.points.flatMap((point) => {
      const [x, y] = ctx.scales.projectedPoint(point.lon, point.lat)
      const units = unitizeFixture(point.powerMW, 100, 4)
      return units.map((unit) => ({
        type: "glyph",
        x: x - ((units.length - 1) * 8) / 2 + unit.index * 8,
        y,
        size: 18,
        glyph: SERVER_GLYPH,
        color: ctx.resolveColor(point.group),
        accent: GLYPH_PAPER,
        fraction: unit.fraction < 1 ? unit.fraction : undefined,
        ghostColor: unit.fraction < 1 ? GLYPH_GHOST : undefined,
        datum: unit.index === 0 ? point : null,
        pointId: `${point.city}-${unit.index}`,
        style: {},
      }))
    })
    const labels = ctx.points.map((point) => {
      const [x, y] = ctx.scales.projectedPoint(point.lon, point.lat)
      return h(
        "g",
        { key: point.city },
        h("line", { x1: x, y1: y - 20, x2: x, y2: y - 6, stroke: "#94a3b8", strokeWidth: 1 }),
        h("text", { x: x + 9, y: y - 18, fill: "#334155", fontSize: 10, fontWeight: 700 }, `${point.city} ${point.powerMW}MW`),
      )
    })
    return {
      nodes,
      overlays: h(
        "g",
        null,
        h("text", { x: 0, y: 13, fill: "#334155", fontSize: 11, fontWeight: 800 }, "Projected geo glyphs · one server sign = 100MW"),
        ...labels,
      ),
    }
  }
}

// ── SSR-fix regression fixtures data ───────────────────────────────────
// Non-round maxima (47) so axisExtent "nice" vs "exact" produce a visibly
// different domain + tick set.
const axisExactLineData = [
  { x: 3, y: 47 },
  { x: 17, y: 23 },
  { x: 29, y: 31 },
]
// symbolBy datasets carry a categorical field distinct enough to yield
// multiple glyph shapes.
const symbolScatterData = [
  { x: 1, y: 4, kind: "Civil" },
  { x: 2, y: 7, kind: "Weather" },
  { x: 3, y: 5, kind: "Civil" },
  { x: 4, y: 9, kind: "Comms" },
  { x: 5, y: 6, kind: "Weather" },
]
// AreaChart value ramp exercised with a value-anchored semanticGradient.
const semanticAreaData = consumerSeeds["area-semantic-gradient"].props.data
// Range/dumbbell: high/low only (no open/close) → CandlestickChart range mode.
const rangeData = [
  { t: 1, high: 80, low: 40 },
  { t: 2, high: 90, low: 50 },
  { t: 3, high: 70, low: 30 },
  { t: 4, high: 100, low: 60 },
  { t: 5, high: 85, low: 45 },
]
// Range + middleAccessor: same high/low dumbbell plus a mean/median middle
// mark that a downstream RangeChart paints via custom svgAnnotationRules.
const rangeMiddleData = [
  { t: 1, high: 80, low: 40, middle: 60 },
  { t: 2, high: 90, low: 50, middle: 72 },
  { t: 3, high: 70, low: 30, middle: 48 },
  { t: 4, high: 100, low: 60, middle: 82 },
  { t: 5, high: 85, low: 45, middle: 66 },
]
// One lane with a solid "used" segment and a hatched "reserved" segment. The
// hatch is a declarative HatchFill descriptor, resolved to a CanvasPattern on
// canvas and an SVG <pattern> in SSR — so the two backends match.
const hatchBarData = [
  { lane: "capacity", phase: "used", value: 55 },
  { lane: "capacity", phase: "reserved", value: 25 },
]
// Fill patterns: a mark keeps its color and lays it down as a lattice of whole
// cells. Canvas and SVG place cells from one layout, so these cases compare the
// two backends cell for cell. Most use a whole-pixel pitch and a dot large
// enough to stay round on canvas, where the two backends draw the same thing.
const FILL_PATTERN_BLUE = "#3366ff"
const FILL_PATTERN_TEAL = "#255f7d"
const FILL_PATTERN_MAGENTA = "#b5446e"
const fillPatternCoarse = { cell: "dot", pitch: 6, size: 4 }
// A quarter-strength fill of each mark's own color under its dots.
const fillPatternTint = { ...fillPatternCoarse, backgroundOpacity: 0.25 }
const fillPatternBars = [
  { month: "Mar", value: 41 },
  { month: "Apr", value: 46 },
  { month: "May", value: 49 },
  { month: "Jun", value: 63, projected: true },
  { month: "Jul", value: 68, projected: true },
]
const fillPatternStackedBars = [
  { month: "Apr", part: "Actual", value: 46 },
  { month: "May", part: "Actual", value: 49 },
  { month: "May", part: "Projected", value: 8 },
  { month: "Jun", part: "Projected", value: 63 },
]
const FILL_PATTERN_NOW = 8
const fillPatternSeries = Array.from({ length: 13 }, (_value, month) => ({
  month,
  value: month <= FILL_PATTERN_NOW ? 18 + month * 4.5 : 54 - (month - FILL_PATTERN_NOW) * 3,
}))
// A projection that wobbles, so the dotted part sits under a visibly curved edge.
const fillPatternCurvedProjection = [54, 44, 58, 42, 52]
const fillPatternCurvedSeries = Array.from({ length: 13 }, (_value, month) => ({
  month,
  value:
    month <= FILL_PATTERN_NOW
      ? 18 + month * 4.5
      : fillPatternCurvedProjection[month - FILL_PATTERN_NOW],
}))
const fillPatternStackedSeries = Array.from({ length: 13 }, (_value, month) => [
  { month, region: "East", value: 30 + month * 1.5 },
  { month, region: "West", value: 22 + month * 2.5 },
]).flat()
const fillPatternSlices = [
  { category: "Booked", value: 52 },
  { category: "Committed", value: 23 },
  { category: "Forecast", value: 25 },
]
const fillPatternHierarchy = {
  name: "root",
  children: [
    { name: "alpha", value: 10, state: "planned" },
    { name: "beta", value: 7, state: "live" },
    { name: "gamma", value: 4, state: "planned" },
  ],
}
const fillPatternPoints = [
  { x: 1, y: 2, kind: "measured" },
  { x: 2, y: 4, kind: "estimated" },
  { x: 3, y: 3, kind: "measured" },
  { x: 4, y: 5, kind: "estimated" },
]
// Data states: one token, a look per mark type. Pending marks pulse on canvas,
// so the spec runs these cases under reduced motion, where canvas draws the
// same still frame as the server.
const dataStateRules = [
  { when: { field: "state", eq: "pending" }, style: { dataState: "pending" } },
  { when: { field: "state", eq: "projected" }, style: { dataState: "projected" } },
]
const dataStateBars = [
  { month: "Mar", value: 41, state: "settled" },
  { month: "Apr", value: 46, state: "settled" },
  { month: "May", value: 49, state: "settled" },
  { month: "Jun", value: 38, state: "pending" },
  { month: "Jul", value: 63, state: "projected" },
  { month: "Aug", value: 68, state: "projected" },
]
const dataStatePoints = [
  { x: 1, y: 2, state: "settled" },
  { x: 2, y: 3, state: "settled" },
  { x: 3, y: 3.6, state: "pending" },
  { x: 4, y: 4.4, state: "projected" },
  { x: 5, y: 5.1, state: "projected" },
]
// A look set unrelated to the defaults, standing in for a consumer's design:
// it proves a theme's dataStates reaches both backends.
const customStateLooks = {
  dataStates: {
    pending: { fill: { fillPattern: { cell: "triangle", pitch: 9, size: 6, opacity: { from: 0.3, to: 1, direction: "down" } }, fillOpacity: 0.15 } },
    projected: { fill: { fillPattern: { cell: "diamond", pitch: 8, size: 5 }, fillOpacity: 0, stroke: "mark", strokeWidth: 2, strokeDasharray: "1 3" } },
  },
}
// A zoned time axis: twelve hours of daily traffic, a recent half hour, an
// estimate ahead.
const ZONE_MINUTE = 60_000
const ZONE_START = Date.UTC(2026, 10, 30, 2, 0)
const ZONE_NOW = ZONE_START + 12 * 60 * ZONE_MINUTE
const zonedReadings = Array.from({ length: 18 * 60 }, (_value, i) => {
  const hours = i / 60
  const bump = Math.exp(-((hours - 13) ** 2) / 6)
  return { time: ZONE_START + i * ZONE_MINUTE, value: 120 + 20 * Math.cos(hours / 3) + 180 * bump + (i % 5) * 2 }
})

// Three adjacent regions, wound clockwise so each is the small area it looks
// like rather than the rest of the globe.
const fillPatternRegion = (name, value, west, south, east, north) => ({
  type: "Feature",
  properties: { name, value },
  geometry: {
    type: "Polygon",
    coordinates: [[[west, south], [west, north], [east, north], [east, south], [west, south]]],
  },
})
const fillPatternGeoAreas = [
  fillPatternRegion("Region A", 100, -30, 20, -5, 50),
  fillPatternRegion("Region B", 200, -5, 20, 25, 50),
  fillPatternRegion("Region C", 150, -30, 50, 25, 65),
]
const fillPatternPictogram = {
  viewBox: [18, 40],
  parts: [{ d: "M9 2a4 4 0 1 1 0 8a4 4 0 0 1 0-8zM3 13h12v13h-2.5v12h-2.6V27H8.1v11H5.5V26H3z" }],
}

// Hierarchy whose leaves carry a categorical `tier`, so `colorBy` must paint
// distinct tiles and `labelMode:"all"` must label every tier.
const tieredHierarchy = {
  name: "All",
  children: [
    {
      name: "Group A",
      children: [
        { name: "Zone 1", children: [
          { name: "item-a1", value: 142, tier: "primary" },
          { name: "item-a2", value: 12, tier: "backup" },
        ] },
        { name: "Zone 3", children: [{ name: "item-a3", value: 64, tier: "primary" }] },
      ],
    },
    { name: "Group B", children: [{ name: "Zone 2", children: [{ name: "item-b1", value: 96, tier: "primary" }] }] },
  ],
}

// A bounded terminal ledger keeps both paths deterministic: renderChart()
// resolves the authored tape to the same explicit snapshot the live HOC uses.
// Bonds are disabled because settled SSR intentionally renders semantic bodies
// and chart chrome rather than replay-only canvas strokes.
const crucibleData = [
  { id: "liberty", label: "Liberty", category: "principle", amount: 2 },
  { id: "order", label: "Order", category: "principle", amount: 1 },
  { id: "security", label: "Security", category: "policy", amount: 1.5 },
  { id: "aside", label: "Aside", category: "residue", amount: 0.5 },
]
const cruciblePhases = [
  { id: "heat", label: "Exchange", duration: 2, motion: "mix" },
  { id: "temper", label: "Resolution", duration: 2, motion: "bind" },
]
const crucibleProducts = [
  {
    id: "civic-alloy",
    label: "Civic alloy",
    category: "synthesis",
    outletId: "argument",
    color: "#B8792D",
  },
]
const crucibleOutlets = [
  { id: "argument", label: "Argument", side: "bottom" },
  { id: "residue", label: "Discarded", side: "left" },
]
const crucibleEvents = [
  {
    id: "form",
    at: { phaseId: "heat", progress: 0.5 },
    effects: [
      {
        type: "combine",
        sourceIds: ["liberty", "order", "security"],
        productId: "civic-alloy",
        complete: false,
      },
    ],
  },
  {
    id: "discard",
    at: { phaseId: "temper", progress: 0.25 },
    effects: [
      {
        type: "eject",
        select: { ids: ["aside"] },
        outletId: "residue",
        reason: "Did not survive the exchange",
      },
    ],
  },
  {
    id: "finish",
    at: { phaseId: "temper", progress: 0.75 },
    effects: [
      {
        type: "complete-product",
        productId: "civic-alloy",
        outletId: "argument",
      },
    ],
  },
]

function makeSsrParityCases(React, recipes = {}) {
  return [
    {
      id: "line",
      component: "LineChart",
      props: { data: xyData, xAccessor: "x", yAccessor: "y", width: 400, height: 200 },
    },
    {
      id: "crucible-terminal-snapshot",
      component: "CrucibleChart",
      props: {
        data: crucibleData,
        phases: cruciblePhases,
        products: crucibleProducts,
        outlets: crucibleOutlets,
        events: crucibleEvents,
        idAccessor: "id",
        labelAccessor: "label",
        categoryAccessor: "category",
        amountAccessor: "amount",
        projection: { groupBy: "outlet", measure: "amount" },
        amountLabel: "mentions",
        playback: "snapshot",
        paused: true,
        showBonds: false,
        seed: 17,
        title: "Debate crucible",
        description: "An authored debate exchange resolved into a civic alloy and discarded residue.",
        width: 640,
        height: 400,
      },
    },
    {
      id: "area",
      component: "AreaChart",
      // A single high-signal fixture covers both scene-to-SVG curve
      // serialization and area-gradient defs. Each once silently degraded to
      // straight/flat SSR marks while the canvas CSR path was correct.
      props: {
        data: xyData,
        xAccessor: "x",
        yAccessor: "y",
        curve: "monotoneX",
        gradientFill: true,
        width: 400,
        height: 220,
      },
    },
    {
      id: "stacked-area",
      component: "StackedAreaChart",
      props: {
        data: groupedXyData,
        xAccessor: "x",
        yAccessor: "y",
        areaBy: "series",
        colorBy: "series",
        width: 420,
        height: 240,
      },
    },
    {
      id: "scatter",
      component: "Scatterplot",
      props: { data: xyData, xAccessor: "x", yAccessor: "y", width: 400, height: 220 },
    },
    {
      id: "bubble",
      component: "BubbleChart",
      props: {
        data: bubbleData,
        xAccessor: "x",
        yAccessor: "y",
        sizeBy: "size",
        colorBy: "category",
        width: 420,
        height: 240,
      },
    },
    {
      id: "candlestick",
      component: "CandlestickChart",
      props: {
        data: candlestickData,
        xAccessor: "day",
        highAccessor: "high",
        lowAccessor: "low",
        openAccessor: "open",
        closeAccessor: "close",
        width: 420,
        height: 240,
      },
    },
    {
      id: "connected-scatter",
      component: "ConnectedScatterplot",
      props: {
        data: connectedScatterData,
        xAccessor: "x",
        yAccessor: "y",
        orderAccessor: "order",
        width: 420,
        height: 240,
      },
    },
    {
      id: "bar",
      component: "BarChart",
      props: { data: categoryData, categoryAccessor: "region", valueAccessor: "value", width: 400, height: 200 },
    },
    {
      // Regression coverage for the SSR gradientFill gap (2026-07): SSR
      // silently dropped `gradientFill` before it reached the scene
      // builder, so the SSR baseline rendered flat bars while CSR showed
      // the gradient. Baselining both sides here means any future
      // regression on either pipeline shows up as a screenshot diff.
      id: "bar-gradient",
      component: "BarChart",
      props: {
        data: categoryData,
        categoryAccessor: "region",
        valueAccessor: "value",
        gradientFill: true,
        width: 400,
        height: 200,
      },
    },
    {
      id: "grouped-bar",
      component: "GroupedBarChart",
      props: {
        data: groupedCategoryData,
        categoryAccessor: "region",
        valueAccessor: "value",
        groupBy: "segment",
        colorBy: "segment",
        width: 420,
        height: 240,
      },
    },
    {
      id: "stacked-bar",
      component: "StackedBarChart",
      props: {
        data: groupedCategoryData,
        categoryAccessor: "region",
        valueAccessor: "value",
        stackBy: "segment",
        colorBy: "segment",
        width: 420,
        height: 240,
      },
    },
    {
      id: "pie",
      component: "PieChart",
      props: { data: categoryData, categoryAccessor: "region", valueAccessor: "value", width: 300, height: 300 },
    },
    {
      id: "donut",
      component: "DonutChart",
      // Explicitly exercise the inner-radius and center-content slots — both
      // are visual SSR/CSR fidelity contracts, not just valid markup.
      props: {
        data: categoryData,
        categoryAccessor: "region",
        valueAccessor: "value",
        innerRadius: 80,
        centerContent: React.createElement("strong", null, "126 total"),
        showLegend: false,
        width: 320,
        height: 320,
      },
    },
    {
      id: "funnel",
      component: "FunnelChart",
      props: { data: funnelData, stepAccessor: "step", valueAccessor: "value", width: 420, height: 240 },
    },
    {
      id: "gauge",
      component: "GaugeChart",
      props: {
        value: 72,
        min: 0,
        max: 100,
        thresholds: [
          { value: 50, color: "#ef4444" },
          { value: 80, color: "#f59e0b" },
          { value: 100, color: "#16a34a" },
        ],
        // A half gauge exposes full-circle centering errors and makes the
        // default value readout easy to review beside its CSR counterpart.
        sweep: 180,
        width: 320,
        height: 260,
      },
    },
    {
      // The gradient band is intentionally a separate parity sheet: it
      // follows a different scene/rendering path from threshold zones, and
      // must preserve its arc-length color stops in both SSR and CSR.
      id: "gauge-gradient",
      component: "GaugeChart",
      props: {
        value: 70,
        min: 0,
        max: 100,
        sweep: 180,
        fillZones: true,
        showNeedle: false,
        backgroundColor: "#d1d5db",
        cornerRadius: 14,
        gradientFill: {
          colorStops: [
            { offset: 0, color: "#ef4444" },
            { offset: 0.5, color: "#f59e0b" },
            { offset: 1, color: "#3b82f6" },
          ],
        },
        width: 320,
        height: 260,
      },
    },
    {
      id: "likert",
      component: "LikertChart",
      props: {
        data: likertData,
        categoryAccessor: "question",
        levelAccessor: "level",
        countAccessor: "value",
        levels: likertLevels,
        width: 460,
        height: 260,
      },
    },
    {
      id: "swimlane",
      component: "SwimlaneChart",
      props: {
        data: swimlaneData,
        categoryAccessor: "lane",
        subcategoryAccessor: "phase",
        valueAccessor: "value",
        colorBy: "phase",
        width: 460,
        height: 260,
      },
    },
    {
      id: "sankey",
      component: "SankeyDiagram",
      props: {
        nodes: networkNodes,
        edges: networkEdges,
        valueAccessor: "value",
        nodeIdAccessor: "id",
        sourceAccessor: "source",
        targetAccessor: "target",
        width: 500,
        height: 300,
      },
    },
    {
      id: "chord",
      component: "ChordDiagram",
      props: {
        edges: chordEdges,
        valueAccessor: "value",
        sourceAccessor: "source",
        targetAccessor: "target",
        width: 420,
        height: 360,
      },
    },
    {
      id: "force-directed",
      component: "ForceDirectedGraph",
      // The browser simulation and synchronous server settle can rotate or
      // reflect an equivalent force layout. Evidence + the composite snapshot
      // gate its structure; coordinate-wise pixel comparison is inappropriate.
      comparison: "structural",
      props: {
        nodes: networkNodes,
        edges: networkEdges,
        nodeIdAccessor: "id",
        sourceAccessor: "source",
        targetAccessor: "target",
        width: 420,
        height: 320,
      },
    },
    {
      id: "treemap",
      component: "Treemap",
      props: { data: hierarchy, childrenAccessor: "children", valueAccessor: "value", width: 500, height: 400 },
    },
    {
      id: "tree",
      component: "TreeDiagram",
      props: { data: hierarchy, childrenAccessor: "children", width: 420, height: 320 },
    },
    {
      id: "circlepack",
      component: "CirclePack",
      props: { data: hierarchy, childrenAccessor: "children", valueAccessor: "value", width: 420, height: 360 },
    },
    {
      id: "orbit",
      component: "OrbitDiagram",
      comparison: "structural",
      props: {
        data: hierarchy,
        childrenAccessor: "children",
        nodeIdAccessor: "name",
        colorByDepth: true,
        showRings: true,
        showLabels: true,
        animated: false,
        width: 420,
        height: 360,
      },
    },
    {
      id: "process-sankey",
      component: "ProcessSankey",
      props: {
        nodes: psNodes,
        edges: psEdges,
        domain: psDomain,
        colorBy: "category",
        showLegend: true,
        width: 500,
        height: 320,
      },
    },
    {
      id: "difference",
      component: "DifferenceChart",
      props: {
        data: differenceData,
        xAccessor: "x",
        seriesAAccessor: "actual",
        seriesBAccessor: "target",
        width: 420,
        height: 240,
        showLines: true,
      },
    },
    {
      id: "heatmap",
      component: "Heatmap",
      props: {
        data: heatmapData,
        xAccessor: "xBin",
        yAccessor: "yBin",
        valueAccessor: "value",
        showValues: true,
        width: 420,
        height: 240,
      },
    },
    {
      id: "temporal-histogram",
      component: "TemporalHistogram",
      props: {
        data: temporalHistogramData,
        binSize: 1000,
        timeAccessor: "time",
        valueAccessor: "value",
        categoryAccessor: "kind",
        colors: { Errors: "#d62728", Warnings: "#f59e0b" },
        width: 420,
        height: 240,
      },
      visibleLegendLabel: "Errors",
    },
    {
      id: "temporal-histogram-time-axis",
      component: "TemporalHistogram",
      props: {
        data: epochHistogramData,
        binSize: 60000,
        timeAccessor: "timestamp",
        valueAccessor: "value",
        tickFormatTime: contextTimeTickFormat,
        width: 560,
        height: 240,
      },
      compareXTickLabels: true,
    },
    {
      // `layer: "under"` bands fill beneath the bars (labels stay on top), so
      // the bars inside a range keep their color on both backends.
      id: "temporal-histogram-under-bands",
      component: "TemporalHistogram",
      props: {
        data: temporalHistogramData,
        binSize: 1000,
        timeAccessor: "time",
        valueAccessor: "value",
        categoryAccessor: "kind",
        colors: { Errors: "#d62728", Warnings: "#f59e0b" },
        annotations: [
          { type: "band", y0: 6, y1: 11, fill: "#2563eb", color: "#1d4ed8", fillOpacity: 0.35, layer: "under", label: "Normal" },
          { type: "x-band", x0: 1000, x1: 2000, fill: "#16a34a", color: "#15803d", fillOpacity: 0.35, layer: "under", label: "Deploy" },
        ],
        width: 420,
        height: 240,
      },
      visibleLegendLabel: "Errors",
    },
    {
      id: "xy-custom-waffle",
      component: "XYCustomChart",
      props: {
        data: customWaffleData,
        layout: makeWaffleLayout(React),
        layoutConfig: { columns: 10, unitCount: 100, gap: 2 },
        colorBy: "category",
        width: 420,
        height: 260,
        // Keep the authored plot margins while explicitly delegating the
        // legend side to the chart's standard auto-reservation contract.
        margin: { top: 20, right: "auto", bottom: 36, left: 24 },
        title: "SSR custom waffle",
      },
      visibleLegendLabel: "Alpha",
    },
    {
      id: "ordinal-custom-isotype-glyphs",
      component: "OrdinalCustomChart",
      props: {
        data: customIsotypeRows,
        layout: makeIsotypeColumnLayout(React, recipes),
        categoryAccessor: "region",
        valueAccessor: "share",
        rExtent: [0, 40],
        width: 420,
        height: 260,
        margin: { top: 24, right: 20, bottom: 28, left: 24 },
        title: "SSR ordinal glyph isotype",
      },
    },
    {
      id: "network-custom-glyph-layout",
      component: "NetworkCustomChart",
      props: {
        nodes: customNetworkNodes,
        edges: customNetworkEdges,
        layout: makeGlyphNetworkLayout(React, recipes),
        nodeIDAccessor: "id",
        sourceAccessor: "source",
        targetAccessor: "target",
        colorBy: "group",
        width: 440,
        height: 320,
        title: "SSR custom network glyphs",
      },
    },
    {
      id: "network-custom-transit-modes",
      component: "NetworkCustomChart",
      props: {
        nodes: transitModeNodes,
        edges: transitModeEdges,
        layout: makeTransitModesLayout(React, recipes),
        nodeIDAccessor: "id",
        sourceAccessor: "source",
        targetAccessor: "target",
        width: 680,
        height: 310,
        margin: { top: 20, right: 20, bottom: 20, left: 20 },
        title: "SSR source-rooted transit detail modes",
        description:
          "Primary and compact custom station glyphs plus segmented minimap stations share one deterministic source-rooted DAG layout.",
      },
    },
    {
      id: "network-custom-lineage-hulls",
      component: "NetworkCustomChart",
      props: {
        nodes: lineageHullNodes,
        edges: lineageHullEdges,
        layout: recipes.lineageDagLayout,
        layoutConfig: {
          layerCount: 4,
          maxLayerSize: 3,
          nodeWidth: 96,
          nodeHeight: 42,
          lod: "compact",
          hullGroupAccessor: "subtopologyId",
          hullColors: {
            ingest: "#0f766e",
            enrich: "#7c3aed",
            output: "#c2410c",
          },
          hullPadding: 12,
          hullRadius: 10,
          hullFillOpacity: 0.14,
          hullStrokeOpacity: 0.75,
          hullLabel: (groupValue) => `Sub-topology ${groupValue}`,
        },
        nodeIDAccessor: "id",
        sourceAccessor: "source",
        targetAccessor: "target",
        width: 520,
        height: 320,
        margin: { top: 28, right: 28, bottom: 28, left: 28 },
        title: "SSR lineage sub-topology hulls",
      },
    },
    {
      id: "network-custom-motif-braid",
      component: "NetworkCustomChart",
      props: makeMotifBraidParityProps(recipes),
    },
    {
      id: "geo-custom-isotype-glyphs",
      component: "GeoCustomChart",
      package: "geo",
      props: {
        points: customGeoPoints,
        layout: makeGeoIsotypeLayout(React, recipes),
        xAccessor: "lon",
        yAccessor: "lat",
        colorBy: "group",
        projection: "equirectangular",
        width: 460,
        height: 300,
        title: "SSR custom geo isotype",
      },
    },
    {
      id: "quadrant",
      component: "QuadrantChart",
      props: {
        data: quadrantData,
        xAccessor: "x",
        yAccessor: "y",
        colorBy: "segment",
        xCenter: 50,
        yCenter: 50,
        quadrants: {
          topRight: { label: "High / High", color: "#16a34a" },
          topLeft: { label: "Low / High", color: "#f59e0b" },
          bottomRight: { label: "High / Low", color: "#2563eb" },
          bottomLeft: { label: "Low / Low", color: "#dc2626" },
        },
        width: 420,
        height: 260,
      },
    },
    {
      id: "boxplot",
      component: "BoxPlot",
      props: { data: statisticalData, categoryAccessor: "category", valueAccessor: "value", width: 420, height: 260 },
    },
    {
      id: "violin",
      component: "ViolinPlot",
      props: { data: statisticalData, categoryAccessor: "category", valueAccessor: "value", bins: 8, width: 420, height: 260 },
    },
    {
      id: "swarm",
      component: "SwarmPlot",
      props: { data: statisticalData, categoryAccessor: "category", valueAccessor: "value", colorBy: "category", width: 420, height: 260 },
    },
    {
      id: "dotplot",
      component: "DotPlot",
      props: { data: statisticalData, categoryAccessor: "category", valueAccessor: "value", colorBy: "category", width: 420, height: 260 },
    },
    {
      id: "histogram",
      component: "Histogram",
      props: { data: statisticalData, categoryAccessor: "category", valueAccessor: "value", bins: 8, width: 420, height: 260 },
    },
    {
      id: "ridgeline",
      component: "RidgelinePlot",
      props: { data: statisticalData, categoryAccessor: "category", valueAccessor: "value", bins: 8, width: 420, height: 260 },
    },
    {
      id: "choropleth",
      component: "ChoroplethMap",
      package: "geo",
      props: { areas: geoAreas, valueAccessor: (d) => d.properties.value, colorScheme: "blues", width: 460, height: 300 },
    },
    {
      id: "proportional-symbol",
      component: "ProportionalSymbolMap",
      package: "geo",
      props: {
        points: geoPoints,
        xAccessor: "lon",
        yAccessor: "lat",
        sizeBy: "magnitude",
        areas: geoAreas,
        width: 460,
        height: 300,
      },
    },
    {
      id: "flowmap",
      component: "FlowMap",
      package: "geo",
      props: {
        nodes: geoPoints,
        flows: geoFlows,
        nodeIdAccessor: "city",
        xAccessor: "lon",
        yAccessor: "lat",
        areas: geoAreas,
        width: 460,
        height: 300,
      },
    },
    {
      id: "line-graphics",
      component: "LineChart",
      props: {
        data: groupedXyData,
        xAccessor: "x",
        yAccessor: "y",
        lineBy: "series",
        colorBy: "series",
        width: 420,
        height: 240,
        frameProps: graphicsProps(React),
      },
    },
    {
      id: "line-dark-theme",
      component: "LineChart",
      theme: "dark",
      props: {
        data: groupedXyData,
        xAccessor: "x",
        yAccessor: "y",
        lineBy: "series",
        colorBy: "series",
        showLegend: true,
        showGrid: true,
        width: 420,
        height: 260,
      },
    },
    {
      id: "annotation-callout",
      component: "LineChart",
      props: {
        data: xyData,
        xAccessor: "x",
        yAccessor: "y",
        annotations: calloutAnnotations,
        width: 420,
        height: 240,
      },
    },
    {
      id: "annotation-progressive",
      component: "LineChart",
      props: {
        data: xyData,
        xAccessor: "x",
        yAccessor: "y",
        annotations: deferredAnnotations,
        width: 420,
        height: 240,
      },
    },
    {
      id: "annotation-status",
      component: "LineChart",
      props: {
        data: xyData,
        xAccessor: "x",
        yAccessor: "y",
        annotations: statusAnnotations,
        width: 420,
        height: 240,
      },
    },
    {
      id: "geo-annotation",
      component: "ProportionalSymbolMap",
      package: "geo",
      props: {
        points: geoPoints,
        xAccessor: "lon",
        yAccessor: "lat",
        sizeBy: "magnitude",
        areas: geoAreas,
        annotations: geoAnnotations,
        width: 460,
        height: 300,
      },
    },
    {
      // Custom geo pin overlay via svgAnnotationRules. Geo used to hardcode
      // `undefined` for the user rule in GeoSVGOverlay and never threaded the
      // prop through StreamGeoFrame / renderChart staticGeo — so custom pins
      // only existed on hand-rolled SVG splices. Coordinates are projected
      // before the rule runs (same on CSR and SSR).
      id: "geo-custom-annotation",
      component: "ProportionalSymbolMap",
      package: "geo",
      props: {
        points: geoPoints,
        xAccessor: "lon",
        yAccessor: "lat",
        sizeBy: "magnitude",
        areas: geoAreas,
        annotations: [
          { type: "geo-pin", coordinates: [20, 55], color: "#DB2777", label: "Hotspot" },
          { type: "geo-pin", coordinates: [0, 45], color: "#0E9AA7", label: "Hub" },
          // Built-in callout still falls through when the custom rule returns null.
          { type: "callout", coordinates: [15, 42], label: "Delta", dx: 18, dy: -18, color: "#7c3aed" },
        ],
        frameProps: {
          svgAnnotationRules: (ann, _i, context) => {
            if (ann.type !== "geo-pin") return null
            const sx = context.scales && context.scales.x
            const sy = context.scales && context.scales.y
            if (!sx || !sy || ann.x == null || ann.y == null) return null
            const cx = sx(ann.x)
            const cy = sy(ann.y)
            return React.createElement(
              "g",
              { className: "geo-custom-pin", key: `pin-${ann.label || cx}` },
              React.createElement("circle", {
                cx,
                cy,
                r: 9,
                fill: ann.color || "#DB2777",
                stroke: "#fff",
                strokeWidth: 2,
              }),
              React.createElement("circle", {
                cx,
                cy,
                r: 3,
                fill: "#fff",
              }),
            )
          },
        },
        width: 460,
        height: 300,
      },
    },

    // ── SSR-fix regression fixtures ────────────────────────────────────
    // Each locks in a prop that used to be silently dropped on the SSR
    // (renderChart) path. Structural SSR assertions live in
    // assertSsrFixEvidence() in the spec; the screenshots guard CSR/SSR
    // parity. See project memory: SSR gradientFill/axisExtent/HOC-prop gaps.
    { id: "bar-axis-exact", ...structuredClone(consumerSeeds["bar-axis-exact"]) },
    {
      // XY axisExtent:"exact" — y-domain + ticks pin to data min/max.
      id: "line-axis-exact",
      component: "LineChart",
      props: {
        data: axisExactLineData,
        xAccessor: "x",
        yAccessor: "y",
        axisExtent: "exact",
        showGrid: true,
        width: 400,
        height: 220,
      },
    },
    {
      // Ordinal symbolBy → glyph shapes (mirrors SwarmPlot.tsx HOC rename).
      id: "swarm-symbol",
      component: "SwarmPlot",
      props: {
        data: statisticalData,
        categoryAccessor: "category",
        valueAccessor: "value",
        colorBy: "category",
        symbolBy: "category",
        width: 420,
        height: 260,
      },
    },
    {
      // XY symbolBy → glyph shapes; symbolMap pins explicit shapes.
      id: "scatter-symbol",
      component: "Scatterplot",
      props: {
        data: symbolScatterData,
        xAccessor: "x",
        yAccessor: "y",
        colorBy: "kind",
        symbolBy: "kind",
        symbolMap: { Civil: "star", Weather: "triangle", Comms: "cross" },
        pointRadius: 8,
        width: 420,
        height: 240,
      },
    },
    {
      // FunnelChart connectorOpacity styles the horizontal step connectors.
      id: "funnel-connector-opacity",
      component: "FunnelChart",
      props: {
        data: funnelData,
        stepAccessor: "step",
        valueAccessor: "value",
        connectorOpacity: 0.66,
        width: 420,
        height: 240,
      },
    },
    {
      // SwimlaneChart trackFill paints the lane background.
      id: "swimlane-track",
      component: "SwimlaneChart",
      props: {
        data: swimlaneData,
        categoryAccessor: "lane",
        subcategoryAccessor: "phase",
        valueAccessor: "value",
        colorBy: "phase",
        trackFill: "#c9d6ea",
        width: 460,
        height: 260,
      },
    },
    { id: "line-mixed-area", ...structuredClone(consumerSeeds["line-mixed-area"]) },
    { id: "area-semantic-gradient", ...structuredClone(consumerSeeds["area-semantic-gradient"]) },
    { id: "line-band", ...structuredClone(consumerSeeds["line-band"]) },
    { id: "pie-start-angle", ...structuredClone(consumerSeeds["pie-start-angle"]) },
    { id: "donut-start-angle", ...structuredClone(consumerSeeds["donut-start-angle"]) },
    { id: "swimlane-value-extent", ...structuredClone(consumerSeeds["swimlane-value-extent"]) },
    {
      // Treemap colorBy paints leaf tiles by a categorical field, and
      // labelMode:"all" + paddingTop label every hierarchy tier. SSR collapsed
      // all tiles to one color and dropped parent labels.
      id: "treemap-colorby-labels",
      component: "Treemap",
      props: {
        data: tieredHierarchy,
        childrenAccessor: "children",
        valueAccessor: "value",
        colorBy: "tier",
        labelMode: "all",
        paddingTop: 18,
        showLabels: true,
        colorScheme: ["#0E9AA7", "#C2185B", "#7CB342"],
        width: 520,
        height: 340,
      },
    },
    {
      // CandlestickChart range mode (high/low, no open/close) → a dumbbell:
      // high→low line with endpoint bulbs. SSR used to draw a filled body rect.
      id: "range-dumbbell",
      component: "CandlestickChart",
      props: {
        data: rangeData,
        xAccessor: "t",
        highAccessor: "high",
        lowAccessor: "low",
        candlestickStyle: { rangeColor: "#6C4EE8" },
        width: 440,
        height: 260,
      },
    },
    {
      // Treemap with colorBy + nested header bands (paddingTop / labelMode all)
      // PLUS a hide-root nodeStyle overlay. SSR used to replace (not compose)
      // the built-in color encoding when any custom nodeStyle was present, so
      // the nested multi-color layout collapsed to monochrome "flat" tiles.
      id: "treemap-hideroot",
      component: "Treemap",
      props: {
        data: tieredHierarchy,
        childrenAccessor: "children",
        valueAccessor: "value",
        colorBy: "tier",
        labelMode: "all",
        paddingTop: 18,
        showLabels: true,
        colorScheme: ["#0E9AA7", "#C2185B", "#7CB342"],
        width: 520,
        height: 340,
        nodeStyle: (d) =>
          d.depth === 0
            ? { fill: "transparent", pointerEvents: "none" }
            : {},
      },
    },
    {
      // RangeChart middleAccessor analog: CandlestickChart range dumbbell plus
      // a custom mean/median bulb+pill painted via svgAnnotationRules. The
      // native dumbbell path was already fixed; the custom rule path used to
      // vanish entirely from renderChart SVG. Rules ride `frameProps` so the
      // live CandlestickChart HOC (CSR) and renderChart (SSR) both see them.
      id: "range-middle-overlay",
      component: "CandlestickChart",
      props: {
        data: rangeMiddleData,
        xAccessor: "t",
        highAccessor: "high",
        lowAccessor: "low",
        candlestickStyle: { rangeColor: "#6C4EE8" },
        annotations: rangeMiddleData.map((d) => ({
          type: "range-middle",
          x: d.t,
          y: d.middle,
          color: "#DB2777",
        })),
        frameProps: {
          svgAnnotationRules: (ann, _i, context) => {
            if (ann.type !== "range-middle") return null
            const sx = context.scales && context.scales.x
            const sy = context.scales && context.scales.y
            if (!sx || !sy || ann.x == null || ann.y == null) return null
            const cx = sx(ann.x)
            const cy = sy(ann.y)
            return React.createElement(
              "g",
              { className: "range-middle-overlay", key: `mid-${ann.x}` },
              React.createElement("circle", {
                cx,
                cy,
                r: 5,
                fill: ann.color || "#DB2777",
              }),
              React.createElement("rect", {
                x: cx - 12,
                y: cy - 4,
                width: 24,
                height: 8,
                rx: 4,
                fill: ann.color || "#DB2777",
                opacity: 0.9,
              }),
            )
          },
        },
        width: 440,
        height: 260,
      },
    },
    {
      // A hatched swimlane segment via a declarative HatchFill descriptor in
      // pieceStyle — a CanvasPattern on canvas, an SVG <pattern> in SSR. This
      // is the backend-agnostic way to get the hatch that a canvas-only
      // `createHatchPattern` (→ null in SSR) can't. `createHatchPattern` now
      // also returns this descriptor when no canvas exists, so either path works.
      id: "swimlane-hatch",
      component: "SwimlaneChart",
      props: {
        data: hatchBarData,
        categoryAccessor: "lane",
        subcategoryAccessor: "phase",
        valueAccessor: "value",
        valueExtent: [0, 100],
        trackFill: "#e3e3ea",
        roundedTop: 6,
        colorScheme: ["#6C4EE8", "#6C4EE8"],
        width: 440,
        height: 160,
        frameProps: {
          pieceStyle: (d) =>
            d.phase === "reserved"
              ? { fill: { type: "hatch", background: "transparent", stroke: "#6C4EE8", spacing: 6, angle: 45 } }
              : { fill: "#6C4EE8" },
        },
      },
    },
    { id: "line-vertical-bands", ...structuredClone(consumerSeeds["line-vertical-bands"]) },
    {
      // BumpChart ranking lines: each period ranks the four teams and rank is
      // vertical position. Exercises the shared sampled centerline in
      // fixed-width (line) mode plus endpoint labels and points.
      id: "bump",
      component: "BumpChart",
      props: {
        data: bumpData,
        xAccessor: "period",
        yAccessor: "score",
        lineBy: "team",
        showPoints: true,
        width: 480,
        height: 300,
      },
    },
    {
      // BumpChart ribbon mode — the "bump area chart". Magnitude is encoded as
      // true perpendicular-offset ribbon width, so SSR must reproduce the same
      // sampled ribbon boundaries the canvas draws (not a vertically
      // interpolated area). Shares the centerline with the line fixture above.
      id: "bump-ribbon",
      component: "BumpChart",
      props: {
        data: bumpData,
        xAccessor: "period",
        yAccessor: "score",
        lineBy: "team",
        ribbon: true,
        width: 480,
        height: 300,
      },
    },
    {
      // BumpChart endpoint labels sized from their text: long names on both
      // sides plus a right legend. Every label must stay inside the chart and
      // clear the legend on both backends.
      id: "bump-long-labels",
      component: "BumpChart",
      containedSelector: { selector: ".semiotic-bump-label", count: 8 },
      props: {
        data: bumpData.map((d) => ({ ...d, team: bumpLongNames[d.team] })),
        xAccessor: "period",
        yAccessor: "score",
        lineBy: "team",
        showLabels: "both",
        showLegend: true,
        // An explicit map keeps legend swatches and trajectories on the
        // same colors (the legend otherwise orders categories by name).
        colorScheme: {
          "Northern Territories": "#1f77b4",
          "Southern Highlands Region": "#ff7f0e",
          "Eastern Seaboard": "#2ca02c",
          "Western Plains": "#d62728",
        },
        width: 640,
        height: 320,
      },
    },
    {
      // BumpChart highlightTop with a named scheme: only the best series takes
      // a palette color; the rest share the neutral color at 0.58 opacity.
      // SSR must compose fill-opacity with opacity the way the canvas
      // multiplies them, and honor the scheme over the theme palette.
      id: "bump-highlight",
      component: "BumpChart",
      props: {
        data: bumpData,
        xAccessor: "period",
        yAccessor: "score",
        lineBy: "team",
        highlightTop: 1,
        colorScheme: "tableau10",
        showPoints: true,
        width: 480,
        height: 300,
      },
    },
    {
      // Ribbon mode with two highlighted series: the ribbons' 0.82 opacity and
      // the neutral 0.58 both reach SSR.
      id: "bump-ribbon-highlight",
      component: "BumpChart",
      props: {
        data: bumpData,
        xAccessor: "period",
        yAccessor: "score",
        lineBy: "team",
        ribbon: true,
        highlightTop: 2,
        width: 480,
        height: 300,
      },
    },
    {
      // AreaChart semanticLine: the new value-banded top stroke. semanticGradient
      // (new `{ stops }` form, offset along the y-domain) paints the fill, and
      // semanticLine (default true) splits the top stroke into hard color bands
      // at the same offsets. Both backends must split the stroke identically.
      id: "area-semantic-line",
      component: "AreaChart",
      props: {
        data: semanticAreaData,
        xAccessor: "time",
        yAccessor: "value",
        curve: "monotoneX",
        semanticGradient: {
          stops: [
            { offset: 0, color: "#0E9AA7" },
            { offset: 0.6, color: "#E5A800" },
            { offset: 0.85, color: "#FF7077" },
          ],
        },
        semanticLine: true,
        yExtent: [0, 100],
        width: 440,
        height: 260,
      },
    },
    {
      // AreaChart gradientFill via the new unified `{ stops }` config (was a
      // boolean / legacy shorthand). Exercises the shared gradient normalizer on
      // both backends: a multi-stop vertical fill gradient with explicit
      // offsets and per-stop opacity.
      id: "area-gradient-stops",
      component: "AreaChart",
      props: {
        data: xyData,
        xAccessor: "x",
        yAccessor: "y",
        curve: "monotoneX",
        gradientFill: {
          stops: [
            { offset: 0, color: "#6C4EE8", opacity: 0.9 },
            { offset: 1, color: "#6C4EE8", opacity: 0.05 },
          ],
        },
        width: 400,
        height: 220,
      },
    },
    {
      // Heatmap `cellBorderColor`/`cellBorderWidth` reach SSR. The HOC folds
      // them into an `areaStyle` (which the heatmap scene builder reads), but
      // the server config forwarded a bare `cellBorderColor` that no consumer
      // read, so static cells came back with no border at all.
      id: "heatmap-cell-borders",
      component: "Heatmap",
      props: {
        data: heatmapData,
        xAccessor: "xBin",
        yAccessor: "yBin",
        valueAccessor: "value",
        cellBorderColor: "#1B1F3B",
        cellBorderWidth: 3,
        showValues: true,
        width: 420,
        height: 260,
      },
    },
    { id: "line-bottom-legend-axis-gutter", ...structuredClone(consumerSeeds["line-bottom-legend-axis-gutter"]) },
    {
      // Hierarchy tile primitives. Treemap/CirclePack/TreeDiagram share one
      // server nodeStyle composer, which never applied the top-level
      // `stroke`/`strokeWidth`/`opacity` overlay the HOCs add via
      // `mergeShapeStyle` — the static SVG was byte-identical to an unstyled
      // render while the canvas honored all three.
      id: "treemap-tile-primitives",
      component: "Treemap",
      props: {
        data: tieredHierarchy,
        childrenAccessor: "children",
        valueAccessor: "value",
        colorBy: "tier",
        showLabels: true,
        colorScheme: ["#0E9AA7", "#C2185B", "#7CB342"],
        stroke: "#12143A",
        strokeWidth: 5,
        opacity: 0.55,
        width: 460,
        height: 300,
      },
    },
    {
      // Chord arcs had two distinct SSR defects: the node style read
      // `common.stroke`, which is never populated (the primitives are
      // deliberately not COMMON_FRAME_PROP_KEYS) so it always fell back to
      // black; and an early return skipped building a nodeStyle at all unless
      // colorBy/styleRules/nodeStyle was set, so primitives alone did nothing.
      id: "chord-primitives",
      component: "ChordDiagram",
      props: {
        edges: chordEdges,
        valueAccessor: "value",
        stroke: "#F5B301",
        strokeWidth: 4,
        opacity: 0.75,
        width: 420,
        height: 320,
      },
    },
    {
      // Ordinal pieceStyle primitives + the bottom-legend gutter on the
      // ordinal overlay, which is a separate wiring from the XY one exercised
      // by the heatmap case above. LikertChart builds its own level-keyed
      // pieceStyle and never applied the primitive overlay in SSR.
      id: "likert-primitives-bottom-legend",
      component: "LikertChart",
      props: {
        data: likertData,
        categoryAccessor: "question",
        levelAccessor: "level",
        countAccessor: "value",
        // Declare the level order: without it SSR and CSR infer it
        // independently and assign the diverging palette differently.
        levels: likertLevels,
        stroke: "#12143A",
        strokeWidth: 2,
        showLegend: true,
        legendPosition: "bottom",
        width: 500,
        height: 320,
      },
    },
    {
      id: "radar",
      component: "RadarChart",
      props: {
        data: radarData,
        categoryAccessor: "attribute",
        valueAccessor: "value",
        seriesAccessor: "name",
        colorBy: "name",
        showLegend: true,
        width: 400,
        height: 400,
      },
      visibleLegendLabel: "Alpha",
    },
    {
      id: "waterfall",
      component: "WaterfallChart",
      compareXTickLabels: true,
      props: {
        data: waterfallData,
        xAccessor: "step",
        yAccessor: "value",
        width: 420,
        height: 240,
      },
    },
    {
      id: "heatmap-auto-bin",
      component: "Heatmap",
      props: {
        data: denseNumericHeatmapData(),
        xAccessor: "x",
        yAccessor: "y",
        valueAccessor: "value",
        heatmapAggregation: "mean",
        width: 420,
        height: 240,
      },
    },
    {
      id: "multi-axis",
      component: "MultiAxisLineChart",
      props: {
        data: multiAxisData,
        xAccessor: "x",
        series: [
          { yAccessor: "temp", label: "Temp" },
          { yAccessor: "humidity", label: "Humidity" },
        ],
        width: 420,
        height: 240,
      },
    },
    {
      id: "distance-cartogram",
      component: "DistanceCartogram",
      package: "geo",
      props: {
        points: cartogramPoints,
        center: "Alpha",
        costAccessor: "cost",
        width: 460,
        height: 300,
      },
    },
    {
      id: "minimap-composite",
      component: "MinimapChart",
      props: {
        data: xyData,
        xAccessor: "x",
        yAccessor: "y",
        brushExtent: [1, 3],
        minimap: { height: 50 },
        showLegend: false,
        description: "Selected interval with the full series below.",
        width: 400,
        height: 200,
      },
    },
    {
      id: "minimap-composite-styled",
      component: "MinimapChart",
      props: {
        data: xyData,
        xAccessor: "x",
        yAccessor: "y",
        brushExtent: [1, 3],
        minimap: {
          height: 50,
          brushStyle: { mask: true },
          handles: { move: true },
          showExtentLabels: true,
          extentLabelFormat: (value) => `Step ${value}\nof 4`,
        },
        showLegend: false,
        description: "Selected interval with a masked, labeled overview brush.",
        width: 400,
        height: 200,
      },
      containedSelector: { selector: "[data-semiotic-brush-label]", count: 2 },
    },
    {
      id: "scatterplot-matrix-composite",
      component: "ScatterplotMatrix",
      props: {
        data: scatterplotMatrixData,
        fields: ["speed", "power", "range"],
        colorBy: "kind",
        showLegend: false,
        cellSize: 90,
        cellGap: 4,
        histogramBins: 5,
        accessibleTable: false,
        description: "Pairwise vehicle traits with marginal distributions.",
      },
    },
    {
      id: "chain-reaction-static-projection",
      component: "ChainReactionChart",
      props: {
        data: chainReactionTasks,
        taskIDAccessor: "id",
        labelAccessor: "label",
        laneAccessor: "lane",
        dependencyAccessor: "dependencies",
        statusAccessor: "status",
        completionTimeAccessor: "completed",
        progressAccessor: "progress",
        blockerAccessor: "blocker",
        currentTime: 10,
        mode: "snapshot",
        selectedTaskIDs: ["privacy"],
        accessibleTable: false,
        title: "Release dependencies",
        width: 600,
        height: 400,
      },
    },
    {
      // The plain grid preset on projected bars, with a dashed outline: whole
      // 3 px squares on a 4 px pitch, which both backends draw on whole pixels.
      id: "fill-pattern-projected-bars",
      component: "BarChart",
      props: {
        data: fillPatternBars,
        categoryAccessor: "month",
        valueAccessor: "value",
        color: FILL_PATTERN_BLUE,
        barPadding: 30,
        styleRules: [
          {
            when: { field: "projected", eq: true },
            style: { fillPattern: "grid", stroke: FILL_PATTERN_BLUE, strokeDasharray: "4 3" },
          },
        ],
        width: 440,
        height: 260,
      },
    },
    {
      // A projected remainder stacked on the measured part, tinted under its cells.
      id: "fill-pattern-stacked-bars",
      component: "StackedBarChart",
      props: {
        data: fillPatternStackedBars,
        categoryAccessor: "month",
        stackBy: "part",
        valueAccessor: "value",
        colorScheme: { Actual: FILL_PATTERN_BLUE, Projected: FILL_PATTERN_BLUE },
        barPadding: 40,
        showLegend: false,
        styleRules: [
          {
            when: { field: "part", eq: "Projected" },
            style: {
              fillPattern: { ...fillPatternCoarse, backgroundOpacity: 0.12 },
              stroke: FILL_PATTERN_BLUE,
              strokeDasharray: "4 3",
            },
          },
        ],
        width: 440,
        height: 260,
      },
    },
    {
      // One series split at an x threshold: a plain line before, a dotted
      // area with a dashed top line after. The cells follow a curved top edge.
      id: "fill-pattern-area-split",
      component: "AreaChart",
      props: {
        data: fillPatternCurvedSeries,
        xAccessor: "month",
        yAccessor: "value",
        color: FILL_PATTERN_BLUE,
        curve: "monotoneX",
        yExtent: [0, 70],
        styleRules: [
          { when: { axis: "x", lt: FILL_PATTERN_NOW }, style: { fillOpacity: 0 } },
          {
            when: { axis: "x", gte: FILL_PATTERN_NOW },
            style: { fillPattern: fillPatternCoarse, strokeDasharray: "6 4" },
          },
        ],
        width: 460,
        height: 260,
      },
    },
    {
      // Every stacked series splits at the same threshold, after stacking.
      id: "fill-pattern-stacked-area-split",
      component: "StackedAreaChart",
      props: {
        data: fillPatternStackedSeries,
        xAccessor: "month",
        yAccessor: "value",
        areaBy: "region",
        colorBy: "region",
        colorScheme: { East: FILL_PATTERN_BLUE, West: FILL_PATTERN_TEAL },
        curve: "linear",
        areaOpacity: 1,
        showLegend: false,
        styleRules: [
          {
            when: { axis: "x", gte: FILL_PATTERN_NOW },
            style: {
              fillPattern: { ...fillPatternCoarse, backgroundOpacity: 0.1 },
              strokeDasharray: "6 4",
            },
          },
        ],
        width: 460,
        height: 280,
      },
    },
    {
      // Coverage that thins across the projected part of a series.
      id: "fill-pattern-density-ramp",
      component: "AreaChart",
      props: {
        data: fillPatternSeries,
        xAccessor: "month",
        yAccessor: "value",
        color: FILL_PATTERN_BLUE,
        curve: "linear",
        yExtent: [0, 70],
        styleRules: [
          { when: { axis: "x", lt: FILL_PATTERN_NOW }, style: { fillOpacity: 0 } },
          {
            when: { axis: "x", gte: FILL_PATTERN_NOW },
            style: {
              fillPattern: { ...fillPatternCoarse, density: { from: 1, to: 0.2, direction: "right" } },
            },
          },
        ],
        width: 460,
        height: 260,
      },
    },
    {
      // Wedges hold whole cells inside their arcs, on a lattice centered on the pie.
      id: "fill-pattern-donut",
      component: "DonutChart",
      props: {
        data: fillPatternSlices,
        categoryAccessor: "category",
        valueAccessor: "value",
        colorScheme: { Booked: FILL_PATTERN_BLUE, Committed: FILL_PATTERN_TEAL, Forecast: FILL_PATTERN_BLUE },
        innerRadius: 60,
        showLegend: false,
        styleRules: [
          {
            when: { field: "category", eq: "Forecast" },
            style: { fillPattern: fillPatternCoarse, stroke: FILL_PATTERN_BLUE, strokeDasharray: "4 3" },
          },
        ],
        width: 320,
        height: 320,
      },
    },
    {
      // Network rect nodes: the style reaches them through the layout plugin.
      id: "fill-pattern-treemap",
      component: "Treemap",
      props: {
        data: fillPatternHierarchy,
        childrenAccessor: "children",
        valueAccessor: "value",
        styleRules: [{ when: { field: "state", eq: "planned" }, style: { fillPattern: fillPatternCoarse } }],
        width: 460,
        height: 300,
      },
    },
    {
      // Map regions share one lattice across the whole map.
      id: "fill-pattern-choropleth",
      component: "ChoroplethMap",
      package: "geo",
      props: {
        areas: fillPatternGeoAreas,
        valueAccessor: (d) => d.properties.value,
        colorScheme: "blues",
        styleRules: [
          { when: (d) => d.properties.value >= 150, style: { fillPattern: { cell: "dot", pitch: 8, size: 5 } } },
        ],
        width: 460,
        height: 300,
      },
    },
    {
      // Points and non-circular symbols, including a square cell mark.
      id: "fill-pattern-scatter",
      component: "Scatterplot",
      props: {
        data: fillPatternPoints,
        xAccessor: "x",
        yAccessor: "y",
        pointRadius: 22,
        color: FILL_PATTERN_TEAL,
        xExtent: [0, 5],
        yExtent: [0, 7],
        styleRules: [
          {
            when: { field: "kind", eq: "estimated" },
            style: {
              fillPattern: { cell: "square", pitch: 7, size: 4 },
              stroke: FILL_PATTERN_TEAL,
              strokeDasharray: "3 3",
            },
          },
        ],
        width: 420,
        height: 260,
      },
    },
    {
      // Cells can hold a pictogram: SVG repeats it through a <pattern>, canvas
      // through a tile, both over the same whole-cell rects.
      id: "fill-pattern-pictograms",
      component: "BarChart",
      props: {
        data: fillPatternBars.slice(0, 3),
        categoryAccessor: "month",
        valueAccessor: "value",
        color: FILL_PATTERN_TEAL,
        barPadding: 40,
        styleRules: [
          { style: { fillPattern: { cell: fillPatternPictogram, pitch: [14, 28], size: 24 } } },
        ],
        width: 440,
        height: 280,
      },
    },
    // ── A tint under the dots ─────────────────────────────────────────────
    // `backgroundOpacity` fills each mark under its cells with its own color,
    // here at 25%. One case per region kind; every patterned mark's tint must
    // match its own dots (asserted in the spec), so a tint that fell back to a
    // default color or a solid fill cannot pass.
    {
      id: "fill-pattern-tint-bars",
      component: "BarChart",
      props: {
        data: fillPatternBars.slice(2),
        categoryAccessor: "month",
        valueAccessor: "value",
        colorBy: "month",
        colorScheme: { May: FILL_PATTERN_BLUE, Jun: FILL_PATTERN_TEAL, Jul: FILL_PATTERN_MAGENTA },
        barPadding: 40,
        showLegend: false,
        styleRules: [{ style: { fillPattern: fillPatternTint } }],
        width: 440,
        height: 260,
      },
    },
    {
      // Solid before now; after it, dots over a 25% tint of each series.
      id: "fill-pattern-tint-stacked-area",
      component: "StackedAreaChart",
      props: {
        data: fillPatternStackedSeries,
        xAccessor: "month",
        yAccessor: "value",
        areaBy: "region",
        colorBy: "region",
        colorScheme: { East: FILL_PATTERN_BLUE, West: FILL_PATTERN_MAGENTA },
        curve: "monotoneX",
        areaOpacity: 1,
        showLegend: false,
        styleRules: [
          {
            when: { axis: "x", gte: FILL_PATTERN_NOW },
            style: { fillPattern: fillPatternTint, strokeDasharray: "6 4" },
          },
        ],
        width: 460,
        height: 280,
      },
    },
    {
      id: "fill-pattern-tint-donut",
      component: "DonutChart",
      props: {
        data: fillPatternSlices,
        categoryAccessor: "category",
        valueAccessor: "value",
        colorScheme: {
          Booked: FILL_PATTERN_BLUE,
          Committed: FILL_PATTERN_TEAL,
          Forecast: FILL_PATTERN_MAGENTA,
        },
        innerRadius: 60,
        showLegend: false,
        styleRules: [{ style: { fillPattern: fillPatternTint } }],
        width: 320,
        height: 320,
      },
    },
    {
      // Network circles: the leaves only, over a pale root so their tints read.
      id: "fill-pattern-tint-circle-pack",
      component: "CirclePack",
      props: {
        data: fillPatternHierarchy,
        childrenAccessor: "children",
        valueAccessor: "value",
        colorBy: "name",
        colorScheme: {
          root: "#f2f2f2",
          alpha: FILL_PATTERN_BLUE,
          beta: FILL_PATTERN_TEAL,
          gamma: FILL_PATTERN_MAGENTA,
        },
        showLegend: false,
        showLabels: false,
        styleRules: [
          { when: { field: "state", in: ["planned", "live"] }, style: { fillPattern: fillPatternTint } },
        ],
        width: 420,
        height: 360,
      },
    },
    {
      // Network arcs, whose outline is a path rather than a primitive. Default
      // colors: each arc takes its own palette slot on both renderers.
      id: "fill-pattern-tint-chord",
      component: "ChordDiagram",
      props: {
        edges: chordEdges,
        valueAccessor: "value",
        sourceAccessor: "source",
        targetAccessor: "target",
        styleRules: [{ style: { fillPattern: fillPatternTint } }],
        width: 420,
        height: 360,
      },
    },
    {
      // The same map as fill-pattern-choropleth, with the tint added.
      id: "fill-pattern-tint-choropleth",
      component: "ChoroplethMap",
      package: "geo",
      props: {
        areas: fillPatternGeoAreas,
        valueAccessor: (d) => d.properties.value,
        colorScheme: "blues",
        styleRules: [
          {
            when: (d) => d.properties.value >= 150,
            style: { fillPattern: { cell: "dot", pitch: 8, size: 5, backgroundOpacity: 0.25 } },
          },
        ],
        width: 460,
        height: 300,
      },
    },
    {
      // Symbols: a circle and a diamond, each in its own color.
      id: "fill-pattern-tint-symbols",
      component: "Scatterplot",
      props: {
        data: fillPatternPoints,
        xAccessor: "x",
        yAccessor: "y",
        colorBy: "kind",
        colorScheme: { measured: FILL_PATTERN_BLUE, estimated: FILL_PATTERN_MAGENTA },
        symbolBy: "kind",
        symbolMap: { measured: "circle", estimated: "diamond" },
        pointRadius: 24,
        xExtent: [0, 5],
        yExtent: [0, 7],
        showLegend: false,
        styleRules: [{ style: { fillPattern: fillPatternTint } }],
        width: 420,
        height: 260,
      },
    },
    {
      // Settled bars solid, the pending month as a pulsing grid shaded upward
      // (its still frame here), projected months as a still shaded grid inside
      // a dashed outline: all in the bar's own color.
      id: "data-state-bars",
      component: "BarChart",
      props: {
        data: dataStateBars,
        categoryAccessor: "month",
        valueAccessor: "value",
        color: FILL_PATTERN_BLUE,
        barPadding: 24,
        styleRules: dataStateRules,
        width: 440,
        height: 260,
      },
    },
    {
      // One rule on the x axis: each series solid up to week 8, dashed after.
      id: "data-state-line-split",
      component: "LineChart",
      props: {
        data: fillPatternStackedSeries,
        xAccessor: "month",
        yAccessor: "value",
        lineBy: "region",
        colorBy: "region",
        colorScheme: [FILL_PATTERN_BLUE, FILL_PATTERN_TEAL],
        showLegend: false,
        styleRules: [{ when: { axis: "x", gte: FILL_PATTERN_NOW }, style: { dataState: "projected" } }],
        width: 440,
        height: 260,
      },
    },
    {
      // Points: pending points faint, projected points light under a dashed outline.
      id: "data-state-points",
      component: "Scatterplot",
      props: {
        data: dataStatePoints,
        xAccessor: "x",
        yAccessor: "y",
        color: FILL_PATTERN_MAGENTA,
        pointRadius: 9,
        xExtent: [0, 6],
        yExtent: [0, 6],
        styleRules: dataStateRules,
        width: 420,
        height: 260,
      },
    },
    {
      // Wedges: a pending share and a projected share of one total.
      id: "data-state-donut",
      component: "DonutChart",
      props: {
        data: [
          { category: "Final", value: 52, state: "settled" },
          { category: "Pending", value: 14, state: "pending" },
          { category: "Projected", value: 34, state: "projected" },
        ],
        categoryAccessor: "category",
        valueAccessor: "value",
        colorBy: "category",
        colorScheme: [FILL_PATTERN_BLUE, FILL_PATTERN_TEAL, FILL_PATTERN_MAGENTA],
        showLegend: false,
        styleRules: dataStateRules,
        width: 360,
        height: 280,
      },
    },
    {
      // A theme's dataStates in place of the default looks, through the
      // ThemeProvider on canvas and renderChart's theme on the server.
      id: "data-state-custom-looks",
      component: "BarChart",
      theme: customStateLooks,
      props: {
        data: dataStateBars,
        categoryAccessor: "month",
        valueAccessor: "value",
        color: FILL_PATTERN_TEAL,
        barPadding: 24,
        styleRules: dataStateRules,
        width: 440,
        height: 260,
      },
    },
    {
      // Rounded, narrowed bars with value bands: one corner outline on both
      // backends, the bands clipped to it.
      id: "temporal-histogram-rounded-bands",
      component: "TemporalHistogram",
      props: {
        data: Array.from({ length: 8 }, (_value, i) => ({ time: i * 1000, value: 3 + ((i * 5) % 9) })),
        binSize: 1000,
        timeExtent: [0, 8000],
        valueExtent: [0, 12],
        roundedTop: 8,
        barWidth: { ratio: 0.62, max: 30 },
        valueBands: [
          { upTo: 5, fill: FILL_PATTERN_BLUE },
          { upTo: 9, fill: FILL_PATTERN_TEAL },
          { fill: FILL_PATTERN_MAGENTA },
        ],
        width: 440,
        height: 260,
      },
    },
    {
      // Three zones on one time axis: mean bins from a ladder, per-zone ticks
      // and separators, data states by zone, and threshold tags past the plot.
      id: "temporal-histogram-zones",
      component: "TemporalHistogram",
      props: {
        data: zonedReadings,
        timeAccessor: "time",
        valueAccessor: "value",
        aggregation: "mean",
        binSize: [1, 2, 5, 10, 15, 20, 30, 60, 120].map((minutes) => minutes * ZONE_MINUTE),
        minBarWidth: 20,
        roundedTop: 6,
        barWidth: { ratio: 0.62, min: 6, max: 24 },
        timeExtent: [ZONE_START + 6 * 60 * ZONE_MINUTE, ZONE_START + 18 * 60 * ZONE_MINUTE],
        valueExtent: [0, 400],
        xZones: [
          { to: ZONE_NOW - 30 * ZONE_MINUTE, label: "Earlier" },
          { to: ZONE_NOW, label: "Recent" },
          { label: "Ahead" },
        ],
        styleRules: [
          { when: { field: "zone", eq: "Earlier" }, style: { fill: FILL_PATTERN_BLUE } },
          { when: { field: "zone", eq: "Recent" }, style: { fill: FILL_PATTERN_TEAL, dataState: "pending" } },
          { when: { field: "zone", eq: "Ahead" }, style: { fill: FILL_PATTERN_MAGENTA, dataState: "projected" } },
        ],
        annotations: [
          { type: "y-threshold", value: 280, label: "limit", color: "#555555", labelPosition: "end", labelBackground: "tag", strokeDasharray: "6 4" },
          { type: "x-threshold", value: ZONE_NOW, label: "Now", color: "#333333", labelPosition: "end", labelBackground: "tag", strokeDasharray: "none" },
        ],
        showGrid: true,
        axes: [{ orient: "bottom", grid: false }, { orient: "left" }],
        margin: { top: 44, right: 56, bottom: 36, left: 48 },
        width: 640,
        height: 320,
      },
    },
  ]
}

module.exports = { makeSsrParityCases }
