// Diagnostic controls only. Graduation skips timing decisions for identical modules.
import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import {
  families, frame, rankingFrame, recipeFrame, refinementFrame,
  type RegisteredFamily, type Request
} from "../graduation/fixtures.mts"
import { additionalFrame, additionalRecipes, chainRecipes } from "../graduation/recipe-controls.mts"
import { sampling, equivalenceAllowance } from "../graduation/scorecard.mts"
import { inspect } from "../graduation/metrics.mts"
import { moduleName, wasm } from "../graduation/wasm.mts"
import { corpus, plot } from "../graduation/chart-solvers/corpus.mjs"

type Fixture = {
  id: string
  family: RegisteredFamily
  input: (expanded: boolean) => Request
  inspectChart?: (scene: Request, expanded: boolean) => void
  control?: boolean
}

// The JS corpus exports heterogeneous tuples without TypeScript annotations.
type ChartCase = [string, (expanded: boolean) => Request, NonNullable<Fixture["inspectChart"]>]

export const fixtures: Fixture[] = [
  ...families.map(family => ({ id: family, family, input: (more: boolean) => frame(family, more) })),
  { id: "supplied", family: "matrix", input: rankingFrame, control: true },
  ...chainRecipes.map(chart => ({ id: chart, family: "physics" as const, control: true,
    input: (more: boolean) => recipeFrame(chart, more) })),
  ...additionalRecipes.map(chart => ({ id: chart, family: "physics" as const, control: true,
    input: (more: boolean) => additionalFrame(chart, more) })),
  { id: "refinement", family: "layered-dag", input: refinementFrame },
  ...(corpus as ChartCase[]).map(([chart, data, inspectChart]) => ({
    id: "chart/" + chart, family: "chart-solvers" as const, inspectChart,
    input: (more: boolean) => ({ plot, chart, data: data(more) })
  }))
]

export function digest(bytes: Buffer | string) {
  return createHash("sha256").update(bytes).digest("hex")
}

const charts = "semiotic4_chart_solvers.wasm"
export const moduleNames = [...new Set([...families.map(moduleName), charts])]
export function binaries(dir: string) {
  return Object.fromEntries(moduleNames.map(name =>
    [name, digest(readFileSync(join(dir, name)))]))
}

// Match graduation/chart-solvers/check.mjs. Only the call into Rust is timed.
function chartSolver(dir: string) {
  const module = new WebAssembly.Module(readFileSync(join(dir, charts)))
  const engine = new WebAssembly.Instance(module).exports as {
    memory: WebAssembly.Memory
    feed_input(n: number): number
    solve_chart(): number
    feed_output_ptr(): number
    feed_output_len(): number
  }
  return (input: Request) => {
    const bytes = Buffer.from(JSON.stringify(input))
    return (expected?: Buffer) => {
      const ptr = engine.feed_input(bytes.length)
      assert.ok(ptr)
      new Uint8Array(engine.memory.buffer, ptr, bytes.length).set(bytes)
      const start = process.hrtime.bigint()
      const status = engine.solve_chart()
      const elapsed = Number(process.hrtime.bigint() - start)
      const output = Buffer.from(engine.memory.buffer, engine.feed_output_ptr(), engine.feed_output_len())
      if (status) throw Error(output.toString("utf8"))
      if (!expected) return Buffer.from(output)
      assert.ok(expected.equals(output), "Nondeterministic chart output")
      return elapsed
    }
  }
}

export function percentiles(samples: number[], percentile: number) {
  samples.sort((a, b) => a - b)
  return { p50: samples[Math.ceil(samples.length / 2) - 1], p99: samples[Math.ceil(samples.length * percentile) - 1] }
}

// Count after measurement. Ties at the base cutoff are not overruns.
export function aboveCutoff(samples: number[], cutoff: number) {
  return samples.reduce((total, ns) => total + Number(ns > cutoff), 0)
}

export function order(trial: number) {
  assert.ok(Number.isSafeInteger(trial) && trial >= 0)
  const expandedFirst = Boolean(trial & 1)
  const candidateFirst = Boolean(trial & 2)
  return { expandedFirst, candidateFirst, slowFirst: expandedFirst !== candidateFirst }
}

// One machine measures both side orders, so a change of CPU or kernel between
// trials cannot pass for an order effect. The trial picks which order goes first.
export function sideOrders(trial: number) {
  const { candidateFirst } = order(trial)
  return [candidateFirst, !candidateFirst]
}

export const controls = ["same", "sparse", "doubleSolve"] as const
type Control = typeof controls[number]

