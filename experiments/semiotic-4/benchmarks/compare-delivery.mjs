import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { once } from "node:events"
import { createServer } from "node:http"
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { createRequire } from "node:module"
import os from "node:os"
import { dirname, join, resolve } from "node:path"
import { gzipSync } from "node:zlib"
import { arms, buildDelivery, hash } from "./build-delivery.mjs"

const require = createRequire(import.meta.url)
const { chromium } = require("playwright")
const [host, snapshot, native, reportPath, mode] = process.argv.slice(2)
if (!reportPath || (mode && mode !== "--smoke"))
  throw Error(
    "Usage: node benchmarks/compare-delivery.mjs <host.tgz> <snapshot.tgz> <release-cli> <new-report.json> [--smoke]"
  )
const smoke = mode === "--smoke"
const destination = resolve(reportPath)
await access(destination).then(
  () => {
    throw Error("Output already exists: " + destination)
  },
  (e) => {
    if (e.code !== "ENOENT") throw e
  }
)
const work = await mkdtemp(join(os.tmpdir(), "semiotic4-delivery-"))
const results = { samples: [], compile: {}, assets: {}, packages: {} }
let server
let chromiumVersion

async function memory(cdp, collect) {
  if (collect) await cdp.send("HeapProfiler.collectGarbage")
  const [heap, dom] = await Promise.all([cdp.send("Runtime.getHeapUsage"), cdp.send("Memory.getDOMCounters")])
  return {
    heap: heap.usedSize,
    backingStore: heap.backingStorageSize,
    nodes: dom.nodes,
    listeners: dom.jsEventListeners
  }
}

