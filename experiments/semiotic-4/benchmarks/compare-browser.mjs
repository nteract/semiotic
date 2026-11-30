import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { once } from "node:events"
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises"
import { createServer } from "node:http"
import { createRequire } from "node:module"
import os from "node:os"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { gzipSync } from "node:zlib"

const require = createRequire(import.meta.url)
const { chromium } = require("playwright")
const esbuild = require("esbuild")
const root = fileURLToPath(new URL("../", import.meta.url))
const [tarArg, outputArg, nativeArg = "target/debug/semiotic4-scatter"] = process.argv.slice(2)
assert.ok(
  tarArg && outputArg,
  "Usage: node benchmarks/compare-browser.mjs <host.tgz> <report.json> [native-cli]"
)
const hostTar = resolve(tarArg)
const output = resolve(outputArg)
const code = (name) => join(root, "benchmarks", name)
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex")
const fixture = join(root, "examples/live-scatter.json")
const expected = JSON.parse(execFileSync(resolve(nativeArg), ["scene"], { input: await readFile(fixture) }))
const temp = await mkdtemp(join(os.tmpdir(), "semiotic-m3-browser-"))
const cache = join(temp, "npm-cache")
const cores = ["typescript", "wasm"]
const sizes = [10000, 50000]
const sampleCount = 20
let server
function npm(args, cwd) {
  return execFileSync("npm", [...args, "--cache", cache], { cwd, encoding: "utf8" })
}
function summary(samples) {
  const sorted = samples.toSorted((a, b) => a - b)
  const at = (p) => sorted[Math.ceil(p * sorted.length) - 1]
  return { n: samples.length, p50: at(0.5), p95: at(0.95) }
}
async function build() {
  const control = join(temp, "control")
  const consumer = join(temp, "consumer")
  await Promise.all([mkdir(control), mkdir(consumer)])
  await writeFile(
    join(control, "package.json"),
    JSON.stringify({ name: "benchmark-control", version: "0.0.0", type: "module", exports: "./index.mjs" })
  )
  esbuild.buildSync({
    entryPoints: [code("browser-control.mts")],
    bundle: true,
    format: "esm",
    target: "es2022",
    outfile: join(control, "index.mjs")
  })
  npm(["pack", "--pack-destination", temp, "--silent"], control)
  await writeFile(
    join(consumer, "package.json"),
    JSON.stringify({ name: "consumer", private: true, type: "module" })
  )
  npm(
    [
      "install",
      "--offline",
      "--ignore-scripts",
      "--no-audit",
      "--no-fund",
      "--package-lock=false",
      hostTar,
      join(temp, "benchmark-control-0.0.0.tgz")
    ],
    consumer
  )
  const installed = join(consumer, "node_modules/@semiotic-experiment/scatter-host/dist")
  const wasmEntry = join(consumer, "wasm.mjs")
  await writeFile(
    wasmEntry,
    'export {loadScatterRuntime as loadBenchRuntime} from "@semiotic-experiment/scatter-host"'
  )
  const files = new Map()
  const put = (path, bytes, type) => {
    const data = Buffer.from(bytes)
    files.set(path, { type, data, compressed: gzipSync(data, { level: 9 }), sha256: hash(data) })
  }
  for (const arm of cores) {
    const entry = await readFile(code("browser-entry.mjs"), "utf8")
    const { outputFiles } = esbuild.buildSync({
      stdin: { contents: entry, resolveDir: consumer },
      absWorkingDir: consumer,
      alias: {
        "benchmark-engine": arm === "wasm" ? wasmEntry : "benchmark-control",
        "benchmark-fixture": fixture
      },
      bundle: true,
      minify: true,
      target: "es2022",
      format: "esm",
      write: false
    })
    put("/" + arm + "/app.js", outputFiles[0].contents, "text/javascript")
    put(
      "/" + arm + "/",
      "<!doctype html><meta charset=utf-8><main></main><script type=module src=./app.js></script>",
      "text/html"
    )
  }
  put(
    "/wasm/semiotic_scatter_wasm.wasm",
    await readFile(join(installed, "semiotic_scatter_wasm.wasm")),
    "application/wasm"
  )
  return { files, controlSha: hash(await readFile(join(temp, "benchmark-control-0.0.0.tgz"))) }
}
async function withPage(url, mode, fn) {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ viewport: { width: 1000, height: 760 }, deviceScaleFactor: 1 })
    const errors = []
    page.on("pageerror", (e) => errors.push(e.message))
    if (mode === "memory")
      await page.addInitScript(() => {
        const refs = new Set()
        const NativeInstance = WebAssembly.Instance
        WebAssembly.Instance = new Proxy(NativeInstance, {
          construct(target, args) {
            const instance = Reflect.construct(target, args)
            if (instance.exports.memory) refs.add(new WeakRef(instance.exports.memory))
            return instance
          }
        })
        window.linearBytes = () => {
          let bytes = 0
          for (const ref of refs) {
            const memory = ref.deref()
            if (memory) bytes += memory.buffer.byteLength
            else refs.delete(ref)
          }
          return bytes
        }
      })
    const cdp = await page.context().newCDPSession(page)
    await cdp.send("Network.enable")
    await cdp.send("Network.setCacheDisabled", { cacheDisabled: true })
    await page.goto(url)
    await page.waitForFunction(() => window.benchmark)
    if (mode !== "cold") {
      await page.addScriptTag({ path: code("browser-workload.mjs"), type: "module" })
      await page.waitForFunction(() => window.workload)
    }
    const value = await fn(page, cdp, browser.version())
    assert.deepEqual(errors, [])
    return value
  } finally {
    await browser.close()
  }
}

