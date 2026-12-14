import { chartRoles, checkBytes, defaultPlot, fail, plotSize, pointer, ProfileError, record, sequence, staticProfile, validText } from "./interop-profile.mjs"

export function bindings(fields, roles) {
  record(fields, "/fields", ["id", ...roles])
  for (const [role, field] of Object.entries(fields)) validText(field, "/fields/" + role)
  for (const role of roles) {
    if (!Object.hasOwn(fields, role)) fail("MISSING_FIELD", "/fields/" + role, "Provide the column for " + role)
  }
  return fields
}

// A pair of measurements and an ordered path have the same point geometry.
// Only a separate, strictly advancing field warrants connecting the readings.
function pointViews(table, plot, audience, ordered, tabular, diagnostics) {
  function tableOnly(code, path, message) {
    diagnostics.push({ code, severity: "warning", path, message })
    return { suggestions: [tabular], diagnostics }
  }
  if (table.rows.length < 2)
    return tableOnly("TOO_FEW_POINTS", "/rows", "A comparison needs at least two paired observations")
  let previous = -Infinity, xmin = Infinity, xmax = -Infinity, ymin = Infinity, ymax = -Infinity
  const data = []
  for (const [i, { id, cells: [x, y, order] }] of table.rows.entries()) {
    if (!Number.isFinite(x) || !Number.isFinite(y))
      return tableOnly("INCOMPLETE_PAIR", "/rows/" + i, "Each point needs two finite measurements. The table retains the incomplete pair")
    if (ordered && (!Number.isFinite(order) || order <= previous))
      return tableOnly("AMBIGUOUS_ORDER", "/rows/" + i + "/order", "A path needs strictly increasing order values in the supplied rows")
    previous = order
    xmin = Math.min(xmin, x)
    xmax = Math.max(xmax, x)
    ymin = Math.min(ymin, y)
    ymax = Math.max(ymax, y)
    data.push({ id, x, y })
  }
  if (!ordered && (xmin === xmax || ymin === ymax))
    return tableOnly("CONSTANT_AXIS", "/rows", "Correlation requires variation in both measurements")
  // A preflight estimate using the full plot. Capture the actual mark centers
  // on the mounted chart to inspect its final layout, including any padding.
  const pixel = (value, low, high, span) => {
    if (low === high) return 0
    const t = Number.isFinite(high - low) ? (value - low) / (high - low)
      : (value / 2 - low / 2) / (high / 2 - low / 2)
    return Math.min(Math.ceil(span) - 1, Math.floor(t * span))
  }
  const bins = new Set()
  for (const { x, y } of data) bins.add(pixel(x, xmin, xmax, plot.width) + "/" + pixel(y, ymin, ymax, plot.height))
  const caveats = []
  const dense = bins.size < data.length || plot.width < 2 || plot.height < 2
  if (dense) caveats.push("The plot cannot separate all point centers or both axis ends at nominal CSS pixel resolution")
  if (ordered) caveats.push("Segments show succession. Use the table to compare order values and intervals between observations")
  else caveats.push("The plot shows association. It cannot establish a cause")
  const [xLabel, yLabel, orderLabel] = table.columns
  const request = { data, plot, labels: { xLabel, yLabel } }
  checkBytes(JSON.stringify(request))
  const visual = { component: ordered ? "ConnectedScatterplot" : "Scatterplot", request, caveats,
    reasons: [ordered ? "Follow both measurements in increasing " + orderLabel + " order, including reversals on either axis"
      : "Compare paired measurements on two numeric axes without implying a sequence"] }
  return { suggestions: audience === "visual" && !dense ? [visual, tabular] : [tabular, visual], diagnostics }
}

// Removing sources in dependency order answers two questions without laying
// out a trial chart. Can every child be reached? Can every flow run forward?
function isAcyclic(ids, edges) {
  const incoming = new Map(), outgoing = new Map()
  for (const id of ids) {
    incoming.set(id, 0)
    outgoing.set(id, [])
  }
  for (const { source, target } of edges) {
    incoming.set(target, incoming.get(target) + 1)
    outgoing.get(source).push(target)
  }
  const ready = [...ids].filter(id => incoming.get(id) === 0)
  for (const id of ready) for (const next of outgoing.get(id)) {
    const left = incoming.get(next) - 1
    incoming.set(next, left)
    if (!left) ready.push(next)
  }
  return ready.length === ids.size
}