async function exercise(origin, arm, key, count, reference, files, memoryWorkload, validationProbe) {
  const browser = await chromium.launch()
  chromiumVersion = browser.version()
  try {
    const page = await browser.newPage({ viewport: { width: 920, height: 760 }, deviceScaleFactor: 1 })
    page.setDefaultTimeout(60000)
    const faults = []
    page.on("pageerror", (e) => faults.push(e.message))
    page.on("requestfailed", (req) => faults.push("request failed: " + req.url()))
    const cdp = await page.context().newCDPSession(page)
    await cdp.send("Network.enable")
    await cdp.send("Network.setCacheDisabled", { cacheDisabled: true })
    await cdp.send("Network.setBlockedURLs", {
      urls: arm === "snapshot" ? ["*.wasm*", "*/worker-entry.js*"] : []
    })
    const initial = memoryWorkload ? await memory(cdp, true) : undefined
    let peak = initial?.heap ?? 0
    let heapSamples = 0
    let sampling = false
    let sampler
    try {
      if (memoryWorkload)
        sampler = setInterval(async () => {
          if (sampling) return
          sampling = true
          try {
            peak = Math.max(peak, (await cdp.send("Runtime.getHeapUsage")).usedSize)
            heapSamples++
          } catch {
            /* A sample can be interrupted during navigation. */
          } finally {
            sampling = false
          }
        }, 50)
      await page.goto(origin + "/" + arm + "/?fixture=" + key + "&charts=" + count)
      await page.waitForFunction(() => window.fixed, null, { timeout: 60000 })
    } finally {
      clearInterval(sampler)
    }
    // A long synchronous layout can delay timer probes past the ready signal.
    // Always sample the loaded page before any test inspects its table or forces GC.
    const readyMemory = memoryWorkload ? await memory(cdp, false) : undefined
    assert.deepEqual(faults, [])
    const n = reference.marks.length
    const mark = reference.marks[Math.floor(n / 2)]
    const painted = await page.evaluate(
      ({ n, count, mark, viewport, plotRect }) => {
        const must = (ok, reason) => {
          if (!ok) throw Error(reason)
        }
        const sections = [...document.querySelectorAll("main section")]
        must(sections.length === count, "independent mount count")
        for (const section of sections) {
          const rows = section.querySelector("tbody").rows
          must(rows.length === n, "complete table")
          for (let id = 0; id < n; id++) {
            const cells = rows[id].cells
            must(
              cells.length === 3 &&
                cells[0].textContent === String(id) &&
                cells[1].textContent === String(id) &&
                cells[2].textContent === String((id * 71) % 997),
              "wrong accessible values at " + id
            )
          }
        }
        const canvas = sections[0].querySelector("canvas")
        const box = canvas.getBoundingClientRect()
        const x = (mark[1] + plotRect.x) / viewport.width,
          y = (mark[2] + plotRect.y) / viewport.height
        const context = canvas.getContext("2d")
        const [r, , b, a] = context.getImageData(
          Math.floor(x * canvas.width),
          Math.floor(y * canvas.height),
          1,
          1
        ).data
        must(a > 0 && b > r, "missing painted mark")
        const { start, acquired, prepared, mounted, ready } = window.fixed
        return {
          start,
          acquired,
          prepared,
          mounted,
          ready,
          hit: { x: box.x + x * box.width, y: box.y + y * box.height },
          png: canvas.toDataURL(),
          resources: [
            performance.getEntriesByType("navigation")[0],
            ...performance.getEntriesByType("resource")
          ]
            .filter((e) => !e.name.endsWith("favicon.ico"))
            .map((e) => ({ path: new URL(e.name).pathname, bytes: e.encodedBodySize }))
        }
      },
      { n, count, mark, viewport: reference.viewport, plotRect: reference.plotRect }
    )
    const { png, hit, resources, ...timings } = painted
    const expected = [
      "/" + arm + "/",
      "/" + arm + "/app.js",
      "/" + arm + "/" + key + ".json",
      ...(arm === "wasm" ? ["/wasm/semiotic_scatter_wasm.wasm"] : [])
    ]
    assert.deepEqual(resources.map((r) => r.path).sort(), expected.sort())
    for (const r of resources) assert.equal(r.bytes, files.get(r.path).encoded.length, r.path)
    const result = {
      arm,
      fixture: key,
      count,
      ...timings,
      canvasSha256: hash(Buffer.from(png.split(",")[1], "base64")),
      gzipBytes: resources.reduce((sum, r) => sum + r.bytes, 0),
      resources
    }
    const first = page.locator("main section").first()
    const plot = first.locator("[data-scatter-plot],[data-snapshot-plot]")
    const tooltip = first.getByRole("tooltip")
    await page.evaluate(() =>
      document.addEventListener(
        "pointermove",
        (event) => {
          window.hitClient = { x: event.clientX, y: event.clientY }
        },
        { once: true, capture: true }
      )
    )
    const started = performance.now()
    await page.mouse.move(hit.x, hit.y)
    await tooltip.waitFor()
    result.realHoverDriverMs = performance.now() - started
    const text = await tooltip.textContent()
    // Overlapping marks hit in reverse paint order, including rounding of pointer coordinates.
    const position = await first.locator("canvas").boundingBox()
    const client = await page.evaluate(() => window.hitClient)
    const px = ((client.x - position.x) * reference.viewport.width) / position.width - reference.plotRect.x
    const py = ((client.y - position.y) * reference.viewport.height) / position.height - reference.plotRect.y
    const top = reference.marks.findLast(([, x, y]) => (x - px) ** 2 + (y - py) ** 2 <= 9)
    assert.ok(top, "Expected a visible mark under the pointer")
    assert.equal(text, top[0] + "\nX: " + top[0] + "\nY: " + ((top[0] * 71) % 997))
    if (memoryWorkload) {
      result.pointerDispatchMs = await page.evaluate(
        ({ hit }) => {
          const canvas = document.querySelector("canvas"),
            samples = []
          for (let i = 0; i < 20; i++) {
            const start = performance.now()
            canvas.dispatchEvent(
              new PointerEvent("pointermove", { bubbles: true, clientX: hit.x, clientY: hit.y })
            )
            samples.push(performance.now() - start)
          }
          return samples
        },
        { hit }
      )
      result.before = initial
      result.readyMemory = readyMemory
      result.loadingHeapSamples = heapSamples
      result.mountedMemory = await memory(cdp, true)
      result.observedPeakJsHeap = Math.max(peak, readyMemory.heap, result.mountedMemory.heap)
    }
    await plot.press("Home")
    await page.waitForFunction(() => window.fixed.charts[0].selected() === 0)
    if (count > 1) assert.equal(await page.evaluate(() => window.fixed.charts[1].selected()), null)
    if (arm === "snapshot") assert.equal(await page.evaluate(() => window.fixed.charts[0].commit()), 1)
    if (key.endsWith("-variants")) {
      const wide = await page.evaluate(() => window.fixed.charts[0].variant())
      await page.setViewportSize({ width: 390, height: 760 })
      await page.waitForFunction((id) => window.fixed.charts[0].variant() !== id, wide)
      const narrow = await page.evaluate(() => ({
        variant: window.fixed.charts[0].variant(),
        selected: window.fixed.charts[0].selected(),
        focus: document.activeElement.hasAttribute("data-snapshot-plot")
      }))
      assert.equal(narrow.selected, 0)
      assert.equal(narrow.focus, true)
      await page.setViewportSize({ width: 920, height: 760 })
      await page.waitForFunction((id) => window.fixed.charts[0].variant() === id, wide)
      result.variant = { wide, ...narrow }
    }
    await page.evaluate(() => window.fixed.dispose())
    assert.equal(await page.locator("canvas,tbody").count(), 0)
    if (memoryWorkload) {
      result.immediatelyAfterDisposal = await memory(cdp, true)
      await page.evaluate(
        () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      )
      result.afterDisposal = await memory(cdp, true)
      assert.ok(result.afterDisposal.nodes < result.mountedMemory.nodes, "teardown releases mounted DOM")
    }
    // Inject the validator only after user-facing measurements and disposal.
    // The extra fetch and probe script are excluded from the cold asset counts.
    if (memoryWorkload && arm === "snapshot") {
      await page.addScriptTag({ content: validationProbe })
      result.decodeAndValidateMs = await page.evaluate(async (key) => {
        const bytes = new Uint8Array(await (await fetch("./" + key + ".json")).arrayBuffer())
        const start = performance.now()
        await window.validateArtifact(bytes)
        return performance.now() - start
      }, key)
    }
    assert.deepEqual(faults, [])
    return result
  } finally {
    await browser.close()
  }
}