// Odd spacing alternates which side went first on a delayed call. Move the
// starting position between trials, independently of the order on that machine.
export const sparseStride = 49
const sparseOffset = (trial: number) => ((trial % sparseStride) * 13) % sparseStride
export function repeatSolve(control: Control, trial: number, index: number) {
  return control === "doubleSolve" || (control === "sparse" && index % sparseStride === sparseOffset(trial))
}

const isolatedIds = ["chart/grouped-bar", "chart/stacked-bar"]
const delayed = (id: string, expanded: boolean) => id === "chart/grouped-bar" && expanded

export function measure(dir: string, trial: number, mode: Control | "isolated", candidateFirst: boolean) {
  const { expandedFirst } = order(trial)
  const engines = [chartSolver(dir), chartSolver(dir)]
  return fixtures.flatMap(({ id, family, input, inspectChart, control }) => {
    if (mode === "isolated" && !isolatedIds.includes(id)) return []
    const schedule = sampling(family, control)
    const frames = [expandedFirst, !expandedFirst]
    const inputs = frames.map(input)
    const runs = (family === "chart-solvers" ? engines : [wasm(dir, family), wasm(dir, family)])
      .map(prepare => inputs.map(request => prepare(request)))
    const expected = inputs.map((request, i) => {
      const bytes = runs[0][i]() as Buffer
      assert.deepEqual(runs[1][i](), bytes, id)
      const scene = JSON.parse(bytes.toString("utf8"))
      if (inspectChart) inspectChart(scene, frames[i])
      else if (family !== "chart-solvers") assert.deepEqual(inspect(family, request, scene).hardViolations, [], id)
      return bytes
    })
    const samples = runs.map(() => frames.map(() => [] as number[]))
    const repeated = [0, 0]
    // The headless chart gate completes one snapshot before starting the next.
    // The other gates interleave snapshots on every iteration.
    const batches = family === "chart-solvers" ? [[0], [1]] : [[0, 1]]
    for (const batch of batches) {
      for (const timed of [false, true]) {
        const count = timed ? schedule.samplesPerFrame : schedule.warmupPerFrame
        for (let i = 0; i < count; i++) for (let j = 0; j < batch.length; j++) {
          const fi = batch[(i + j) % batch.length]
          for (let k = 0; k < 2; k++) {
            const side = (i + k + Number(candidateFirst)) % 2
            const solve = runs[side][fi]
            let ns = solve(expected[fi]) as number
            const behavior = mode === "isolated" ? (delayed(id, frames[fi]) ? "sparse" : "same") : mode
            if (side === 1 && repeatSolve(behavior, trial, i)) {
              ns += solve(expected[fi]) as number
              if (timed) repeated[fi]++
            }
            if (timed) samples[side][fi].push(ns)
          }
        }
      }
    }
    return frames.map((expanded, fi) => {
      const [base, candidate] = samples.map(side => {
        assert.equal(side[fi].length, schedule.samplesPerFrame)
        return percentiles(side[fi], schedule.percentile)
      })
      return { id, expanded, input: digest(JSON.stringify(inputs[fi])), output: digest(expected[fi]),
        aboveBaseP99: { base: aboveCutoff(samples[0][fi], base.p99), candidate: aboveCutoff(samples[1][fi], base.p99) },
        samples: schedule.samplesPerFrame, repeated: repeated[fi], base, candidate }
    })
  })
}

type Result = ReturnType<typeof measure>
function checkFrequency(frame: Result[number], percentile: number) {
  const { base, candidate } = frame.aboveBaseP99
  const upper = frame.samples - Math.ceil(frame.samples * percentile)
  assert.ok(Number.isSafeInteger(base) && base >= 0 && base <= upper, "Invalid base tail count")
  assert.ok(Number.isSafeInteger(candidate) && candidate >= 0 && candidate <= frame.samples &&
    (candidate > upper) === (frame.candidate.p99 > frame.base.p99), "Invalid candidate tail count")
}

export type Pair = ReturnType<typeof order> & {
  trial: number
  revision: string
  modules: Record<string, string>
  runner: { node: string, platform: string, cpu: string, os: string, arch: string, image?: string }
  rounds: ({ candidateFirst: boolean } & Record<Control, Result>)[]
}

export type Trial = Omit<Pair, "rounds"> & { rounds: (Pair["rounds"][number] & { isolated: Result })[] }

// Uniform slowdowns calculated from the unchanged samples. Scaling every call
// scales p50 and p99 alike, so these need no extra runs and share their noise.
export const slowdowns = [1, 1.1, 1.25, 1.4, 1.5, 1.75, 2]

