import { checkEditableCalls } from "../scripts/editable-tasks.mjs"
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { createRequire } from "node:module"
import { join } from "node:path"
import { fileURLToPath } from "node:url"

import { reviewCases } from "../scripts/review-chart-requests.mjs"
import { regionalLead } from "../examples/regional-orders.mjs"
import { migrationCases, rejectedCases, styledNativeCharts, nativeCharts as fixtures, networkChoices, networkCharts, pagedScatter, directionCases } from "../scripts/native-chart-requests.mjs"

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
    const sharp = require("sharp")
    for (const { component, input: nativeSource } of rejectedCases) {
      for (const format of ["svg", "png"]) {
        const refused = await render({ component, nativeSource, format })
        assert.equal(refused.isError, true, component + " should refuse the invalid correction")
        assert(!refused.content.some((part: { type: string }) => part.type === "image"))
        assert(!refused.structuredContent?.chartAnswer)
      }
    }
    const reviewed = [...reviewCases, ...migrationCases].map(({ component, input }) => [component, input] as const)
    const labeled = [
      ["TreeDiagram", { ...networkCharts.TreeDiagram, kind: "cluster", orientation: "radial", edgeStyle: "curve",
        branchPlacement: "centered", nodeLabels: true, colorByDepth: true }],
      ["OrbitDiagram", { ...networkCharts.OrbitDiagram, nodeLabels: true, colorByDepth: true }],
      ["Treemap", { ...networkCharts.Treemap, nodeLabels: true, colorByDepth: true }],
      ["CirclePack", { ...networkCharts.CirclePack, nodeLabels: true, colorByDepth: true }],
      ["ChordDiagram", { ...networkCharts.ChordDiagram, nodeLabels: true, groupWidth: 30, padAngle: 0.07 }],
      ["SankeyDiagram", { ...networkCharts.SankeyDiagram, nodeLabels: true, theme: "light",
        orientation: "vertical", edgeColorBy: "target", edgeStyleBy: { projected: "source" },
        styleRules: [{ when: { field: "id", eq: "node:South" }, style: { dataState: "projected" } }] }]
    ] as const
    const formatted = [
      ["Histogram", { ...fixtures.Histogram, view: { ...fixtures.Histogram.view, units: { x: { currency: "CAD" } } } }],
      ["Heatmap", { ...fixtures.Heatmap, view: { ...fixtures.Heatmap.view, units: { x: { time: "utc" } } } }],
      ["WaterfallChart", { ...fixtures.WaterfallChart, view: { ...fixtures.WaterfallChart.view, units: { value: { currency: "EUR" } } } }]
    ] as const
    // Only the styled fixtures request the pink override.
    const highlighted = new Set(styledNativeCharts.map(([, input]) => input))
    const crucible = reviewCases.find(({ name }) => name === "Review crucible")?.input
    assert.ok(crucible, "Crucible has a native review case")
    for (const [component, nativeSource] of [...Object.entries(fixtures), ...styledNativeCharts, ...reviewed, ...labeled, ...formatted]) {
      const kind = "kind" in nativeSource && nativeSource.kind
      const binary = kind ? networkBinary : component === "Scatterplot" ? scatterBinary : staticBinary
      const command = (...args: string[]) => execFileSync(binary, args, { input: JSON.stringify(nativeSource), encoding: "utf8" }).trim()
      const frame = JSON.parse(command("evidence"))
      assert.equal(frame.evidence.component, kind === "cluster" ? "tree" : kind || component)
      if (labeled.some(([, request]) => request === nativeSource))
        assert.match(frame.svg, /<text [^>]*>[^<]+<\/text>/, component + " should include direct labels")
      if (formatted.some(([, request]) => request === nativeSource)) {
        const label = component === "Histogram" ? "CAD 0.00" : component === "Heatmap" ? "1970-01-01" : "EUR -2.00"
        assert.ok(frame.svg.includes(label))
        const original = JSON.parse(execFileSync(binary, ["evidence"], {
          input: JSON.stringify(fixtures[component]), encoding: "utf8"
        }))
        assert.deepEqual(frame.semanticScene.table.rows, original.semanticScene.table.rows)
      }
      assert.deepEqual(frame.evidence, frame.semanticScene.evidence)
      assert(frame.evidence.markCount > 0)
      if (highlighted.has(nativeSource))
        assert.match(frame.svg, /#e83571/i, component + " renders the requested color")
      assert.equal(command("svg"), frame.svg)
      const change = migrationCases.find(c => c.input === nativeSource)
      const offset = change && component !== "LineChart" ? 0 : 1
      const row = frame.semanticScene.table.rows[offset]
      if (change) {
        const after = change.name.endsWith("after")
        assert.equal(row.cells[1], component === "LineChart" ? (after ? 7 : 4) : (after ? 10 : 18))
        if (component === "LineChart") {
          assert.equal(frame.evidence.annotationCount, after ? 1 : 2)
          assert.equal(frame.svg.includes("Inspection"), !after)
        }
      }
      assert.deepEqual(JSON.parse(command("semantics", String(offset), "1")).table.rows, [row])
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
      const pixels = (input: Buffer) => sharp(input).ensureAlpha().raw().toBuffer()
      const actual = await pixels(Buffer.from(image.content[0].data, "base64"))
      assert.deepEqual(actual, await pixels(Buffer.from(frame.svg)), component + " PNG uses native SVG")
      if (highlighted.has(nativeSource)) {
        // Compare the decoded image to a control changing just the requested
        // color. A palette entry or invisible rule alone cannot satisfy this.
        const control = frame.svg.replace(/#e83571/gi, "#36df94")
        assert(!actual.equals(await pixels(Buffer.from(control))), component + " highlight has no painted pixels")
      }
      if ("edgeStyleBy" in nativeSource) {
        const plain = execFileSync(binary, ["svg"], {
          input: JSON.stringify({ ...nativeSource, edgeStyleBy: "none" })
        })
        assert(!actual.equals(await pixels(plain)), "The projected flow changes exported pixels")
      }
      if (nativeSource === crucible) {
        const paths = frame.svg.match(/<path\b[^>]*>/g) as string[] | null
        const colors = new Set<string>()
        for (const { id, source } of crucible.edges.filter((edge: { target: string }) => edge.target === "bronze")) {
          const path = paths?.find(tag => tag.includes(`data-source-id="link:${id}"`))
          const color = path?.match(/\bstroke="(#[0-9a-f]{6})"/i)?.[1]
          assert.ok(path && color, source + " has a colored flow into bronze")
          colors.add(color.toLowerCase())
          const control = frame.svg.replace(path, "")
          assert(!actual.equals(await pixels(Buffer.from(control))), source + " flow has no painted pixels")
        }
        assert.equal(colors.size, 2, "Copper and tin use distinct colors")
      }
      if ("version" in nativeSource && nativeSource.version === 1) {
        // Render the same source without its plot. Ticks, labels and a
        // legend by themselves are insufficient evidence of visible data.
        const empty = frame.svg.replace(/<svg x="[^"]+" y="[^"]+" width="[^"]+" height="[^"]+" overflow="hidden" fill-rule="evenodd">[\s\S]*<\/svg><\/svg>$/, "</svg>")
        assert.notEqual(empty, frame.svg, component + " native plot")
        assert(!actual.equals(await pixels(Buffer.from(empty))), component + " PNG has no plot ink")
      }
      assert.deepEqual(image.structuredContent.evidence, evidence)
      assert.deepEqual(image.structuredContent.semanticScene, frame.semanticScene)
    }

    // Compare the real label with a same-width control so a box without
    // its text, or text on the old winner, fails even with correct evidence.
    for (const corrected of [false, true]) {
      const rows = [
        { id: "North", category: "North", value: corrected ? 155 : 150 },
        { id: "South", category: "South", value: corrected ? 147 : 154 }
      ]
      const [lead] = regionalLead(rows)
      const capture = async (label: string) => {
        const nativeSource = { version: 4, chart: "bar", plot: { width: 360, height: 180 },
          orientation: "horizontal", sort: "value-desc", rows,
          annotations: [{ ...lead, label, placement: "fixed", noWrap: true }] }
        const image = await render({ component: "BarChart", nativeSource, format: "png" })
        assert(!image.isError, JSON.stringify(image.content).slice(0, 180))
        assert.equal(image.content[0].mimeType, "image/png")
        const { evidence, semanticScene } = image.structuredContent
        assert.equal(evidence.annotationCount, 1)
        assert.equal(semanticScene.table.rows[0].id, corrected ? "North" : "South")
        const png = Buffer.from(image.content[0].data, "base64")
        const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
        return { plot: evidence.plot, width: info.width, data }
      }
      const actual = await capture(lead.label)
      const control = await capture("Lead $0")
      assert.equal(actual.data.length, control.data.length)
      let changed = 0
      for (let i = 0; i < actual.data.length; i += 4) {
        if (actual.data.readUInt32LE(i) === control.data.readUInt32LE(i)) continue
        const x = (i / 4) % actual.width - actual.plot.x
        const y = Math.floor(i / 4 / actual.width) - actual.plot.y
        assert(x >= 274 && x < 340 && y >= 33 && y < 57, "Changed lead must stay inside the top bar's label")
        changed++
      }
      assert.ok(changed > 5, "Missing regional lead text in PNG")
    }

    // A PNG header and matching metadata cannot tell us that the cue
    // survived rasterization. Compare decoded pixels against the same path
    // with direction disabled. Only the selected disk may change.
    for (const { name, status, component, input } of directionCases) {
      const capture = async (direction: boolean) => {
        const image = await render({ component, nativeSource: { ...input, direction }, format: "png" })
        assert(!image.isError, name + " " + JSON.stringify(image.content).slice(0, 140))
        assert.equal(image.content[0].mimeType, "image/png")
        const evidence = image.structuredContent.evidence
        assert.deepEqual(evidence.direction, image.structuredContent.semanticScene.evidence.direction)
        const png = Buffer.from(image.content[0].data, "base64")
        const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
        return { evidence, pixels: new Uint32Array(data.buffer, data.byteOffset, info.width * info.height), width: info.width }
      }
      const plain = await capture(false)
      const cue = await capture(true)
      const { direction, annotationCount, plot } = cue.evidence
      assert.equal(direction.status, status, name)
      assert.equal(plain.evidence.direction, undefined)
      assert.equal(plain.evidence.annotationCount, 0)
      assert.equal(plain.evidence.markCount, cue.evidence.markCount)
      assert.equal(annotationCount, status === "shown" ? 1 : 0, name)
      assert.equal(plain.pixels.length, cue.pixels.length)
      const horizontal = / (forward|reverse)$/.test(name)
      const filled = component === "ConnectedScatterplot"
      let changed = 0, upper = 0, lower = 0, stem = 0, head = 0
      for (let i = 0; i < cue.pixels.length; i++) {
        if (plain.pixels[i] === cue.pixels[i]) continue
        changed++
        const dx = i % cue.width + 0.5 - plot.x - direction.x
        const dy = Math.floor(i / cue.width) + 0.5 - plot.y - direction.y
        assert(Math.hypot(dx, dy) <= 10, name + " unexpected change outside the cue")
        if (!horizontal) continue
        const along = name.endsWith("reverse") ? -dx : dx
        if (filled) {
          // The arrowhead widens just behind the midpoint. Its long, thin
          // shaft trails the broad white fill on the side facing the tip.
          if (Math.abs(dy) >= 3 && along >= -2 && along < 4) {
            if (dy > 0) lower++
            else upper++
          }
          if (Math.abs(dy) <= 1 && along < -3 && along > -7) stem++
          if (along > 2 && along < 5 && Math.abs(dy) <= 1 && cue.pixels[i] === 0xffffffff) head++
          if (along < -3 && Math.abs(dy) >= 2) assert.fail(name + " arrowhead points backwards")
        } else if (Math.abs(dy) >= 3) {
          // Both wings of a line chevron trail its center on average.
          if (dy > 0) lower -= along
          else upper -= along
        }
      }
      if (status === "shown") assert(changed >= 12, name + " missing rasterized wings")
      else assert.equal(changed, 0, name)
      if (horizontal) assert(upper > 0 && lower > 0, name + " reversed or absent wings")
      if (horizontal && filled) assert(stem > 0 && head > 0, name + " missing stem or white arrowhead")
    }
    console.log("Compared " + directionCases.length + " decoded path images to their unannotated controls.")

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
      if (component === "ConnectedScatterplot") {
        assert.equal(semanticScene.evidence.direction.status, "shown")
        assert.deepEqual(choice.reversal.observed, ["B", "C"])
        assert.match(result.content[0].text, /data-layer="path-direction"/)
        // Distinct points can still retrace an earlier edge. A visual
        // suggestion must expose the exact step even if no cue will fit.
        const back = await render({ component: "auto", nativeIntent: { ...nativeIntent,
          rows: data.map((r, i) => ({ ...r, x: [0, 10, 4][i], y: 1 })) } })
        assert.equal(back.structuredContent.evidence.direction.status, "withheld")
        assert.match(back.structuredContent.choice.caveats.at(-1), /choice.reversal.observed/)
        assert.deepEqual(back.structuredContent.choice.reversal.observed, ["B", "C"])
      }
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
    await checkEditableCalls(render)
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
    console.log("Verified " + Object.keys(fixtures).length + " default and " + styledNativeCharts.length + " styled and " + reviewCases.length + " review and " + migrationCases.length + " migration and " + labeled.length + " labeled and " + formatted.length + " formatted MCP sources against native SVG and semantic pages, PNG, grounded answers, intent, fallback and refusals.")
  } finally {
    await client.close()
  }
}
