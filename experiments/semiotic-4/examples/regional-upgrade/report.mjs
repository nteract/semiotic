import { regionalOrders } from "../regional-orders.mjs"

// The released dashboard groups the posted orders before passing them to v3.
// Keep zero-dollar gifts and signed refunds. Pending orders have no amount yet.
export function report(corrected) {
  const orders = regionalOrders(corrected, true)
  const posted = orders.filter(order => order.amount !== null)
  const total = rows => rows.reduce((sum, order) => sum + order.amount, 0)
  const dollars = amount => "USD " + Number(amount).toFixed(2)
  const date = time => new Date(Number(time)).toISOString().slice(0, 10)
  const daily = [...new Set(posted.map(row => row.day))].sort((a, b) => a - b)
  const regions = [...new Set(posted.map(row => row.region))]
  return {
    orders,
    scatter: {
      title: "Posted orders", xAccessor: "day", yAccessor: "amount", xLabel: "March day", yLabel: "Amount (USD)",
      colorBy: "region", showLegend: false, pointRadius: 4, data: posted
    },
    line: {
      title: "Daily net", xAccessor: "time", yAccessor: "amount", xLabel: "Date", yLabel: "Net",
      curve: "linear", xFormat: date, yFormat: dollars,
      data: daily.map(day => {
        const time = Date.UTC(2026, 2, day)
        return { id: "day-" + day, time, amount: total(posted.filter(row => row.day === day)) }
      })
    },
    bars: {
      title: "Regional totals", categoryAccessor: "region", valueAccessor: "amount",
      categoryLabel: "Region", valueLabel: "Total", orientation: "horizontal", sort: "desc", valueFormat: dollars,
      data: regions.map(region => ({ id: region, region, amount: total(posted.filter(row => row.region === region)) }))
    }
  }
}
