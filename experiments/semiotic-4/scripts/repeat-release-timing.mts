// Repeat the December false warnings and misses with matched budgets.
// Each process delays at most one snapshot. Never supply a release baseline.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { readFileSync, writeFileSync } from "node:fs"
import { cpus, release } from "node:os"
import { fileURLToPath } from "node:url"
import { sampling } from "../graduation/scorecard.mts"
import {
  aboveCutoff,
  binaries,
  frequent,
  measure,
  order,
  percentiles,
  repeatSolve,
  sideOrders
} from "./release-timing.mts"

const cases = ["layered-dag", "circular", "axis-labels", "chart/bump", "chart/grouped-bar"]
const budgets = [320, 4096] as const
const ids = (id: string) => (id === "chart/grouped-bar" ? [id, "chart/stacked-bar"] : [id])
function plan(trial: number) {
  const { slowFirst, expandedFirst } = order(trial)
  const rounds = budgets.flatMap((budget) =>
    cases.flatMap((id) =>
      [false, true].map((delayed) => ({
        budget,
        ids: ids(id),
        delay: delayed ? { id, expanded: id === "chart/grouped-bar" } : undefined
      }))
    )
  )
  if (slowFirst) rounds.reverse()
  return sideOrders(trial).flatMap((candidateFirst) =>
    rounds.map((config) => ({ ...config, candidateFirst, expandedFirst }))
  )
}

function sample(path: string, trial: number, index: number) {
  const config = plan(trial)[index]
  const frames = measure(path, trial, "same", config.candidateFirst, config)
  return { ...config, frames }
}
type Run = ReturnType<typeof sample>
const [mode, path, ...args] = process.argv.slice(2)
if (mode === "sample") {
  console.log(JSON.stringify(sample(path, Number(args[0]), Number(args[1]))))
} else if (mode === "trial") {
  const [index, output] = args
  const trial = Number(index)
  const modules = binaries(path, cases.flatMap(ids))
  const rounds = plan(trial).map((_, i) =>
    JSON.parse(
      execFileSync(process.execPath, [fileURLToPath(import.meta.url), "sample", path, index, String(i)], {
        encoding: "utf8"
      })
    )
  )
  assert.deepEqual(binaries(path, cases.flatMap(ids)), modules)
  const runner = {
    node: process.version,
    cpu: cpus()[0].model,
    os: release(),
    image: process.env.ImageVersion
  }
  writeFileSync(output, JSON.stringify({ trial, runner, modules, revision: process.env.GITHUB_SHA, rounds }))
} else {
  assert.ok(mode === "summary" || mode === "archive")
  const pairs = args.map((file) => JSON.parse(readFileSync(file, "utf8")))
  assert.deepEqual(pairs.map((p) => p.trial).sort(), [0, 1, 2, 3])
  const rows = new Map<string, { samples: number; counts: number[][] }>()
  const hashes = new Map<string, string>()
  for (const { modules, revision, trial, rounds } of pairs) {
    assert.deepEqual(modules, pairs[0].modules)
    assert.equal(revision, pairs[0].revision)
    assert.deepEqual(
      rounds.map(({ frames, ...config }: Run) => config),
      JSON.parse(JSON.stringify(plan(trial)))
    )
    for (const { frames, candidateFirst, ids, expandedFirst, budget, delay } of rounds as Run[]) {
      assert.deepEqual(
        frames.map((f) => [f.id, f.expanded]).sort(),
        ids
          .flatMap((id) => [
            [id, expandedFirst],
            [id, !expandedFirst]
          ])
          .sort()
      )
      for (const f of frames) {
        const target = f.id + (f.expanded ? " expanded" : " initial")
        const hashesHere = f.input + f.output
        if (!hashes.has(target)) hashes.set(target, hashesHere)
        assert.equal(hashes.get(target), hashesHere)
        assert.equal(f.samples, budget)
        const delayed = delay?.id === f.id && delay.expanded === f.expanded
        const raw = f.rawNs!
        for (const side of ["base", "candidate"] as const) {
          assert.equal(raw[side].length, budget)
          assert.ok(raw[side].every((ns) => Number.isSafeInteger(ns) && ns > 0))
          assert.deepEqual(percentiles(raw[side], sampling().percentile), f[side])
          assert.equal(aboveCutoff(raw[side], f.base.p99), f.aboveBaseP99[side])
        }
        assert.equal(
          f.repeated,
          delayed ? raw.base.filter((_, i) => repeatSolve("sparse", trial, i)).length : 0
        )
        if (mode === "archive") {
          // Keep both sides of every overrun and every injected call, including misses.
          const tailNs = raw.base.flatMap((base, i) => {
            const candidate = raw.candidate[i]
            const extra = delayed && repeatSolve("sparse", trial, i)
            return extra || base >= f.base.p99 || candidate > f.base.p99
              ? [[i, base, candidate, extra]] : []
          })
          Object.assign(f, { tailNs, rawNs: undefined })
        }
        const key = [target, budget, delay ? (delayed ? "delay" : "neighbor") : "same"].join(" / ")
        if (!rows.has(key)) rows.set(key, { samples: budget, counts: [[], [], [], []] })
        rows.get(key)!.counts[trial][Number(candidateFirst)] = f.aboveBaseP99.candidate
      }
    }
  }
  const report = Array.from(rows, ([key, { samples, counts }]) => {
    const flagged = (candidate: number) => frequent({ samples, aboveBaseP99: { base: 0, candidate } })
    const votes = counts.filter(([a, b]) => flagged(a) && flagged(b)).length
    assert.ok(counts.every((row) => row.length === 2 && row.every(Number.isInteger)))
    console.log(key, JSON.stringify(counts), votes, votes >= 2 ? "confirmed" : "")
    return { key, counts, votes }
  })
  writeFileSync(path, JSON.stringify({ pairs, report }) + "\n")
}
