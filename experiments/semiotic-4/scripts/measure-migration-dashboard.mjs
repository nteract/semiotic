// Run outside CI on one idle machine. Each cell gets a fresh browser process.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { cpus, platform, release, tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { gzipSync } from "node:zlib"
import { serve } from "./serve-consumer.mjs"

const [consumer, archive] = process.argv.slice(2)
assert.ok(consumer && archive, "Pass a v3 npm project and the regional-upgrade archive")
const require = createRequire(import.meta.url)
const legacy = createRequire(resolve(consumer, "package.json"))
const playwright = require("playwright")
const meta = { cpu: cpus()[0].model, platform: platform(), os: release(), node: process.version,
  playwright: require("playwright/package.json").version, semiotic: legacy("semiotic/package.json").version,
  react: legacy("react/package.json").version }
assert.equal(meta.semiotic, "3.15.3")

// Sum the resident sets in one browser process tree. Shared pages can be
// counted more than once. Exclude the Node harness and any other browser.
function residentMiB(pid) {
  const rows = execFileSync("ps", ["-eo", "pid=,ppid=,rss="], { encoding: "utf8" })
    .trim().split("\n").map(line => line.trim().split(/\s+/).map(Number))
  function sum(id) {
    return rows.filter(([, parent]) => parent === id).reduce((total, [child, , rss]) => total + rss + sum(child), 0)
  }
  const own = rows.find(([id]) => id === pid)
  assert.ok(own)
  return Math.round((own[2] + sum(pid)) / 1024)
}

const legacyEntry = `
  import { createElement as h, createRef } from "react"
  import { createRoot } from "react-dom/client"
  import { flushSync } from "react-dom"
  import { LineChart, Scatterplot } from "semiotic/xy"
  import { BarChart } from "semiotic/ordinal"
  window.openLegacy = ({ plot, line, bar, dots }) => {
    const margin = { top: 20, bottom: 38, left: 46, right: 14 }
    const options = { margin, width: plot.width + 60, height: plot.height + 58, animate: false }
    const root = createRoot(document.querySelector("main"))
    const ref = createRef()
    flushSync(() => root.render([
      h(LineChart, { ...options, key: 1, data: line }),
      h(BarChart, { ...options, key: 2, data: bar }),
      h(Scatterplot, { ...options, key: 3, ref, xExtent: [0, 100], yExtent: [0, 100],
        pointIdAccessor: "id", tooltip: d => h("span", { "data-probe": d.id }, String(d.id)) })
    ]))
    ref.current.pushMany(dots)
    const canvas = document.querySelectorAll("main canvas[aria-hidden=true]")[2]
    return { canvas, push: row => ref.current.push(row), dispose: () => root.unmount(),
      position: row => {
        const scales = ref.current.getScales()
        return [margin.left + scales.x(row.x), margin.top + scales.y(row.y)]
      }, read: () => document.querySelector("[data-probe]")?.getAttribute("data-probe") }
  }`

