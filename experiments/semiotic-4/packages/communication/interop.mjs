import { bindings, suggestFields } from "./field-views.mjs"
import {
  chartRoles, defaultPlot, fail, maxRows, parseWire,
  pointer, ProfileError, record, result, serializeProfile, staticProfile
} from "./interop-profile.mjs"
export { assessMetaphor } from "./metaphors.mjs"
import { evidenceSuggestions } from "./view-evidence.mjs"
import { nextView } from "./next-view.mjs"
import { progressiveSuggestions } from "./suggestion.mjs"
import { exportVega, importVega } from "./interop-vega.mjs"

import { rateSuggestions } from "./rates.mjs"
import { patternSuggestions } from "./patterns.mjs"
export { planInsightViews, rankInsightViews } from "./insights.mjs"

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

export function chartFromArrow(table, options) {
  return result("arrow-table", "semiotic-static", (_losses, diagnostics) => {
    record(options, "", ["chart", "fields", "plot", "title", "axes", "seriesLabel"])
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
    return staticProfile({ version: 4, chart: options.chart, plot: options.plot ?? defaultPlot, rows,
      ...(options.title !== undefined && { title: options.title }),
      ...(options.axes !== undefined && { axes: options.axes }),
      ...(options.seriesLabel !== undefined && { seriesLabel: options.seriesLabel }) })
  })
}

export function suggestChartViews(options, interaction) {
  const diagnostics = []
  try {
    if (options && Object.hasOwn(options, "evidence")) return evidenceSuggestions(options, interaction)
    if (options && Object.hasOwn(options, "metaphor")) return nextView(options)
    if (options && Object.hasOwn(options, "insight"))
      return options.insight && Object.hasOwn(options.insight, "kind") ? patternSuggestions(options) : rateSuggestions(options)
    if (options && Object.hasOwn(options, "decision")) return progressiveSuggestions(options, suggestChartViews)
    return suggestFields(options)
  } catch (error) {
    if (!(error instanceof ProfileError)) throw error
    return { suggestions: [], diagnostics: [...diagnostics, error.diagnostic], ...(options && Object.hasOwn(options, "metaphor") && { rejected: [] }) }
  }
}
