import { createHash } from "node:crypto"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { families, frame, rankingFrame, recipeFrame, refinementFrame, type Family, type RegisteredFamily, type Request } from "./fixtures.mts"
import { additionalFrame, additionalRecipes, chainRecipes } from "./recipe-controls.mts"
import { displacement, inspect } from "./metrics.mts"
import { moduleName, wasm } from "./wasm.mts"

const policy = JSON.parse(
  readFileSync(new URL("./thresholds.json", import.meta.url), "utf8")
)
const hash = (data: Buffer | string) =>
  createHash("sha256").update(data).digest("hex")

// A family named here has its own allowance for a rebuild that returns the
// same bytes. A misspelt name would change nothing and say nothing, so it is
// refused when the policy is read.
const familyAllowance: Record<string, number> =
  policy.equivalentMaximumP99RatioByFamily ?? {}
for (const [name, ratio] of Object.entries(familyAllowance))
  if (
    !(families as readonly string[]).includes(name) ||
    !Number.isFinite(ratio) ||
    ratio < 1
  )
    throw Error("invalid equivalence allowance for family: " + name)

export function overflowTransition(base: string | undefined, candidate: string | undefined) {
  const transition = policy.overflowCheckTransition
  return base === transition.baseWorkspaceSha256 && candidate === transition.candidateWorkspaceSha256
}

export function equivalenceAllowance(family?: RegisteredFamily, transition = false): number {
  return (
    (transition && family ? familyAllowance[family] : undefined) ?? policy.equivalentMaximumP99Ratio
  )
}

// Use the same fixed schedule for both releases. Selecting it by observed
// latency would allow a regression to change its own measurement conditions.
export function sampling(family?: RegisteredFamily, authorControl = false) {
  const short = authorControl || family === "axis-labels" || family === "annotations" || family === "chart-solvers"
  const { warmupPerFrame, samplesPerFrame } = short ? policy.shortCalls : policy
  return { warmupPerFrame, samplesPerFrame, percentile: policy.percentile }
}

export type Score = {
  hardViolations: string[]
  gaps: number[]
  displacement: number
  p99Ns: number[]
  samples: number[]
}

// What the two release builds have in common for one family. A promotion that
// changes neither the shipped module nor its corpus output makes no quality
// claim, so it is not asked to demonstrate a quality gain.
export type Evidence = { sameModule: boolean; sameOutput: boolean; overflowTransition?: boolean }

export function basis(evidence: Evidence) {
  return evidence.sameModule
    ? "identical-module"
    : evidence.sameOutput
      ? "identical-output"
      : "strict-gain"
}

/** Retain both directions of a tradeoff in the report. The two objectives
 * have different units, so a gain in one cannot price a loss in the other. */
export function qualityChanges(base: Score, head: Score) {
  const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)
  const improved: string[] = [], worsened: string[] = []
  for (const [name, before, after] of [
    ["summedGap", sum(base.gaps), sum(head.gaps)],
    ["displacement", base.displacement, head.displacement]
  ] as const) {
    const tolerance = 1e-9 * Math.max(1, before)
    if (before - after > tolerance) improved.push(name)
    if (after - before > tolerance) worsened.push(name)
  }
  return { improved, worsened }
}

export function decide(
  base: Score,
  head: Score,
  evidence: Evidence = { sameModule: false, sameOutput: false },
  family?: RegisteredFamily,
  authorControl = false
) {
  const errors: string[] = []
  const { samplesPerFrame } = sampling(family, authorControl)
  for (const [side, score] of [
    ["base", base],
    ["candidate", head]
  ] as const) {
    if (
      score.gaps.length !== 2 ||
      score.p99Ns.length !== 2 ||
      score.samples.length !== 2 ||
      ![...score.gaps, score.displacement].every(
        (n) => Number.isFinite(n) && n >= 0
      ) ||
      !score.p99Ns.every((n) => Number.isSafeInteger(n) && n > 0) ||
      !score.samples.every((n) => n === samplesPerFrame)
    )
      errors.push(side + " has incomplete or invalid measurements")
  }
  if (head.hardViolations.length > policy.hardViolationLimit)
    errors.push("hard legibility violation")
  // Timing two copies of one module measures the runner, not the change.
  if (evidence.sameModule) {
    if (!evidence.sameOutput) errors.push("identical WASM produced different output")
    return errors
  }
  if (evidence.sameOutput) {
    // A rebuilt module that returns the same bytes may cost time (a compiler
    // or safety option), up to the allowance stated for its family.
    const allowance = equivalenceAllowance(family, evidence.overflowTransition)
    if (head.p99Ns.some((n, i) => n > base.p99Ns[i] * allowance))
      errors.push("release WASM p99 beyond the equivalence allowance")
    return errors
  }
  if (qualityChanges(base, head).improved.length < policy.minimumStrictGainsPerFamily)
    errors.push("no strict gain in objective gap or temporal stability")
  if (head.p99Ns.some((n, i) => n > base.p99Ns[i] * policy.maximumP99Ratio))
    errors.push("release WASM p99 regression")
  return errors
}

