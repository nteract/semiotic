import { prepareBoxPlot } from "../../../experiments/semiotic-4/packages/layout-feed/box-plot.mjs"
import { prepareV3Bars } from "../../../experiments/semiotic-4/packages/react/src/v3-profile.ts"

export const colors = { North: "#196783", South: "#b84919" }
export const money = value => (value < 0 ? "−$" : "$") + (Number.isInteger(value) ? Math.abs(value) : Math.abs(value).toFixed(2))

const orders = [
  { id: "Sale", region: "North", day: 1, items: 3, amount: 25 },
  { id: "Gift", region: "North", day: 1, items: 3, amount: 0 },
  { id: "Refund", region: "North", day: 2, items: 1, amount: -5 },
  { id: "Pending", region: "North", day: 3, items: 4, amount: null },
  { id: "Wholesale", region: "South", day: 4, items: 6, amount: 80 },
  { id: "Retail", region: "South", day: 3, items: 2, amount: 20 },
]
// The longer ledger has enough observations to distinguish an outlier from a whisker.
const ledger = [
  ...orders,
  { id: "Return", region: "North", day: 1, items: 1, amount: -10 },
  { id: "Pickup", region: "North", day: 2, items: 4, amount: 35 },
  { id: "Delivery", region: "North", day: 3, items: 5, amount: 40 },
  { id: "Bulk", region: "North", day: 4, items: 6, amount: 65 },
  { id: "Web", region: "South", day: 1, items: 2, amount: 26 },
  { id: "Store", region: "South", day: 2, items: 3, amount: 28 },
]
export const plot = { width: 510, height: 200 }

export function regionalOrders(corrected, distributions) {
  return (distributions ? ledger : orders).map(row => corrected && row.id === "Refund"
    ? { ...row, region: "South", day: 3, amount: -7 } : row)
}

export function report(corrected, selection, revision, distributions) {
  const { filters, matches } = selection
  const region = filters.region?.values[0] ?? ""
  const { min: fromDay = 1, max: throughDay = 5 } = filters.day ?? {}
  const data = regionalOrders(corrected, distributions)
  const interval = data.filter(row => row.day >= fromDay && row.day <= throughDay)
  const ids = data.filter(matches).map(row => row.id)
  const totals = includeIds => prepareV3Bars("BarChart", {
    data, categoryAccessor: "region", valueAccessor: "amount",
  }, { plot, aggregate: "sum", trace: { revision, unit: "USD", includeIds } }).trace
  const trace = totals(ids)
  const shown = new Set(trace.inputs.filter(row => row.omission !== "filtered").map(row => row.sourceId))
  const boxes = distributions && prepareBoxPlot({ data, categoryField: "region", valueField: "amount",
    includeIds: ids, revision, unit: trace.unit, inset: 8 })
  return {
    trace, region, corrected, fromDay, throughDay,
    boxes: boxes && { ...boxes, labels: boxReadings(boxes.trace) },
    totals: region ? totals(interval.map(row => row.id)).groups : trace.groups,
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

export function regionalReadings(trace, points) {
  const orders = new Map(points.map(row => [row.id, row]))
  const days = new Map()
  const members = new Map()
  const tips = new Map()
  const bars = trace.groups.map(({ category, value, sourceIds }) => {
    members.set(category, sourceIds)
    for (const id of sourceIds) {
      const row = orders.get(id)
      const key = category + "-" + row.day
      if (!members.has(key)) members.set(key, [])
      members.get(key).push(id)
      if (!days.has(key)) days.set(key, { id: key, x: row.day, y: 0, series: category, amounts: [] })
      const day = days.get(key)
      day.y += row.amount
      day.amounts.push(id + " " + money(row.amount))
    }
    tips.set(category, category + " · " + money(value) + " · " + sourceIds.length + (sourceIds.length === 1 ? " order" : " orders"))
    return { id: category, category, value }
  })
  const rows = Array.from(days.values(), ({ amounts, ...row }) => {
    tips.set(row.id, row.series + " · day " + row.x + " · " + money(row.y) + "\n" + amounts.join(", "))
    return row
  })
  const common = { version: 3, plot: { width: 265, height: 146 }, legend: false }
  return {
    tips, days, members,
    bar: {
      ...common, chart: "bar", orientation: "horizontal", sort: "value-desc", rows: bars,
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
