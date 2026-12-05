import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { execFileSync } from "node:child_process"
import { performance } from "node:perf_hooks"
import { corpus, plot } from "./corpus.mjs"

const [candidate, native] = process.argv.slice(2)
if (!candidate)
  throw Error(
    "Expected a release chart solver WASM path and optional native executable"
  )
const wasm = new WebAssembly.Instance(
  new WebAssembly.Module(readFileSync(candidate))
).exports
const decoder = new TextDecoder()
function solve(bytes) {
  const ptr = wasm.feed_input(bytes.length)
  assert.ok(ptr)
  new Uint8Array(wasm.memory.buffer, ptr, bytes.length).set(bytes)
  const status = wasm.solve_chart()
  const json = decoder.decode(
    new Uint8Array(
      wasm.memory.buffer,
      wasm.feed_output_ptr(),
      wasm.feed_output_len()
    )
  )
  assert.equal(status, 0, json)
  return JSON.parse(json)
}
function compare(a, b, path) {
  if (typeof a === "number") {
    assert.ok(
      Number.isFinite(b) && Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a)),
      path
    )
  } else if (a && typeof a === "object") {
    assert.deepEqual(Object.keys(a).sort(), Object.keys(b).sort(), path)
    for (const k of Object.keys(a)) compare(a[k], b[k], path + "." + k)
  } else assert.deepEqual(a, b, path)
}
const timings = []
for (const [chart, data, inspect] of corpus) {
  for (const expanded of [false, true]) {
    const bytes = Buffer.from(
      JSON.stringify({ plot, chart, data: data(expanded) })
    )
    try {
      const scene = solve(bytes)
      assert.equal(scene.version, 1)
      assert.equal(scene.width, plot.width)
      assert.equal(scene.height, plot.height)
      assert.ok(scene.marks.length)
      const keys = scene.marks.map((m) => JSON.stringify([m.role, ...m.key]))
      assert.equal(new Set(keys).size, keys.length, "duplicate mark identity")
      inspect(scene, expanded)
      if (native)
        compare(
          scene,
          JSON.parse(
            execFileSync(native, [], { input: bytes, encoding: "utf8" })
          ),
          chart
        )
      const samples = []
      for (let i = 0; i < 105; i++) {
        const start = performance.now()
        const replay = solve(bytes)
        const elapsed = performance.now() - start
        if (i >= 5) samples.push(elapsed)
        if (i === 0 || i === 104) assert.deepEqual(replay, scene)
      }
      samples.sort((a, b) => a - b)
      timings.push({
        chart,
        expanded,
        marks: scene.marks.length,
        p50Ms: samples[49],
        p99Ms: samples[98]
      })
    } catch (error) {
      throw Error(chart + " (" + (expanded ? "expanded" : "initial") + ")", {
        cause: error
      })
    }
  }
}
console.log(JSON.stringify(timings, null, 2))
