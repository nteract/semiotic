import { observeLinkedAnswers } from "../../../experiments/semiotic-4/packages/communication/answer.mjs"

const table = { kind: "table" }

// The application owns the ledger revision. Each mounted chart has its own
// generation and revision, so use the link to read their displayed rows.
export async function readRegionalEvidence(linked, view) {
  const [first, second] = view.trace.groups
  const Regions = second ? { kind: "compare", left: first.markId, right: second.markId, column: 1 }
    : first ? { kind: "lookup", id: first.markId } : table
  const result = await observeLinkedAnswers(linked, { Regions, Days: table, Orders: table, Cells: table, Boxes: table })
  if (result.status !== "answered" || !result.isCurrent()) throw Error("The linked readings changed. Try the filter again.")
  return reconcileOrders(view, result)
}

function check(ok, source) {
  if (!ok) throw Error(source + " no longer agrees with the filtered ledger.")
}

export function reconcileOrders({ trace, points, bins, boxes }, { answers, members }) {
  const rows = view => answers[view].table.rows
  const byId = view => new Map(rows(view).map(row => [row.id, row]))
  function checkMembers(view, id, expected) {
    const ids = members(view, id) ?? []
    const remaining = new Set(expected)
    check(ids.length === expected.length && ids.every(id => remaining.delete(id)), view)
  }

  // The scatterplot encodes magnitude. Only the signed inputs on the bar
  // distinguish a charge from a refund. Missing amounts never enter a sum.
  const orders = byId("Orders")
  check(orders.size === points.length, "Orders")
  for (const { id, day, items, region, amount } of points) {
    const row = orders.get(id)
    check(row && row.cells[0] === day && row.cells[1] === items && row.details?.category === region &&
      row.plotted === (amount !== null) && row.details.size === (amount === null ? null : Math.abs(amount)), "Orders")
    checkMembers("Orders", id, row.plotted ? [id] : [])
  }
  const cells = byId("Cells")
  check(answers.Cells.source.revision === bins.revision && cells.size === bins.groups.length, "Cells")
  for (const { markId, count, sourceIds, dimensions } of bins.groups) {
    check(cells.get(markId)?.cells[1] === count && sourceIds.length === count && sourceIds.every(id => {
      const order = orders.get(id)
      return order?.plotted && dimensions.every(({ lower, upper }, i) =>
        order.cells[i] >= lower && (upper === null || order.cells[i] < upper))
    }), "Cells")
    checkMembers("Cells", markId, sourceIds)
  }
  const distribution = byId("Boxes")
  check(boxes.trace.revision === trace.revision && boxes.trace.groups.length === trace.groups.length, "Boxes")
  for (const { median, outliers } of boxes.trace.groups) {
    for (const mark of [median, ...outliers]) {
      check(distribution.get(mark.markId)?.cells[1] === mark.value, "Boxes")
      checkMembers("Boxes", mark.markId, mark.sourceIds ?? [mark.sourceId])
    }
  }

  const bars = byId("Regions")
  const dates = byId("Days")
  const ledger = new Map(points.map(row => [row.id, row]))
  check(answers.Regions.coverage.totalRows === trace.groups.length && bars.size === trace.groups.length, "Regions")
  const groups = trace.groups.map(({ markId, category, value, sourceIds }) => {
    const bar = bars.get(markId)
    const sum = bar?.details?.barTrace
    check(bar?.plotted && bar.cells[0] === category && bar.cells[1] === value && sum?.revision === trace.revision &&
      sum.unit === trace.unit && sum.aggregate === "sum" && sum.inputs.length === sourceIds.length, "Regions")
    checkMembers("Regions", markId, sourceIds)
    const byDay = new Map()
    for (const [i, input] of sum.inputs.entries()) {
      const order = ledger.get(input.sourceId)
      check(input.sourceId === sourceIds[i] && order?.amount === input.value && order.region === category, "Regions")
      const day = orders.get(input.sourceId).cells[0]
      if (!byDay.has(day)) byDay.set(day, [])
      byDay.get(day).push(input)
    }
    const days = Array.from(byDay, ([day, inputs]) => {
      const id = category + "-" + day
      const row = dates.get(id)
      check(row?.plotted && row.details?.category === category && row.cells[0] === day &&
        row.cells[1] === inputs.reduce((sum, input) => sum + input.value, 0), "Days")
      checkMembers("Days", id, inputs.map(input => input.sourceId))
      dates.delete(id)
      return { day, inputs, value: row.cells[1] }
    })
    return { category, value: bar.cells[1], rank: bar.rowIndex, days: days.sort((a, b) => a.day - b.day) }
  })
  check(!dates.size, "Days")
  groups.sort((a, b) => a.rank - b.rank)
  return { groups, count: answers.Orders.evidence.drawnRowCount, omitted: rows("Orders").filter(row => !row.plotted).map(row => row.id) }
}
