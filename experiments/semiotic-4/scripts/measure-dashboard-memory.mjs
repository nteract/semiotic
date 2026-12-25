// Sample a dedicated Chromium process tree. RSS sums double-count shared pages.
// Keep those samples separate from JS, WASM and the canvas pixel estimate.
import assert from "node:assert/strict"
import { execFile } from "node:child_process"
import { writeFile } from "node:fs/promises"
import { arch, platform, release } from "node:os"
import { promisify } from "node:util"
import { withDashboard } from "./dashboard-browser.mjs"

const run = promisify(execFile)
const [artifact, output] = process.argv.slice(2)
assert.ok(output, "Pass the regional-upgrade directory and an output JSON filename")

function observeMemory() {
  const memories = new Set()
  function track(instance) {
    const memory = (instance.instance ?? instance).exports.memory
    if (memory) memories.add(new WeakRef(memory))
    return instance
  }
  WebAssembly.Instance = new Proxy(WebAssembly.Instance, {
    construct: (target, args) => track(new target(...args))
  })
  for (const name of ["instantiate", "instantiateStreaming"]) {
    const original = WebAssembly[name]
    WebAssembly[name] = async (...args) => track(await original.apply(WebAssembly, args))
  }
  window.linearBytes = () => [...new Set([...memories].map(ref => ref.deref()).filter(Boolean))]
    .map(memory => memory.buffer.byteLength).sort((a, b) => b - a)
}

// Construct two complete, linked reports, including refunds and zeroes.
// Keep the old one mounted until the replacement's reading is current.
async function stage({ count, days, regions, revision }) {
  const root = document.createElement("section")
  document.querySelector("main").append(root)
  const daily = Array.from({ length: days }, (_, i) => ({ id: "day-" + i, x: i, y: 0 }))
  const members = new Map(daily.map(row => [row.id, []]))
  const regional = Array.from({ length: regions }, (_, i) => ({
    id: "R" + i, category: "R" + i, value: 0, barTrace: { revision, unit: "USD", aggregate: "sum", inputs: [] }
  }))
  const posted = Array.from({ length: count }, (_, i) => {
    const id = "order-" + i
    const day = daily[i % days]
    const region = regional[i % regions]
    const y = (i === 0 && revision % 2 === 0 ? -17 : i * 71 % 101 - 20)
    members.get(day.id).push(id)
    day.y += y
    region.barTrace.inputs.push({ sourceId: id, value: y })
    region.value += y
    return { id, x: day.x, y, category: region.category }
  })
  const plot = { width: 640, height: 280 }
  const mount = () => root.appendChild(document.createElement("div"))
  const options = { renderer: "canvas", animation: false }
  const common = { version: 4, plot }
  const line = window.staticHost.mountChart(mount(), { ...common, chart: "line", title: "Daily net", rows: daily }, options)
  const bars = window.staticHost.mountChart(mount(), { ...common, chart: "bar", title: "Regional totals", rows: regional }, options)
  const points = await window.scatterHost.mountScatterplot(mount(), {
    title: "Posted orders", plot, data: posted, capacity: count, idField: "id", legend: false
  }, options)
  await Promise.all([line.ready, bars.ready])
  const links = await window.staticHost.linkCharts("report-" + revision, {
    daily: { chart: line, members: row => members.get(row.id) },
    regional: { chart: bars }, posted: { chart: points, members: "id" }
  }, { selection: false })
  const reading = links.reading()
  for (const [id, size] of [["daily", days], ["regional", regions], ["posted", count]]) {
    const page = await reading.page(id, 0, 1)
    if (page?.table.totalRows !== size || !page.table.rows[0].shape) throw Error("Missing " + id)
  }
  if (!reading.isCurrent()) throw Error("Stale report")
  window.reports.push(() => {
    links.dispose()
    for (const chart of [line, bars, points]) chart.dispose()
    root.remove()
  })
}

await withDashboard(artifact, "chromium", async (page, _, browser) => {
  const processSession = await page.context().browser().newBrowserCDPSession()
  const session = await page.context().newCDPSession(page)
  const parameters = { count: 10000, days: 365, regions: 12, replacements: 6 }
  const samples = []
  await page.evaluate(() => { window.reports = [] })
  async function sample(state, revision, collect = false) {
    if (collect) {
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
      await session.send("HeapProfiler.collectGarbage")
    }
    const { processInfo } = await processSession.send("SystemInfo.getProcessInfo")
    const { stdout } = await run("ps", ["-o", "rss=", "-p", processInfo.map(p => p.id).join(",")])
    const rss = stdout.trim().split(/\s+/).map(Number)
    assert.ok(rss.length && rss.every(value => value > 0))
    const { usedSize, backingStorageSize } = await session.send("Runtime.getHeapUsage")
    const { nodes, jsEventListeners } = await session.send("Memory.getDOMCounters")
    const view = await page.evaluate(() => {
      const canvases = [...document.querySelectorAll("main canvas")]
      return { canvases: canvases.length, rgbaBytes: canvases.reduce((n, c) => n + 4 * c.width * c.height, 0),
        wasmBytes: window.linearBytes() }
    })
    assert.equal(view.canvases, { empty: 0, live: 3, staged: 6, disposed: 0 }[state])
    // The static engine also holds the linked record index. Both generations
    // share that engine and the scatter engine.
    if (view.canvases) assert.equal(view.wasmBytes.length, 2, JSON.stringify(view))
    samples.push({ state, revision, collect, processes: rss.length, rssBytes: rss.reduce((a, b) => a + b) * 1024,
      jsBytes: usedSize, backingStorageSize, nodes, jsEventListeners, ...view })
  }
  await sample("empty", 0, true)
  for (let revision = 1; revision <= parameters.replacements + 1; revision++) {
    await page.evaluate(stage, { ...parameters, revision })
    if (revision > 1) {
      await sample("staged", revision)
      await page.evaluate(() => window.reports.shift()())
    }
    await sample("live", revision, true)
  }
  await page.evaluate(() => window.reports.shift()())
  await sample("disposed", parameters.replacements + 1, true)
  const report = { platform: platform(), release: release(), arch: arch(), browser, parameters, samples }
  await writeFile(output, JSON.stringify(report, null, 2) + "\n")
  assert.equal(samples.at(-1).jsEventListeners, samples[0].jsEventListeners, "Retained DOM listeners after disposal")
  for (const { wasmBytes, rgbaBytes } of samples) {
    assert.ok(wasmBytes.reduce((a, b) => a + b, 0) <= 36 * 1024 ** 2, "Shared linear memories exceeded 36 MiB")
    assert.ok(rgbaBytes <= 6 * 1024 ** 2, "Canvas pixel storage exceeded 6 MiB at 1x")
  }
  console.table(samples.map(({ state, revision, rssBytes, jsBytes, wasmBytes, rgbaBytes, nodes, jsEventListeners }) =>
    ({ state, revision, rssBytes, jsBytes, wasmBytes: wasmBytes.reduce((a, b) => a + b, 0), rgbaBytes, nodes, jsEventListeners })))
}, observeMemory)