const byteCount = new TextEncoder()
const identifier = id => typeof id === "string" && id.trim() && !/[\p{Cc}\p{Cs}\ufffe\uffff]/u.test(id) && byteCount.encode(id).length <= 128
const weight = n => Number.isInteger(n) && n > 0 && n <= 1_000_000
function structuralViews(intent, table, plot, audience, tabular, diagnostics) {
  function tableOnly(code, message) {
    diagnostics.push({ code, severity: "warning", path: "/rows", message })
    return { suggestions: [tabular], diagnostics }
  }
  const { rows, columns } = table
  const { width, height } = plot
  if (width > 8192 || height > 8192 || width * height > 16_777_216)
    return tableOnly("PLOT_LIMIT", "The requested network plot exceeds the snapshot limit")
  if (new Set(columns).size !== columns.length || !rows.every(row => identifier(row.id)))
    return tableOnly("INVALID_BINDING", "Use distinct columns and nonempty IDs of at most 128 UTF-8 bytes")
  let component, request, reason, caveat
  let crowded = width < 2 || height < 2 || rows.length > width * height
  if (intent === "flow") {
    if (rows.length > 256) return tableOnly("FLOW_SIZE", "A network layout accepts at most 256 edges")
    const ids = new Set(), edges = []
    for (const { id, cells: [source, target, value] } of rows) {
      if (!identifier(source) || !identifier(target) || !weight(value))
        return tableOnly("INVALID_FLOW", "Each flow needs text endpoints and an integer weight from 1 to 1000000")
      ids.add(source)
      ids.add(target)
      edges.push({ id, source, target, value })
    }
    const forward = isAcyclic(ids, edges)
    if (ids.size > (forward ? 128 : 64))
      return tableOnly("FLOW_SIZE", forward ? "A Sankey accepts at most 128 nodes" : "A chord diagram accepts at most 64 nodes")
    component = forward ? "SankeyDiagram" : "ChordDiagram"
    reason = forward ? "Every transfer can run forward through successive stages" :
      "A directed cycle prevents a forward-only layout. Ribbons keep the returning transfers"
    caveat = forward ? "A node can receive and send different amounts. Read individual links for transferred values" :
      "Read the direction and amount from the cited edge records, especially where ribbons overlap"
    request = { plot, nodes: [...ids].map(id => ({ id })), edges }
  } else {
    if (rows.length > 64) return tableOnly("TREE_SIZE", "A hierarchy layout accepts at most 64 nodes")
    const ids = new Set(rows.map(row => row.id))
    const parents = new Set(), edges = []
    for (const { id, cells: [parent] } of rows) {
      if (parent === null) continue
      if (!ids.has(parent)) return tableOnly("UNKNOWN_PARENT", "Every parent must name an existing node")
      parents.add(parent)
      edges.push({ source: parent, target: id })
    }
    if (edges.length !== rows.length - 1 || !isAcyclic(ids, edges))
      return tableOnly("INVALID_HIERARCHY", "The hierarchy needs one root and no cycles")
    const area = intent === "part-to-whole"
    const nodes = []
    let smallest = Infinity, total = 0
    for (const { id, cells: [parent, value] } of rows) {
      if (parents.has(id) ? value != null : columns.length === 2 && !weight(value))
        return tableOnly("INVALID_WEIGHT", "Leave branch weights null. Each leaf needs an integer weight from 1 to 1000000")
      nodes.push({ id, ...(parent !== null && { parent }), ...(value != null && { value }) })
      if (value != null) {
        total += value
        smallest = Math.min(smallest, value)
      }
    }
    if (area && smallest * width * height < total) crowded = true
    component = area ? "Treemap" : "TreeDiagram"
    reason = area ? "Show each leaf's share of the total within its parent" : "Follow a unique path from the root to each node"
    caveat = area ? "Area encodes leaf weight. Consult the path to identify the containing branches" :
      "Connections show parentage. Spacing does not measure distance or weight"
    request = { plot, nodes }
  }
  const caveats = crowded ? ["The plot cannot allot a CSS pixel to every mark or separate both axis ends", caveat] : [caveat]
  const visual = { component, request, reasons: [reason], caveats }
  return { suggestions: audience === "visual" && !crowded ? [visual, tabular] : [tabular, visual], diagnostics }
}

