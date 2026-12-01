import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import {
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync
} from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { publishedReference } from "./physics-chart-reference.mjs"

const [native, referenceDir, output, ...flags] = process.argv.slice(2)
if (!native || !referenceDir || !output || flags.some((f) => f !== "--verify"))
  throw Error(
    "Usage: node scripts/build-physics-review.mjs NATIVE REFERENCE_INSTALL OUTPUT [--verify]"
  )
const verify = flags.includes("--verify")
if (output.endsWith("verified.gallery.json") && !verify)
  throw Error("The reviewed gallery requires proof replay")
const binary = resolve(native),
  reference = publishedReference(referenceDir)
const scratch = mkdtempSync(join(tmpdir(), "semiotic-physics-review-"))
const wire = (x) => JSON.stringify(x) + "\n"
const sha = (data) => createHash("sha256").update(data).digest("hex")
const run = (cmd, args, input) =>
  execFileSync(cmd, args, {
    input,
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024
  })
function rust(args, input) {
  return JSON.parse(run(binary, args, wire(input)))
}
function save(name, obj) {
  const file = join(scratch, name)
  writeFileSync(file, wire(obj))
  return file
}
function replay(script, files, flags = []) {
  return JSON.parse(
    run("python3", [
      "verification/physics/" + script,
      ...files,
      "--cache",
      join(scratch, "models"),
      ...flags
    ])
  )
}
try {
  const cases = []
  const examples = JSON.parse(
    readFileSync("fixtures/physics/review.json", "utf8")
  )
  examples.push({
    id: "lower-bound",
    title: "Twelve separated readings",
    description:
      "Twelve disks start at one center. Each has three allowed sites. Compare the achieved target error with the sum of the best error each disk can achieve on its own.",
    frame: JSON.parse(readFileSync("fixtures/physics/lower-bound.json", "utf8"))
  })
  const sampleParameters = JSON.parse(
    readFileSync("fixtures/physics/galton-sample.json", "utf8")
  )
  const sample = rust(["galton-sample"], sampleParameters)
  examples.push({
    id: "galton-sample",
    title: "Four seeded paths through the pegs",
    description:
      "Follow four balls through four left or right decisions. The number of right turns determines the measured value and bin, then disks settle inside those columns.",
    source: sample.source,
    sampleParameters,
    sample
  })
  for (const example of examples) {
    const { id, title, description } = example,
      base = example.frame ?? example.source,
      chart = example.frame?.chart ?? base.recipe.chart
    const entry = {
      id,
      title,
      description,
      chart,
      source: base,
      reference: reference(example),
      variants: []
    }
    let sampleProof
    if (example.sample) {
      entry.sampleParameters = example.sampleParameters
      entry.sample = example.sample
      if (verify) {
        sampleProof = replay("check_galton.py", [
          save("parameters.json", entry.sampleParameters),
          save("sample.json", entry.sample)
        ])
        assert.equal(
          sampleProof.requestSha256,
          sha(wire(entry.sampleParameters))
        )
        assert.equal(sampleProof.resultSha256, sha(wire(entry.sample)))
        assert.equal(sampleProof.status, "lean-verified")
      }
    }
    for (const priority of ["separation", "fidelity"]) {
      const source = { ...base, priority }
      const projected = example.frame
        ? {
            request: source,
            semantics: source.bodies.map((b) => ({ id: b.id })),
            context: {
              bodyLabels: Object.fromEntries(
                source.bodies.map((b) => [b.id, b.id])
              ),
              zones: [],
              pins: [],
              paths: []
            }
          }
        : rust(["project"], source)
      const { request, semantics, context } = projected
      if (!example.frame) assert.deepEqual(request, rust(["chart"], source))
      if (entry.reference.readings) {
        const byId = (rows) =>
          rows.toSorted((a, b) => a.id.localeCompare(b.id, "en"))
        assert.deepEqual(
          byId(entry.reference.readings),
          byId(semantics),
          chart + " released compiler readings"
        )
      }
      const result = rust([], request)
      assert.equal(result.trace.length, request.ticks + 1)
      assert.deepEqual(
        semantics.map((row) => row.id),
        request.bodies.map((body) => body.id)
      )
      const variant = { priority, request, result, semantics, context }
      if (sampleProof) variant.sampleProof = sampleProof
      if (verify) {
        const requestPath = save("request.json", request),
          resultPath = save("result.json", result)
        const proof = replay("check.py", [requestPath, resultPath])
        assert.equal(proof.requestSha256, sha(wire(request)))
        assert.equal(proof.resultSha256, sha(wire(result)))
        assert.deepEqual(proof.score, result.optimized.score)
        assert.equal(proof.status, "lean-verified")
        variant.proof = proof
        if (result.status === "budget-limited") {
          const lower = replay(
            "check_lower_bound.py",
            [requestPath, resultPath],
            ["--optional"]
          )
          if (lower) {
            assert.equal(lower.requestSha256, proof.requestSha256)
            assert.equal(lower.resultSha256, proof.resultSha256)
            assert.deepEqual(lower.score, result.optimized.score)
            variant.lowerBoundProof = lower
          } else
            assert.notEqual(
              id,
              "lower-bound",
              "missing independent lower bound witness"
            )
        }
        if (!example.frame) {
          const sourceProof = replay("check_source.py", [
            save("source.json", source),
            save("projection.json", projected)
          ])
          assert.equal(sourceProof.sourceSha256, sha(wire(source)))
          assert.equal(sourceProof.projectionSha256, sha(wire(projected)))
          assert.equal(sourceProof.requestSha256, sha(wire(request)))
          assert.equal(sourceProof.status, "lean-verified")
          variant.sourceProof = sourceProof
        }
      }
      entry.variants.push(variant)
      console.log(
        id,
        priority,
        result.status,
        JSON.stringify(result.optimized.score),
        variant.proof?.scope ?? "preview"
      )
    }
    cases.push(entry)
  }
  writeFileSync(output + ".tmp", wire({ version: 1, cases }))
  renameSync(output + ".tmp", output)
} finally {
  rmSync(scratch, { recursive: true, force: true })
}