export function selectFamilies(csv: string): Family[] {
  if (csv === "all") return [...families]
  const names = csv.split(",") as Family[]
  if (
    new Set(names).size !== names.length ||
    names.some((n) => !families.includes(n))
  )
    throw Error("unknown, empty or duplicate family: " + csv)
  return names
}

function measure(family: Family, dirs: string[], inputs = [frame(family, false), frame(family, true)], authorControl = false) {
  const runs = dirs.map((dir) => {
    const instance = wasm(dir, family)
    return inputs.map((req) => instance(req))
  })
  const outputs = runs.map((solves) => solves.map((run) => run() as Buffer))
  const views = outputs.map((frames) =>
    frames.map((out, i) =>
      inspect(family, inputs[i], JSON.parse(out.toString("utf8")))
    )
  )
  const samples = runs.map(() => inputs.map((): number[] => []))
  const { samplesPerFrame, warmupPerFrame, percentile } = sampling(family, authorControl)
  // Alternate AB/BA order per input on the same V8 process and CPU. Phase 0 is warm-up.
  for (const timed of [false, true]) {
    const count = timed ? samplesPerFrame : warmupPerFrame
    for (let i = 0; i < count; i++) {
      for (let j = 0; j < inputs.length; j++) {
        const fi = (i + j) % inputs.length
        for (let k = 0; k < dirs.length; k++) {
          const si = (i + k) % dirs.length
          const ns = runs[si][fi](outputs[si][fi]) as number
          if (timed) samples[si][fi].push(ns)
        }
      }
    }
  }
  const scores: Score[] = views.map(([a, b], i) => ({
    hardViolations: [...a.hardViolations, ...b.hardViolations],
    gaps: [a.gap, b.gap],
    displacement: displacement(a, b),
    p99Ns: samples[i].map(
      (xs) =>
        xs.sort((x, y) => x - y)[Math.ceil(percentile * xs.length) - 1]
    ),
    samples: samples[i].map((xs) => xs.length)
  }))
  return {
    fixtureSha256: inputs.map((v) => hash(JSON.stringify(v))),
    outputSha256: outputs.map((pair) => pair.map(hash)),
    scores
  }
}

