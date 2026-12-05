import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { execFileSync } from "node:child_process"
import { decide } from "../scorecard.mts"
import { createHash } from "node:crypto"
import { corpus, plot } from "./corpus.mjs"

const [candidate, option, base, ...extra] = process.argv.slice(2)
if (!candidate || extra.length || (option === "--base") !== Boolean(base))
  throw Error("Expected CANDIDATE [NATIVE | --base BASE]")
const native = option === "--base" ? undefined : option
const policy = JSON.parse(
  readFileSync(new URL("../thresholds.json", import.meta.url))
)
function release(path) {
  const binary = readFileSync(path)
  const wasm = new WebAssembly.Instance(new WebAssembly.Module(binary)).exports
  const decoder = new TextDecoder()
  return {
    sha256: createHash("sha256").update(binary).digest("hex"),
    solve(bytes) {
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
      return json
    }
  }
}
const releases = [base, candidate].filter(Boolean).map(release)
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
function checkScene(scene, inspect, expanded) {
  assert.equal(scene.version, 1)
  assert.equal(scene.width, plot.width)
  assert.equal(scene.height, plot.height)
  assert.ok(scene.marks.length)
  const keys = scene.marks.map((m) => JSON.stringify([m.role, ...m.key]))
  assert.equal(new Set(keys).size, keys.length, "duplicate mark identity")
  inspect(scene, expanded)
}
function measure(bytes, inspect, expanded) {
  const outputs = releases.map((r) => r.solve(bytes))
  const stats = outputs.map((output, i) => {
    const scene = JSON.parse(output)
    let violation
    try {
      checkScene(scene, inspect, expanded)
    } catch (error) {
      if (i === outputs.length - 1) throw error
      violation = error.message
    }
    if (native)
      compare(
        scene,
        JSON.parse(
          execFileSync(native, [], { input: bytes, encoding: "utf8" })
        ),
        "native"
      )
    return {
      marks: scene.marks.length,
      violation,
      outputSha256: createHash("sha256").update(output).digest("hex")
    }
  })
  const samples = releases.map(() => [])
  const count = policy.warmupPerFrame + policy.samplesPerFrame
  for (let i = 0; i < count; i++) {
    // Alternate the first executable on paired samples.
    for (let j = 0; j < releases.length; j++) {
      const k = (i + j) % releases.length
      const start = process.hrtime.bigint()
      const replay = releases[k].solve(bytes)
      const elapsed = Number(process.hrtime.bigint() - start)
      if (i >= policy.warmupPerFrame) samples[k].push(elapsed)
      if (!i || i === count - 1) assert.equal(replay, outputs[k])
    }
  }
  return stats.map((stat, i) => {
    const sorted = samples[i].sort((a, b) => a - b)
    return {
      ...stat,
      samples: sorted.length,
      p50Ms: sorted[Math.ceil(sorted.length / 2) - 1] / 1e6,
      p99Ns: sorted[Math.ceil(policy.percentile * sorted.length) - 1]
    }
  })
}
const timings = []
for (const [chart, data, inspect] of corpus) {
  const frames = [false, true].map((expanded) => {
    try {
      const bytes = Buffer.from(
        JSON.stringify({ plot, chart, data: data(expanded) })
      )
      const stats = measure(bytes, inspect, expanded)
      const last = stats.at(-1)
      timings.push({
        chart,
        expanded,
        ...last,
        p99Ms: last.p99Ns / 1e6,
        ...(base && { base: stats[0] })
      })
      return stats
    } catch (cause) {
      throw Error(chart + (expanded ? " expanded" : " initial"), { cause })
    }
  })
  if (base) {
    const scores = releases.map((_, i) => ({
      hardViolations: frames.flatMap((f) =>
        f[i].violation ? [f[i].violation] : []
      ),
      gaps: frames.map((f) => Number(Boolean(f[i].violation))),
      displacement: 0,
      p99Ns: frames.map((f) => f[i].p99Ns),
      samples: frames.map((f) => f[i].samples)
    }))
    const errors = decide(scores[0], scores[1], {
      sameModule: releases[0].sha256 === releases[1].sha256,
      sameOutput: frames.every(([a, b]) => a.outputSha256 === b.outputSha256)
    })
    if (errors.length) {
      console.error(chart + ": " + errors.join(", "))
      process.exitCode = 1
    }
  }
}
console.log(JSON.stringify(timings, null, 2))