try {
  const built = await buildDelivery(work, resolve(host), resolve(snapshot), resolve(native), smoke)
  const { files, references } = built
  let compileForRequest = false
  let publications = 0
  Object.assign(results, { compile: built.compile, packages: built.packages })
  for (const [path, asset] of files)
    results.assets[path] = {
      rawBytes: asset.bytes.length,
      gzipBytes: asset.encoded.length,
      sha256: asset.sha256
    }
  server = createServer((req, res) => {
    const path = new URL(req.url, "http://localhost").pathname
    const asset = files.get(path)
    if (!asset) return res.writeHead(404).end()
    let body = asset.encoded
    if (compileForRequest && built.publicationInputs.has(path)) {
      const published = execFileSync(resolve(native), ["compile"], {
        input: built.publicationInputs.get(path),
        maxBuffer: 64 * 1024 * 1024
      })
      assert.equal(hash(published), asset.sha256, "fresh publication matches the precomputed fixture")
      body = gzipSync(published, { level: 9 })
      publications++
    }
    res
      .writeHead(200, {
        "Content-Type": asset.mime,
        "Content-Encoding": "gzip",
        "Content-Length": body.length,
        "Cache-Control": "no-store"
      })
      .end(body)
  })
  server.listen(0, "127.0.0.1")
  await once(server, "listening")
  const origin = "http://127.0.0.1:" + server.address().port
  for (const [key, count, repetitions] of [
    ["128", 1, smoke ? 1 : 20],
    ...(smoke
      ? []
      : [
          ["10000", 1, 3],
          ["50000", 1, 3]
        ]),
    ["128", 10, smoke ? 1 : 3],
    ["128-variants", 1, smoke ? 1 : 3]
  ]) {
    let canvasHash
    for (let i = 0; i < repetitions; i++) {
      const order = key.endsWith("variants") ? ["snapshot"] : [...arms.slice(i % 3), ...arms.slice(0, i % 3)]
      for (const arm of order) {
        const sample = await exercise(
          origin,
          arm,
          key,
          count,
          references[parseInt(key)],
          files,
          count > 1 || key !== "128",
          built.validationProbe
        )
        if (canvasHash) assert.equal(sample.canvasSha256, canvasHash, "Canvas pixel parity at " + key)
        canvasHash = sample.canvasSha256
        results.samples.push(sample)
      }
    }
    console.log("Passed fixed delivery workload", key, count, repetitions)
  }
  const sources = {}
  if (!smoke) {
    compileForRequest = true
    results.republished = []
    for (const size of [128, 10000, 50000]) {
      for (let i = 0; i < 3; i++) {
        const sample = await exercise(
          origin,
          "snapshot",
          String(size),
          1,
          references[size],
          files,
          false,
          built.validationProbe
        )
        results.republished.push({
          size,
          ready: sample.ready,
          acquired: sample.acquired,
          artifactAndCodeGzipBytes: sample.gzipBytes
        })
      }
    }
    assert.equal(publications, 9)
  }
  for (const file of [
    "compare-delivery.mjs",
    "build-delivery.mjs",
    "fixed-entry.mjs",
    "fixed-dynamic.mjs",
    "fixed-snapshot.mjs",
    "delivery-protocol.md"
  ]) {
    sources[file] = hash(await readFile(new URL(file, import.meta.url)))
  }
  Object.assign(results, {
    workload: "fixed-delivery-v1",
    smoke,
    measuredAt: new Date().toISOString(),
    sources,
    environment: {
      node: process.version,
      os: os.platform(),
      release: os.release(),
      cpu: os.cpus()[0].model,
      arch: os.arch(),
      chromium: chromiumVersion,
      playwright: require("playwright/package.json").version,
      esbuild: require("esbuild").version
    }
  })
  await mkdir(dirname(destination), { recursive: true })
  await writeFile(destination, JSON.stringify(results, null, 2) + "\n", { flag: "wx" })
} finally {
  if (server) {
    server.closeAllConnections()
    await new Promise((done) => server.close(done))
  }
  await rm(work, { recursive: true, force: true })
}
