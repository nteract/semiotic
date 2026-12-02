import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import { createRequire } from "node:module"
import os from "node:os"
import { dirname, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { serve } from "../scripts/serve-consumer.mjs"
import { workload } from "./stream-update-workload.mjs"

const { chromium } = createRequire(import.meta.url)("playwright")
const root = resolve(fileURLToPath(new URL("../", import.meta.url)))
const smoke = process.argv[2] === "--smoke"
const output = resolve(process.argv[smoke ? 3 : 2] ?? "benchmarks/stream-updates.sample.json")
const sha = bytes => createHash("sha256").update(bytes).digest("hex")
const warmup = smoke ? 1 : 2
const iterations = warmup + (smoke ? 3 : 20)
const rust = execFileSync("rustc", ["--version"], { encoding: "utf8" }).trim()
execFileSync("cargo", ["build", "--locked", "--release", "-p", "semiotic4-scatter",
  "--example", "measure_stream"], { cwd: root, stdio: "inherit" })
const wasm = await readFile(resolve(root, "packages/browser/dist/semiotic_scatter_wasm.wasm"))
const module = await WebAssembly.compile(wasm)

function summarize(values) {
  const sorted = values.slice(warmup).sort((a, b) => a - b)
  const at = p => Number(sorted[Math.ceil(p * sorted.length) - 1].toFixed(3))
  return { p50: at(0.5), p95: at(0.95) }
}

// Read the actual ABI byte counts, including Rust's number formatting.
// No timing from this conformance replay enters the browser or native samples.
function abiReplay({ initial, commands }, delta) {
  const api = new WebAssembly.Instance(module).exports
  function send(op, input) {
    const bytes = Buffer.from(JSON.stringify(input))
    const ptr = api.scatter_input(bytes.length)
    new Uint8Array(api.memory.buffer, ptr, bytes.length).set(bytes)
    assert.equal(api.scatter_call(op), 0)
  }
  send(1, initial)
  const bytes = commands.map(command => {
    send(2, command)
    assert.equal(delta ? api.scatter_delta(command.expectedRevision) : api.scatter_scene(), 0)
    return api.scatter_output_len()
  })
  assert.equal(api.scatter_scene(), 0)
  return { bytes, hash: sha(new Uint8Array(api.memory.buffer, api.scatter_output_ptr(), api.scatter_output_len())) }
}

async function measureBrowser(page, config) {
  return page.evaluate(async config => {
    const { mountScatter, loadScatterRuntime } = await import("/packages/browser/dist/index.js")
    const { workload } = await import("/benchmarks/stream-update-workload.mjs")
    const { initial, commands } = workload(config)
    const runtime = await loadScatterRuntime()
    const main = document.createElement("main")
    document.body.append(main)
    const paint = () => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))
    const result = []
    let commitMs = 0, readMs = 0, reads = 0
    const timed = (fn, kind) => (...args) => {
      const start = performance.now()
      const value = fn(...args)
      const elapsed = performance.now() - start
      if (kind === "commit") commitMs += elapsed
      else {
        readMs += elapsed
        reads++
      }
      return value
    }
    // Both arms use the exact same mounted host. Only presence of the optional
    // delta method changes the delivery path; the full arm uses owner.scene().
    const comparison = { createOwner(request) {
      const owner = runtime.createOwner(request)
      if (config.delta && typeof owner.project !== "function") throw Error("Expected the compiled Rust projection")
      return {
        dispatch: timed(owner.dispatch.bind(owner), "commit"),
        scene: timed(owner.scene.bind(owner), "read"),
        delta: config.delta ? timed(owner.delta.bind(owner), "read") : undefined,
        project: owner.project,
        frame: owner.frame.bind(owner), dispose: owner.dispose.bind(owner)
      }
    } }
    const chart = mountScatter(main, comparison, initial, { renderer: "canvas" })
    await paint()
    try {
      const table = main.querySelector("tbody")
      for (const command of commands) {
        commitMs = readMs = reads = 0
        const start = performance.now()
        const receipt = chart.push(command.row ?? command.rows)
        const syncMs = performance.now() - start
        await paint()
        const paintMs = performance.now() - start
        const last = command.row ?? command.rows.at(-1)
        if (reads !== 1 || receipt.revision !== command.expectedRevision + 1 ||
            chart.presentedRevision !== receipt.revision || chart.presentationError ||
            table.rows.length !== config.size || table.lastElementChild.cells[0].textContent !== String(last.id)) {
          throw Error("Bad scene delivery or accessibility table: " + (chart.presentationError ?? JSON.stringify(receipt)))
        }
        result.push({ commitMs, readMs, syncMs, paintMs })
      }
      const scene = chart.snapshot()
      // Compare complete final host snapshots including geometry, navigation,
      // source handles and accessibility. Key insertion order is immaterial.
      const stable = JSON.stringify(scene, (_, v) => v && typeof v === "object" && !Array.isArray(v)
        ? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]])) : v)
      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(stable))
      const hash = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("")
      return { samples: result, hash }
    } finally {
      chart.dispose()
      main.remove()
    }
  }, config)
}

