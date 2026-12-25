import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { readFileSync, writeFileSync } from "node:fs"
import { cpus, release } from "node:os"
import { fileURLToPath } from "node:url"
import { binaries, confirmationReport, controls, measure, order, sideOrders, type Trial } from "./release-timing.mts"

const [command, path, ...args] = process.argv.slice(2)
if (command === "sample") {
  const [trial, mode, first] = args
  assert.ok(mode === "same" || mode === "sparse" || mode === "doubleSolve" || mode === "isolated")
  assert.ok(first === "base" || first === "candidate")
  console.log(JSON.stringify(measure(path, Number(trial), mode, first === "candidate")))
} else if (command === "pair" && args.length === 2) {
  const [index, output] = args
  const trial = Number(index)
  const head = () => execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim()
  const revision = head()
  const modules = binaries(path)
  const modes = [...controls, "isolated"]
  if (order(trial).slowFirst) modes.reverse()
  const rounds = sideOrders(trial).map(candidateFirst => ({ candidateFirst, ...Object.fromEntries(modes.map(mode => {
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
  const isolated = summary.isolated.runs
  const target = summary.confirmation.isolated.find(v => v.id === summary.isolated.id && v.expanded === summary.isolated.expanded)!
  console.log("\nExpanded grouped bar alone delayed: " + rate(isolated.filter(r => r.found).length, isolated.length) +
    " runs detected it on " + target.flagged.length + " machines. Unrelated flags: " +
    rate(isolated.flatMap(r => r.unrelated).length, isolated.length * 3) + ".")
  console.log("\n| Expanded grouped bar | Base calls above base p99 | Candidate calls above base p99 |\n| --- | ---: | ---: |")
  const samples = isolated.reduce((n, r) => n + r.samples, 0)
  for (const mode of ["same", "isolated"] as const) {
    const fraction = (side: "base" | "candidate") => rate(isolated.reduce((n, r) => n + r[mode][side], 0), samples)
    console.log("| " + mode + " | " + fraction("base") + " | " + fraction("candidate") + " |")
  }
  console.log("\n| Calculated slowdown | Detected at p50 | Detected at p99 |\n| ---: | ---: | ---: |")
  for (const { factor, p50, p99 } of summary.slowdowns)
    console.log("| " + factor + "× | " + rate(p50, summary.same.frames) + " | " + rate(p99, summary.same.frames) + " |")
} else throw Error("Expected pair WASM_DIR INDEX FILE or summary REPORT TRIAL_FILES...")
