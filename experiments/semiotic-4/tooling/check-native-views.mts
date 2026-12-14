import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { createRequire } from "node:module"
import { join } from "node:path"
import { fileURLToPath } from "node:url"

import { nativeCharts as fixtures, networkChoices, networkCharts, pagedScatter } from "../scripts/native-chart-requests.mjs"

const { rows } = fixtures.LineChart

// Exercise the shipped server over MCP. Compare its chart identity, SVG,
// observations and citations with the native executables from the archive.
export async function checkNativeViews(bin: string) {
  const require = createRequire(import.meta.url)
  const { Client } = require("@modelcontextprotocol/sdk/client/index.js")
  const { StdioClientTransport } = require("@modelcontextprotocol/sdk/client/stdio.js")
  const server = fileURLToPath(new URL("../../../ai/dist/mcp-server.js", import.meta.url))
  const client = new Client({ name: "native-views", version: "1" })
  const render = (args: object) => client.callTool({ name: "renderChart", arguments: args })
  const staticBinary = join(bin, "semiotic4-static")
  const scatterBinary = join(bin, "semiotic4-scatter")
  const networkBinary = join(bin, "semiotic4-network")
  await client.connect(new StdioClientTransport({
    command: process.execPath, args: [server, "--profile", "developer"],
    env: { ...process.env, SEMIOTIC_STATIC_BINARY: staticBinary, SEMIOTIC_SCATTER_BINARY: scatterBinary,
      SEMIOTIC_NETWORK_BINARY: networkBinary }
  }))
  try {
    for (const [component, nativeSource] of Object.entries(fixtures)) {
      const kind = "kind" in nativeSource && nativeSource.kind
      const binary = kind ? networkBinary : component === "Scatterplot" ? scatterBinary : staticBinary
      const command = (...args: string[]) => execFileSync(binary, args, { input: JSON.stringify(nativeSource), encoding: "utf8" }).trim()
      const frame = JSON.parse(command("evidence"))
      assert.equal(frame.evidence.component, kind || component)
      assert.deepEqual(frame.evidence, frame.semanticScene.evidence)
      assert(frame.evidence.markCount > 0)
      assert.equal(command("svg"), frame.svg)
      const row = frame.semanticScene.table.rows[1]
      assert.deepEqual(JSON.parse(command("semantics", "1", "1")).table.rows, [row])
      const nativeAnswer = { sourceId: "sample", question: { kind: "lookup", id: row.id } }
      const result = await render({ component, nativeSource, nativeAnswer })
      assert(!result.isError, JSON.stringify(result.content))
      assert.equal(result.content[0].text, frame.svg)
      assert.deepEqual(result.structuredContent.semanticScene, frame.semanticScene)
      const { chartAnswer, evidence } = result.structuredContent
      const { sceneHash, sceneHashVersion, ...measurements } = evidence
      assert.equal(sceneHashVersion, 2)
      assert(typeof sceneHash === "string" && sceneHash.length > 0)
      assert.deepEqual(measurements, frame.evidence)
      assert.equal(chartAnswer.status, "answered")
      assert.equal(chartAnswer.citations[0].id, row.id)
      assert.deepEqual(chartAnswer.citations[0].cells, row.cells)
      if (kind) {
        assert(row.details.relationships)
        assert.deepEqual(chartAnswer.citations[0].relationships, row.details.relationships)
        assert.match(chartAnswer.text, /Path |→/)
        assert(frame.svg.includes('data-source-id="' + row.id + '"'))
      }
      const image = await render({ component, nativeSource, format: "png" })
      assert(!image.isError, JSON.stringify(image.content))
      assert.equal(image.content[0].mimeType, "image/png")
      assert.equal(Buffer.from(image.content[0].data, "base64").subarray(0, 8).toString("hex"), "89504e470d0a1a0a")
      assert.deepEqual(image.structuredContent.evidence, evidence)
      assert.deepEqual(image.structuredContent.semanticScene, frame.semanticScene)
    }

    const { nativeSource, request } = pagedScatter()
    const partial = await render({ component: "Scatterplot", nativeSource, nativeAnswer: request })
    assert(!partial.isError, JSON.stringify(partial.content))
    const { chartAnswer } = partial.structuredContent
    assert.equal(chartAnswer.coverage.observedRows, 100)
    assert.equal(chartAnswer.coverage.totalRows, 101)
    assert.equal(chartAnswer.status, "incomplete")
    assert.deepEqual(chartAnswer.citations, [])

    const data = rows.map((row, i) => ({ ...row, step: i + 1 }))
    for (const [intent, component, roles] of [
      ["trend", "LineChart", { x: "step", y: "y" }],
      ["compare-categories", "BarChart", { category: "id", value: "x" }],
      ["correlation", "Scatterplot", { x: "x", y: "y" }],
      ["change-detection", "ConnectedScatterplot", { x: "x", y: "y", order: "step" }]
    ] as const) {
      const nativeIntent = { rows: data, intent, fields: { id: "id", ...roles } }
      const result = await render({ component: "auto", nativeIntent })
      assert(!result.isError, JSON.stringify(result.content))
      const { choice, semanticScene } = result.structuredContent
      assert.equal(choice.component, component)
      assert(choice.reasons.length)
      assert.equal(semanticScene.evidence.component, component)
      assert.deepEqual(semanticScene.table.rows.map((row: { id: string }) => row.id), ["A", "B", "C"])
      const fallback = await render({ component: "auto", nativeIntent: { ...nativeIntent, plot: { width: 1, height: 100 } } })
      assert.equal(fallback.structuredContent.view, "table")
      assert.match(fallback.structuredContent.choice.caveats[0], /pixel/)
      assert.equal(fallback.structuredContent.table.rows.length, 3)
      assert(!fallback.structuredContent.evidence)
    }
    for (const [component, nativeIntent] of Object.entries(networkChoices)) {
      const kind = networkCharts[component as keyof typeof networkCharts].kind
      const result = await render({ component: "auto", nativeIntent })
      assert(!result.isError, JSON.stringify(result.content))
      const { choice, semanticScene } = result.structuredContent
      assert.equal(choice.component, component)
      assert.equal(semanticScene.evidence.component, kind)
      const target = kind === "sankey" ? "node:North" : kind === "chord" ? "North" : "A1"
      const grounded = await render({ component: "auto", nativeIntent, nativeAnswer: {
        sourceId: "structure", question: { kind: "lookup", id: target }
      } })
      assert(!grounded.isError, JSON.stringify(grounded.content))
      const { relationships } = grounded.structuredContent.chartAnswer.citations[0]
      if (kind === "sankey" || kind === "chord") {
        assert.deepEqual(relationships.links.map((e: { id: string }) => e.id).sort(),
          kind === "chord" ? ["ne", "ns", "wn"] : ["ne", "ns"])
      } else assert.deepEqual(relationships.ancestors, ["root", "A"])
      const fallback = await render({ component: "auto", nativeIntent: { ...nativeIntent, plot: { width: 1, height: 100 } } })
      assert.equal(fallback.structuredContent.view, "table")
      assert.equal(fallback.structuredContent.table.rows.length, nativeIntent.rows.length)
    }
    const pairs = { intent: "correlation", rows, fields: { id: "id", x: "x", y: "y" } }
    const lookup = await render({ component: "auto", format: "png", nativeIntent: { ...pairs, intent: "lookup" } })
    assert.equal(lookup.structuredContent.view, "table")
    assert.deepEqual(lookup.structuredContent.table.rows, rows.map(({ id, x, y }) => ({ id, cells: [x, y] })))
    assert.equal(lookup.content[0].type, "text")
    const answer = await render({ component: "auto", nativeIntent: pairs, nativeView: "answer-chart",
      nativeAnswer: { sourceId: "sample", question: { kind: "compare", left: "A", right: "B", column: 1 } } })
    assert(!answer.isError, JSON.stringify(answer.content))
    assert.equal(answer.structuredContent.choice.component, "Scatterplot")
    assert.equal(answer.structuredContent.evidence.component, "BarChart")
    assert.equal(answer.structuredContent.chartAnswer.comparison.difference, rows[0].y - rows[1].y)
    const path = { ...pairs, intent: "change-detection", fields: { ...pairs.fields, order: "step" }, rows: data.toReversed() }
    const ambiguous = await render({ component: "auto", nativeIntent: path })
    assert.equal(ambiguous.structuredContent.view, "table")
    assert.equal(ambiguous.structuredContent.choice.diagnostics[0].code, "AMBIGUOUS_ORDER")
    for (const bad of [
      { component: "auto", nativeSource: fixtures.LineChart, nativeIntent: pairs },
      { component: "TreeDiagram", nativeSource: fixtures.Treemap },
      { component: "ChordDiagram", nativeSource: { ...fixtures.ChordDiagram, candidates: [] } },
      { component: "TreeDiagram", nativeSource: { kind: "tree", nodes: [{ id: "cycle", parent: "cycle" }] } },
      { component: "Scatterplot", nativeIntent: pairs },
      { component: "ConnectedScatterplot", nativeSource: fixtures.LineChart },
      { component: "ConnectedScatterplot", nativeSource: { ...fixtures.ConnectedScatterplot, capacity: 1, rows: [{ id: "missing", x: 1 }, ...rows] } },
      { component: "Histogram", nativeSource: { ...fixtures.Histogram, view: fixtures.Heatmap.view } },
      { component: "Heatmap", nativeSource: { ...fixtures.Heatmap, source: { ...fixtures.Heatmap.source, x: { bins: 50000 } } } }
    ]) {
      const result = await render(bad)
      assert(result.isError && !result.structuredContent?.evidence, JSON.stringify(bad))
    }
    console.log("Verified fifteen MCP sources against native SVG and semantic pages, PNG, grounded answers, intent, fallback and refusals.")
  } finally {
    await client.close()
  }
}