async function cold(page) {
  const snapshot = await page.evaluate(() => window.benchmark.chart.snapshot())
  assert.deepEqual(snapshot, expected)
  const facts = await page.evaluate(() => {
    const { mountMs, usableMs } = window.benchmark
    const scene = window.benchmark.chart.snapshot()
    const canvas = document.querySelector("canvas")
    const view = scene.presentation
    const mark = scene.marks.find(
      ([id, x, y]) => id !== scene.selected && x > 0 && y > 0 && x < scene.plot.width && y < scene.plot.height
    )
    const x = Math.floor(((mark[1] + view.plotRect.x) * canvas.width) / view.viewport.width)
    const y = Math.floor(((mark[2] + view.plotRect.y) * canvas.height) / view.viewport.height)
    const [r, g, b, a] = canvas.getContext("2d").getImageData(x, y, 1, 1).data
    const requests = [
      performance.getEntriesByType("navigation")[0],
      ...performance.getEntriesByType("resource")
    ]
      .filter((e) => !e.name.endsWith("favicon.ico"))
      .map((e) => ({ path: new URL(e.name).pathname, bytes: e.encodedBodySize }))
    return {
      mountMs,
      usableMs,
      requests,
      drawn: b > r && a > 0,
      rows: document.querySelectorAll("tbody tr").length
    }
  })
  assert.equal(facts.drawn, true)
  assert.equal(facts.rows, expected.rows.length)
  await page.locator("[data-scatter-plot]").press("Home")
  assert.equal(await page.evaluate(() => window.benchmark.chart.snapshot().selected), expected.marks[0][0])
  return facts
}

async function lifetime(page, cdp) {
  async function counters(cycles) {
    await cdp.send("HeapProfiler.collectGarbage")
    const heap = await cdp.send("Runtime.getHeapUsage")
    const dom = await cdp.send("Memory.getDOMCounters")
    const linearBytes = await page.evaluate(() => window.linearBytes())
    return { cycles, jsHeapUsed: heap.usedSize, linearBytes, ...dom }
  }
  const mounted = await counters(0)
  await page.evaluate(() => window.workload.dispose())
  const measurements = [await counters(0)]
  for (const cycles of [32, 64]) {
    await page.evaluate(() => window.workload.cycle(32))
    measurements.push(await counters(cycles))
  }
  await page.evaluate(() => window.workload.beginStream())
  const ingestion = [await counters(0)]
  let previous = 0
  for (const offered of [512, 2048, 4096]) {
    await page.evaluate((n) => window.workload.ingest(n), offered - previous)
    ingestion.push(await counters(offered))
    previous = offered
  }
  await page.evaluate(() => window.workload.dispose())
  return {
    mounted,
    afterDisposal: measurements,
    boundedAppends: ingestion,
    afterStreamDisposal: await counters(4096)
  }
}

