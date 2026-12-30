import { chartCapabilities } from "../experiments/semiotic-4/packages/communication/capabilities.mjs"
import { suggestFields } from "../experiments/semiotic-4/packages/communication/field-views.mjs"
import type { PointSuggestionResponse, SuggestedTable, TransferDiagnostic } from "../experiments/semiotic-4/packages/communication/interop.mjs"

export interface NativeChoice {
  component: string
  editable?: { javascript: string; request: object }
  reasons: string[]
  caveats: string[]
  diagnostics: TransferDiagnostic[]
  reversal?: PointSuggestionResponse["reversal"]
}

type Source = Record<string, unknown>
type Plan =
  | { source: object; component: string; networkKind?: string; choice?: NativeChoice }
  | { table: SuggestedTable; choice: NativeChoice }
  | { error: string }

// Match the actual native command grammars. In particular the count owner
// and its presentation must agree before either can be used as evidence.
const profiles = chartCapabilities({ includeFrames: true })
const solvers = new Map(profiles.filter(c => c.owner === "solver").map(c => [c.component, c.profile]))
for (const [component, chart] of [["BigNumber", "big-number"], ["CalendarHeatmapRecipe", "calendar-heatmap"], ["UnitPileChart", "unit-pile"], ["Plot", "plot"]]) {
  solvers.set(component, chart)
}
const charts = new Map([
  ["LineChart", "line"], ["BarChart", "bar"], ["ConnectedScatterplot", "connected-scatterplot"]
])
const rectangles = new Map([
  ["Histogram", "histogram"], ["Heatmap", "heatmap"], ["WaterfallChart", "waterfall"]
])

const records = new Map(profiles.filter(c => c.owner === "aggregate" && !rectangles.has(c.component))
  .map(c => [c.component, c.profile]))

// The network solver and its WASM owners use the layout kind as the
// semantic component. Keep those names stable across browser and server.
const networks = new Map([
  ["TreeDiagram", "tree"], ["Treemap", "treemap"], ["CirclePack", "circlepack"],
  ["OrbitDiagram", "orbit"], ["ChordDiagram", "chord"], ["SankeyDiagram", "sankey"],
  ["ForceDirectedGraph", "force"], ["ProcessSankey", "process"]
])

function bins(axis: unknown) {
  const spec = axis as Source | undefined
  if (Array.isArray(spec?.categories)) return spec.categories.length
  return spec?.bins === undefined ? 10 : typeof spec.bins === "number" ? spec.bins : NaN
}

function explicit(component: string, source: Source): Plan {
  const networkKind = component === "Network" && (source.kind === "arc" || source.kind === "radial" || source.kind === "force")
    ? source.kind : networks.get(component)
  if (networkKind) {
    const kind = source.kind === "cluster" ? "tree" : source.kind
    if (kind !== networkKind || !Array.isArray(source.nodes) || source.nodes.length === 0)
      return { error: "Supply nodes and the matching network kind for " + component }
    return { source, component, networkKind }
  }
  const record = records.get(component)
  if (record) {
    if (source.version !== 1 || source.chart !== record || !Array.isArray(source.data) || source.plot !== undefined)
      return { error: "Supply a version 1 native source with chart '" + record + "', schema and data for " + component }
    return { source, component }
  }
  const solver = solvers.get(component)
  if (solver) {
    if (source.version !== 1 || source.chart !== solver || !source.plot || !source.data)
      return { error: "Supply a version 1 native source with chart '" + solver + "', plot and data for " + component }
    return { source, component }
  }
  const rect = rectangles.get(component)
  if (rect) {
    const owner = source.source as Source | undefined
    const view = source.view as Source | undefined
    if (owner?.chart !== rect || view?.chart !== rect)
      return { error: "Both nativeSource.source.chart and nativeSource.view.chart must match " + component }
    if (!Array.isArray(owner.data) || source.pushes !== undefined)
      return { error: "For a native rectangle snapshot supply source.data and omit pushes" }
    // A few bytes describing a large, mostly empty grid can allocate far
    // more cells than the row limit. Check dimensions before spawning Rust.
    if (rect !== "waterfall") {
      const cells = bins(owner.x) * (rect === "heatmap" ? bins(owner.y) : 1)
      if (!Number.isSafeInteger(cells) || cells < 1 || cells > 20_000)
        return { error: "Native count grid must contain between 1 and 20000 cells" }
    }
  } else if (component === "Scatterplot") {
    if (source.version !== 3 || !Array.isArray(source.commands) || source.chart !== undefined)
      return { error: "Scatterplot expects a version 3 scatter request with commands" }
  } else if (!charts.has(component) || source.chart !== charts.get(component)) {
    return { error: "nativeSource must match a supported native chart component" }
  }
  return { source, component }
}

