import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { performance } from "node:perf_hooks"
import { attachAnimation } from "../packages/animation/dist/animation.js"

const source = await WebAssembly.compile(readFileSync(new URL("../packages/animation/dist/semiotic_motion.wasm", import.meta.url)))
const results = []
for (const size of [10000, 50000]) {
  const marks = Array.from({ length: size }, (_, x) => ({ id: String(x), x, y: 0 }))
  const owner = attachAnimation(null, { changes: true }, { source, paint() {} })
  owner.commit(marks)
  await owner.ready
  const initialBytes = owner.lastTransfer.bytes
  const durations = []
  for (let i = 0; i < 55; i++) {
    const id = (i * 31) % size
    marks[id].y++
    const start = performance.now()
    owner.commit(marks)
    const elapsed = performance.now() - start
    if (i >= 5) durations.push(elapsed)
    assert.equal(owner.lastTransfer.rows, 1)
    assert.equal(owner.lastTransfer.operation, "patch")
    assert.equal(owner.current.changes.updated, 1)
  }
  durations.sort((a,b) => a-b)
  results.push({ marks:size, samples:durations.length, fullBytes:initialBytes, lastUpdateBytes:owner.lastTransfer.bytes,
    medianMs:durations[24], p95Ms:durations[47] })
  owner.dispose()
}
console.log(JSON.stringify({ node:process.version, platform:process.platform, arch:process.arch,
  workload:"Complete JS target list to sparse WASM reply. Excludes chart projection, layout, DOM and paint.", results }, null, 2))
