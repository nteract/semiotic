import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { checkWall } from "../tooling/check-wall.mts"
import {
  claimsFromReceipt,
  pageErrors,
  readTracked,
  type Tracked
} from "./claims.mts"
import { families, registeredFamilies, headlessManifest } from "./fixtures.mts"
import { verifyReceipt, verifyRun } from "./promotion.mts"

// Promotion asks whether a candidate may be pinned. Standing asks, on every
// later push, whether the pin still describes the branch: the lab run it names
// succeeded, the receipt says what this repository says it says, and no
// certified solver has changed since the commit the lab read.
const prefix = "experiments/semiotic-4/"
const lanes = ".github/workflows/semiotic-4-lanes.yml"
const repository = "nteract/semiotic-math-lab"
const repositoryId = 1482539861
const gitSHA = /^[0-9a-f]{40}$/

export type Finding = { check: string; ok: boolean; detail: string }
export type Local = {
  headlessPresent?: boolean
  record: any
  tracked: Tracked
  page: string
  lanePins: string[]
  wall: string | null
  ancestor: boolean
  changed: string[] | { error: string }
}
export type Remote = {
  repositoryId: number
  runs: any[]
  receipt: any
  laneReceipt: any
  sameProofSources: boolean
}

export function lanePins(workflow: string) {
  return [
    ...workflow.matchAll(
      /semiotic-math-lab\/\.github\/workflows\/certify\.yml@([0-9a-f]{40})\b/g
    ),
    ...workflow.matchAll(/^\s*lab_sha:\s*([0-9a-f]{40})\s*$/gm)
  ].map((match) => match[1])
}

const attempt = (assertion: () => void) => {
  try {
    assertion()
    return null
  } catch (error) {
    return (error as Error).message.split("\n")[0]
  }
}
const finding = (check: string, problem: string | null, good: string) => ({
  check,
  ok: problem === null,
  detail: problem ?? good
})
const short = (sha: string) => String(sha).slice(0, 8)

const activeFamilies = (present = false) => present ? [...registeredFamilies] : [...families]

// Everything that can be decided from the checkout alone. claims.json stands in
// for the receipt here; judgeRemote ties the two together.
export function judgeLocal(local: Local): Finding[] {
  const { record, tracked, page, wall, ancestor, changed } = local
  const pins = [...new Set(local.lanePins)]
  return [
    finding(
      "generated",
      wall,
      "generated policy exports match their pinned digests"
    ),
    finding(
      "tracked",
      attempt(() => {
        assert.match(tracked.runtimeCommit, gitSHA)
        assert.equal(
          tracked.labCommit,
          record.labCommit,
          "the tracked lab commit is " +
            short(tracked.labCommit) +
            " and provenance.json pins " +
            short(record.labCommit)
        )
        // Shape only: the digest binds the receipt to its own runtime commit.
        verifyReceipt(
          { version: 2, ...tracked, policies: record.policies },
          record,
          tracked.runtimeSha256,
          activeFamilies(local.headlessPresent)
        )
      }),
      "claims.json states a claim for each of " + activeFamilies(local.headlessPresent).length + " families"
    ),
    finding(
      "page",
      attempt(() => {
        const errors = pageErrors(page, tracked)
        assert.equal(errors.length, 0, errors.join("; "))
      }),
      "contracts/formal-claims.md lists the tracked claims"
    ),
    finding(
      "lane",
      local.lanePins.length >= 2 && pins.length === 1
        ? null
        : "expected one lab commit in " + lanes + ", found " +
            (pins.map(short).join(", ") || "none"),
      "the formal lane calls lab commit " + short(pins[0])
    ),
    finding(
      "ancestor",
      ancestor
        ? null
        : "certified runtime commit " +
            short(tracked.runtimeCommit) +
            " is not an ancestor of this revision",
      "certified runtime commit " + short(tracked.runtimeCommit) + " is an ancestor"
    ),
    finding(
      "unchanged",
      Array.isArray(changed)
        ? changed.length
          ? "changed since the certified runtime commit " +
            short(tracked.runtimeCommit) +
            ": " +
            changed.join(", ")
          : null
        : "cannot classify changes since " +
            short(tracked.runtimeCommit) +
            ": " +
            changed.error,
      "no certified family changed since " + short(tracked.runtimeCommit)
    )
  ]
}

