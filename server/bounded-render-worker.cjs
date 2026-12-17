// The worker runs from the installed package in both Node module formats.
const { parentPort, workerData } = require("node:worker_threads")
const { requestJson, limits } = workerData
const fail = (code, message) => parentPort.postMessage({ code, message })
const isRecord = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value)

// Conservative estimates for layouts where a small JSON option can multiply
// the work. These are admission checks, separate from the actual scene limits.
function layoutWork(component, props) {
  const frame = props.frameProps
  const length = (rows) => Array.isArray(rows) ? rows.length : 0
  const count = (value) => Math.max(1, Math.ceil(value))
  if (component === "ForceDirectedGraph" || component === "ChordDiagram") {
    const edges = length(frame?.edges ?? props.edges)
    const nodes = length(frame?.nodes ?? props.nodes) || 2 * edges
    if (component === "ChordDiagram") return nodes * nodes
    const iterations = frame?.iterations ?? props.iterations ?? 300
    return Math.max(1, nodes + edges) * count(iterations)
  }
  if (["Histogram", "ViolinPlot", "RidgelinePlot"].includes(component)) {
    const bins = frame?.bins ?? props.bins ?? (component === "RidgelinePlot" ? 20 : 25)
    return Math.max(1, length(frame?.data ?? props.data)) * count(bins)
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
