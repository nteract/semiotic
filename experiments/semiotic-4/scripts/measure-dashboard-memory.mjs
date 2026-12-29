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
const [artifact, output, option, ...extra] = process.argv.slice(2)
assert.ok(output && (!option || option === "--graphics") && !extra.length,
  "Pass the regional-upgrade directory and an output JSON filename [--graphics]")

// A Chromium allocator dump is intrusive. Keep it opt-in and separate from
// GPU-process RSS and the pixel estimate. Omitted counters are not zeroes.
async function graphics(session, gpu) {
  if (!gpu) return null
  let bytes = null
  const collect = ({ value }) => {
    for (const { pid, args } of value) {
      const size = args?.dumps?.allocators?.gpu?.attrs?.size
      if (pid === gpu.id && size?.units === "bytes" && /^[0-9a-f]+$/i.test(size.value)) bytes = parseInt(size.value, 16)
    }
  }
  session.on("Tracing.dataCollected", collect)
  try {
    await session.send("Tracing.start", { categories: "-*,disabled-by-default-memory-infra" })
    const { success } = await session.send("Tracing.requestMemoryDump", { levelOfDetail: "detailed" })
    const done = new Promise(resolve => session.once("Tracing.tracingComplete", resolve))
    await session.send("Tracing.end")
    await done
    return success ? bytes : null
  } finally {
    session.off("Tracing.dataCollected", collect)
  }
}

async function selectRegion(page) {
  // Playwright's selector engine installs page-wide listeners that would
  // contaminate the comparison against the empty page.
  await page.evaluate(() => {
    const button = document.querySelector('main button[aria-label^="ID R0, Category R0,"]')
    button.focus()
    if (button !== document.activeElement || button.getAttribute("aria-pressed") !== "false")
      throw Error("Expected focus on an unselected region")
    window.selectionTime = null
    button.addEventListener("keydown", () => {
      const start = performance.now()
      window.selectionTime = new Promise(resolve => {
        requestAnimationFrame(() => requestAnimationFrame(() => {
          resolve({ elapsed: performance.now() - start, selected: button === document.activeElement &&
            button.getAttribute("aria-pressed") === "true" })
        }))
      })
    }, { once: true, capture: true })
  })
  await page.keyboard.press("Enter")
  const result = await page.evaluate(() => window.selectionTime)
  assert.ok(result?.selected, "The keyboard selection and focus must be present after the next paint")
  return result.elapsed
}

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
  async function sample(state, revision, collect = false, metrics = {}) {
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
    const gpuAllocatorBytes = option === "--graphics"
      ? await graphics(processSession, processInfo.find(p => p.type === "GPU")) : undefined
    samples.push({ state, revision, collect, ...metrics, gpuAllocatorBytes,
      processes: rss.length, rssBytes: rss.reduce((a, b) => a + b) * 1024,
      jsBytes: usedSize, backingStorageSize, nodes, jsEventListeners, ...view })
  }
  const dispose = () => page.evaluate(() => {
    const start = performance.now()
    window.reports.shift()()
    return performance.now() - start
  })
  await sample("empty", 0, true)
  for (let revision = 1; revision <= parameters.replacements + 1; revision++) {
    const start = performance.now()
    await page.evaluate(stage, { ...parameters, revision })
    const stageMs = performance.now() - start
    let disposeMs
    if (revision > 1) {
      await sample("staged", revision, false, { stageMs })
      disposeMs = await dispose()
    }
    const selectionMs = await selectRegion(page)
    await sample("live", revision, true, { ...(revision === 1 && { stageMs }), disposeMs, selectionMs })
  }
  await sample("disposed", parameters.replacements + 1, true, { disposeMs: await dispose() })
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
