import { archiveName, deliveryPackages } from "./native-packages.mts"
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
for (const entry of ["semiotic_native/__init__.py", "semiotic_native/bin/semiotic4-static", "semiotic_native/bin/semiotic4-scatter", ".dist-info/RECORD"]) assert(entries.includes(entry))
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
      "--cache", join(cwd, "empty-cache"), "--no-package-lock", join(dir, "packages", archiveName(name))], { cwd })
    execFileSync(process.execPath, ["probe.mts", name, join(dir, "snapshot/example.json")],
      { cwd, env: { ...process.env, NODE_PATH: "" }, stdio: "inherit" })
  }
  const binary = join(dir, "bin/semiotic4-static")
  const source = readFileSync(join(root, "examples/bar.json"))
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
      const args = { component: "BarChart", format: "svg", nativeSource: JSON.parse(source.toString()) }
      const rendered = await client.callTool({ name: "renderChart", arguments: args })
      assert.equal(rendered.isError, undefined, JSON.stringify(rendered.content))
      assert.equal(rendered.content[0].text, frame.svg)
      assert.deepEqual(rendered.structuredContent.semanticScene, frame.semanticScene)
      assert.equal(rendered.structuredContent.evidence.markCount, frame.evidence.markCount)
      const again = await client.callTool({ name: "renderChart", arguments: args })
      assert(!again.isError, JSON.stringify(again.content))
      assert.equal(readFileSync(launches, "utf8").trim().split("\n").length, 1, "Sequential MCP calls should reuse the native process")
      const batch = await Promise.all(Array.from({ length: 5 }, () => client.callTool({ name: "renderChart", arguments: args })))
      assert(batch.some(result => !result.isError))
      assert(batch.some(result => result.structuredContent?.code === "MCP_OPERATION_BUSY"))
      assert(batch.every(result => !result.isError || result.structuredContent?.code === "MCP_OPERATION_BUSY"))
      const capped = await client.callTool({ name: "renderChart", arguments: { ...args, nativeSource: heavy } })
      assert.equal(capped.isError, true)
      assert.equal(capped.structuredContent.code, "OUTPUT_LIMIT_EXCEEDED")
      assert(capped.structuredContent.observedBytes > envelopeLimit, "The full semantic payload counts toward the final MCP output limit")
      const invalid = await client.callTool({ name: "renderChart", arguments: { ...args, props: {} } })
      assert.equal(invalid.isError, true)
    } finally { await client.close() }
  }
  const html = join(dir, "snapshot/example.html")
  if (process.argv.includes("--browser")) {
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
      const mark = page.locator('circle[data-record-id="5"]')
      const tip = page.getByRole("tooltip")
      for (const width of [850, 400]) {
        await page.setViewportSize({ width, height: 650 })
        await mark.hover()
        await tip.waitFor({ state: "visible" })
        assert.match(await tip.innerText(), /Distance \(km\): 3/)
        const box = await tip.boundingBox()
        assert(box && box.x >= 0 && box.x + box.width <= width + 1)
        await page.mouse.move(0, 0)
        await tip.waitFor({ state: "hidden" })
        const plot = page.locator("[data-snapshot-plot]")
        await plot.press("Home")
        await page.locator('circle[data-record-id="1"][data-selected="true"]').waitFor()
        await plot.press("Shift+ArrowUp")
        await page.locator('circle[data-record-id="5"][data-selected="true"]').waitFor()
        assert.match(await tip.innerText(), /Travel time \(min\): 17/)
        await plot.press("Escape")
      }
      assert.equal(await page.locator("table").count(), 1)
      assert.deepEqual(external, [])
    } finally { await browser.close() }
  }
  console.log("Verified native service framing, recovery, semantic evidence, compiled wheel binaries, checked archive, three independent offline npm installs and WASM." +
    (process.argv.includes("--server") ? " Bounded Node and MCP stdio returned the native evidence." : "") +
    (process.argv.includes("--browser") ? " Offline snapshot tooltip, spatial keyboard navigation, resize and dismissal passed." : ""))
} finally {
  rmSync(temp, { recursive: true, force: true })
}
