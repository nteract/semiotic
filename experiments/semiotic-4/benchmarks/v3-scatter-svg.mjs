import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { createRequire } from "node:module"
import os from "node:os"
import { join, resolve } from "node:path"
import { performance } from "node:perf_hooks"

if (process.argv.length !== 3 || process.env.NODE_ENV !== "production") {
  throw new Error("Usage: NODE_ENV=production node v3-scatter-svg.mjs <npm consumer directory>")
}
const root = resolve(process.argv[2])
const load = createRequire(join(root, "package.json"))
const installed = JSON.parse(readFileSync(join(root, "node_modules/.package-lock.json"), "utf8")).packages
assert.equal(installed["node_modules/semiotic"].version, "3.15.0")
assert.equal(installed["node_modules/react"].version, "19.3.0")
assert.equal(installed["node_modules/react-dom"].version, "19.3.0")
const { renderChartWithEvidence } = load("semiotic/server")

const props = {
  width: 591,
  height: 327,
  margin: { left: 50, right: 33, top: 30, bottom: 43 },
  data: Array.from({ length: 128 }, (_, i) => ({ id: String(i), x: i, y: (73 * i) % 128 })),
  xAccessor: "x",
  yAccessor: "y",
  xExtent: [0, 127],
  yExtent: [0, 127],
  frameProps: { scalePadding: 0 },
  pointRadius: 3,
  color: "#2468ac",
  description: "Portable scatterplot benchmark"
}

function verify({ evidence, svg }) {
  assert.equal(evidence.status, "ok")
  assert.equal(evidence.markCount, 128)
  assert.deepEqual(evidence.markCountByType, { point: 128 })
  assert.deepEqual(evidence.xDomain, [0, 127])
  assert.deepEqual(evidence.yDomain, [0, 127])
  assert.deepEqual(evidence.plot, { x: 50, y: 30, width: 508, height: 254 })
  assert.deepEqual(evidence.warnings, [])
  assert.match(svg, /<svg\b[^>]*role="img"[^>]*aria-label="Portable scatterplot benchmark"/)
  assert.match(svg, /<desc\b[^>]*>Portable scatterplot benchmark<\/desc>/)
  assert.doesNotMatch(svg, /NaN|Infinity/)
  const circles = svg.match(/<circle\b[^>]*>/g) ?? []
  assert.equal(circles.length, props.data.length)
  for (const [index, circle] of circles.entries()) {
    const attr = (name) => circle.match(new RegExp(` ${name}="([^"]+)"`))?.[1]
    assert.equal(attr("fill"), props.color)
    assert.equal(Number(attr("r")), props.pointRadius)
    assert.ok(Math.abs(Number(attr("cx")) - 4 * props.data[index].x) <= 1e-9)
    assert.ok(Math.abs(Number(attr("cy")) - (254 - 2 * props.data[index].y)) <= 1e-9)
  }
}

const warmups = 10
const repetitions = 50
const elapsedMs = []
for (let i = 0; i < warmups + repetitions; i++) {
  const start = performance.now()
  const rendered = renderChartWithEvidence("Scatterplot", props)
  const elapsed = performance.now() - start
  verify(rendered)
  if (i >= warmups) elapsedMs.push(elapsed)
}

const packageDir = join(root, "node_modules/semiotic/")
const packageFiles = Object.keys(load.cache).filter((file) => file.startsWith(packageDir)).sort()
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex")
const loadedBundles = Object.fromEntries(packageFiles.map((file) => [
  file.slice(packageDir.length), sha256(readFileSync(file))
]))
// Built v3.15.0 CommonJS files loaded by the workload. Check the exact code
// even when a clean checkout is repacked into a different .tgz.
assert.deepEqual(loadedBundles, {
  "dist/semiotic-network-placement.min.js": "a2a9c1654d2f60670b67454236662632c6a94332cb474f6437ed7f79359a2e7a",
  "dist/server.min.js": "083dd2d3d45b357030b24bd18b1fae4cca63a65c761130928e5fcf4a25b2dcb3"
})

const sorted = [...elapsedMs].sort((a, b) => a - b)
const percentile = (q) => sorted[Math.ceil(sorted.length * q) - 1]
console.log(JSON.stringify({
  workload: "v3-scatter-svg-128/v1",
  measuredAt: new Date().toISOString(),
  sourceCommit: "71fe19895621e33e8aaaca1aebeae42d9fe5d49a",
  harnessSha256: sha256(readFileSync(new URL(import.meta.url))),
  tarballIntegrity: installed["node_modules/semiotic"].integrity,
  loadedBundles,
  environment: {
    node: process.version,
    v8: process.versions.v8,
    npm: execFileSync("npm", ["--version"], { encoding: "utf8" }).trim(),
    nodeEnv: process.env.NODE_ENV,
    nodeOptions: process.env.NODE_OPTIONS ?? "",
    os: os.type(),
    release: os.release(),
    arch: process.arch,
    cpu: os.cpus()[0].model,
    logicalCPUs: os.cpus().length,
    totalMemoryBytes: os.totalmem()
  },
  installedVersions: Object.fromEntries(Object.entries(installed).map(([location, pkg]) => [
    location.slice("node_modules/".length), pkg.version
  ])),
  warmups,
  repetitions,
  elapsedMs,
  nearestRankMs: { p50: percentile(0.5), p95: percentile(0.95) }
}, null, 2))
