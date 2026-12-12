import { suggestChartViews } from "../../../../experiments/semiotic-4/packages/communication/interop.mjs"
import { composeMarks } from "../../../../experiments/semiotic-4/packages/static-host/dist/index.js"
import { itinerary, long, readers, source, wide } from "../../../../experiments/semiotic-4/examples/ferries.mjs"

export { long, readers, wide }

export function recommend(data, visits) {
  const result = suggestChartViews({ ...data, insight: { source, visits } })
  if (!result.history) throw new Error(result.diagnostics[0].message)
  return result
}

export const { groups, claims } = recommend(long, [{ weights: {}, skills: [], budget: 0 }])
export const journeys = readers.map(reader => {
  const visits = itinerary(reader, claims)
  return { visits, history: recommend(long, visits).history }
})

export const names = { overall: "Overall", exceptions: "Late trips", within: "By route", reversal: "The reversal" }
export const colors = { Gull: "#006863", Tern: "#b23c20" }
export const percent = (n, d) => Math.round(1000 * n / d) / 10
export const rate = c => percent(c.success, c.total)
export const port = g => percent(g.cells[1].total, g.total)
export function atMix(g, share) {
  const [sea, harbor] = g.cells.map(c => c.success / c.total)
  return Math.round(10 * ((100 - share) * sea + share * harbor)) / 10
}

// A rate bar and the point on the line use the same numerator records.
// Keep the units and denominator attached when a mark changes jobs.
const definitions = []
for (const g of groups) {
  const rows = long.rows.filter(r => r.line === g.name)
  for (const row of rows) {
    for (const [unit, value] of [["on", row.onTime], ["late", row.trips - row.onTime], ["total", row.trips]]) {
      definitions.push({ id: unit + row.tripSet, label: row.tripSet, kind: "reading", record: row.tripSet, value })
    }
  }
  function add(id, label, unit, ids, whole) {
    definitions.push({ id: g.name + id, kind: "sum", label: g.name + " · " + label,
      subjects: ids.map(k => unit + k),
      bindings: { categoryMembership: g.name, encodedValue: whole ? [unit, "of", whole] : unit } })
  }
  const all = rows.map(r => r.tripSet)
  add("-overall", "All routes", "on", all, g.total)
  add("-late", "All routes", "late", all)
  g.cells.forEach((cell, i) => {
    add("-rate" + i, cell.name, "on", cell.ids, cell.total)
    add("-share" + i, cell.name, "total", cell.ids, g.total)
  })
}
export const marks = composeMarks(definitions)
export function describe(mark) {
  const unit = mark.bindings.encodedValue
  if (mark.id.endsWith("-late")) return mark.label + " · " + mark.value + " late trips"
  return mark.label + " · " + mark.value + " of " + unit[2] +
    (unit[0] === "on" ? " on time" : " trips") + " · " + percent(mark.value, unit[2]) + "%"
}
