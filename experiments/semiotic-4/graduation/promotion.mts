import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { checkWall, generated } from "../tooling/check-wall.mts"

const sha = (s: Buffer | string) => createHash("sha256").update(s).digest("hex")
const prefix = "experiments/semiotic-4/"
const repository = "nteract/semiotic-math-lab"
const gitSHA = /^[0-9a-f]{40}$/
async function api(endpoint: string) {
  const token = process.env.GH_TOKEN
  // A repository-scoped Actions token can have limited access to a public sibling.
  // Retry public reads without credentials when that token cannot see the lab.
  for (const credential of token ? [token, undefined] : [undefined]) {
    const response = await fetch("https://api.github.com/" + endpoint, {
      headers: {
        Accept: "application/vnd.github+json",
        ...(credential ? { Authorization: "Bearer " + credential } : {})
      },
      signal: AbortSignal.timeout(30000)
    })
    if (response.ok) return await response.json()
    if (!credential || ![403, 404].includes(response.status))
      throw Error("Lab API returned " + response.status + " for " + endpoint)
  }
  throw Error("Cannot read lab certification")
}
function runtimeDigest(root: string) {
  const list = execFileSync(
    "git",
    ["-C", root, "ls-files", "-z", "--", prefix + "crates"],
    { encoding: "utf8" }
  )
    .split("\0")
    .filter(Boolean)
  const files = list
    .filter((p) => /\.(rs|toml|lock)$/.test(p))
    .map((p) => p.slice(prefix.length))
  files.push("Cargo.toml", "Cargo.lock", "rust-toolchain.toml")
  return sha(
    files
      .sort()
      .map(
        (path) =>
          path + " " + sha(readFileSync(join(root, prefix, path))) + "\n"
      )
      .join("")
  )
}

export function verifyReceipt(
  receipt: any,
  record: any,
  sources: string,
  families: string[]
) {
  assert.equal(receipt.version, 2)
  assert.match(receipt.runtimeCommit, gitSHA)
  assert.equal(
    receipt.runtimeSha256,
    sources,
    "Proofs must exercise the exact candidate sources"
  )
  for (const path of generated) {
    const { sourceSha256, bodySha256 } = receipt.policies[path]
    assert.deepEqual(
      record.policies[path],
      { sourceSha256, bodySha256 },
      "Policy differs from certified lab export: " + path
    )
  }
  for (const family of families)
    assert(
      Array.isArray(receipt.claims[family]) &&
        receipt.claims[family].length > 0 &&
        receipt.claims[family].every(
          (claim: { module: string; theorems: string[] }) =>
            typeof claim?.module === "string" &&
            /^[a-zA-Z0-9_-]+\/[A-Za-z0-9_]+\.lean$/.test(claim.module) &&
            Array.isArray(claim.theorems) &&
            claim.theorems.length > 0 &&
            claim.theorems.every(
              (name) =>
                typeof name === "string" &&
                /^[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_']*)+$/.test(
                  name
                )
            )
        ),
      "Missing formal claim for " + family
    )
}

export function verifyRun(runs: any[], commit: string, repositoryId: number) {
  assert(
    runs.some(
      (run) =>
        run.head_sha === commit &&
        run.head_branch === "main" &&
        run.event === "push" &&
        run.conclusion === "success" &&
        run.status === "completed" &&
        run.path === ".github/workflows/certify.yml" &&
        run.head_repository?.id === repositoryId
    ),
    "No successful main-branch certification run for lab commit " + commit
  )
}
async function main() {
  const [base, candidate, csv] = process.argv.slice(2)
  assert(base && candidate && csv !== undefined)
  const root = resolve(candidate)
  checkWall(root)
  const record = JSON.parse(
    readFileSync(join(root, prefix, "graduation/provenance.json"), "utf8")
  )
  assert.match(record.labCommit, gitSHA)
  const repo = await api("repos/" + repository)
  assert.equal(
    repo.id,
    1482539861,
    "Expected the original nteract math laboratory"
  )
  const endpoint =
    "repos/" +
    repository +
    "/actions/workflows/certify.yml/runs?branch=main&event=push&status=success&head_sha=" +
    record.labCommit
  verifyRun((await api(endpoint)).workflow_runs, record.labCommit, repo.id)
  const content = await api(
    "repos/" + repository + "/contents/receipt.json?ref=" + record.labCommit
  )
  assert.equal(content.encoding, "base64")
  const receipt = JSON.parse(
    Buffer.from(content.content, "base64").toString("utf8")
  )
  assert.match(receipt.runtimeCommit, gitSHA)
  execFileSync("git", [
    "-C",
    root,
    "merge-base",
    "--is-ancestor",
    receipt.runtimeCommit,
    "HEAD"
  ])
  // The pin is necessarily a later commit. Every other tracked byte (including
  // build inputs outside crates/) must match the revision the lab checked out.
  execFileSync("git", [
    "-C",
    root,
    "diff",
    "--exit-code",
    "--quiet",
    receipt.runtimeCommit,
    "HEAD",
    "--",
    ".",
    ":(exclude)" + prefix + "graduation/provenance.json",
    // The tracked copy of the receipt's claims is rewritten by the same pin commit.
    ":(exclude)" + prefix + "graduation/claims.json"
  ])
  verifyReceipt(
    receipt,
    record,
    runtimeDigest(root),
    csv.split(",").filter(Boolean)
  )
  console.log(
    "Verified lab certification",
    record.labCommit,
    "for runtime",
    receipt.runtimeCommit
  )
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url)
  await main()