// Only the selected public mount and package can enter executable text.
// Keep even hostile column names and values in a separate JSON argument.
const mounts = new Map([
  ["LineChart", "mountChart"], ["BarChart", "mountChart"],
  ["ConnectedScatterplot", "mountConnectedScatterplot"], ["Scatterplot", "mountScatterplot"],
  ["TreeDiagram", "mountTree"], ["Treemap", "mountTreemap"],
  ["SankeyDiagram", "mountSankey"], ["ChordDiagram", "mountChord"],
  ["Histogram", "mountHistogram"], ["Heatmap", "mountHeatmap"], ["WaterfallChart", "mountWaterfall"]
])

function editable(component: string, request: object) {
  const mount = mounts.get(component)
  if (!mount) throw Error("Missing editable mount for " + component)
  const pkg = charts.has(component) ? "static-host" : component === "Scatterplot" ? "scatter-host" : "chart-feeds"
  const javascript = [
    'import { ' + mount + ' } from "@semiotic-experiment/' + pkg + '"',
    'export default async function draw(element, request) {',
    '  const chart = await ' + mount + '(element, request)',
    '  await chart.ready',
    '  return chart',
    '}'
  ].join("\n")
  return { javascript, request }
}

/** Bind exactly the same field roles and apply the same fallback as the browser. */
export function nativePlan(args: Source): Plan {
  if (args.props !== undefined || args.contract !== undefined)
    return { error: "Supply a native request without props or contract" }
  if (args.nativeView !== undefined && args.nativeAnswer === undefined)
    return { error: "nativeView requires nativeAnswer" }
  if (args.nativeIntent === undefined) {
    if (!args.nativeSource || typeof args.component !== "string") return { error: "Missing native source" }
    return explicit(args.component, args.nativeSource as Source)
  }
  if (args.nativeSource !== undefined || args.component !== "auto")
    return { error: "Use component 'auto' and omit nativeSource when supplying nativeIntent" }

  const result = suggestFields(args.nativeIntent)
  const { suggestions, diagnostics } = result
  const [view, alternative] = suggestions
  if (!view) return { error: diagnostics[0]?.message ?? "Cannot bind the supplied fields" }
  const { component, reasons, caveats } = view
  const choice: NativeChoice = { component, reasons, caveats, diagnostics }
  if ("reversal" in result && result.reversal) choice.reversal = result.reversal
  if ("table" in view) {
    if (args.nativeAnswer !== undefined)
      return { error: "The chosen view is a table. Omit nativeAnswer to read the exact rows." }
    return { table: view.table, choice: { ...choice, caveats: alternative?.caveats ?? caveats } }
  }
  const { request } = view
  choice.editable = editable(component, request)
  if ("aggregation" in request) {
    const { data, plot, idField, ...fields } = request
    const chart = rectangles.get(component)
    return { component, choice, source: {
      source: { chart, ...fields, idField, data }, view: { chart, ...fields, plot }
    } }
  }
  if ("connectors" in request) {
    const { plot, data, connectors } = request
    return { component, choice, source: {
      source: { chart: "waterfall", plot, capacity: data.length, data: data.map((row, time) => ({ ...row, time })) },
      view: { chart: "waterfall", plot, connectors, x: "step" }
    } }
  }
  if ("rows" in request) return { component, source: request, choice }
  if ("nodes" in request) {
    const networkKind = networks.get(component)
    if (!networkKind) return { error: "Unsupported network choice" }
    return { component, networkKind, source: { kind: networkKind, ...request }, choice }
  }
  const { data: rows, axes, plot } = request
  const source = component === "ConnectedScatterplot"
    ? { version: 4, chart: "connected-scatterplot", plot, axes, rows, direction: request.direction }
    : { version: 3, capacity: rows.length, idType: "string", plot, axes,
        commands: [{ op: "replace", expectedRevision: 0, rows }] }
  return { component, source, choice }
}