// Match one fixture and snapshot on one machine. A pair of noisy runs can
// flag entirely different frames, and the second order need not run second.
function pairedFlags() {
  return { neither: 0, baseFirstOnly: 0, candidateFirstOnly: 0, both: 0, trialsWithRepeat: 0 }
}

// Count a run once if any gated snapshot flags. A single bad tail can
// account for a failed run even when the overall frame rate looks good.
export function summarize(pairs: Pair[]) {
  assert.ok(pairs.length > 0 && pairs.length % 4 === 0, "Use balanced groups of four trials")
  const reference = pairs[0]
  assert.match(reference.revision, /^[0-9a-f]{40}$/)
  assert.deepEqual(Object.keys(reference.modules).sort(), [...moduleNames].sort())
  for (const hash of Object.values(reference.modules)) assert.match(hash, /^[0-9a-f]{64}$/)
  const rows = fixtures.flatMap(({ id, family, control, input }) => [false, true].map(expanded => ({
    id, expanded, family, gated: id !== "refinement", allowance: equivalenceAllowance(family),
    ...sampling(family, control), input: digest(JSON.stringify(input(expanded))), output: "",
    same: 0, sparse: 0, doubleSolve: 0
  })))
  const calculated = slowdowns.map(factor => ({ factor, p50: 0, p99: 0 }))
  const keys = new Map(rows.map(row => [row.id + "/" + row.expanded, row]))
  assert.equal(keys.size, rows.length)
  const matched = { same: pairedFlags(), sparse: pairedFlags(), doubleSolve: pairedFlags() }
  const medianFlags = { same: 0, sparse: 0, doubleSolve: 0 }
  const runs = pairs.flatMap((pair, i) => {
    assert.equal(pair.trial, i, "Missing or repeated trial")
    const { expandedFirst, candidateFirst, slowFirst } = pair
    assert.deepEqual({ expandedFirst, candidateFirst, slowFirst }, order(i), "Incorrect trial order")
    for (const key of ["node", "platform", "cpu", "os", "arch"] as const)
      assert.ok(typeof pair.runner[key] === "string" && pair.runner[key].trim(), "Missing runner " + key)
    assert.equal(pair.revision, reference.revision)
    assert.deepEqual(pair.modules, reference.modules)
    assert.deepEqual(pair.rounds.map(round => round.candidateFirst), sideOrders(i), "Incorrect side orders")
    const flags = () => ({ same: new Set<string>(), sparse: new Set<string>(), doubleSolve: new Set<string>() })
    const baseFirst = flags(), candidateFirstFlags = flags()
    const trialRuns = pair.rounds.map(round => {
      const counts = { same: 0, sparse: 0, doubleSolve: 0 }
      const flagged = round.candidateFirst ? candidateFirstFlags : baseFirst
      for (const mode of controls) {
        const seen = new Set()
        assert.ok(Array.isArray(round[mode]), "Missing timing control " + mode)
        for (const frame of round[mode]) {
          assert.equal(typeof frame.expanded, "boolean")
          const key = frame.id + "/" + frame.expanded
          const row = keys.get(key)
          assert.ok(row && !seen.has(key), "Unknown or repeated frame " + key)
          seen.add(key)
          assert.equal(frame.samples, row.samplesPerFrame)
          const offset = sparseOffset(i)
          const repeats = mode === "sparse" ? Math.ceil((frame.samples - offset) / sparseStride)
            : mode === "doubleSolve" ? frame.samples : 0
          assert.equal(frame.repeated, repeats, "Wrong extra solve count for " + mode + " " + key)
          assert.equal(frame.input, row.input)
          assert.match(frame.output, /^[0-9a-f]{64}$/)
          if (!row.output) row.output = frame.output
          assert.equal(frame.output, row.output, "Changed output for " + key)
          for (const { p50, p99 } of [frame.base, frame.candidate]) {
            assert.ok(Number.isSafeInteger(p50) && Number.isSafeInteger(p99) && p50 > 0 && p99 >= p50)
          }
          if (row.gated && frame.candidate.p50 > frame.base.p50 * row.allowance) medianFlags[mode]++
          if (frame.candidate.p99 > frame.base.p99 * row.allowance) {
            row[mode]++
            if (row.gated) flagged[mode].add(key)
          }
          if (mode === "same" && row.gated) for (const slower of calculated) for (const rank of ["p50", "p99"] as const)
            if (frame.candidate[rank] * slower.factor > frame.base[rank] * row.allowance) slower[rank]++
        }
        assert.equal(seen.size, rows.length, "Incomplete run")
        counts[mode] = flagged[mode].size
      }
      return { trial: i, expandedFirst, candidateFirst: round.candidateFirst, slowFirst, ...counts }
    })
    for (const mode of controls) {
      const totals = matched[mode]
      let repeated = false
      for (const [key, row] of keys) {
        if (!row.gated) continue
        const base = baseFirst[mode].has(key), candidate = candidateFirstFlags[mode].has(key)
        if (base && candidate) {
          totals.both++
          repeated = true
        } else if (base) totals.baseFirstOnly++
        else if (candidate) totals.candidateFirstOnly++
        else totals.neither++
      }
      if (repeated) totals.trialsWithRepeat++
    }
    return trialRuns
  })
  const gated = rows.filter(row => row.gated)
  const totals = (mode: Control) => ({
    flaggedFrames: runs.reduce((n, run) => n + run[mode], 0), frames: gated.length * runs.length,
    flaggedRuns: runs.filter(run => run[mode] > 0).length, runs: runs.length
  })
  // Both orders on one machine, so each total covers the same hardware.
  const sides = [false, true].map(candidateFirst => ({ candidateFirst,
    same: runs.filter(run => run.candidateFirst === candidateFirst).reduce((n, run) => n + run.same, 0),
    frames: gated.length * pairs.length }))
  return { same: totals("same"), sparse: totals("sparse"), doubleSolve: totals("doubleSolve"),
    sparseStride, medianFlags, sides, matched, slowdowns: calculated, runs, rows }
}

