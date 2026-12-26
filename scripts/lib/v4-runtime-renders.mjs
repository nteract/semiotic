import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { writeFileSync } from "node:fs"
import { resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { build } from "esbuild"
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
  const engines = ["network", "static", "scatter"]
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
  const renderers = Object.fromEntries(engines.map(name => [name, createBoundedRenderer({ nativeBinary: engine(name) })]))
  const requests = new Map()
  function enqueue(component, nativeSource) {
    const key = JSON.stringify([component, nativeSource])
    if (!requests.has(key)) requests.set(key, { component, nativeSource, image: {} })
    return requests.get(key).image
  }
  const catalog = {}
  for (const { component, route } of chartCapabilities({ includeFrames: true })) {
    const live = gallery.find(row => nativeName(row.component) === component)
    const source = nativeCharts[component]
    if (!route || !(live || source)) continue
    catalog[route] = { component, live, source, image: source && enqueue(component, source) }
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