function main(args: string[]) {
  const [mode] = args
  const baseline = mode === "baseline"
  const equivalence = mode === "equivalence"
  if (
    (!baseline && mode !== "compare" && !equivalence) ||
    args.length !== (baseline ? 4 : 5)
  )
    throw Error(
      "expected baseline DIR FAMILIES REPORT, compare BASE_DIR HEAD_DIR FAMILIES REPORT or equivalence BASE_DIR HEAD_DIR all REPORT"
    )
  const dirs = baseline ? [args[1]] : args.slice(1, 3)
  const selected = selectFamilies(args.at(-2)!)
  if (equivalence && selected.length !== families.length)
    throw Error("migration equivalence requires the entire corpus")
  const modules = [...new Set(selected.map(moduleName))]
  const manifests = dirs.map(dir => {
    const path = join(dir, "workspace.sha256")
    return existsSync(path) ? readFileSync(path, "utf8").trim() : undefined
  })
  const transition = !baseline && overflowTransition(manifests[0], manifests[1])
  const report = {
    mode: baseline
      ? "characterization"
      : equivalence
        ? "migration-equivalence"
        : "perceptual-graduation",
    policy,
    corpusSha256: hash(readFileSync(new URL("./corpus.json", import.meta.url))),
    workspaceSha256: manifests,
    runtime: {
      node: process.version,
      architecture: process.arch,
      platform: process.platform
    },
    wasmSha256: dirs.map((dir) =>
      Object.fromEntries(
        modules.map((name) => [name, hash(readFileSync(join(dir, name)))])
      )
    ),
    families: {} as Record<string, unknown>,
    controls: {} as Record<string, unknown>,
    refinement: undefined as ReturnType<typeof measure> | undefined,
    passed: false
  }
  let ok = true
  // Author controls use the fixed short-call schedule. Apply the underlying
  // family's comparison and decision rules to each control separately.
  function evaluate(family: Family, name: string, inputs?: Request[]) {
    const authorControl = inputs !== undefined
    const result = measure(family, dirs, inputs, authorControl)
    const [base, candidate] = result.scores
    const evidence: Evidence = {
      overflowTransition: transition,
      sameModule:
        !baseline &&
        report.wasmSha256[0][moduleName(family)] ===
          report.wasmSha256[1][moduleName(family)],
      sameOutput:
        !baseline &&
        result.outputSha256[0].every(
          (value, i) => value === result.outputSha256[1][i]
        )
    }
    const errors = baseline
      ? base.hardViolations
      : equivalence
        ? [...base.hardViolations, ...candidate.hardViolations]
        : decide(base, candidate, evidence, family, authorControl)
    if (
      equivalence &&
      result.outputSha256[0].some(
        (value, i) => value !== result.outputSha256[1][i]
      )
    )
      errors.push("WASM output bytes changed")
    const destination = inputs ? report.controls : report.families
    const quality = !baseline && !equivalence && !evidence.sameOutput ? qualityChanges(base, candidate) : undefined
    if (quality?.improved.length && quality.worsened.length)
      console.warn(name + " improved " + quality.improved.join(", ") + " but worsened " + quality.worsened.join(", "))
    destination[name] = {
      fixtureSha256: result.fixtureSha256,
      outputSha256: result.outputSha256,
      quality,
      base,
      ...(baseline ? {} : { candidate }),
      ...(baseline || equivalence ? {} : { basis: basis(evidence) }),
      // The ratio this family was held to, where one applied.
      ...(!baseline && !equivalence && basis(evidence) === "identical-output"
        ? { p99Allowance: equivalenceAllowance(family, evidence.overflowTransition) }
        : {}),
      errors
    }
    if (errors.length) {
      console.error(name + ": " + errors.join(", "))
      ok = false
    }
  }
  for (const family of selected) evaluate(family, family)
  if (selected.includes("matrix")) evaluate("matrix", "supplied", [false, true].map(rankingFrame))
  if (selected.includes("physics")) {
    for (const chart of chainRecipes)
      evaluate("physics", chart, [false, true].map(expanded => recipeFrame(chart, expanded)))
    for (const chart of additionalRecipes)
      evaluate("physics", chart, [false, true].map(expanded => additionalFrame(chart, expanded)))
  }
  if (selected.includes("layered-dag")) {
    const result = measure("layered-dag", dirs, [refinementFrame(false), refinementFrame(true)])
    report.refinement = result
    const [base, candidate] = result.scores
    const changedOutput = candidate && result.outputSha256[0].some((hash, i) => hash !== result.outputSha256[1][i])
    const sameModule = candidate && report.wasmSha256[0][moduleName("layered-dag")] === report.wasmSha256[1][moduleName("layered-dag")]
    if (((equivalence || sameModule) && changedOutput) || result.scores.some(score => score.hardViolations.length) ||
        (candidate && candidate.gaps.some((crossings, i) => crossings > base.gaps[i]))) {
      console.error("layered-dag: refinement fixture failed geometry, crossing count, reproducibility or migration equivalence")
      ok = false
    }
  }
  report.passed = ok
  writeFileSync(args.at(-1)!, JSON.stringify(report, null, 2) + "\n")
  if (!ok) process.exitCode = 1
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url)
  main(process.argv.slice(2))
