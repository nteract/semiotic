import { archivesFor, deliveryPackages } from "./native-packages.mts"
import { consumerCases, migrationCases, rejectedCases } from "../scripts/native-chart-requests.mjs"
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { createRequire } from "node:module"
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

const root = fileURLToPath(new URL("../", import.meta.url))
const directory = resolve(process.argv[2] ?? "target/native-delivery")
const hashes = readFileSync(join(directory, "SHA256SUMS"), "utf8").trim().split("\n")
const archives = new Map<string, string>()
for (const line of hashes) {
  const match = line.match(/^([a-f0-9]{64})  ([\w.+-]+)$/)
  assert(match, "Invalid manifest record")
  const name = match[2]
  assert.equal(createHash("sha256").update(readFileSync(join(directory, name))).digest("hex"), match[1])
  archives.set(name.endsWith(".whl") ? "wheel" : "native", join(directory, name))
}
assert.deepEqual([...archives.keys()].sort(), ["native", "wheel"])
const entries = execFileSync("unzip", ["-Z1", archives.get("wheel")!], { encoding: "utf8" })
for (const entry of ["semiotic_native/__init__.py", "semiotic_native/bin/semiotic4-static", "semiotic_native/bin/semiotic4-scatter", "semiotic_native/bin/semiotic4-network", ".dist-info/RECORD"]) assert(entries.includes(entry))
const temp = mkdtempSync(join(tmpdir(), "semiotic-native-delivery-"))
try {
  execFileSync("tar", ["-xzf", archives.get("native")!, "-C", temp])
  const dir = join(temp, "semiotic4")
  const build = JSON.parse(readFileSync(join(dir, "build.json"), "utf8"))
  if (process.env.GITHUB_ACTIONS === "true") {
    assert.equal(build.sourceDirty, false)
    assert.equal(build.commit, process.env.GITHUB_SHA)
  }
  for (const name of deliveryPackages) {
    const cwd = join(temp, "consumer-" + name)
    mkdirSync(cwd)
    writeFileSync(join(cwd, "package.json"), JSON.stringify({ private: true, type: "module" }))
    copyFileSync(join(root, "tooling/installed-package.mts"), join(cwd, "probe.mts"))
    execFileSync("npm", ["install", "--offline", "--ignore-scripts", "--no-audit", "--no-fund",
      "--cache", join(cwd, "empty-cache"), "--no-package-lock", ...archivesFor(root, name).map(archive => join(dir, "packages", archive))], { cwd })
    execFileSync(process.execPath, ["probe.mts", name, join(dir, "snapshot/example.json")],
      { cwd, env: { ...process.env, NODE_PATH: "" }, stdio: "inherit" })
    if (name === "communication") {
      copyFileSync(join(root, "packages/communication/test/typed-consumer.mts"), join(cwd, "consumer.mts"))
      writeFileSync(join(cwd, "tsconfig.json"), JSON.stringify({
        compilerOptions: { target: "ES2022", module: "NodeNext", strict: true, noEmit: true,
          exactOptionalPropertyTypes: true, lib: ["ES2022", "DOM"], types: [] },
        files: ["consumer.mts"]
      }))
      const tsc = createRequire(import.meta.url).resolve("typescript/bin/tsc")
      execFileSync(process.execPath, [tsc, "--project", "tsconfig.json"], { cwd, stdio: "inherit" })
    }
  }
  const binary = join(dir, "bin/semiotic4-static")
  const source = readFileSync(join(root, "examples/bar.json"))
  const pagedSource = { ...JSON.parse(source.toString()), rows: Array.from({ length: 137 }, (_, i) => ({
    id: "sample-" + i, category: "Sample " + i, value: i === 118 ? 700 : -i
  })) }
  const cli = join(temp, "consumer-communication/node_modules/.bin/semiotic4-communicate")
  const maximum = JSON.parse(execFileSync(cli, ["answer"], {
    input: JSON.stringify({ nativeSource: pagedSource,
      request: { sourceId: "series", question: { kind: "extreme", column: 1, operation: "max" } } }),
    env: { ...process.env, SEMIOTIC_STATIC_BINARY: binary }, encoding: "utf8"
  }))
  assert.equal(maximum.coverage.complete, true)
  assert.deepEqual(maximum.citations.map((row: { id: string }) => row.id), ["sample-118"])
  assert.equal(maximum.chart.rows[0].value, 700)
  const network = join(dir, "bin/semiotic4-network")
  for (const { name, component, input } of migrationCases) {
    const engine = component === "SankeyDiagram" ? network : binary
    const frame = JSON.parse(execFileSync(engine, ["evidence"], { input: JSON.stringify(input), encoding: "utf8" }))
    const row = frame.semanticScene.table.rows[component === "LineChart" ? 1 : 0]
    const result = JSON.parse(execFileSync(cli, ["answer"], {
      cwd: join(temp, "consumer-communication"),
      input: JSON.stringify({ nativeSource: input, request: { sourceId: name, question: { kind: "lookup", id: row.id } } }),
      env: { ...process.env, NODE_PATH: "", SEMIOTIC_STATIC_BINARY: binary, SEMIOTIC_NETWORK_BINARY: network }, encoding: "utf8"
    }))
    assert.equal(result.status, "answered", name)
    assert.equal(result.citations[0].id, row.id, name)
    assert.deepEqual(result.citations[0].cells, row.cells, name)
  }
  const frame = JSON.parse(execFileSync(binary, ["evidence"], { input: source, encoding: "utf8" }))
  assert.equal(frame.evidence.markCount, 3)
  assert.equal(frame.semanticScene.evidence.markCount, 3)
  assert.match(frame.svg, /data-source-id="mon"/)
  const input = [source, Buffer.from("{}"), source].flatMap(bytes => {
    const header = Buffer.alloc(4)
    header.writeUInt32LE(bytes.length)
    return [header, bytes]
  })
  const stream = execFileSync(binary, ["serve"], { input: Buffer.concat(input) })
  let offset = 0
  const replies = input.filter((_, index) => index % 2 === 0).map(() => {
    const size = stream.readUInt32LE(offset)
    offset += 4
    const data = stream.subarray(offset, offset + size)
    offset += size
    return JSON.parse(data.toString("utf8"))
  })
  assert.equal(offset, stream.byteLength)
  assert.deepEqual(replies[0], frame)
  assert.equal(typeof replies[1].error, "string")
  assert.deepEqual(replies[2], frame)
  assert(WebAssembly.validate(readFileSync(join(dir, "semiotic_static_wasm.wasm"))))
  if (process.argv.includes("--server")) {
    const require = createRequire(import.meta.url)
    const { Client } = require("@modelcontextprotocol/sdk/client/index.js")
    const { StdioClientTransport } = require("@modelcontextprotocol/sdk/client/stdio.js")
    const { createBoundedRenderer } = createRequire(join(root, "../../package.json"))("semiotic/server/node")
    const renderer = createBoundedRenderer({ nativeBinary: binary })
    try {
      for (let index = 0; index < 3; index++)
        assert.deepEqual(await renderer.native(source.toString()), frame)
    } finally { renderer.close() }
    for (const engine of ["static", "scatter", "network"]) {
      const nativeBinary = join(dir, "bin/semiotic4-" + engine)
      const pool = createBoundedRenderer({ nativeBinary })
      try {
        for (const sample of rejectedCases.filter(c => c.engine === engine))
          await assert.rejects(pool.native(JSON.stringify(sample.input)), sample.component)
        // A rejected command must not poison the next request on the same pool.
        for (const sample of consumerCases.filter(c => c.engine === engine)) {
          const input = JSON.stringify(sample.input)
          const expected = JSON.parse(execFileSync(nativeBinary, ["evidence"], { input, encoding: "utf8" }))
          assert.deepEqual(await pool.native(input), expected, sample.name + " via semiotic/server/node")
        }
      } finally { pool.close() }
    }
    console.log("Node server matched all " + consumerCases.length + " native images and scenes.")
    const client = new Client({ name: "semiotic-native-delivery", version: "1" })
    const tracked = join(temp, "tracked-engine")
    const launches = join(temp, "launches")
    writeFileSync(tracked, '#!/bin/sh\necho "$$" >> "$SEMIOTIC_TEST_LAUNCHES"\nexec "$SEMIOTIC_TEST_ENGINE" "$@"\n', { mode: 0o755 })
    const heavy = { ...JSON.parse(source.toString()), rows: Array.from({ length: 40 }, (_, i) => ({
      id: "r" + i, category: "row" + i, value: i
    })) }
    // The Rust response fits. Repeating the evidence in the final MCP tool envelope exceeds this limit.
    const envelopeLimit = execFileSync(binary, ["evidence"], { input: JSON.stringify(heavy) }).byteLength + 32
    try {
      await client.connect(new StdioClientTransport({
        command: process.execPath, args: [join(root, "../../ai/dist/mcp-server.js"), "--profile", "developer"],
        env: { ...process.env, SEMIOTIC_STATIC_BINARY: tracked,
          SEMIOTIC_TEST_ENGINE: binary, SEMIOTIC_TEST_LAUNCHES: launches,
          MCP_MAX_CONCURRENT_OPERATIONS: "2", MCP_MAX_RENDER_OUTPUT_BYTES: String(envelopeLimit) },
      }))
      const toolList = await client.listTools()
      const renderTool = toolList.tools.find((tool: { name: string }) => tool.name === "renderChart")
      const question = renderTool.inputSchema.properties.nativeAnswer.properties.question
      const variants = question.oneOf ?? question.anyOf
      assert.deepEqual(variants.map((schema: { properties: { kind: { const: string } } }) =>
        schema.properties.kind.const).sort(), ["compare", "extreme", "lookup", "overview", "table", "window-threshold"])
      const args = { component: "BarChart", format: "svg", nativeSource: JSON.parse(source.toString()) }
      const rendered = await client.callTool({ name: "renderChart", arguments: args })
      assert.equal(rendered.isError, undefined, JSON.stringify(rendered.content))
      assert.equal(rendered.content[0].text, frame.svg)
      assert.deepEqual(rendered.structuredContent.semanticScene, frame.semanticScene)
      assert.equal(rendered.structuredContent.evidence.markCount, frame.evidence.markCount)
      const nativeAnswer = { sourceId: "warehouse", question: { kind: "compare", left: "mon", right: "thu", column: 1 } }
      const comparison = await client.callTool({ name: "renderChart", arguments: { ...args, nativeAnswer, nativeView: "answer-chart" } })
      assert(!comparison.isError, JSON.stringify(comparison.content))
      assert.equal(comparison.structuredContent.view, "answer-chart")
      assert.deepEqual(comparison.structuredContent.chartAnswer.citations.map((row: { id: string }) => row.id), ["mon", "thu"])
      assert.equal(comparison.structuredContent.chartAnswer.source.id, "warehouse")
      assert.equal(comparison.structuredContent.chartAnswer.comparison.difference, -12)
      assert.equal(comparison.structuredContent.semanticScene.evidence.drawnRowCount, 2)
      assert.match(comparison.content[0].text, /<svg/)
      const missing = await client.callTool({ name: "renderChart", arguments: { ...args, nativeView: "answer-chart",
        nativeAnswer: { sourceId: "warehouse", question: { kind: "lookup", id: "absent" } } } })
      assert(!missing.isError, JSON.stringify(missing.content))
      assert.equal(missing.structuredContent.view, "text")
      assert.equal(missing.structuredContent.chartAnswer.status, "not-found")
      assert.equal(missing.content[0].text, missing.structuredContent.chartAnswer.text)
      const crossing = await client.callTool({ name: "renderChart", arguments: {
        component: "LineChart", format: "svg", nativeView: "answer-chart",
        nativeSource: { version: 4, chart: "line", plot: { width: 200, height: 100 }, aggregate: { size: 10, stat: "mean" },
          rows: [{ id: "a", x: 1, y: 0 }, { id: "b", x: 2, y: 10 }] },
        nativeAnswer: { sourceId: "sensor", question: { kind: "window-threshold", id: "window:0", threshold: 8, quantifier: "any" } }
      } })
      assert(!crossing.isError, JSON.stringify(crossing.content))
      assert.equal(crossing.structuredContent.view, "text")
      assert.equal(crossing.structuredContent.chartAnswer.threshold.exceeded, true)
      assert.deepEqual(crossing.structuredContent.chartAnswer.citations[0].cells, [5, 5])
      const again = await client.callTool({ name: "renderChart", arguments: args })
      assert(!again.isError, JSON.stringify(again.content))
      assert.equal(readFileSync(launches, "utf8").trim().split("\n").length, 1, "Sequential MCP calls should reuse the native process")
      // Reuse IDs across different sources. A frame returned to the wrong in-flight caller must be observable.
      const batch = await Promise.all(Array.from({ length: 5 }, (_, index) => client.callTool({
        name: "renderChart", arguments: { ...args, nativeView: "answer-chart",
          nativeAnswer: { ...nativeAnswer, sourceId: "warehouse-" + index },
          nativeSource: { ...args.nativeSource, rows: args.nativeSource.rows.map((row: { id: string; value: number | null }) =>
            row.id === "mon" ? { ...row, value: index + 1 } : row) } }
      })))
      assert(batch.some(result => !result.isError))
      assert(batch.some(result => result.structuredContent?.code === "MCP_OPERATION_BUSY"))
      assert(batch.every(result => !result.isError || result.structuredContent?.code === "MCP_OPERATION_BUSY"))
      batch.forEach((result, index) => {
        if (result.isError) return
        const { chartAnswer, semanticScene } = result.structuredContent
        assert.equal(chartAnswer.source.id, "warehouse-" + index)
        assert.equal(chartAnswer.citations[0].cells[1], index + 1)
        assert.equal(chartAnswer.comparison.difference, index + 1 - 9)
        assert.equal(semanticScene.table.rows[0].cells[1], index + 1)
      })
      const capped = await client.callTool({ name: "renderChart", arguments: { ...args, nativeSource: heavy } })
      assert.equal(capped.isError, true)
      assert.equal(capped.structuredContent.code, "OUTPUT_LIMIT_EXCEEDED")
      assert(capped.structuredContent.observedBytes > envelopeLimit, "The full semantic payload counts toward the final MCP output limit")
      for (const invalid of [
        { ...args, props: {} }, { ...args, nativeView: "answer-chart" },
        { ...args, nativeAnswer: { ...nativeAnswer, question: { kind: "forecast" } } }
      ]) {
        const rejected = await client.callTool({ name: "renderChart", arguments: invalid })
        assert.equal(rejected.isError, true, JSON.stringify(rejected.content))
        assert(!rejected.structuredContent?.chartAnswer)
      }
      const stale = await client.callTool({ name: "renderChart", arguments: { ...args, nativeView: "answer-chart",
        nativeAnswer: { ...nativeAnswer, expectedRevision: 1 } } })
      assert.equal(stale.structuredContent.view, "text")
      assert.equal(stale.structuredContent.chartAnswer.status, "stale-source")
      assert.deepEqual(stale.structuredContent.chartAnswer.citations, [])
    } finally { await client.close() }
    const { checkNativeViews } = await import("./check-native-views.mts")
    await checkNativeViews(join(dir, "bin"))
  }
  const html = join(dir, "snapshot/example.html")
  if (process.argv.includes("--browser")) {
    const { hoverCanvasMark, paintedDisks } = await import("../scripts/canvas-mark-check.mjs")
    const browser = await createRequire(import.meta.url)("playwright").chromium.launch()
    try {
      const page = await browser.newPage()
      page.setDefaultTimeout(5000)
      const external: string[] = []
      await page.route(/^https?:/, (route: { request(): {url(): string}; abort(): Promise<void> }) => {
        external.push(route.request().url())
        return route.abort()
      })
      await page.goto(pathToFileURL(html).href)
      const plot = page.locator("[data-snapshot-plot]")
      const canvas = plot.locator("canvas")
      const tip = page.getByRole("tooltip")
      for (const width of [850, 400]) {
        await page.setViewportSize({ width, height: 650 })
        const first = await hoverCanvasMark(canvas, 1)
        const fifth = await hoverCanvasMark(canvas, 5)
        await tip.waitFor({ state: "visible" })
        assert.match(await tip.innerText(), /Distance \(km\): 3/)
        const box = await tip.boundingBox()
        assert(box && box.x >= 0 && box.x + box.width <= width + 1)
        await page.mouse.move(0, 0)
        await tip.waitFor({ state: "hidden" })
        for (const [key, id, point] of [["Home", 1, first], ["Shift+ArrowUp", 5, fifth]] as const) {
          await plot.press(key)
          assert.equal((await tip.innerText()).split("\n")[0], String(id))
          const rings = await paintedDisks(canvas, [0x121d28])
          assert(rings.some((ring: { x: number, y: number }) => Math.hypot(ring.x - point.x, ring.y - point.y) < 5))
        }
        assert.match(await tip.innerText(), /Travel time \(min\): 17/)
        await plot.press("Escape")
        await tip.waitFor({ state: "hidden" })
      }
      assert.equal(await page.locator("table").count(), 1)
      assert.deepEqual(external, [])
    } finally { await browser.close() }
  }
  console.log("Verified native service framing, recovery, semantic evidence, compiled wheel binaries, checked archive, five independent offline npm installs and WASM." +
    (process.argv.includes("--server") ? " Bounded Node and MCP stdio returned the native evidence." : "") +
    (process.argv.includes("--browser") ? " Offline snapshot tooltip, spatial keyboard navigation, resize and dismissal passed." : ""))
} finally {
  rmSync(temp, { recursive: true, force: true })
}
