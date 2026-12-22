import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { readFileSync, writeFileSync } from "node:fs"
import { cpus, release } from "node:os"
import { fileURLToPath } from "node:url"
import { binaries, measure, order, summarize, type Pair } from "./release-timing.mts"

const [command, path, ...args] = process.argv.slice(2)
if (command === "sample") {
  const [trial, mode] = args
  assert.ok(mode === "same" || mode === "doubleSolve")
  console.log(JSON.stringify(measure(path, Number(trial), mode === "doubleSolve")))
} else if (command === "pair" && args.length === 2) {
  const [index, output] = args
  const trial = Number(index)
  const head = () => execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim()
  const revision = head()
  const modules = binaries(path)
  const modes = ["same", "doubleSolve"]
  if (order(trial).slowFirst) modes.reverse()
  const results = Object.fromEntries(modes.map(mode => {
    const data = execFileSync(process.execPath, [fileURLToPath(import.meta.url), "sample", path, index, mode],
      { encoding: "utf8" })
    assert.deepEqual(binaries(path), modules, "Build changed during measurement")
    return [mode, JSON.parse(data)]
  }))
  assert.equal(head(), revision, "Checkout changed during measurement")
  const runner = { node: process.version, platform: process.platform, cpu: cpus()[0].model,
    os: release(), arch: process.arch, image: process.env.ImageVersion }
  writeFileSync(output, JSON.stringify({ trial, revision, modules, runner, ...order(trial), ...results }) + "\n")
} else if (command === "summary" && args.length) {
  const pairs: Pair[] = args.map(file => JSON.parse(readFileSync(file, "utf8")))
  const summary = summarize(pairs.sort((a, b) => a.trial - b.trial))
  writeFileSync(path, JSON.stringify({ units: "ns", ...summary, pairs }) + "\n")
  console.log("Diagnostic only. No graduation decision.\n")
  console.log("| Control | Frames above allowance | Runs with any flag |")
  console.log("| --- | ---: | ---: |")
  const rate = (n: number, total: number) => n + "/" + total + " (" + (100 * n / total).toFixed(1) + "%)"
  for (const key of ["same", "doubleSolve"] as const) {
    const { flaggedFrames, frames, flaggedRuns, runs } = summary[key]
    console.log("| " + key + " | " + rate(flaggedFrames, frames) + " | " + rate(flaggedRuns, runs) + " |")
  }
} else throw Error("Expected pair WASM_DIR INDEX FILE or summary REPORT TRIAL_FILES...")
