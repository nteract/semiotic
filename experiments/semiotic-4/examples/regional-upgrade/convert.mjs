import { execFileSync } from "node:child_process"
import { writeFile } from "node:fs/promises"
import { fromV3Chart, prepareV3Bars } from "@semiotic-experiment/scatter-react/v3-profile"
import { regionalLead } from "../regional-orders.mjs"
import { report } from "./report.mjs"

function chart(request) {
  const fallback = JSON.parse(execFileSync(process.env.SEMIOTIC4_STATIC_BIN ?? "semiotic4-static", ["frame"],
    { input: JSON.stringify(request) }))
  return { request, fallback }
}

function convert(corrected) {
  const { orders, line, bars } = report(corrected)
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
    daily: chart({ ...trend, units: { x: { time: "utc" }, y: usd } }),
    regional: chart({ ...request, units: { value: usd } }),
    refund: "Refund of " + valueFormat(Math.abs(refund.amount)) + " in " + refund.region + " on March " + refund.day,
    pending: trace.inputs.filter(row => row.omission === "missingValue").map(row => row.sourceId)
  }
}

await writeFile(new URL("./reports.json", import.meta.url), JSON.stringify([convert(false), convert(true)]))
