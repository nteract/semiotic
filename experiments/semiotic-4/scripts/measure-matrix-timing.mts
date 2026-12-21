// Diagnostic only. Never supply these probes as graduation results.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { cpus, release, platform } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { frame } from "../graduation/fixtures.mts"
import { sampling, equivalenceAllowance } from "../graduation/scorecard.mts"
import { moduleName, wasm } from "../graduation/wasm.mts"

const family = "matrix"
const { warmupPerFrame, samplesPerFrame, percentile } = sampling(family)
const allowance = equivalenceAllowance(family)
const path = process.argv[2] ?? "target/wasm32-unknown-unknown/release/examples"
const digest = createHash("sha256").update(readFileSync(join(path, moduleName(family)))).digest("hex")

function trial(index: number, slow: boolean) {
  const expandedFirst = Boolean(index & 1)
  const candidateFirst = Boolean(index & 2)
  const order = expandedFirst ? [true, false] : [false, true]
  const runners = [wasm(path, family), wasm(path, family)].map(prepare =>
    order.map(expanded => prepare(frame(family, expanded))))
  const expected = runners[0].map(run => run() as Buffer)
  const samples = runners.map(() => order.map(() => [] as number[]))
  for (const timing of [false, true]) {
    const n = timing ? samplesPerFrame : warmupPerFrame
    for (let i = 0; i < n; i++) for (let j = 0; j < 2; j++) {
      const fi = (i + j) % 2
      for (let k = 0; k < 2; k++) {
        const side = (i + k + Number(candidateFirst)) % 2
        const run = runners[side][fi]
        let ns = run(expected[fi]) as number
        // A real extra solve, timed with the same clock and checked for
        // identical bytes. Both copies follow the normal sampling schedule.
        if (side && slow) ns += run(expected[fi]) as number
        if (timing) samples[side][fi].push(ns)
      }
    }
  }
  function summary(xs: number[]) {
    assert.equal(xs.length, samplesPerFrame)
    xs.sort((a, b) => a - b)
    return { p50: xs[Math.ceil(0.5 * xs.length) - 1], p99: xs[Math.ceil(percentile * xs.length) - 1] }
  }
  const frames = order.map((expanded, i) => {
    const base = summary(samples[0][i]), candidate = summary(samples[1][i])
    return { expanded, base, candidate, exceeded: candidate.p99 > base.p99 * allowance }
  })
  return { trial: index + 1, slow, expandedFirst, candidateFirst, frames }
}

type Trial = ReturnType<typeof trial>
if (process.argv[3] === "--child") {
  console.log(JSON.stringify({ digest, result: trial(Number(process.argv[4]), process.argv[5] === "slow") }))
} else {
  const count = Number(process.argv[3] ?? 12)
  assert(Number.isSafeInteger(count) && count >= 4 && count % 4 === 0, "Use a positive multiple of four trials per control")
  const trials: Trial[] = []
  for (let i = 0; i < count; i++) {
    for (const control of i % 2 ? ["slow", "same"] : ["same", "slow"]) {
      const child = JSON.parse(execFileSync(process.execPath,
        [fileURLToPath(import.meta.url), path, "--child", String(i), control], { encoding: "utf8" }))
      assert.equal(child.digest, digest, "Binary changed during measurement")
      trials.push(child.result)
    }
  }
  function exceedances(slow: boolean) {
    const subset = trials.filter(t => t.slow === slow)
    const frames = subset.flatMap(t => t.frames.filter(f => f.exceeded))
    return { initial: frames.filter(f => !f.expanded).length, expanded: frames.filter(f => f.expanded).length,
      either: subset.filter(t => t.frames.some(f => f.exceeded)).length, trials: subset.length }
  }
  console.log(JSON.stringify({ family, digest, node: process.version, platform: platform(), release: release(),
    arch: process.arch, cpu: cpus()[0].model, units: "nanoseconds", warmupPerFrame, samplesPerFrame, percentile, allowance,
    same: exceedances(false), doubleSolve: exceedances(true), trials }, null, 2))
}
