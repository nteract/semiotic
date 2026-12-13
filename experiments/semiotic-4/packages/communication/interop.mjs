import {
  chartRoles, checkBytes, defaultPlot, fail, maxRows, parseWire, plotSize,
  pointer, ProfileError, record, result, sequence, serializeProfile, staticProfile, validText
} from "./interop-profile.mjs"
export { assessMetaphor } from "./metaphors.mjs"
import { nextView } from "./next-view.mjs"
import { progressiveSuggestions } from "./suggestion.mjs"
import { exportVega, importVega } from "./interop-vega.mjs"

import { rateSuggestions } from "./rates.mjs"
export { planInsightViews } from "./insights.mjs"

const formats = ["semiotic-static", "semiotic-json", "vega-lite"]

export function translateChart(options) {
  const property = name => options == null ? undefined : Object.getOwnPropertyDescriptor(options, name)?.value
  const from = property("from"), to = property("to")
  return result(formats.includes(from) ? from : "unknown", formats.includes(to) ? to : "unknown", (losses, diagnostics) => {
    record(options, "", ["from", "to", "input", "allowLoss", "idField"])
    if (!formats.includes(from) || !formats.includes(to) || (from === "vega-lite" && to === "vega-lite")) {
      fail("UNSUPPORTED_FORMAT", "", "Choose a supported import or export for a Semiotic static chart")
    }
    if (options.idField !== undefined && from !== "vega-lite") fail("UNSUPPORTED_FIELD", "/idField", "The native profile already uses id")
    if (Object.hasOwn(options, "allowLoss") && typeof options.allowLoss !== "boolean") {
      fail("INVALID_OPTION", "/allowLoss", "Expected a boolean")
    }
    if (from === "vega-lite" || to === "vega-lite") {
      losses.push({ code: "RENDERER_CONTRACT", path: "", message: "The target supplies its own navigation, accessible presentation, evidence and interactions" })
      losses.push({ code: "RENDERER_GEOMETRY", path: "/encoding", message: "Pixel geometry, scale defaults, ticks, styling and mark layers can change between renderers" })
    }
    const profile = from === "vega-lite" ? importVega(options.input, options.idField, losses, diagnostics)
      : staticProfile(from === "semiotic-json" ? parseWire(options.input) : options.input)
    if (to === "semiotic-json") return serializeProfile(profile)
    if (to === "vega-lite") return exportVega(profile)
    return profile
  }, property("allowLoss") === true)
}

function bindings(fields, roles) {
  record(fields, "/fields", ["id", ...roles])
  for (const [role, field] of Object.entries(fields)) validText(field, "/fields/" + role)
  for (const role of roles) {
    if (!Object.hasOwn(fields, role)) fail("MISSING_FIELD", "/fields/" + role, "Provide the column for " + role)
  }
  return fields
}

export function chartFromArrow(table, options) {
  return result("arrow-table", "semiotic-static", (_losses, diagnostics) => {
    record(options, "", ["chart", "fields", "plot", "labels"])
    const roles = chartRoles(options.chart)
    const fields = bindings(options.fields, roles)
    if (!table || !Number.isSafeInteger(table.numRows) || table.numRows < 0 || table.numRows > maxRows ||
        typeof table.getChild !== "function" || !Array.isArray(table.schema?.fields)) {
      fail("INVALID_TABLE", "/table", "Expected an Arrow-compatible decoded table with up to 50000 rows")
    }
    const vectors = new Map()
    const selected = new Set(Object.values(fields))
    for (const field of table.schema.fields) {
      if (!selected.has(field?.name)) continue
      if (vectors.has(field.name)) fail("AMBIGUOUS_COLUMN", "/fields", "A selected schema field appears twice")
      let vector
      try { vector = table.getChild(field.name) }
      catch { fail("COLUMN_READ_FAILED", "/fields/" + pointer(field.name), "The decoded table could not open the selected column") }
      if (!vector || typeof vector.get !== "function" || (vector.length !== undefined && vector.length !== table.numRows)) {
        fail("INVALID_COLUMN", "/fields", "A selected column has no matching row-aligned vector")
      }
      vectors.set(field.name, vector)
    }
    for (const [role, name] of Object.entries(fields)) {
      if (!vectors.has(name)) fail("MISSING_COLUMN", "/fields/" + role, "The table has no selected column named " + name)
    }
    if (!fields.id) diagnostics.push({ code: "GENERATED_IDS", path: "/fields/id", severity: "warning", message: "Generated IDs identify row positions in this projection only" })
    const project = Object.entries(fields)
    const rows = Array.from({ length: table.numRows }, (_, i) => {
      const row = {}
      const values = new Map()
      for (const [name, vector] of vectors) {
        try { values.set(name, vector.get(i)) }
        catch { fail("COLUMN_READ_FAILED", "/rows/" + i + "/" + pointer(name), "The decoded vector could not return this cell") }
      }
      for (const [role, name] of project) {
        let value = values.get(name)
        if (typeof value === "bigint" && role !== "id" && role !== "category") {
          if (value < BigInt(Number.MIN_SAFE_INTEGER) || value > BigInt(Number.MAX_SAFE_INTEGER)) {
            fail("PRECISION_LOSS", "/rows/" + i + "/" + role, "This integer exceeds the native safe integer range")
          }
          value = Number(value)
        }
        row[role] = value
      }
      if (!fields.id) row.id = "row:" + i
      return row
    })
    return staticProfile({ version: 3, chart: options.chart, plot: options.plot ?? defaultPlot, rows,
      ...(options.labels !== undefined && { labels: options.labels }) })
  })
}

export function suggestChartViews(options) {
  const diagnostics = []
  try {
    if (options && Object.hasOwn(options, "metaphor")) return nextView(options)
    if (options && Object.hasOwn(options, "insight")) return rateSuggestions(options)
    if (options && Object.hasOwn(options, "decision")) return progressiveSuggestions(options, suggestChartViews)
    record(options, "", ["rows", "fields", "intent", "audience", "plot"])
    const { fields, intent, audience = "visual" } = options
    if (!["trend", "compare-categories", "lookup"].includes(intent)) fail("UNSUPPORTED_INTENT", "/intent", "Expected trend, compare-categories or lookup")
    if (!["visual", "screen-reader", "agent"].includes(audience)) fail("UNSUPPORTED_AUDIENCE", "/audience", "Expected visual, screen-reader or agent")
    const roles = intent === "lookup" ? Object.keys(record(fields, "/fields", ["id", "x", "y", "category", "value"])).filter(k => k !== "id")
      : chartRoles(intent === "trend" ? "line" : "bar")
    bindings(fields, roles)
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
    return { suggestions: [], diagnostics: [...diagnostics, error.diagnostic], ...(options && Object.hasOwn(options, "metaphor") && { rejected: [] }) }
  }
}
