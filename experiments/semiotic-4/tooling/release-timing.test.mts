import assert from "node:assert/strict"
import { test } from "node:test"
import { sampling } from "../graduation/scorecard.mts"
import {
  aboveCutoff, confirmationReport, digest, fixtures, frequent, measure, moduleNames, order, percentiles, probes, repeatSolve, sideOrders, summarize, type Pair
} from "../scripts/release-timing.mts"

function controls(): Pair[] {
  const frames = fixtures.flatMap(({ id, family, control, input }) => [false, true].map(expanded => ({
    id, expanded, input: digest(JSON.stringify(input(expanded))), output: digest(id),
    samples: sampling(family, control).samplesPerFrame, repeated: 0,
    aboveBaseP99: { base: 0, candidate: Math.ceil(sampling(family, control).samplesPerFrame / 10) },
    base: { p50: 50, p99: 100 }, candidate: { p50: 100, p99: 125 }
  })))
  return Array.from({ length: 4 }, (_, trial) => ({
    trial, ...order(trial), revision: "a".repeat(40),
    modules: Object.fromEntries(moduleNames.map(name => [name, digest(name)])),
    runner: { node: "22", platform: "test", cpu: "cpu", os: "os", arch: "test" },
    rounds: sideOrders(trial).map(candidateFirst => ({ candidateFirst,
      same: structuredClone(frames),
      sparse: structuredClone(frames).map(f => ({ ...f, repeated: Math.ceil((f.samples - trial * 13) / 49) })),
      doubleSolve: structuredClone(frames).map(f => ({ ...f, repeated: f.samples })) }))
  }))
}

test("a release trace cannot silently skip a fixture or inject a positive control", () => {
  for (const ids of [[], ["matrix", "matrix"], ["missing-solver"]]) {
    assert.throws(() => measure(".", 0, "same", false, { base: ".", ids }), /fixture/)
  }
  assert.throws(() => measure(".", 0, "same", false, {
    base: ".", ids: ["matrix"], budget: 320, delay: { id: "matrix", expanded: true }
  }), /inject delays/)
  assert.throws(() => measure(".", 0, "same", false, {
    ids: ["matrix"], budget: 4096, delay: { id: "circular", expanded: true }
  }))
  for (const mode of ["doubleSolve", "sparse", "isolated"] as const)
    assert.throws(() => measure(".", 0, mode, false, { base: ".", ids: ["matrix"] }), /inject delays/)
})

test("nearest ranks and the first side, snapshot and control are balanced", () => {
  const values = Array.from({ length: 100 }, (_, i) => 100 - i)
  const chronological = values.slice()
  assert.deepEqual(percentiles(values, 0.99), { p50: 50, p99: 99 })
  assert.deepEqual(values, chronological, "Reporting ranks must preserve the order of paired calls")
  const trials = [0, 1, 2, 3].map(order)
  assert.equal(new Set(trials.map(({ expandedFirst, candidateFirst }) => expandedFirst + "/" + candidateFirst)).size, 4)
  for (const key of ["expandedFirst", "candidateFirst", "slowFirst"] as const)
    assert.equal(trials.filter(trial => trial[key]).length, 2)
  for (const trial of [0, 1, 2, 3]) {
    assert.deepEqual([...sideOrders(trial)].sort(), [false, true])
    assert.equal(sideOrders(trial)[0], order(trial).candidateFirst)
  }
})

test("sparse real calls alternate side order and can move the tail without moving the median", () => {
  for (const trial of [0, 1, 2, 3]) {
    const indices = Array.from({ length: 490 }, (_, i) => i)
    assert.equal(indices.filter(i => repeatSolve("same", trial, i)).length, 0)
    assert.ok(indices.every(i => repeatSolve("doubleSolve", trial, i)))
    const sparse = indices.filter(i => repeatSolve("sparse", trial, i))
    assert.equal(sparse.length, 10)
    assert.equal(sparse.filter(i => i % 2 === 0).length, 5)
    assert.deepEqual(percentiles(indices.map(i => repeatSolve("sparse", trial, i) ? 200 : 100), 0.99),
      { p50: 100, p99: 200 })
  }
  const pairs = controls()
  for (const round of pairs.flatMap(pair => pair.rounds)) {
    for (const frame of round.sparse) frame.candidate = { p50: 50, p99: 200 }
  }
  const result = summarize(pairs)
  assert.equal(result.medianFlags.sparse, 0)
  assert.equal(result.matched.sparse.both, 496)
  assert.equal(result.sparse.flaggedFrames, 992)
  assert.equal(result.same.flaggedFrames, 0)
})

