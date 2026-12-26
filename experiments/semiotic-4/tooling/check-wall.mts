import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { execFileSync } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { staleCopies } from "./shared-copies.mjs"

const repo = fileURLToPath(new URL("../../../", import.meta.url))
const prefix = "experiments/semiotic-4/"
export const generated = [
  "packages/browser/src/worker-policy.ts",
  "packages/browser/src/worker-post.ts",
  "packages/browser/src/frame-policy.ts",
  "packages/layout-feed/attachment.mjs"
]
export const sha = (bytes: string | Buffer) =>
  createHash("sha256").update(bytes).digest("hex")
export function checkExport(bytes: Buffer, pin: { sourceSha256: string; bodySha256: string }, path: string) {
  assert.match(pin.sourceSha256, /^[0-9a-f]{64}$/)
  const header = Buffer.from("// semiotic-math-lab source SHA-256 " + pin.sourceSha256 + "\n")
  assert(bytes.subarray(0, header.length).equals(header), path + " lost its emitter source digest")
  assert.equal(sha(bytes.subarray(header.length)), pin.bodySha256, path + " differs from its certified export")
}
const notebookClient = "bindings/python/semiotic_native/__init__.py"
export function forbidden(path: string) {
  if (path === notebookClient) return false
  return /(?:^|\/)(verification|proofs?|research|mathlib|\.lake|__pycache__)(?:\/|$)|\.(lean|olean|ilean|llbc|ml|mli|py|pyc|ipynb|smt2|cnf)$|(?:^|\/)(lean-toolchain|lakefile\.[^/]+|verified\.gallery\.json)$/i.test(
    path
  )
}
// This is a dependency-free check for literal invocations in the trusted
// checkout. The generated exports and the file inventory are checked separately.
export function laboratoryCommand(path: string, source: string) {
  const notebook = path === "bindings/python/check-distribution.sh"
  const script = /\.[cm]?[jt]s$/.test(path)
  const tokens = /(?:^|[ \t"'`/(;&]|\|\|)(python(?:[23](?:\.\d+)?)?|lake|lean|elan|nanoda|charon|aeneas)(?=[ "'`\t;|&]|$)/gim
  for (const match of source.matchAll(tokens)) {
    const name = match[1]
    if (notebook && /^python/i.test(name)) continue
    const before = source.slice(source.lastIndexOf("\n", match.index) + 1, match.index)
    const end = match.index + match[0].length
    // An assignment target in JS or in the embedded Python consumer.
    if ((script || notebook) && /^\s*=/.test(source.slice(end))) continue
    if (script) {
      if (/^\s*\/\//.test(before)) continue
      const lead = match[0][0]
      const executable = /\b(?:exec|spawn|run|command)\w*\s*\([^)]*$/i.test(before)
      if (!executable) {
        // A bare identifier or a single-word label in a list of readings
        // need not be an executable. Retain paths and shell command strings.
        if (/[ \t(]/.test(lead) && (!/["'`]/.test(before) || /[:,]\s*$/.test(before))) continue
        if (/["'`]/.test(lead) && source[end] === lead && /[[:,]\s*$/.test(before)) continue
      }
    }
    return name
  }
}

export function checkWall(root: string) {
  const gitFiles = execFileSync(
    "git",
    [
      "-C",
      root,
      "ls-files",
      "-z",
      "--cached",
      "--others",
      "--exclude-standard"
    ],
    { encoding: "utf8" }
  )
    .split("\0")
    .filter(Boolean)
  for (const path of gitFiles) {
    const inRuntime = path.startsWith(prefix)
    const workflow = /^\.github\/workflows\/.*\.ya?ml$/.test(path)
    const labArtifact =
      /\.(lean|olean|ilean|llbc|ml|mli|py|pyc|ipynb|smt2|cnf)$|(?:^|\/)(lean-toolchain|lakefile\.[^/]+|verified\.gallery\.json)$/i.test(
        path
      )
    if (!inRuntime && !workflow && !labArtifact) continue
    const file = join(root, path)
    if (!existsSync(file)) continue
    // These two v3 editorial data audits predate the v4 boundary. No v4 build
    // or test invokes them. New laboratory programs belong in the sibling repo.
    if (labArtifact)
      assert(
        [
          "scripts/network-atlas/independent-check.py",
          "scripts/reservoir-guide/independent-check.py",
          prefix + notebookClient
        ].includes(path),
        "Laboratory artifact in shipping repository: " + path
      )
    if (inRuntime)
      assert(
        !forbidden(path.slice(prefix.length)),
        "Move research to semiotic-math-lab: " + path
      )
    if (
      workflow ||
      (inRuntime &&
        (path.endsWith("/package.json") ||
          path.endsWith(".sh") ||
          path.endsWith("/Cargo.toml") ||
          ((path.includes("/scripts/") || (path.includes("/tooling/") && !path.endsWith(".test.mts"))) &&
            /\.[cm]?[jt]s$/.test(path))))
    ) {
      const source = readFileSync(file, "utf8")
      assert(
        !/actions\/setup-python@|leanprover\/lean-action@/i.test(source),
        "Laboratory action in shipping workflow: " + path
      )
      const tool = laboratoryCommand(inRuntime ? path.slice(prefix.length) : path, source)
      assert(
        !tool,
        "Runtime command invokes " + tool + " in " + path
      )
    }
  }
  const exp = join(root, prefix)
  const { policies } = JSON.parse(
    readFileSync(join(exp, "graduation/provenance.json"), "utf8")
  )
  assert.deepEqual(
    Object.keys(policies).sort(),
    [...generated].sort(),
    "Incomplete generated policy inventory"
  )
  for (const path of generated) checkExport(readFileSync(join(exp, path)), policies[path], path)
  // Chart-answer admission is a verified communication protocol. Its source can
  // change independently of the layout solvers' benchmark graduation receipt.
  const grounding = "packages/communication/grounding.mjs"
  const pin = JSON.parse(readFileSync(join(exp, "tooling/grounding-provenance.json"), "utf8"))
  assert.match(pin.labCommit, /^[0-9a-f]{40}$/)
  checkExport(readFileSync(join(exp, grounding)), pin, grounding)
}
if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  const root = process.argv[2] ?? repo
  checkWall(root)
  // A file shared between packages is a real, byte-equal copy of its owner.
  assert.deepEqual(
    staleCopies(join(root, prefix)),
    [],
    "Run: node tooling/shared-copies.mjs"
  )
  console.log(
    "Verified runtime toolchain boundary, five generated policy exports and the shared copies."
  )
}
