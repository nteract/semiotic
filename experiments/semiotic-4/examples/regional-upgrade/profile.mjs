export const parameters = { count: 10000, days: 365, regions: 12, replacements: 6 }

// Construct two complete, linked reports, including refunds and zeroes.
// Keep the old one mounted until the replacement's reading is current.
export async function stage({ count, days, regions, revision }) {
  const root = document.createElement("section")
  document.querySelector("main").append(root)
  const daily = Array.from({ length: days }, (_, i) => ({ id: "day-" + i, x: i, y: 0 }))
  const members = new Map(daily.map(row => [row.id, []]))
  const regional = Array.from({ length: regions }, (_, i) => ({
    id: "R" + i, category: "R" + i, value: 0, barTrace: { revision, unit: "USD", aggregate: "sum", inputs: [] }
  }))
  const posted = Array.from({ length: count }, (_, i) => {
    const id = "order-" + i
    const day = daily[i % days]
    const region = regional[i % regions]
    const y = (i === 0 && revision % 2 === 0 ? -17 : i * 71 % 101 - 20)
    members.get(day.id).push(id)
    day.y += y
    region.barTrace.inputs.push({ sourceId: id, value: y })
    region.value += y
    return { id, x: day.x, y, category: region.category }
  })
  const plot = { width: 640, height: 280 }
  const mount = () => root.appendChild(document.createElement("div"))
  const options = { renderer: "canvas", animation: false }
  const common = { version: 4, plot }
  const line = window.staticHost.mountChart(mount(), { ...common, chart: "line", title: "Daily net", rows: daily }, options)
  const bars = window.staticHost.mountChart(mount(), { ...common, chart: "bar", title: "Regional totals", rows: regional }, options)
  const points = await window.scatterHost.mountScatterplot(mount(), {
    title: "Posted orders", plot, data: posted, capacity: count, idField: "id", legend: false
  }, options)
  await Promise.all([line.ready, bars.ready])
  const links = await window.staticHost.linkCharts("report-" + revision, {
    daily: { chart: line, members: row => members.get(row.id) },
    regional: { chart: bars }, posted: { chart: points, members: "id" }
  }, { selection: false })
  const reading = links.reading()
  for (const [id, size] of [["daily", days], ["regional", regions], ["posted", count]]) {
    const page = await reading.page(id, 0, 1)
    if (page?.table.totalRows !== size || !page.table.rows[0].shape) throw Error("Missing " + id)
  }
  if (!reading.isCurrent()) throw Error("Stale report")
  window.reports.push(() => {
    links.dispose()
    for (const chart of [line, bars, points]) chart.dispose()
    root.remove()
  })
}
