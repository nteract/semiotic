import { linkCharts } from "@semiotic/static-host"

class MissingReading extends Error {}

export function reportFailure(error) {
  const message = error instanceof MissingReading
    ? "This dashboard needs newer chart packages. Update the dashboard packages together and reload."
    : "Interactive report unavailable."
  return message + " Showing the last complete report."
}

export async function loadReport(snapshot, corrected, signal) {
  const response = await fetch(corrected ? "./corrected.json" : "./original.json", {
    signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]), cache: "no-store"
  })
  if (!response.ok) throw Error("Orders unavailable")
  const rows = await response.json()
  if (![rows.daily, rows.regional, rows.posted].every(Array.isArray)) throw Error("Missing rows")
  return {
    daily: { ...snapshot.daily.request, rows: rows.daily },
    regional: { ...snapshot.regional.request, rows: rows.regional },
    posted: { request: snapshot.posted.request, data: rows.posted }
  }
}

// One page per chart in this small report. Compare raw readings and ordered
// contributors with the server frames in display order, before formatting.
function checkRows(page, expected) {
  const table = page?.table
  if (!table || table.totalRows !== expected.length || table.rows.length !== expected.length)
    throw Error("Incomplete report")
  for (const [index, row] of table.rows.entries()) {
    const [id, x, y, trace] = expected[index]
    if (!row.shape || row.id !== id || row.cells[0] !== x || row.cells[1] !== y)
      throw Error("Unexpected reading for " + id)
    if (!trace) continue
    const actual = row.details?.barTrace
    if (actual?.revision !== trace.revision || actual.unit !== trace.unit || actual.aggregate !== trace.aggregate ||
        actual.inputs.length !== trace.inputs.length || actual.inputs.some(({ sourceId, value }, i) =>
          sourceId !== trace.inputs[i].sourceId || value !== trace.inputs[i].value))
      throw Error("Unexpected contributors for " + id)
  }
}

export async function linkReport({ daily, regional, posted }, snapshot, onError) {
  // An unchanged request returns the promise for the update already in flight,
  // including one started by the React adapter's prop effect.
  await Promise.all([daily.update({}), regional.update({})])
  const orders = snapshot.posted.fallback.rows
  const links = await linkCharts("regional-orders", {
    daily: { chart: daily, members: row => orders.filter(([, day]) => "day-" + day === row.id).map(([id]) => id) },
    regional: { chart: regional },
    posted: { chart: posted, members: "id" }
  }, { selection: false, onError })
  try {
    if (typeof links.reading !== "function") throw new MissingReading()
    const reading = links.reading()
    if (!reading) throw Error("Views changed while linking")
    const days = snapshot.daily.fallback.scene.rows
    const totals = snapshot.regional.fallback.scene.rows
    const pages = await Promise.all([reading.page("daily", 0, days.length),
      reading.page("regional", 0, totals.length), reading.page("posted", 0, orders.length)])
    checkRows(pages[0], days.map(row => [row.id, row.x, row.y]))
    checkRows(pages[1], totals.map(row => [row.id, row.category, row.value, row.barTrace]))
    checkRows(pages[2], orders)
    const regions = new Map(totals.flatMap(row => row.barTrace.inputs.map(input => [input.sourceId, row.category])))
    for (const row of pages[2].table.rows) {
      if (!regions.has(row.id) || regions.get(row.id) !== row.details?.category)
        throw Error("Unexpected region for " + row.id)
    }
    if (!reading.isCurrent()) throw Error("Report changed during verification")
    return links.dispose
  } catch (error) {
    links.dispose()
    throw error
  }
}
