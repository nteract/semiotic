import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { createRequire } from "node:module"
import os from "node:os"
import { join, resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { hash, installConsumer } from "./build-delivery.mjs"

const [v3, host, report] = process.argv.slice(2)
if (process.env.NODE_ENV !== "production" || !report)
  throw Error(
    "Usage: NODE_ENV=production node benchmarks/compare-engines.mjs <3.15.0-consumer> <host.tgz> <new-report.json>"
  )
const requireV3 = createRequire(resolve(v3, "package.json"))
const { renderChartWithEvidence } = requireV3("semiotic/server")
assert.equal(requireV3("semiotic/package.json").version, "3.15.0")
const work = await mkdtemp(join(os.tmpdir(), "semiotic4-engines-"))
try {
  const { consumer, controlTar } = await installConsumer(work, [resolve(host)])
  const base = join(consumer, "node_modules")
  const { loadBenchRuntime } = await import(pathToFileURL(join(base, "benchmark-control/index.mjs")))
  const wasmDir = join(base, "@semiotic-experiment/scatter-host/dist")
  const { loadScatterRuntime } = await import(pathToFileURL(join(wasmDir, "index.js")))
  const wasm = await WebAssembly.compile(await readFile(join(wasmDir, "semiotic_scatter_wasm.wasm")))
  const runtimes = { typescript: await loadBenchRuntime(), wasm: await loadScatterRuntime(wasm) }
  const rows = Array.from({ length: 128 }, (_, i) => ({ id: String(i), x: i, y: (73 * i) % 128 }))
  const props = {
    width: 591,
    height: 327,
    margin: { left: 50, right: 33, top: 30, bottom: 43 },
    data: rows,
    xAccessor: "x",
    yAccessor: "y",
    xExtent: [0, 127],
    yExtent: [0, 127],
    frameProps: { scalePadding: 0 },
    pointRadius: 3,
    color: "#2468ac",
    description: "Portable scatterplot benchmark"
  }
  const request = {
    version: 2,
    idType: "string",
    capacity: 128,
    plot: { width: 508, height: 254 },
    commands: [{ op: "replace", expectedRevision: 0, rows }]
  }
  const expected = rows.map(({ x, y }) => [4 * x, 254 - 2 * y])
  const times = { v3: [], typescript: [], wasm: [] }
  for (let i = -10; i < 50; i++) {
    const keys = Object.keys(times)
    const offset = (i + 10) % keys.length
    for (const arm of [...keys.slice(offset), ...keys.slice(0, offset)]) {
      const start = performance.now()
      let coordinates, elapsed
      if (arm === "v3") {
        const { svg, evidence } = renderChartWithEvidence("Scatterplot", props)
        elapsed = performance.now() - start
        assert.equal(evidence.status, "ok")
        assert.deepEqual(evidence.markCountByType, { point: 128 })
        assert.deepEqual(
          [evidence.xDomain, evidence.yDomain],
          [
            [0, 127],
            [0, 127]
          ]
        )
        assert.deepEqual(evidence.warnings, [])
        coordinates = [...svg.matchAll(/<circle\b[^>]*>/g)].map(([tag]) =>
          ["cx", "cy"].map((key) => Number(tag.match(new RegExp(" " + key + '="([^"]+)"'))?.[1]))
        )
      } else {
        const owner = runtimes[arm].createOwner(request)
        try {
          const scene = owner.scene()
          elapsed = performance.now() - start
          assert.deepEqual(
            scene.sourceMap.map((pair) => pair[1]),
            rows.map((row) => row.id)
          )
          assert.deepEqual(
            [scene.xDomain, scene.yDomain],
            [
              [0, 127],
              [0, 127]
            ]
          )
          assert.equal(scene.presentation.evidence.drawn, 128)
          assert.equal(scene.presentation.accessibility.table.rowIds.length, 128)
          coordinates = scene.marks.map(([, x, y]) => [x, y])
        } finally {
          owner.dispose()
        }
      }
      assert.equal(coordinates.length, expected.length)
      for (let j = 0; j < expected.length; j++) {
        assert.ok(
          coordinates[j].every((v, k) => Math.abs(v - expected[j][k]) < 1e-9),
          "coordinate " + j
        )
      }
      if (i >= 0) times[arm].push(elapsed)
    }
  }
  const loaded = Object.keys(requireV3.cache).filter((p) => p.endsWith("/server.min.js"))
  assert.equal(loaded.length, 1)
  const serverHash = hash(await readFile(loaded[0]))
  assert.equal(serverHash, "083dd2d3d45b357030b24bd18b1fae4cca63a65c761130928e5fcf4a25b2dcb3")
  const result = {
    workload: "common-geometry-128/v1",
    measuredAt: new Date().toISOString(),
    rowsSha256: hash(JSON.stringify(rows)),
    input: { warmups: 10, repetitions: 50, innerPlot: request.plot },
    boundaries: {
      v3: "warm public SVG rendering plus evidence",
      typescript: "create normalized owner and prepare complete scene",
      wasm: "create WASM owner, prepare and transfer complete scene; module already compiled"
    },
    sources: {
      host: hash(await readFile(host)),
      control: hash(await readFile(controlTar)),
      v3Server: serverHash,
      harness: hash(await readFile(new URL(import.meta.url)))
    },
    environment: {
      node: process.version,
      npm: execFileSync("npm", ["--version"], { encoding: "utf8" }).trim(),
      cpu: os.cpus()[0].model,
      os: os.platform(),
      release: os.release(),
      arch: os.arch()
    },
    elapsedMs: times
  }
  await writeFile(resolve(report), JSON.stringify(result, null, 2) + "\n", { flag: "wx" })
  console.log("A/B/C verified all 128 ordered coordinates and both domains in each of 50 timed renders.")
} finally {
  await rm(work, { recursive: true, force: true })
}
