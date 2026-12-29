import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { readFileSync, writeFileSync } from "node:fs"
import { cpus, release } from "node:os"
import { fileURLToPath } from "node:url"
import { binaries, confirmationReport, controls, measure, modes, order, sideOrders, type Trial } from "./release-timing.mts"

const [command, path, ...args] = process.argv.slice(2)
if (command === "trace") {
  const [candidate, index, output, ...ids] = args
  const trial = Number(index)
  const schedule = order(trial)
  const baseModules = binaries(path, ids)
  const candidateModules = binaries(candidate, ids)
  const frames = measure(candidate, trial, "same", schedule.candidateFirst, { base: path, ids })
  assert.deepEqual(binaries(path, ids), baseModules)
  assert.deepEqual(binaries(candidate, ids), candidateModules)
  const runner = { node: process.version, platform: process.platform, cpu: cpus()[0].model,
    os: release(), arch: process.arch }
  writeFileSync(output, JSON.stringify({ trial, runner, baseModules, candidateModules,
    candidateFirst: schedule.candidateFirst, expandedFirst: schedule.expandedFirst, frames }) + "\n")
} else if (command === "sample") {
  const [trial, mode, first] = args
  assert.ok(modes.some(item => item === mode))
  assert.ok(first === "base" || first === "candidate")
  console.log(JSON.stringify(measure(path, Number(trial), mode as typeof modes[number], first === "candidate")))
} else if (command === "pair" && args.length === 2) {
  const [index, output] = args
  const trial = Number(index)
  const head = () => execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim()
  const revision = head()
  const modules = binaries(path)
  const sequence = [...modes]
  if (order(trial).slowFirst) sequence.reverse()
  const rounds = sideOrders(trial).map(candidateFirst => ({ candidateFirst, ...Object.fromEntries(sequence.map(mode => {
    const data = execFileSync(process.execPath, [fileURLToPath(import.meta.url), "sample", path, index, mode,
      candidateFirst ? "candidate" : "base"], { encoding: "utf8" })
    assert.deepEqual(binaries(path), modules, "Build changed during measurement")
    return [mode, JSON.parse(data)]
  })) }))
  assert.equal(head(), revision, "Checkout changed during measurement")
  const runner = { node: process.version, platform: process.platform, cpu: cpus()[0].model,
    os: release(), arch: process.arch, image: process.env.ImageVersion }
  writeFileSync(output, JSON.stringify({ trial, revision, modules, runner, ...order(trial), rounds }) + "\n")
} else if (command === "summary" && args.length) {
  const pairs: Trial[] = args.map(file => JSON.parse(readFileSync(file, "utf8")))
  const summary = confirmationReport(pairs.sort((a, b) => a.trial - b.trial))
  writeFileSync(path, JSON.stringify({ units: "ns", ...summary, pairs }) + "\n")
  console.log("Diagnostic only. No graduation decision.\n")
  console.log("Sparse repeats one candidate solve every " + summary.sparseStride + " calls per frame.\n")
  console.log("| Control | Frames above at p50 | Frames above at p99 | Runs with any p99 flag |")
  console.log("| --- | ---: | ---: | ---: |")
  const rate = (n: number, total: number) => n + "/" + total + " (" + (100 * n / total).toFixed(1) + "%)"
  for (const key of controls) {
    const { flaggedFrames, frames, flaggedRuns, runs } = summary[key]
    console.log("| " + key + " | " + rate(summary.medianFlags[key], frames) + " | " + rate(flaggedFrames, frames) + " | " + rate(flaggedRuns, runs) + " |")
  }
  console.log("\n| Unchanged, by first side | Frames above allowance |\n| --- | ---: |")
  for (const { candidateFirst, same, frames } of summary.sides)
    console.log("| " + (candidateFirst ? "candidate" : "base") + " | " + rate(same, frames) + " |")
  console.log("\n| Matched by trial and frame | Neither | Base first only | Candidate first only | Both | Trials with a repeated flag |")
  console.log("| --- | ---: | ---: | ---: | ---: | ---: |")
  for (const key of controls) {
    const { neither, baseFirstOnly, candidateFirstOnly, both, trialsWithRepeat } = summary.matched[key]
    console.log("| " + [key, neither, baseFirstOnly, candidateFirstOnly, both, rate(trialsWithRepeat, pairs.length)].join(" | ") + " |")
  }
  console.log("\n| p99 by distinct trials | One or more | Two or more | Three or more |\n| --- | ---: | ---: | ---: |")
  for (const key of controls) {
    const votes = summary.confirmation[key]
    console.log("| " + [key, ...[1, 2, 3].map(n => rate(votes.filter(v => v.flagged.length >= n).length, votes.length))].join(" | ") + " |")
  }
  console.log("\n| Frequency above 1.5% in both orders | At least two trials |\n| --- | ---: |")
  for (const key of controls) {
    const rows = summary.confirmation[key]
    console.log("| " + key + " | " + rate(rows.filter(v => v.repeated.length >= 2).length, rows.length) + " |")
  }
  console.log("\n| Samples | Cutoff | Minimum count | Unchanged | Sparse | Double solve |\n| ---: | ---: | ---: | ---: | ---: | ---: |")
  for (const { samples, basisPoints, minimumCount, frames, same, sparse, doubleSolve } of summary.sensitivity)
    console.log("| " + [samples, basisPoints / 100 + "%", minimumCount, ...[same, sparse, doubleSolve].map(n => rate(n, frames))].join(" | ") + " |")
  console.log("\n| Isolated target | p99 flags | Unchanged tail | Delayed tail | Trials above 1.5% twice | Other frames confirmed |\n| --- | ---: | ---: | ---: | ---: | ---: |")
  for (const { id, expanded, runs, votes } of summary.experiments) {
    const target = votes.find(v => v.id === id && v.expanded === expanded)!
    const samples = runs.reduce((n, r) => n + r.samples, 0)
    const tail = (key: "same" | "isolated") => rate(runs.reduce((n, r) => n + r[key].candidate, 0), samples)
    console.log("| " + [id + (expanded ? " expanded" : " initial"), rate(runs.filter(r => r.found).length, runs.length),
      tail("same"), tail("isolated"), rate(target.repeated.length, pairs.length),
      rate(votes.filter(v => v !== target && v.repeated.length >= 2).length, votes.length - 1)].join(" | ") + " |")
  }
  console.log("\n| Calculated slowdown | Detected at p50 | Detected at p99 |\n| ---: | ---: | ---: |")
  for (const { factor, p50, p99 } of summary.slowdowns)
    console.log("| " + factor + "× | " + rate(p50, summary.same.frames) + " | " + rate(p99, summary.same.frames) + " |")
} else throw Error("Expected pair WASM_DIR INDEX FILE, summary REPORT TRIAL_FILES... or trace BASE_DIR CANDIDATE_DIR INDEX FILE FIXTURES...")
