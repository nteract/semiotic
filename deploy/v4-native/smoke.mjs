/** Exercise the actual HTTP entry point of a built native MCP container. */
import assert from "node:assert/strict"
import { setTimeout as delay } from "node:timers/promises"

const base = new URL(process.argv[2] || "http://127.0.0.1:8080")
const deadline = Date.now() + 30_000
let ready = false
while (Date.now() < deadline) {
  try {
    const res = await fetch(new URL("/health", base), {
      signal: AbortSignal.timeout(1000)
    })
    if (res.ok && (await res.json()).status === "ok") {
      ready = true
      break
    }
  } catch {
    /* The container may still be starting. */
  }
  await delay(200)
}
assert(ready, "The MCP HTTP endpoint did not become ready in 30 seconds")

let id = 0
let version = "2025-06-18"
async function rpc(method, params) {
  const requestId = ++id
  const response = await fetch(new URL("/mcp", base), {
    method: "POST",
    headers: {
      Accept: "application/json, text/event-stream",
      "Content-Type": "application/json",
      "MCP-Protocol-Version": version
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: requestId, method, params }),
    signal: AbortSignal.timeout(30_000)
  })
  assert.equal(response.status, 200)
  const body = await response.text()
  const events = response.headers
    .get("content-type")
    ?.includes("text/event-stream")
  const message = events
    ? body
        .split(/\r?\n\r?\n/)
        .map((event) =>
          event
            .split(/\r?\n/)
            .filter((line) => line.startsWith("data:"))
            .map((line) => line.slice(5).trimStart())
            .join("\n")
        )
        .filter(Boolean)
        .map((line) => JSON.parse(line))
        .find((event) => event.id === requestId)
    : JSON.parse(body)
  assert.equal(message?.id, requestId)
  assert(message.result, JSON.stringify(message.error))
  return message.result
}
const initialized = await rpc("initialize", {
  protocolVersion: version,
  capabilities: {},
  clientInfo: { name: "semiotic-native-container", version: "1" }
})
version = initialized.protocolVersion
const tools = await rpc("tools/list", {})
const render = tools.tools.find((tool) => tool.name === "renderChart")
assert(render?.inputSchema.properties.nativeSource)
assert(render.inputSchema.properties.nativeAnswer.properties.question)
const nativeSource = {
  version: 3,
  chart: "bar",
  plot: { width: 320, height: 100 },
  rows: [
    { id: "a", category: "East", value: 4 },
    { id: "b", category: "West", value: null }
  ]
}
const result = await rpc("tools/call", {
  name: "renderChart",
  arguments: { component: "BarChart", nativeSource, format: "svg" }
})
assert(!result.isError, JSON.stringify(result.content))
assert.match(result.content[0].text, /data-source-id="a"/)
assert.equal(result.structuredContent.evidence.markCount, 1)
const scene = result.structuredContent.semanticScene
assert.equal(scene.evidence.sourceRowCount, 2)
assert.equal(scene.evidence.omittedRowCount, 1)
assert.deepEqual(
  scene.table.rows.map((row) => row.id),
  ["a", "b"]
)
assert(scene.table.rows[0].shape)
assert.equal(scene.table.rows[1].shape, null)
const derived = await rpc("tools/call", {
  name: "renderChart",
  arguments: {
    component: "BarChart", nativeSource, format: "svg", nativeView: "answer-chart",
    nativeAnswer: { sourceId: "regions", question: { kind: "extreme", operation: "max", column: 1 } }
  }
})
assert(!derived.isError, JSON.stringify(derived.content))
const { chartAnswer, semanticScene, view } = derived.structuredContent
assert.equal(view, "answer-chart")
assert.deepEqual(chartAnswer.citations.map(row => [row.id, row.cells]), [["a", ["East", 4]]])
assert.equal(chartAnswer.evidence.omittedRowCount, 1)
assert.equal(semanticScene.evidence.omittedRowCount, 0)
assert.match(derived.content[0].text, /data-source-id="row-0"/)
const suggested = await rpc("tools/call", {
  name: "renderChart",
  arguments: {
    component: "auto",
    nativeIntent: {
      intent: "correlation", fields: { id: "site", x: "visits", y: "orders" },
      rows: [{ site: "East", visits: 18, orders: 3 }, { site: "West", visits: 24, orders: 8 }]
    }
  }
})
assert(!suggested.isError, JSON.stringify(suggested.content))
assert.equal(suggested.structuredContent.choice.component, "Scatterplot")
assert.equal(suggested.structuredContent.evidence.markCount, 2)
assert.deepEqual(suggested.structuredContent.semanticScene.table.rows.map(row => row.cells), [[18, 3], [24, 8]])
const hierarchy = await rpc("tools/call", {
  name: "renderChart",
  arguments: {
    component: "auto", nativeIntent: { intent: "hierarchy", fields: { id: "item", parent: "group" },
      rows: [{ item: "Books", group: null }, { item: "Fiction", group: "Books" }] },
    nativeAnswer: { sourceId: "library", question: { kind: "lookup", id: "Fiction" } }
  }
})
assert(!hierarchy.isError, JSON.stringify(hierarchy.content))
assert.equal(hierarchy.structuredContent.choice.component, "TreeDiagram")
assert.deepEqual(hierarchy.structuredContent.chartAnswer.citations[0].relationships.ancestors, ["Books"])
console.log("Verified MCP HTTP rendering on three engines, hierarchy citations, omitted rows and derived charts.")
