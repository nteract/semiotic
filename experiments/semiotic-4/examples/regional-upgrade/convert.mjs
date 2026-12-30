import { execFileSync } from "node:child_process"
import { mkdir, writeFile } from "node:fs/promises"
import { fromV3Chart, prepareV3Bars } from "@semiotic/migrate/v3"
import { regionalLead } from "../regional-orders.mjs"
import { report } from "./report.mjs"

function chart(request) {
  const fallback = JSON.parse(execFileSync(process.env.SEMIOTIC4_STATIC_BIN ?? "semiotic4-static", ["frame"],
    { input: JSON.stringify(request) }))
  return { request, fallback }
}

function points(props, plot) {
  const input = fromV3Chart("Scatterplot", props, { plot, series: ["North", "South"] })
  const { svg, semanticScene } = JSON.parse(execFileSync(process.env.SEMIOTIC4_SCATTER_BIN ?? "semiotic4-scatter",
    ["evidence"], { input: JSON.stringify(input) }))
  const { commands, ...request } = input
  // Only the rows change during the correction. Retain the mounted owner.
  return { request, data: commands[0].rows, fallback: {
    image: "data:image/svg+xml;base64," + Buffer.from(svg).toString("base64"),
    title: props.title, columns: ["ID", ...semanticScene.table.columns],
    rows: semanticScene.table.rows.map(row => [row.id, ...row.cells])
  } }
}

function convert(corrected) {
  const { orders, line, bars, scatter } = report(corrected)
  // Replace display callbacks explicitly. The serialized requests keep numeric data.
  const refund = orders.find(row => row.id === "Refund")
  const { xFormat, yFormat, ...daily } = line
  const { valueFormat, ...regional } = bars
  const plot = { width: 440, height: 160 }
  const usd = { currency: "USD" }
  const trend = fromV3Chart("LineChart", daily, { plot })
  // Group the original ledger so an exported total can explain a correction.
  const { request, trace } = prepareV3Bars("BarChart", { ...regional, data: orders,
    annotations: regionalLead(regional.data.map(row => ({ id: row.id, value: row.amount }))) },
  { plot, aggregate: "sum", trace: { revision: corrected ? 2 : 1, unit: "USD", publishContributors: true } })
  return {
    posted: points(scatter, plot),
    daily: chart({ ...trend, units: { x: { time: "utc" }, y: usd },
      annotations: [{ type: "callout-circle", id: "refund-day", label: "Refund day",
        pointId: "day-" + refund.day, radius: 7, placement: "auto", noWrap: true }] }),
    regional: chart({ ...request, units: { value: usd } }),
    refund: "Refund of " + valueFormat(Math.abs(refund.amount)) + " in " + refund.region + " on March " + refund.day,
    pending: trace.inputs.filter(row => row.omission === "missingValue").map(row => row.sourceId)
  }
}

// Ship the server snapshots with the page. Load just the rows on demand.
const reports = [convert(false), convert(true)]
await mkdir("public", { recursive: true })
for (const [index, { daily, regional, posted }] of reports.entries()) {
  const rows = { daily: daily.request.rows, regional: regional.request.rows, posted: posted.data }
  await writeFile(index ? "public/corrected.json" : "public/original.json", JSON.stringify(rows))
  delete daily.request.rows
  delete regional.request.rows
  delete posted.data
}
await writeFile("reports.json", JSON.stringify(reports))