// What only the lab can say.
export function judgeRemote(local: Local, remote: Remote): Finding[] {
  const { record, tracked } = local
  const { receipt, laneReceipt } = remote
  return [
    finding(
      "laboratory",
      remote.repositoryId === repositoryId
        ? null
        : "expected the original nteract math laboratory",
      "read " + repository
    ),
    finding(
      "certified",
      attempt(() => verifyRun(remote.runs, record.labCommit, repositoryId)),
      "lab commit " + short(record.labCommit) + " passed certify.yml on a main-branch push"
    ),
    finding(
      "policies",
      attempt(() =>
        // The source digest is the promotion check's concern. Here it would
        // only say that the branch has moved, which `unchanged` reports by family.
        verifyReceipt(receipt, record, receipt.runtimeSha256, activeFamilies(local.headlessPresent))
      ),
      "receipt policy digests equal provenance.json"
    ),
    finding(
      "claims",
      attempt(() =>
        assert.deepEqual(
          tracked,
          claimsFromReceipt(receipt, record.labCommit),
          "the tracked theorem claims or runtime pin differ from the laboratory receipt"
        )
      ),
      "the tracked theorem claims and runtime pin match receipt " + short(record.labCommit)
    ),
    finding(
      "lane-receipt",
      attempt(() => {
        assert(remote.sameProofSources, "preflight and certification use different proof sources")
        assert.deepEqual(laneReceipt.policies, receipt.policies)
        assert.deepEqual(laneReceipt.claims, receipt.claims)
        assert.equal(laneReceipt.version, receipt.version)
      }),
      "preflight and certification use identical proof sources, policies and theorem claims"
    )
  ]
}

export function provenanceFromReceipt(record: any, receipt: any, tracked: Tracked, page: string, headlessPresent = false) {
  const certified = claimsFromReceipt(receipt, record.labCommit)
  verifyReceipt(receipt, record, certified.runtimeSha256, activeFamilies(headlessPresent))
  assert.deepEqual(tracked.claims, certified.claims, "The tested runtime must already state the certified theorems")
  assert.deepEqual(pageErrors(page, tracked), [], "The tested handbook must already describe those theorems")
  return { ...record, runtimeCommit: certified.runtimeCommit, runtimeSha256: certified.runtimeSha256 }
}

function git(root: string, ...args: string[]) {
  return execFileSync("git", ["-C", root, ...args], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"]
  }).trim()
}
export function readLocal(root: string): Local {
  const exp = join(root, prefix)
  const read = (path: string) => readFileSync(join(exp, path), "utf8")
  const record = JSON.parse(read("graduation/provenance.json"))
  const tracked = readTracked(join(exp, "graduation"))
  const base = String(tracked.runtimeCommit)
  let ancestor = false
  let changed: Local["changed"] = { error: "no certified runtime commit" }
  if (gitSHA.test(base)) {
    try {
      git(root, "merge-base", "--is-ancestor", base, "HEAD")
      ancestor = true
    } catch {}
    try {
      // The registered path policy, as the formal lane applies it to a pull request.
      const csv = execFileSync(
        process.execPath,
        [
          fileURLToPath(new URL("./affected.mts", import.meta.url)),
          base,
          git(root, "rev-parse", "HEAD"),
          "proof"
        ],
        { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }
      )
      changed = csv.trim().split(",").filter(Boolean)
    } catch (error: any) {
      const text = String(error.stderr || error.message)
      changed = {
        error: /Error: (.*)/.exec(text)?.[1] ?? text.trim().split("\n")[0]
      }
    }
  }
  return {
    record,
    tracked,
    headlessPresent: existsSync(join(exp, headlessManifest)),
    page: read("contracts/formal-claims.md"),
    lanePins: lanePins(readFileSync(join(root, lanes), "utf8")),
    wall: attempt(() => checkWall(root)),
    ancestor,
    changed
  }
}