// Preserve the original full-sweep comparison above. Each new trial also
// runs both bar fixtures in a fresh process with just one delayed snapshot.
export function confirmationReport(trials: Trial[]) {
  const summary = summarize(trials)
  const gated = summary.rows.filter(row => row.gated)
  const bars = gated.filter(row => isolatedIds.includes(row.id))
  assert.equal(bars.length, 4)
  const targetRow = bars.find(row => delayed(row.id, row.expanded))!
  const ranks = new Map(summary.rows.map(row => [row.id + "/" + row.expanded, row.percentile]))
  const runs = trials.flatMap(pair => pair.rounds.map(round => {
    for (const mode of controls) for (const frame of round[mode])
      checkFrequency(frame, ranks.get(frame.id + "/" + frame.expanded)!)
    assert.ok(Array.isArray(round.isolated) && round.isolated.length === bars.length, "Incomplete isolated run")
    const hits = new Set<string>()
    for (const row of bars) {
      const frame = round.isolated.find(f => f.id === row.id && f.expanded === row.expanded)
      assert.ok(frame, "Missing isolated snapshot")
      assert.equal(frame.input, row.input)
      assert.equal(frame.output, row.output)
      assert.equal(frame.samples, row.samplesPerFrame)
      checkFrequency(frame, row.percentile)
      const target = delayed(row.id, row.expanded)
      assert.equal(frame.repeated, target ? Math.ceil((frame.samples - sparseOffset(pair.trial)) / sparseStride) : 0)
      for (const { p50, p99 } of [frame.base, frame.candidate])
        assert.ok(Number.isSafeInteger(p50) && Number.isSafeInteger(p99) && p50 > 0 && p99 >= p50)
      if (frame.candidate.p99 > frame.base.p99 * row.allowance) hits.add(row.id + "/" + row.expanded)
    }
    const found = hits.delete(targetRow.id + "/" + targetRow.expanded)
    const target = (frames: Result) => frames.find(f => delayed(f.id, f.expanded))!
    const same = target(round.same)
    const isolated = target(round.isolated)
    return { trial: pair.trial, candidateFirst: round.candidateFirst, found, unrelated: [...hits],
      samples: isolated.samples, same: same.aboveBaseP99, isolated: isolated.aboveBaseP99 }
  }))

  // One vote per fixture, snapshot and runner. Reversing the order on a
  // single machine cannot turn its vote into independent confirmation.
  function votes(mode: Control | "isolated") {
    return (mode === "isolated" ? bars : gated).map(({ id, expanded, allowance }) => {
      const flagged = trials.filter(pair => pair.rounds.some(round => {
        const frame = round[mode].find(f => f.id === id && f.expanded === expanded)!
        return frame.candidate.p99 > frame.base.p99 * allowance
      })).map(pair => pair.trial)
      return { id, expanded, flagged }
    })
  }
  const confirmation = { same: votes("same"), sparse: votes("sparse"), doubleSolve: votes("doubleSolve"),
    isolated: votes("isolated") }
  return { ...summary, confirmation, isolated: { id: targetRow.id, expanded: targetRow.expanded, runs } }
}
