// The worker runs from the installed package in both Node module formats.
const { parentPort, workerData } = require("node:worker_threads")
const { requestJson, limits } = workerData
const fail = (code, message) => parentPort.postMessage({ code, message })
const isRecord = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value)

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
