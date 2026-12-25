import { prepareV3Bars } from "@semiotic/migrate/v3"
import { report } from "./report.mjs"

const { orders, bars } = report(false)
const { valueFormat, ...fields } = bars
const props = { ...fields, data: orders }
if (process.argv.includes("--callback")) props.valueFormat = valueFormat
const { request, trace } = prepareV3Bars("BarChart", props, {
  aggregate: "sum", trace: { revision: 1, unit: "USD" }
})
console.log(JSON.stringify({ rows: request.rows, inputs: trace.inputs }, null, 2))