async function api(endpoint: string) {
  const token = process.env.GH_TOKEN
  // A repository-scoped Actions token can have limited access to a public sibling.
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
async function receiptAt(commit: string) {
  assert.match(commit, gitSHA)
  const content = await api(
    "repos/" + repository + "/contents/receipt.json?ref=" + commit
  )
  assert.equal(content.encoding, "base64")
  return JSON.parse(Buffer.from(content.content, "base64").toString("utf8"))
}
// Root entries bind complete subtrees, including workflows, proof models
// and checkers. Each new certification updates the runtime pin and receipt.
type TreeEntry = {path: string; mode: string; sha: string}
export function proofSources(tree: {truncated: boolean; tree: TreeEntry[]}) {
  assert.equal(tree.truncated, false)
  return tree.tree.filter(entry => !["runtime.lock.json", "receipt.json"].includes(entry.path))
    .map(({path, mode, sha}) => [path, mode, sha]).sort((a, b) => a[0].localeCompare(b[0]))
}
export async function readRemote(local: Local): Promise<Remote> {
  const commit = local.record.labCommit
  assert.match(commit, gitSHA)
  const repo = await api("repos/" + repository)
  const runs = await api(
    "repos/" +
      repository +
      "/actions/workflows/certify.yml/runs?branch=main&event=push&status=success&head_sha=" +
      commit
  )
  const receipt = await receiptAt(commit)
  const lane = local.lanePins[0]
  const refs = [...new Set([lane, commit])]
  const trees = await Promise.all(refs.map(async sha =>
    proofSources(await api("repos/" + repository + "/git/trees/" + sha))))
  return {
    sameProofSources: trees.length === 1 || JSON.stringify(trees[0]) === JSON.stringify(trees[1]),
    repositoryId: repo.id,
    runs: runs.workflow_runs,
    receipt,
    laneReceipt: lane === commit ? receipt : await receiptAt(lane)
  }
}

export function report(findings: Finding[]) {
  const width = Math.max(...findings.map(({ check }) => check.length))
  return findings
    .map(
      ({ check, ok, detail }) =>
        (ok ? "ok    " : "FAIL  ") + check.padEnd(width) + "  " + detail
    )
    .join("\n")
}

async function main() {
  const args = process.argv.slice(2)
  const flags = args.filter((arg) => arg.startsWith("--"))
  const [target, ...extra] = args.filter((arg) => !arg.startsWith("--"))
  assert(
    !extra.length &&
      flags.every((flag) => ["--offline", "--write"].includes(flag)),
    "Usage: node graduation/standing.mts [REPOSITORY] [--offline | --write]"
  )
  // Defaults to the checkout this file belongs to.
  const root = resolve(target ?? fileURLToPath(new URL("../../../", import.meta.url)))
  if (flags.includes("--write")) {
    const pinPath = join(root, prefix, "graduation/provenance.json")
    const pin = JSON.parse(readFileSync(pinPath, "utf8"))
    const tracked = readTracked(join(root, prefix, "graduation"))
    const page = readFileSync(join(root, prefix, "contracts/formal-claims.md"), "utf8")
    const next = provenanceFromReceipt(pin, await receiptAt(pin.labCommit), tracked, page, existsSync(join(root, prefix, headlessManifest)))
    writeFileSync(pinPath, JSON.stringify(next, null, 2) + "\n")
  }
  const local = readLocal(root)
  const findings = judgeLocal(local)
  if (!flags.includes("--offline"))
    findings.push(...judgeRemote(local, await readRemote(local)))
  console.log(report(findings))
  if (findings.some(({ ok }) => !ok)) {
    console.error(
      "\nThe pinned certification no longer describes this revision. See contracts/formal-claims.md."
    )
    process.exit(1)
  }
  console.log(
    "\nThe certification pinned at lab commit " +
      local.record.labCommit +
      " stands for runtime " +
      local.tracked.runtimeCommit +
      "."
  )
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url)
  await main()
