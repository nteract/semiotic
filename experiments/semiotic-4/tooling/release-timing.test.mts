import assert from "node:assert/strict"
import { test } from "node:test"
import { sampling } from "../graduation/scorecard.mts"
import {
  digest, fixtures, moduleNames, order, percentiles, summarize, type Pair
} from "../scripts/release-timing.mts"

function controls(): Pair[] {
  const frames = fixtures.flatMap(({ id, family, control, input }) => [false, true].map(expanded => ({
    id, expanded, input: digest(JSON.stringify(input(expanded))), output: digest(id),
    samples: sampling(family, control).samplesPerFrame,
    base: { p50: 50, p99: 100 }, candidate: { p50: 100, p99: 125 }
  })))
  return Array.from({ length: 4 }, (_, trial) => ({
    trial, ...order(trial), revision: "a".repeat(40),
    modules: Object.fromEntries(moduleNames.map(name => [name, digest(name)])),
    runner: { node: "22", platform: "test", cpu: "cpu", os: "os", arch: "test" },
    same: structuredClone(frames), doubleSolve: structuredClone(frames)
  }))
}

test("nearest ranks and the first side, snapshot and control are balanced", () => {
  assert.deepEqual(percentiles(Array.from({ length: 100 }, (_, i) => 100 - i), 0.99), { p50: 50, p99: 99 })
  const trials = [0, 1, 2, 3].map(order)
  assert.equal(new Set(trials.map(({ expandedFirst, candidateFirst }) => expandedFirst + "/" + candidateFirst)).size, 4)
  for (const key of ["expandedFirst", "candidateFirst", "slowFirst"] as const)
    assert.equal(trials.filter(trial => trial[key]).length, 2)
})

test("the boundary passes, two noisy snapshots fail one run, refinement is diagnostic only", () => {
  const pairs = controls()
  for (const pair of pairs) {
    for (const frame of pair.doubleSolve) frame.candidate.p99 = 200
    for (const frame of pair.same) if (frame.id === "refinement") frame.candidate.p99 = 200
  }
  for (const frame of pairs[0].same) if (frame.id === "matrix") frame.candidate.p99 = 126
  const summary = summarize(pairs)
  assert.equal(summary.rows.length, 126)
  assert.deepEqual(summary.same, { flaggedFrames: 2, frames: 496, flaggedRuns: 1, runs: 4 })
  assert.deepEqual(summary.doubleSolve, { flaggedFrames: 496, frames: 496, flaggedRuns: 4, runs: 4 })
  assert.deepEqual(summary.runs.map(run => run.same), [2, 0, 0, 0])
  assert.deepEqual(summary.rows.filter(row => row.id === "matrix").map(row => row.same), [1, 1])
  assert.deepEqual(summary.rows.filter(row => !row.gated).map(row => row.same), [4, 4])
})

test("incomplete or incomparable controls cannot produce a report", () => {
  const baseline = controls()
  assert.throws(() => summarize(baseline.slice(1)), /balanced groups/)
  const corruptions: ((pair: Pair) => void)[] = [
    pair => pair.trial--,
    pair => pair.expandedFirst = !pair.expandedFirst,
    pair => pair.runner.cpu = "",
    pair => pair.revision = "f".repeat(40),
    pair => pair.modules[moduleNames[0]] = digest("another build"),
    pair => pair.same.pop(),
    pair => pair.doubleSolve[0] = pair.doubleSolve[1],
    pair => pair.same[0].input = digest("another input"),
    pair => pair.same[0].output = digest("another scene"),
    pair => pair.doubleSolve[0].samples--,
    pair => pair.same[0].candidate.p50 = 126
  ]
  for (const corrupt of corruptions) {
    const pairs = structuredClone(baseline)
    corrupt(pairs[1])
    assert.throws(() => summarize(pairs), assert.AssertionError, String(corrupt))
  }
})
