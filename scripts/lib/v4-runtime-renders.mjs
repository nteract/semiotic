import { explorer } from "./v4-explorer.mjs"
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { writeFileSync } from "node:fs"
import { resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { build } from "esbuild"
import { reviewSamples } from "../../experiments/semiotic-4/scripts/review-chart-requests.mjs"
import { settledView } from "../../experiments/semiotic-4/packages/layout-feed/settled-view.mjs"
import { nativeCharts } from "../../experiments/semiotic-4/scripts/native-chart-requests.mjs"
import { chartCapabilities } from "../../experiments/semiotic-4/packages/communication/capabilities.mjs"
import { gallery, nativeName } from "../../experiments/semiotic-4/scripts/gallery-requests.mjs"
import { firstFrame, nativeRequests, ranges, transfers } from "../../docs/src/v4/runtime/press.mjs"

// Exercise the actual notebook MIME hook. No wheel installation or notebook server needed.
const display = `
import json, sys
from semiotic_native import render
for source in json.load(sys.stdin):
    bundle = render(source)._repr_mimebundle_()
    print(json.dumps([bundle["image/svg+xml"], bundle["application/vnd.semiotic.scene+json"]["table"]["rows"]]))
`

export async function buildRuntimeRenders(root, experiment, output) {
  const engines = ["network", "static", "scatter", "physics"]
  execFileSync("cargo", ["build", "--locked", "--release", ...engines.flatMap(name => ["-p", "semiotic4-" + name])],
    { cwd: experiment, stdio: "inherit" })
  const engine = name => resolve(experiment, "target/release/semiotic4-" + name)
  for (const name of engines) process.env["SEMIOTIC_" + name.toUpperCase() + "_BINARY"] = engine(name)
  const file = resolve(output, "native-tools.mjs")
  // Use the same Node entry and native MCP request handler as the server, from this checkout.
  await build({
    stdin: { contents: 'export { createBoundedRenderer } from "semiotic/server/node"\nexport { renderNativeMcpChart } from "./ai/mcp-native-render.ts"', resolveDir: root },
    platform: "node", bundle: true, format: "esm", outfile: file,
    define: { "import.meta.url": JSON.stringify(pathToFileURL(resolve(root, "src/components/server/boundedRender.ts")).href) },
    alias: { "semiotic/server/node": resolve(root, "src/components/server/boundedRender.ts") }
  })
  const { createBoundedRenderer, renderNativeMcpChart } = await import(pathToFileURL(file))
  const renderers = Object.fromEntries(engines.filter(name => name !== "physics").map(name => [name, createBoundedRenderer({ nativeBinary: engine(name) })]))
  const requests = new Map()
  function enqueue(component, nativeSource) {
    const key = JSON.stringify([component, nativeSource])
    if (!requests.has(key)) requests.set(key, { component, nativeSource, image: {} })
    return requests.get(key).image
  }
  const catalog = {}
  for (const { component, route } of chartCapabilities({ includeFrames: true })) {
    const live = gallery.find(row => nativeName(row.component) === component)
    const source = component === "Network" ? { kind: "force", ...live.request.data } : nativeCharts[component]
    if (!route || !(live || source)) continue
    catalog[route] = explorer(component, source, live, enqueue)
  }
  const reviewImages = new Set()
  function edition({ component, source, prepare, input }) {
    const network = ["arc", "radial", "force"].includes(source?.kind)
    const kind = prepare ? prepare === "settledView" ? settledView(input).kind : "plot"
      : network ? "network" : source.chart
    const host = gallery.find(spec => spec.kind === kind)
    assert.ok(host, "Missing live host for " + component)
    let request = input
    if (!prepare) {
      if (network) {
        const { kind: layout, nodes, edges, ...options } = source
        request = { ...options, layout, data: { nodes, edges }, plot: { width: 600, height: 400 }, radius: 7, zoomable: true }
      } else {
        const { version, chart, ...options } = source
        request = source.chart === "stacked-bar" ? { ...options, legend: { interaction: "highlight" } } : options
      }
    }
    const image = source && enqueue(component, source)
    if (image) reviewImages.add(image)
    const transition = network || prepare === "valueView" || ["candlestick", "quadrant", "violin", "box", "stacked-bar", "likert", "area", "donut"].includes(kind)
    if (transition) request = { ...request, animation: { transition: { durationMs: 700, easing: "easeInOut" } } }
    return { component, transition, live: { ...host, request, prepare }, source, image }
  }
  for (const row of reviewSamples) {
    const name = row.input?.chart ?? row.component
    const route = chartCapabilities().find(c => c.component === name)?.route
    const key = row.id === "force" || ["settledView", "dropView", "crucibleView"].includes(row.prepare) ? route
      : row.id === "value" ? "/charts/big-number" : "review/" + row.id
    assert.ok(key && (!catalog[key] || row.id === "force"), "Duplicate or missing sample " + row.id)
    const mechanical = row.id === "galton" ? JSON.parse(execFileSync(engine("physics"), ["galton-sample"], {
      input: JSON.stringify({ version: 1, bins: 7, seed: 42, count: 32 }), encoding: "utf8"
    })) : undefined
    catalog[key] = { mechanical, id: row.id, label: row.label, question: row.question,
      ...edition(row), updated: row.updated && edition(row.updated) }
  }

  // An arrival changes only the ranges that contain it. Several successive
  // frames can therefore point at one already verified render.
  const frames = {}
  const transfersByFrame = new Map(), otherViews = new Map()
  function frameImage(component, source) {
    const sprites = component === "ProcessSankey" ? transfersByFrame : otherViews
    const image = enqueue(component, source)
    if (!sprites.has(image)) sprites.set(image, sprites.size)
    return sprites.get(image)
  }
  for (let count = firstFrame; count <= transfers.length; count++) {
    const edges = transfers.slice(0, count)
    const variants = frames[count] = {}
    for (const range of ranges) {
      const { Histogram, ProcessSankey, BubbleChart } = nativeRequests(edges, range)
      variants.histogram ??= frameImage("Histogram", Histogram)
      variants[range] = { process: frameImage("ProcessSankey", ProcessSankey), bubble: frameImage("BubbleChart", BubbleChart) }
    }
  }
  const cases = [...requests.values()]
  const notebook = execFileSync("python3", ["-B", "-c", display], {
    cwd: resolve(experiment, "bindings/python"), encoding: "utf8", maxBuffer: 64 * 1024 * 1024,
    input: JSON.stringify(cases.map(item => item.nativeSource))
  }).trim().split("\n")
  assert.equal(notebook.length, cases.length)
  try {
    for (const [index, { component, nativeSource, image }] of cases.entries()) {
      const name = nativeSource.kind ? "network" : component === "Scatterplot" ? "scatter" : "static"
      const input = JSON.stringify(nativeSource)
      const rust = JSON.parse(execFileSync(engine(name), ["evidence"], { input }))
      const node = await renderers[name].native(input)
      const mcp = await renderNativeMcpChart({ component, nativeSource }, 10000, 2 ** 22, 1, new AbortController().signal)
      assert.equal(mcp.error, null, component + " MCP failed: " + mcp.error)
      const rows = rust.semanticScene.table.rows
      assert.ok(rows.length && rust.svg.includes("<svg") && rust.evidence.markCount > 0, component + " empty render")
      for (const [target, result] of [["Node", node], ["MCP", mcp]]) {
        assert.deepEqual([result.svg, result.semanticScene.table.rows], [rust.svg, rows], component + " differs in " + target)
      }
      assert.deepEqual(JSON.parse(notebook[index]), [rust.svg, rows], component + " differs in Python")
      if (nativeSource.view?.units) {
        // Display cells carry the same localized intervals and balances as
        // the live table. The semantic rows above retain their numeric values.
        const packet = JSON.parse(execFileSync(engine("static"), ["rect", "scene"], { input }))
        const marks = new Map(packet.upsert.map(mark => [mark.id, mark]))
        assert.equal(marks.size, rows.length)
        image.table = { columns: packet.columns, rows: rows.map(row => marks.get(row.id).cells) }
      } else if (reviewImages.has(image)) {
        // Readers on image tabs need access to the same facts. A graph's
        // table gives layout positions. Its links carry the actual measures.
        if (["arc", "radial", "force"].includes(nativeSource.kind)) {
          const links = new Map(rows.flatMap(row => row.details.relationships.links.map(link => [link.id, link])))
          assert.deepEqual(links, new Map(nativeSource.edges.map(link => [link.id, link])))
          image.table = { columns: ["Shipment", "From", "To", "Weight"],
            rows: [...links.values()].map(link => [link.id, link.source, link.target, link.value]) }
        } else {
          const { columns } = rust.semanticScene.table
          if (nativeSource.chart === "candlestick") {
            const sessions = new Map(nativeSource.data.rows.map(row => [row.id, row]))
            const prices = columns[0] === "Open"
            image.table = { columns: ["Day", ...(prices ? ["Open", "High", "Low", "Close"] : columns)],
              rows: rows.map(({ id, cells }) => {
                const { low, high } = sessions.get(id)
                return prices ? [id, cells[0], high, low, cells[1]] : [id, ...cells]
              }) }
          } else if (nativeSource.chart === "quadrant") {
            image.table = { columns: ["Proposal", "Effort", "Benefit"], rows: rows.map(row => [row.id, ...row.cells]) }
          } else {
            image.table = { columns, rows: rows.map(row => row.cells) }
          }
          if (rows.some(row => row.details?.dataState)) {
            image.table.columns = [...image.table.columns, "Data state"]
            image.table.rows = image.table.rows.map((cells, i) => [...cells, rows[i].details?.dataState ?? "settled"])
          }
        }
      }
      // Keep one copy only after confirming identical geometry, labels and row IDs in all four.
      if (component === "ProcessSankey") {
        image.transfers = nativeSource.edges.length
        assert.equal((rust.svg.match(/data-transfer-id=/g) ?? []).length, image.transfers)
        assert.ok(rows.every(row => row.details.inventory && Boolean(row.shape) === (row.details.inventory.peak > 0)))
      }
      Object.assign(image, { svg: rust.svg, label: rust.evidence.ariaLabel, marks: rust.evidence.markCount })
    }
    writeFileSync(resolve(output, "runtime-catalog.json"), JSON.stringify(catalog))
    writeFileSync(resolve(output, "runtime-process.json"), JSON.stringify([...transfersByFrame.keys()]))
    writeFileSync(resolve(output, "runtime-frames.json"), JSON.stringify({ frames, images: [...otherViews.keys()] }))
    console.log("Compared", cases.length, "native renders in Rust, Python, Node and MCP")
  } finally {
    await Promise.all(Object.values(renderers).map(renderer => renderer.close()))
  }
}
