// Sample a dedicated Chromium process tree. RSS sums double-count shared pages.
// Keep those samples separate from JS, WASM and the canvas pixel estimate.
import assert from "node:assert/strict"
import { execFile } from "node:child_process"
import { writeFile } from "node:fs/promises"
import { arch, platform, release } from "node:os"
import { promisify } from "node:util"
import { parameters, stage } from "../examples/regional-upgrade/profile.mjs"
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

await withDashboard(artifact, "chromium", async (page, _, browser) => {
  const processSession = await page.context().browser().newBrowserCDPSession()
  const session = await page.context().newCDPSession(page)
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