const server = await serve(root)
let browser
try {
  browser = await chromium.launch()
  const report = {
    method: "Same release WASM and mounted Canvas host with visible complete HTML table. Full arm omits optional owner.delta. Warm synchronous push and two rAFs for paint opportunity. Mount and correctness hashing excluded. Moving singles reproduce M6 append coordinates; runs omit the interleaved keyboard event. Alternate arm order by case. Nearest-rank milliseconds and uncompressed output bytes per update; command and receipt excluded. Local headless timings depend on display cadence, CPU, allocator and table layout.",
    environment: { node: process.version, rust, chromium: browser.version(), platform: os.platform(),
      arch: os.arch(), cpu: os.cpus()[0]?.model, wasmSha256: sha(wasm) },
    iterations: iterations - warmup, discardedWarmup: warmup, cases: []
  }
  for (const size of smoke ? [128] : [128, 10_000, 50_000]) {
    for (const domain of ["stable", "moving"]) {
      for (const batch of [1, 16]) {
        const config = { size, domain, batch, iterations }
        const task = workload(config)
        const result = { size, domain, batch }
        let nativeHash, browserHash
        const order = report.cases.length % 2 === 0 ? [false, true] : [true, false]
        for (const delta of order) {
          const native = JSON.parse(execFileSync(resolve(root, "target/release/examples/measure_stream"), {
            input: JSON.stringify({ ...task, delta }), encoding: "utf8"
          }))
          const abi = abiReplay(task, delta)
          assert.equal(native.hash, abi.hash)
          assert.deepEqual(native.samples.map(s => s.outputBytes), abi.bytes)
          const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 })
          const entry = server.url + "benchmark.html"
          await page.route(entry, route => route.fulfill({ contentType: "text/html", body: "<!doctype html><title>Stream comparison</title>" }))
          await page.goto(entry)
          const mounted = await measureBrowser(page, { ...config, delta })
          await page.close()
          if (nativeHash) assert.equal(native.hash, nativeHash)
          if (browserHash) assert.equal(mounted.hash, browserHash)
          nativeHash = native.hash
          browserHash = mounted.hash
          result[delta ? "delta" : "full"] = {
            outputBytes: summarize(abi.bytes),
            nativeCommitMs: summarize(native.samples.map(s => s.commitMs)),
            nativeSerializeMs: summarize(native.samples.map(s => s.outputMs)),
            wasmCommitMs: summarize(mounted.samples.map(s => s.commitMs)),
            wasmReadDecodeMs: summarize(mounted.samples.map(s => s.readMs)),
            pushMs: summarize(mounted.samples.map(s => s.syncMs)),
            pushPaintMs: summarize(mounted.samples.map(s => s.paintMs))
          }
        }
        assert.ok(result.delta.outputBytes.p95 < result.full.outputBytes.p50)
        report.cases.push(result)
        console.log(size, domain, batch, JSON.stringify({ full: result.full.pushPaintMs, delta: result.delta.pushPaintMs }))
      }
    }
  }
  await mkdir(dirname(output), { recursive: true })
  await writeFile(output, JSON.stringify(report, null, 2) + "\n")
} finally {
  await browser?.close()
  await server.close()
}
