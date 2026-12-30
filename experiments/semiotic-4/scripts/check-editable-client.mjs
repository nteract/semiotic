// Supply the installed developer MCP entry, the directory of native commands
// and the packed browser hosts. Every call uses only public exports.
import assert from "node:assert/strict"
import { createRequire } from "node:module"
import { resolve } from "node:path"
import { withPackedBrowser } from "./packed-browser-consumer.mjs"
import { networkChoices } from "./native-chart-requests.mjs"
import { writeFile } from "node:fs/promises"
import { checkEditableCalls, entries } from "./editable-tasks.mjs"

const [server, bin, feeds, host, scatter] = process.argv.slice(2)
const require = createRequire(import.meta.url)
const { Client } = require("@modelcontextprotocol/sdk/client/index.js")
const { StdioClientTransport } = require("@modelcontextprotocol/sdk/client/stdio.js")
const client = new Client({ name: "first-install", version: "1" })
const render = args => client.callTool({ name: "renderChart", arguments: args })
const extra = [["static-host", host], ["scatter-host", scatter]].map(([pkg, tarball]) => {
  const name = "@semiotic-experiment/" + pkg
  return { tarball, name, specifier: name }
})
const rows = [{ id: "X", x: 5, y: 2, step: 1 }, { id: "Y", x: 12, y: 8, step: 2 }, { id: "Z", x: 9, y: 4, step: 3 }]
const choices = { ...networkChoices }
for (const [component, intent, roles] of [
  ["LineChart", "trend", { x: "step", y: "y" }],
  ["BarChart", "compare-categories", { category: "id", value: "y" }],
  ["Scatterplot", "correlation", { x: "x", y: "y" }],
  ["ConnectedScatterplot", "change-detection", { x: "x", y: "y", order: "step" }]
]) choices[component] = { rows, intent, fields: { id: "id", ...roles } }

await client.connect(new StdioClientTransport({
  command: process.execPath, args: [resolve(server), "--profile", "developer"],
  env: { SEMIOTIC_STATIC_BINARY: resolve(bin, "semiotic4-static"),
    SEMIOTIC_SCATTER_BINARY: resolve(bin, "semiotic4-scatter"), SEMIOTIC_NETWORK_BINARY: resolve(bin, "semiotic4-network") }
}))
try {
  await withPackedBrowser(feeds, async ({ page }) => {
    async function inspect(choice, expected) {
      const actual = await page.evaluate(async ({ javascript, request }) => {
        const url = URL.createObjectURL(new Blob([javascript], { type: "text/javascript" }))
        try {
          const { default: draw } = await import(url)
          const chart = await draw(document.querySelector("main"), request)
          try {
            const { table } = await chart.semanticScene()
            if (!table.rows.some(row => row.shape)) throw Error("No drawn marks")
            return table.rows.map(r => [r.id, r.cells])
          } finally { chart.dispose() }
        } finally { URL.revokeObjectURL(url) }
      }, choice.editable)
      assert.deepEqual(actual, expected.map(row => [row.id, row.cells]), choice.component)
      console.log(choice.component, actual.length, "verified readings")
    }
    await checkEditableCalls(render, inspect)
    if (process.argv[7]) await firstAttempts(process.argv[7], inspect)
    for (const [component, nativeIntent] of Object.entries(choices)) {
      const result = await render({ component: "auto", nativeIntent })
      assert(!result.isError, JSON.stringify(result.content))
      const { choice, semanticScene } = result.structuredContent
      assert.equal(choice.component, component)
      await inspect(choice, semanticScene.table.rows)
    }
  }, "@semiotic-experiment/chart-feeds", extra)
} finally { await client.close() }

// Optional local trial. Give each conversation only the published field help,
// the observations and the user's goal. Execute only the server's fixed template.
async function firstAttempts(destination, inspect) {
  const { tools } = await client.listTools()
  const { intent, fields } = tools.find(t => t.name === "renderChart").inputSchema.properties.nativeIntent.properties
  const model = "qwen3-vl-8b-instruct-q4-k-m"
  const instruction = "Return just the nativeIntent intent and fields for renderChart. Bind id to ticket. " + fields.description
  // Fixed task-independent menu. Constrain field combinations, never select
  // a family for the model. Each task supplies a known stable key.
  const profiles = { trend: ["x y"], correlation: ["x y"], "compare-categories": ["category value"],
    "change-detection": ["category delta", "x y order"], lookup: ["value"], hierarchy: ["parent"],
    "part-to-whole": ["parent value"], flow: ["source target value"], distribution: ["value", "x y"] }
  function columns(name, key) {
    const text = ["parent", "source", "target", "category"].includes(key) ||
      (name === "distribution" && key !== "value")
    return Object.keys(entries[0]).filter(field => name === "lookup" ||
      entries.every(row => typeof row[field] === (text ? "string" : "number")))
  }
  const schema = { anyOf: intent.enum.flatMap(name => profiles[name].map(profile => {
    const roles = ["id", ...profile.split(" ")]
    return { type: "object", required: ["intent", "fields"], additionalProperties: false, properties: {
      intent: { const: name },
      fields: { type: "object", additionalProperties: false, required: roles, properties: Object.fromEntries(
        roles.map(key => [key, key === "id" ? { const: "ticket" } : { type: "string", enum: columns(name, key) }])) }
    } }
  })) }
  const trials = []
  for (const question of [
    "Show how the wait times are distributed across ranges.",
    "How many tickets were handled for each combination of desk and shift?",
    "Show the running impact of each ticket's signed change, starting at zero."
  ]) {
    const prompt = [instruction, question, JSON.stringify(entries)].join("\n")
    const response = await fetch("http://127.0.0.1:18644/v1/chat/completions", {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(120000),
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model, messages: [{ role: "user", content: prompt }], temperature: 0, seed: 42,
        cache_prompt: false, max_tokens: 512,
        response_format: { type: "json_schema", json_schema: { name: "binding", strict: true, schema } } })
    })
    const raw = await response.text()
    assert(response.ok, raw)
    const binding = JSON.parse(JSON.parse(raw).choices[0].message.content)
    const result = await render({ component: "auto", nativeIntent: { ...binding, rows: entries } })
    const { choice, semanticScene } = result.structuredContent ?? {}
    if (choice?.editable) await inspect(choice, semanticScene.table.rows)
    trials.push({ question, binding, component: choice?.component, rows: semanticScene?.table.rows.map(r => r.cells),
      refusal: result.isError ? result.content : undefined })
  }
  await writeFile(destination, JSON.stringify({ model, instruction, schema, entries, trials }, null, 2) + "\n", { flag: "wx" })
}