export function suggestFields(options) {
  const diagnostics = []
  try {
    record(options, "", ["rows", "fields", "intent", "audience", "plot"])
    const { fields, intent, audience = "visual" } = options
    const ordered = intent === "change-detection"
    const paired = ordered || intent === "correlation"
    const hierarchy = intent === "hierarchy" || intent === "part-to-whole"
    if (!paired && !hierarchy && !["flow", "trend", "compare-categories", "lookup"].includes(intent))
      fail("UNSUPPORTED_INTENT", "/intent", "Expected trend, compare-categories, correlation, change-detection, hierarchy, part-to-whole, flow or lookup")
    if (!["visual", "screen-reader", "agent"].includes(audience)) fail("UNSUPPORTED_AUDIENCE", "/audience", "Expected visual, screen-reader or agent")
    const roles = intent === "lookup" ? Object.keys(record(fields, "/fields", ["id", "x", "y", "category", "value"])).filter(k => k !== "id")
      : hierarchy ? (intent === "part-to-whole" || Object.hasOwn(fields ?? {}, "value") ? ["parent", "value"] : ["parent"])
      : intent === "flow" ? ["source", "target", "value"]
      : ordered ? ["x", "y", "order"] : chartRoles(intent === "trend" || paired ? "line" : "bar")
    bindings(fields, roles)
    if (hierarchy && !Object.hasOwn(fields, "id")) fail("MISSING_FIELD", "/fields/id", "Parent references require stable node IDs")
    if (!roles.length) fail("MISSING_FIELD", "/fields", "Choose at least one value column")
    const plot = plotSize(options.plot ?? defaultPlot)
    const columns = roles.map(role => fields[role])
    const ids = new Set()
    const tableRows = sequence(options.rows, "/rows").map((row, i) => {
      const path = "/rows/" + i
      record(row, path)
      const id = fields.id ? validText(Object.hasOwn(row, fields.id) ? row[fields.id] : null, path + "/id", true) : "row:" + i
      if (ids.has(id)) fail("DUPLICATE_ID", path + "/id", "IDs must be unique")
      ids.add(id)
      const cells = columns.map(key => {
        if (!Object.hasOwn(row, key)) fail("MISSING_COLUMN", path + "/" + pointer(key), "A bound column is absent; use null for an observed missing value")
        const value = row[key]
        if (value !== null && typeof value !== "string" && typeof value !== "boolean" && !Number.isFinite(value)) {
          fail("INVALID_CELL", path + "/" + pointer(key), "Expected a finite number, text, boolean or null")
        }
        return value
      })
      return { id, cells }
    })
    if (!fields.id) diagnostics.push({ code: "GENERATED_IDS", severity: "warning", path: "/fields/id", message: "Source IDs refer to row positions in this projection only" })
    const table = { columns, rows: tableRows }
    checkBytes(JSON.stringify(table))
    const tabular = { component: "Table", table, reasons: ["Exact lookup of each selected value, including missing values"], caveats: [] }
    if (intent === "lookup" || !tableRows.length) return { suggestions: [tabular], diagnostics }
    if (hierarchy || intent === "flow") return structuralViews(intent, table, plot, audience, tabular, diagnostics)
    if (paired) {
      if (new Set(columns).size !== columns.length) fail("AMBIGUOUS_COLUMN", "/fields", "Bind different columns for each measurement and order")
      return pointViews(table, plot, audience, ordered, tabular, diagnostics)
    }
    const chart = intent === "trend" ? "line" : "bar"
    let request
    try {
      request = staticProfile({ version: 3, chart, plot, labels: { xLabel: columns[0], yLabel: columns[1] },
        rows: tableRows.map(({ id, cells }) => ({ id, [roles[0]]: cells[0], [roles[1]]: cells[1] })) })
    } catch (error) {
      if (!(error instanceof ProfileError)) throw error
      return { suggestions: [tabular], diagnostics: [...diagnostics, error.diagnostic] }
    }
    const drawn = request.rows.filter(row => roles.every(role => row[role] !== null)).length
    if (chart === "line") {
      let previous
      for (const row of request.rows) {
        if (row.x === null || row.y === null) continue
        if (previous !== undefined && row.x < previous) {
          diagnostics.push({ code: "UNORDERED_TREND", severity: "warning", path: "/rows", message: "Authored x values move backwards. A trend view would imply a different reading order" })
          return { suggestions: [tabular], diagnostics }
        }
        previous = row.x
      }
      const contiguous = request.rows.some((row, i, rows) => i > 0 && row.x !== null && row.y !== null && rows[i - 1].x !== null && rows[i - 1].y !== null)
      if (!contiguous) {
        diagnostics.push({ code: "NO_LINE_SEGMENT", severity: "warning", path: "/rows", message: "A trend needs two consecutive observations with both coordinates" })
        return { suggestions: [tabular], diagnostics }
      }
    } else if (!drawn) {
      diagnostics.push({ code: "NO_DRAWABLE_ROWS", severity: "warning", path: "/rows", message: "Every measured value is missing" })
      return { suggestions: [tabular], diagnostics }
    }
    const caveats = []
    const dense = chart === "bar" ? 0.8 * plot.width / request.rows.length < 1 : drawn > plot.width
    if (dense) caveats.push(chart === "bar" ? "Nominal bar width is below one CSS pixel" : "There are more plotted observations than horizontal CSS pixels")
    if (drawn < tableRows.length) caveats.push((tableRows.length - drawn) + " retained rows have missing measurements")
    const visual = { component: chart === "line" ? "LineChart" : "BarChart", request,
      reasons: [chart === "line" ? "Consecutive observations follow the authored x order" : "One measured value per distinct category on a common zero baseline"], caveats }
    return { suggestions: audience === "visual" && !dense ? [visual, tabular] : [tabular, visual], diagnostics }
  } catch (error) {
    if (!(error instanceof ProfileError)) throw error
    return { suggestions: [], diagnostics: [...diagnostics, error.diagnostic] }
  }
}