test("the boundary passes, two noisy snapshots fail one run, refinement is diagnostic only", () => {
  const pairs = controls()
  for (const round of pairs.flatMap(pair => pair.rounds)) {
    for (const frame of round.doubleSolve) frame.candidate.p99 = 200
    for (const frame of round.same) if (frame.id === "refinement") frame.candidate.p99 = 200
  }
  for (const frame of pairs[0].rounds[1].same) if (frame.id === "matrix") frame.candidate.p99 = 126
  const summary = summarize(pairs)
  assert.equal(summary.rows.length, 126)
  assert.deepEqual(summary.same, { flaggedFrames: 2, frames: 992, flaggedRuns: 1, runs: 8 })
  assert.deepEqual(summary.doubleSolve, { flaggedFrames: 992, frames: 992, flaggedRuns: 8, runs: 8 })
  assert.deepEqual(summary.matched.same,
    { neither: 494, baseFirstOnly: 0, candidateFirstOnly: 2, both: 0, trialsWithRepeat: 0 })
  assert.deepEqual(summary.matched.doubleSolve,
    { neither: 0, baseFirstOnly: 0, candidateFirstOnly: 0, both: 496, trialsWithRepeat: 4 })
  assert.deepEqual(summary.runs.map(run => run.same), [0, 2, 0, 0, 0, 0, 0, 0])
  assert.deepEqual(summary.rows.filter(row => row.id === "matrix").map(row => row.same), [1, 1])
  assert.deepEqual(summary.rows.filter(row => !row.gated).map(row => row.same), [8, 8])
  // Trial 0 starts with the base first, so its second round is the candidate-first one.
  assert.deepEqual(summary.sides, [
    { candidateFirst: false, same: 0, frames: 496 }, { candidateFirst: true, same: 2, frames: 496 }
  ])
})

test("repeated flags require the same trial, control, fixture and snapshot in both orders", () => {
  const pairs = controls()
  const flag = (trial: number, candidateFirst: boolean, expanded: boolean) => {
    const round = pairs[trial].rounds.find(r => r.candidateFirst === candidateFirst)!
    round.same.find(frame => frame.id === "matrix" && frame.expanded === expanded)!.candidate.p99 = 126
  }
  // Both runs flag, but the snapshots differ. Another machine cannot complete this pair.
  flag(0, false, true)
  flag(0, true, false)
  flag(2, true, true)
  // The candidate-first order runs first here. Array position is immaterial.
  for (const first of [true, false]) for (const expanded of [true, false]) flag(3, first, expanded)
  pairs[3].rounds[1].same.reverse()
  const { matched } = summarize(pairs)
  assert.deepEqual(matched.same, { neither: 491, baseFirstOnly: 1, candidateFirstOnly: 2, both: 2, trialsWithRepeat: 1 })
  assert.deepEqual(matched.doubleSolve, { neither: 496, baseFirstOnly: 0, candidateFirstOnly: 0, both: 0, trialsWithRepeat: 0 })
})

test("calculated slowdowns scale both ranks and leave the allowance strict", () => {
  const pairs = controls()
  for (const round of pairs.flatMap(pair => pair.rounds)) for (const frame of round.same) {
    frame.candidate = { p50: 50, p99: 100 }
    // The refinement frames stay out of every denominator.
    if (frame.id === "refinement") frame.candidate = { p50: 500, p99: 1000 }
  }
  // A noisy base tail hides a 1.5x slowdown at p99 and leaves p50 alone.
  pairs[0].rounds[0].same[0].base.p99 = 150
  const { slowdowns } = summarize(pairs)
  assert.deepEqual(slowdowns.map(({ factor, p50, p99 }) => [factor, p50, p99]), [
    [1, 0, 0], [1.1, 0, 0], [1.25, 0, 0], [1.4, 992, 991], [1.5, 992, 991], [1.75, 992, 991], [2, 992, 992]
  ])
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
    pair => pair.rounds[0].same.pop(),
    pair => pair.rounds[1].sparse[0].repeated++,
    pair => pair.rounds[0].sparse.pop(),
    pair => pair.rounds[0].doubleSolve[0] = pair.rounds[0].doubleSolve[1],
    pair => pair.rounds[0].same[0].input = digest("another input"),
    pair => pair.rounds[1].same[0].output = digest("another scene"),
    pair => pair.rounds[1].doubleSolve[0].samples--,
    pair => pair.rounds[0].same[0].candidate.p50 = 126,
    pair => pair.rounds.pop(),
    pair => pair.rounds.reverse()
  ]
  for (const corrupt of corruptions) {
    const pairs = structuredClone(baseline)
    corrupt(pairs[1])
    assert.throws(() => summarize(pairs), assert.AssertionError, String(corrupt))
  }
})

test("call frequency excludes ties even when the candidate tail stays within the allowance", () => {
  const samples = [...Array(97).fill(5), 10, 11, 11]
  assert.equal(percentiles(samples, 0.99).p99, 11)
  assert.equal(aboveCutoff(samples, 10), 2)
})

