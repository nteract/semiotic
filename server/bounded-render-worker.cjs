// The worker runs from the installed package in both Node module formats.
const { parentPort, workerData } = require("node:worker_threads")
const { requestJson, limits } = workerData
const fail = (code, message) => parentPort.postMessage({ code, message })
const isRecord = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value)

// normalizeNetworkData fills in endpoints even for a partial node list.
// JSON requests have field-name accessors and IDs normalize to strings.
function networkSize(props) {
  const nodes = Array.isArray(props.nodes) ? props.nodes : []
  const edges = Array.isArray(props.edges) ? props.edges : []
  const id = props.nodeIDAccessor ?? "id"
  const source = props.sourceAccessor ?? "source"
  const target = props.targetAccessor ?? "target"
  const ids = new Set()
  for (const node of nodes) {
    if (node?.[id] != null) ids.add(String(node[id]))
  }
  for (const edge of edges) {
    if (edge?.[source] == null || edge[target] == null) continue
    ids.add(String(edge[source]))
    ids.add(String(edge[target]))
  }
  return { nodes: Math.max(nodes.length, ids.size), edges: edges.length }
}

// Conservative estimates for layouts where a small JSON option can multiply
// the work. These are admission checks, separate from the actual scene limits.
function layoutWork(component, props) {
  // Mirror the chart builders' defaults before the frame overrides them.
  const defaults = {
    ForceDirectedGraph: { chartType: "force", iterations: props.iterations },
    ChordDiagram: { chartType: "chord" },
    Histogram: { chartType: "histogram", bins: props.bins ?? 25 },
    ViolinPlot: { chartType: "violin", bins: props.bins ?? 25 },
    RidgelinePlot: { chartType: "ridgeline", bins: props.bins ?? 20 }
  }[component]
  const frame = { ...defaults, ...props.frameProps }
  // The static network frame falls back to force for a cleared chartType.
  const layout =
    frame.chartType || (Object.hasOwn(frame, "chartType") && "force")
  const count = (value) => Math.max(1, Math.ceil(value))
  if (layout === "force" || layout === "chord") {
    const { nodes, edges } = networkSize({
      nodes: props.nodes,
      edges: props.edges,
      nodeIDAccessor: props.nodeIdAccessor ?? props.nodeIDAccessor,
      sourceAccessor: props.sourceAccessor,
      targetAccessor: props.targetAccessor,
      ...frame
    })
    if (layout === "chord") return nodes * nodes
    return Math.max(1, nodes + edges) * count(frame.iterations ?? 300)
  }
  if (["histogram", "violin", "ridgeline"].includes(layout)) {
    const rows = frame.data ?? props.data
    const bins = frame.bins || (layout === "histogram" ? 25 : 20)
    return Math.max(1, Array.isArray(rows) ? rows.length : 0) * count(bins)
  }
  return 0
}

function run() {
  let request
  try {
    request = JSON.parse(requestJson)
  } catch {
    return fail("INVALID_REQUEST", "Invalid render request JSON")
  }
  if (
    !isRecord(request) ||
    typeof request.component !== "string" ||
    !isRecord(request.props) ||
    (request.options !== undefined && !isRecord(request.options))
  ) {
    return fail("INVALID_REQUEST", "Expected { component, props, options? }")
  }

  const { component, props, options } = request
  if (component === "ScatterplotMatrix") {
    const fields = Array.isArray(props.fields) ? props.fields.length : 0
    const rows = Array.isArray(props.data) ? props.data.length : 0
    const requestedBins = Number.isFinite(props.histogramBins)
      ? props.histogramBins
      : 20
    const bins =
      props.diagonal === "label" ? 0 : Math.max(1, Math.floor(requestedBins))
    const work = fields * fields * Math.max(rows, 1) + fields * bins
    if (work > limits.maxMatrixWork)
      return fail("WORK_LIMIT", "Matrix exceeds maxMatrixWork")
  }

  const work = layoutWork(component, props)
  if (!Number.isFinite(work) || work > limits.maxLayoutWork)
    return fail("WORK_LIMIT", "Layout exceeds maxLayoutWork")

  const { renderChartWithEvidence } = require("semiotic/server")
  const result = renderChartWithEvidence(component, props, options)
  if (result.evidence.markCount > limits.maxMarks)
    return fail("MARK_LIMIT", "Scene exceeds maxMarks")
  if (
    result.svg.length > limits.maxOutputBytes ||
    Buffer.byteLength(JSON.stringify(result)) > limits.maxOutputBytes
  )
    return fail("OUTPUT_LIMIT", "Scene exceeds maxOutputBytes")
  parentPort.postMessage({ result })
}

try {
  run()
} catch {
  fail("RENDER_FAILED", "Chart could not be rendered")
}