try {
  const { files, controlSha } = await build()
  server = createServer((req, res) => {
    const file = files.get(req.url)
    if (!file) return res.writeHead(404).end()
    res
      .writeHead(200, {
        "Content-Type": file.type,
        "Content-Encoding": "gzip",
        "Content-Length": file.compressed.length,
        "Cache-Control": "no-store"
      })
      .end(file.compressed)
  })
  server.listen(0, "127.0.0.1")
  await once(server, "listening")
  const origin = "http://127.0.0.1:" + server.address().port
  const arms = Object.fromEntries(
    cores.map((arm) => [arm, { cold: [], mount: [], engine: {}, streaming: {} }])
  )
  let browserVersion
  for (let i = 0; i < sampleCount; i++) {
    for (const arm of i % 2 ? [...cores].reverse() : cores) {
      const result = await withPage(origin + "/" + arm + "/", "cold", (page, _cdp, version) => {
        browserVersion = version
        return cold(page)
      })
      const wanted = [...files.keys()].filter((key) => key.startsWith("/" + arm + "/")).sort()
      assert.deepEqual(result.requests.map((r) => r.path).sort(), wanted)
      for (const request of result.requests)
        assert.equal(request.bytes, files.get(request.path).compressed.length)
      arms[arm].cold.push(result.usableMs)
      arms[arm].mount.push(result.mountMs)
    }
  }
  for (const arm of cores) {
    const url = origin + "/" + arm + "/"
    const result = arms[arm]
    for (const size of sizes) {
      result.streaming[size] = await withPage(url, "warm", (page) =>
        page.evaluate((n) => window.workload.stream(n), size)
      )
      result.engine[size] = await withPage(url, "warm", (page) =>
        page.evaluate((n) => window.workload.engine(n), size)
      )
    }
    result.lifetime = await withPage(url, "memory", lifetime)
    result.assets = [...files]
      .filter(([key]) => key.startsWith("/" + arm + "/"))
      .map(([path, file]) => ({
        path,
        rawBytes: file.data.length,
        gzipBytes: file.compressed.length,
        sha256: file.sha256
      }))
    result.summary = {
      coldMs: summary(result.cold),
      interactionMs: summary(result.streaming[10000].map((sample) => sample.interactionMs)),
      gzipBytes: result.assets.reduce((a, v) => a + v.gzipBytes, 0),
      appendPaintMs: Object.fromEntries(
        sizes.map((size) => [size, summary(result.streaming[size].map((sample) => sample.appendPaintMs))])
      ),
      engineMs: Object.fromEntries(
        sizes.map((size) => [
          size,
          Object.fromEntries(
            ["commitMs", "sceneMs"].map((key) => [key, summary(result.engine[size].map((x) => x[key]))])
          )
        ])
      )
    }
  }
  const report = {
    date: new Date().toISOString(),
    environment: {
      os: os.platform(),
      release: os.release(),
      arch: os.arch(),
      cpu: os.cpus()[0].model,
      node: process.version,
      chromium: browserVersion,
      playwright: require("playwright/package.json").version,
      esbuild: esbuild.version
    },
    hostTarballSha256: hash(await readFile(hostTar)),
    controlTarballSha256: controlSha,
    fixtureSha256: hash(await readFile(fixture)),
    harnessSha256: hash(await readFile(fileURLToPath(import.meta.url))),
    arms
  }
  await mkdir(dirname(output), { recursive: true })
  await writeFile(output, JSON.stringify(report, null, 2) + "\n")
  for (const arm of cores) console.log(arm, JSON.stringify(arms[arm].summary))
} finally {
  if (server) {
    server.closeAllConnections()
    await new Promise((resolve) => server.close(resolve))
  }
  await rm(temp, { recursive: true, force: true })
}