function trials() {
  return controls().map(pair => ({
    ...pair, rounds: pair.rounds.map(round => {
      function sample({ target, expanded, neighbor }: typeof probes.isolated) {
        return round.same.filter(f => f.id === target || f.id === neighbor).map(f =>
          structuredClone(f.id === target && f.expanded === expanded
            ? round.sparse.find(r => r.id === target && r.expanded === expanded)! : f))
      }
      return { ...round, isolated: sample(probes.isolated), distribution: sample(probes.distribution), layout: sample(probes.layout) }
    })
  }))
}

test("frequency confirmation needs two orders on the same snapshot and distinct trial votes", () => {
  assert.ok(!frequent({ samples: 200, aboveBaseP99: { base: 2, candidate: 3 } }))
  assert.ok(frequent({ samples: 200, aboveBaseP99: { base: 2, candidate: 4 } }))
  const pairs = trials()
  for (const pair of pairs) for (const round of pair.rounds) {
    for (const f of round.distribution) {
      const hit = f.id === "chart/violin" && !f.expanded && (pair.trial < 2 || round.candidateFirst)
      f.aboveBaseP99.candidate = hit ? 62 : 61
    }
    round.distribution.reverse()
  }
  const results = confirmationReport(pairs).experiments
  assert.deepEqual(results.map(r => [r.id, r.expanded]),
    [["chart/grouped-bar", true], ["chart/violin", false], ["matrix", true]])
  assert.deepEqual(results[1].votes.filter(r => r.repeated.length).map(r => [r.id, r.expanded, r.repeated]),
    [["chart/violin", false, [0, 1]]])
  assert.ok(results[1].runs.every(run => !run.found))
  const layout = pairs[1].rounds[1].layout
  layout[0] = layout[1]
  assert.throws(() => confirmationReport(pairs), /Missing isolated snapshot/)
})

test("only a hit on the delayed frame counts, and two orders still have one vote", () => {
  const pairs = trials()
  const target = (trial: number, round: number) => pairs[trial].rounds[round].isolated.find(
    f => f.id === "chart/grouped-bar" && f.expanded)!
  target(0, 0).candidate.p99 = 126
  target(0, 1).candidate.p99 = 126
  pairs[1].rounds[0].isolated.find(f => f.id === "chart/grouped-bar" && !f.expanded)!.candidate.p99 = 126
  pairs[1].rounds[0].isolated.find(f => f.id === "chart/stacked-bar" && f.expanded)!.candidate.p99 = 126
  const first = confirmationReport(pairs)
  assert.deepEqual(first.confirmation.isolated.find(v => v.id === "chart/grouped-bar" && v.expanded)!.flagged, [0])
  assert.deepEqual(first.isolated.runs.map(r => r.found), [true, true, false, false, false, false, false, false])
  assert.deepEqual(first.isolated.runs[2].unrelated, ["chart/grouped-bar/false", "chart/stacked-bar/true"])
  target(3, 1).candidate.p99 = 126
  pairs[3].rounds[1].isolated.reverse()
  const { confirmation } = confirmationReport(pairs)
  assert.deepEqual(confirmation.isolated.filter(v => v.flagged.length >= 2),
    [{ id: "chart/grouped-bar", expanded: true, flagged: [0, 3] }])
  assert.equal(confirmation.same.length, 124)
  assert.ok(confirmation.same.every(v => v.flagged.length === 0))
  const frame = target(0, 1)
  const { candidate } = frame.aboveBaseP99
  frame.aboveBaseP99.candidate = 0
  assert.throws(() => confirmationReport(pairs), /Invalid candidate tail count/)
  frame.aboveBaseP99.candidate = candidate
  frame.repeated--
  assert.throws(() => confirmationReport(pairs), assert.AssertionError)
  frame.repeated++
  frame.output = digest("different")
  assert.throws(() => confirmationReport(pairs), assert.AssertionError)
  pairs[0].rounds[1].isolated.pop()
  assert.throws(() => confirmationReport(pairs), /Incomplete isolated run/)
})

test("sensitivity splits sample budgets and requires both orders on two runners", () => {
  const pairs = trials()
  for (const pair of pairs) for (const round of pair.rounds)
    for (const f of round.same) {
      const hit = pair.trial < 2 || round.candidateFirst
      f.aboveBaseP99.candidate = hit ? Math.floor(f.samples * .015) + 1 : 0
      if (!hit) f.candidate.p99 = f.base.p99
    }
  const { sensitivity, confirmation } = confirmationReport(pairs)
  const baseline = sensitivity.filter(r => r.basisPoints === 150)
  assert.equal(baseline.reduce((n, r) => n + r.frames, 0), confirmation.same.length)
  assert.deepEqual(baseline.map(r => r.minimumCount), [5, 62])
  assert.ok(sensitivity.every(r => r.same === (r.basisPoints <= 150 ? r.frames : 0)))
  for (const f of pairs[1].rounds[0].same) {
    f.aboveBaseP99.candidate = 0
    f.candidate.p99 = f.base.p99
  }
  assert.ok(confirmationReport(pairs).sensitivity.every(r => r.same === 0))
})
