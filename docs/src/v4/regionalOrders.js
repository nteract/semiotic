import { explainTotalChange } from "../../../experiments/semiotic-4/packages/communication/total-change.mjs"
import { regionalOrders, regionalLead } from "../../../experiments/semiotic-4/examples/regional-orders.mjs"
import { prepareBoxPlot } from "../../../experiments/semiotic-4/packages/layout-feed/box-plot.mjs"
import { prepareV3Bars } from "../../../experiments/semiotic-4/packages/react/src/v3-profile.ts"

export { regionalOrders }
export const colors = { North: "#196783", South: "#b84919" }
export const money = value => (value < 0 ? "−$" : "$") + (Number.isInteger(value) ? Math.abs(value) : Math.abs(value).toFixed(2))

export const plot = { width: 510, height: 200 }

export function report(corrected, selection, revision, distributions) {
  const { clauses, matches, predicateFor } = selection
  const region = clauses.regions?.region.values[0] ?? ""
  const { min: fromDay = 1, max: throughDay = 5 } = clauses.dates?.day ?? {}
  const data = regionalOrders(corrected, distributions)
  const ids = rows => rows.filter(matches).map(row => row.id)
  const totals = (rows, includeIds, version, publishContributors = false) => prepareV3Bars("BarChart", {
    data: rows, categoryAccessor: "region", valueAccessor: "amount",
  }, { plot, aggregate: "sum", trace: { revision: version, unit: "USD", includeIds, publishContributors } })
  const included = ids(data)
  const { trace, request } = totals(data, included, revision, true)
  // Controls keep their alternatives visible. All chart marks use the full intersection.
  const inDates = predicateFor("regions")
  const inRegion = predicateFor("dates")
  const alternatives = inDates === matches ? trace : totals(data, data.filter(inDates).map(row => row.id), revision).trace
  const dayCounts = [0, 0, 0, 0, 0]
  for (const row of data) {
    if (row.amount !== null && inRegion(row)) dayCounts[row.day - 1]++
  }
  // Replay the same predicate on the original ledger. A correction can move
  // a record across a date boundary, so the two sets of IDs can differ.
  let change
  if (corrected && distributions) {
    const original = regionalOrders(false, true)
    change = explainTotalChange({ before: totals(original, ids(original), 0).trace, after: trace, left: "North", right: "South" })
  }
  const shown = new Set(trace.inputs.filter(row => row.omission !== "filtered").map(row => row.sourceId))
  const boxes = distributions && prepareBoxPlot({ data, categoryField: "region", valueField: "amount",
    includeIds: included, revision, unit: trace.unit, inset: 8 })
  return {
    trace, barRows: request.rows, region, corrected, fromDay, throughDay, change,
    boxes: boxes && { ...boxes, labels: boxReadings(boxes.trace) },
    totals: alternatives.groups, dayCounts,
    points: data.filter(row => shown.has(row.id)).map(row => ({
      ...row, magnitude: row.amount === null ? null : Math.abs(row.amount),
    })),
  }
}

function boxReadings({ groups, inputs }) {
  const amounts = new Map(inputs.map(row => [row.sourceId, row.value]))
  const rank = reading => reading.sourceIds.map(id => id + " " + money(amounts.get(id))).join(", ")
  const labels = new Map()
  for (const { category, median, quartiles, whisker, outliers } of groups) {
    const add = (mark, label, detail, members = mark.sourceIds) => labels.set(mark.markId, {
      members: [...new Set(members)],
      heading: category + " " + label, detail, tip: category + " · " + label + "\n" + detail,
    })
    add(median, "median " + money(median.value), rank(median))
    const ends = [quartiles.q1, quartiles.q3]
    add(quartiles, "middle 50%", ends.map(q => money(q.value) + " · " + rank(q)).join("\n"), ends.flatMap(q => q.sourceIds))
    add(whisker, "whiskers", rank(whisker.lower) + " to " + rank(whisker.upper),
      [...whisker.lower.sourceIds, ...whisker.upper.sourceIds])
    add(whisker.lower, "lower whisker", rank(whisker.lower))
    add(whisker.upper, "upper whisker", rank(whisker.upper))
    for (const outlier of outliers) add(outlier, "outlier", outlier.sourceId + " " + money(outlier.value), [outlier.sourceId])
  }
  return labels
}

export function regionalReadings(barRows, points) {
  const orders = new Map(points.map(row => [row.id, row]))
  const days = new Map()
  const members = new Map()
  const tips = new Map()
  for (const { category, value, barTrace: { inputs } } of barRows) {
    for (const { sourceId: id } of inputs) {
      const row = orders.get(id)
      const key = category + "-" + row.day
      if (!members.has(key)) members.set(key, [])
      members.get(key).push(id)
      if (!days.has(key)) days.set(key, { id: key, x: row.day, y: 0, series: category, amounts: [] })
      const day = days.get(key)
      day.y += row.amount
      day.amounts.push(id + " " + money(row.amount))
    }
    tips.set(category, category + " · " + money(value) + " · " + inputs.length + (inputs.length === 1 ? " order" : " orders"))
  }
  const rows = Array.from(days.values(), ({ amounts, ...row }) => {
    tips.set(row.id, row.series + " · day " + row.x + " · " + money(row.y) + "\n" + amounts.join(", "))
    return row
  })
  const common = { version: 3, plot: { width: 265, height: 146 }, legend: false }
  return {
    tips, days, members,
    bar: {
      ...common, chart: "bar", orientation: "horizontal", sort: "value-desc", rows: barRows,
      annotations: regionalLead(barRows).map(note => ({ ...note, placement: "fixed", noWrap: true })),
      labels: { title: "Regional totals", xLabel: "Total (USD)", yLabel: "Region" },
      styleRules: Object.entries(colors).map(([eq, fill]) => ({ when: { field: "id", eq }, style: { fill } })),
    },
    line: {
      ...common, chart: "line", sort: "x", series: Object.keys(colors), rows,
      labels: { title: "Daily totals", xLabel: "Day", yLabel: "Total (USD)" },
      theme: { version: 1, colors: { categorical: Object.values(colors) } },
      xExtent: [1, 4],
    },
  }
}