async function measure(kind) {
  const frame = () => new Promise(resolve => requestAnimationFrame(resolve))
  const plot = { width: innerWidth < 500 ? 260 : 540, height: 144 }
  const line = Array.from({ length: 30 }, (_, i) => ({ id: "l" + i, x: i, y: 10 + i % 7 }))
  const bar = ["A", "B", "C", "D"].map((category, i) => ({ id: category, category, value: 24 - i * 3 }))
  const dots = Array.from({ length: 512 }, (_, id) => ({ id, x: (id * 17) % 100, y: (id * 23) % 41 }))
  dots[1] = { id: 1, x: 100, y: 100 }
  async function openNext() {
    const { mountChart } = await import("@semiotic/static-host")
    const { mountScatter, mountWorkerScatter, loadScatterRuntime } = await import("@semiotic/scatter-host")
    const options = { renderer: "canvas", animation: false }
    const panel = () => {
      const slot = document.querySelector("main").appendChild(document.createElement("div"))
      slot.style.cssText = "height:245px;overflow:auto"
      return slot
    }
    const context = [line, bar].map((rows, i) =>
      mountChart(panel(), { version: 4, chart: i ? "bar" : "line", plot, rows }, options))
    const preferences = { ...options, tooltip: point => String(point.id) }
    const input = { version: 3, capacity: 600, idType: "u32", plot, legend: false,
      commands: [{ op: "appendBatch", expectedRevision: 0, rows: dots }] }
    const scatter = kind === "worker" ? mountWorkerScatter(panel(), input, preferences)
      : mountScatter(panel(), await loadScatterRuntime(), input, preferences)
    await Promise.all([...context, scatter].map(chart => chart.ready))
    const canvas = document.querySelector("[data-scatter-plot] canvas")
    return { canvas, push: row => scatter.push(row), read: () => canvas.closest("[data-scatter-plot]").parentElement.querySelector('[role="tooltip"]')?.textContent,
      position: row => {
        const { presentation, marks } = scatter.snapshot()
        const point = marks.find(([id]) => id === row.id)
        if (point) return [presentation.plotRect.x + point[1], presentation.plotRect.y + point[2]]
      },
      dispose() { for (const chart of [...context, scatter]) chart.dispose() } }
  }
  const view = kind === "v3" ? window.openLegacy({ plot, line, bar, dots }) : await openNext()
  window.closeCharts = () => view.dispose()
  await frame()
  await frame()
  const { canvas } = view
  const ctx = canvas.getContext("2d")
  const box = canvas.getBoundingClientRect()
  if (box.bottom > innerHeight || box.right > innerWidth) throw Error("Clipped plot " + JSON.stringify(box))
  const times = []
  for (let i = 0; i < 22; i++) {
    const row = { id: 512 + i, x: 10 + i % 11 * 8, y: i < 11 ? 61 : 81 }
    await frame()
    const start = performance.now()
    await view.push(row)
    for (;;) {
      await frame()
      const at = view.position(row)
      if (performance.now() - start > 3000) throw Error("Cannot inspect " +
        JSON.stringify({ row, at, read: view.read(), box, tooltip: document.body.innerText.slice(-100) }))
      if (!at) continue
      const [x, y] = at
      const px = ctx.getImageData(Math.floor(x * canvas.width / box.width), Math.floor(y * canvas.height / box.height), 1, 1)
      if (!px.data[3]) continue
      const clientX = box.x + x, clientY = box.y + y
      const target = kind === "v3" ? document.elementFromPoint(clientX, clientY) : canvas
      if (!target || !document.querySelector("main").contains(target)) throw Error("Probe outside dashboard")
      target.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerType: "mouse", clientX, clientY }))
      if (clientY > innerHeight || clientX > innerWidth) throw Error("Probe outside viewport")
      if (Number(view.read()) === row.id) break
    }
    if (i >= 2) times.push(Math.round((performance.now() - start) * 10) / 10)
  }
  return times
}

const temp = await mkdtemp(join(tmpdir(), "migration-dashboard-"))
const results = []
try {
  const plain = resolve(archive, "plain")
  const map = (await readFile(join(plain, "index.html"), "utf8")).match(/<script type="importmap">.*?<\/script>/)[0]
  for (const dir of ["static-host", "scatter-host", "host-core"]) await cp(join(plain, dir), join(temp, dir), { recursive: true })
  await writeFile(join(temp, "index.html"), "<!doctype html>" + map + "<main></main>")
  await require("esbuild").build({ stdin: { contents: legacyEntry, resolveDir: resolve(consumer) },
    bundle: true, minify: true, outfile: join(temp, "legacy.js"), define: { "process.env.NODE_ENV": '"production"' } })
  const files = []
  const site = await serve(temp, path => { if (/\.(?:js|wasm)$/.test(path)) files.push(path) })
  try {
    for (const engine of (process.env.ENGINES ?? "chromium firefox webkit").split(" "))
      for (const [width, height, deviceScaleFactor] of [[1280, 900, 1], [390, 844, 2]])
        for (const kind of ["v3", "direct", "worker"]) {
          const server = await playwright[engine].launchServer()
          try {
            files.length = 0
            const browser = await playwright[engine].connect(server.wsEndpoint())
            const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor })
            const errors = []
            page.on("pageerror", error => errors.push(error.message))
            await page.goto(site.url)
            const rss = () => residentMiB(server.process().pid)
            const empty = rss()
            if (kind === "v3") await page.addScriptTag({ url: site.url + "legacy.js" })
            const times = await page.evaluate(measure, kind)
            const mounted = rss()
            await page.evaluate(() => {
              window.closeCharts()
              delete window.closeCharts
              if (document.querySelector("main canvas")) throw Error("Undisposed canvas")
            })
            await page.waitForTimeout(1000)
            const disposed = rss()
            assert.deepEqual(errors, [])
            assert.ok(files.length && (kind === "v3" || files.some(path => path.endsWith(".wasm"))))
            const sizes = await Promise.all(files.map(async file => gzipSync(await readFile(join(temp, file))).length))
            const gzip = sizes.reduce((a, b) => a + b, 0)
            const sorted = times.slice().sort((a, b) => a - b)
            const result = { engine, version: browser.version(), width, deviceScaleFactor, kind, gzip, empty, mounted, disposed,
              median: (sorted[9] + sorted[10]) / 2, p95: sorted[18], times }
            results.push(result)
            console.error(JSON.stringify(result))
            await browser.close()
          } finally { await server.close() }
        }
  } finally { await site.close() }
} finally { await rm(temp, { recursive: true, force: true }) }
console.log(JSON.stringify({ meta, results }, null, 2))
