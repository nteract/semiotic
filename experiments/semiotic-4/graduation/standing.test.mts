import test from "node:test"
import assert from "node:assert/strict"
import { existsSync, readFileSync } from "node:fs"
import { generated } from "../tooling/check-wall.mts"
import {
  between,
  claimsFromReceipt,
  familyTable,
  modules,
  pageErrors,
  pagePath,
  readTracked
} from "./claims.mts"
import { families } from "./fixtures.mts"
import {
  judgeLocal,
  judgeRemote,
  proofSources,
  provenanceFromReceipt,
  lanePins,
  report,
  type Local,
  type Remote
} from "./standing.mts"

const lab = "a".repeat(40)
const lane = "b".repeat(40)
const runtime = "c".repeat(40)
const policies = Object.fromEntries(
  generated.map((path) => [
    path,
    { sourceSha256: "1".repeat(64), bodySha256: "2".repeat(64) }
  ])
)
const receipt = () => ({
  version: 2,
  runtimeCommit: runtime,
  runtimeSha256: "3".repeat(64),
  policies: structuredClone(policies),
  claims: Object.fromEntries(
    families.map((family) => [
      family,
      [{ module: "network/Model.lean", theorems: ["Model.optimal"] }]
    ])
  )
})
const page = (tracked = claimsFromReceipt(receipt(), lab)) =>
  [
    "<!-- claims:begin -->",
    familyTable(tracked),
    "<!-- claims:end -->",
    "<!-- models:begin -->",
    "| Module | Model | Proved |",
    "| --- | --- | --- |",
    "| `network/Model.lean` | Orders. | The winner is optimal. |",
    "<!-- models:end -->"
  ].join("\n")
const local = (): Local => ({
  record: { labCommit: lab, policies: structuredClone(policies) },
  tracked: claimsFromReceipt(receipt(), lab),
  page: page(),
  lanePins: [lane, lane],
  wall: null,
  ancestor: true,
  changed: []
})
const remote = (): Remote => ({
  repositoryId: 1482539861,
  runs: [
    {
      head_sha: lab,
      head_branch: "main",
      event: "push",
      conclusion: "success",
      status: "completed",
      path: ".github/workflows/certify.yml",
      head_repository: { id: 1482539861 }
    }
  ],
  receipt: receipt(),
  sameProofSources: true,
  laneReceipt: receipt()
})
const failing = (findings: { check: string; ok: boolean }[]) =>
  findings.filter(({ ok }) => !ok).map(({ check }) => check)

test("a pin that still describes the revision stands", () => {
  const findings = [...judgeLocal(local()), ...judgeRemote(local(), remote())]
  assert.deepEqual(failing(findings), [])
  assert.equal(findings.length, 11)
  assert.match(report(findings), /^ok {4}generated/)
})

test("each way the checkout can part from its pin is reported by name", () => {
  const cases: [string[], (state: Local) => void][] = [
    [["generated"], (s) => (s.wall = "packages/browser/src/frame-policy.ts differs")],
    [["tracked"], (s) => (s.tracked.labCommit = lane)],
    [["tracked"], (s) => (s.tracked.runtimeCommit = "HEAD")],
    // The page is generated from the tracked claims, so it parts from them too.
    [["tracked", "page"], (s) => delete s.tracked.claims.physics],
    [["tracked", "page"], (s) => (s.tracked.claims.treemap[0].theorems = [])],
    [["page"], (s) => (s.page = s.page.replace("Model.optimal", "Model.best"))],
    [["page"], (s) => (s.page = s.page.replace("| `network/Model.lean` | Orders.", "| `network/Other.lean` | Orders."))],
    [["lane"], (s) => (s.lanePins = [lane, lab])],
    [["lane"], (s) => (s.lanePins = [lane])],
    [["ancestor"], (s) => (s.ancestor = false)],
    [["unchanged"], (s) => (s.changed = ["layered-dag", "sankey"])],
    [["unchanged"], (s) => (s.changed = { error: "unclassified solver crate" })]
  ]
  for (const [checks, change] of cases) {
    const state = local()
    change(state)
    assert.deepEqual(failing(judgeLocal(state)), checks)
  }
  const changed = local()
  changed.changed = ["layered-dag", "sankey"]
  assert.match(
    report(judgeLocal(changed)),
    /FAIL {2}unchanged {2}changed since the certified runtime commit cccccccc: layered-dag, sankey/
  )
})

test("the receipt is read from the laboratory and must say what the checkout says", () => {
  // `both` changes the receipt at each pin alike, as a re-certification would.
  const both = (change: (receipt: any) => void) => (r: Remote) => {
    change(r.receipt)
    change(r.laneReceipt)
  }
  const cases: [string[], (state: Remote) => void][] = [
    [["laboratory"], (r) => (r.repositoryId = 7)],
    [["certified"], (r) => (r.runs = [])],
    [["certified"], (r) => (r.runs[0].head_branch = "candidate")],
    [["certified"], (r) => (r.runs[0].conclusion = "failure")],
    [["policies"], both((x) => (x.policies[generated[0]].bodySha256 = "4".repeat(64)))],
    [["claims"], both((x) => x.claims.orbit[0].theorems.push("Model.extra"))],
    [["claims"], both((x) => (x.runtimeCommit = "d".repeat(40)))],
    // A family the receipt stops claiming: the receipt is incomplete and the
    // tracked copy no longer equals it.
    [["policies", "claims"], both((x) => delete x.claims.force)],
    [["lane-receipt"], (r) => (r.sameProofSources = false)],
    [["lane-receipt"], (r) => r.laneReceipt.claims.orbit[0].theorems.push("Model.extra")]
  ]
  for (const [checks, change] of cases) {
    const state = remote()
    change(state)
    assert.deepEqual(failing(judgeRemote(local(), state)), checks)
  }
})

test("preflight and certification can name successive runtimes with identical proof sources", () => {
  const differentPin = remote()
  differentPin.laneReceipt.runtimeCommit = "a".repeat(40)
  differentPin.laneReceipt.runtimeSha256 = "b".repeat(64)
  assert.deepEqual(failing(judgeRemote(local(), differentPin)), [])
  const entry = (path: string, sha: string) => ({path, mode: "100644", sha})
  const old = {truncated: false, tree: [entry("receipt.json", lab), entry("runtime.lock.json", runtime), entry("experiments", lane)]}
  const changed = structuredClone(old)
  changed.tree[0].sha = runtime
  changed.tree[1].sha = lab
  assert.deepEqual(proofSources(old), proofSources(changed))
  changed.tree[2].sha = lab
  assert.notDeepEqual(proofSources(old), proofSources(changed))
  assert.throws(() => proofSources({...old, truncated: true}))
})

test("pinning a receipt preserves tested claims and handbook text", () => {
  const {record, tracked, page} = local()
  const next = { ...receipt(), runtimeCommit: "d".repeat(40) }
  assert.deepEqual(provenanceFromReceipt(record, next, tracked, page), {
    ...record, runtimeCommit: next.runtimeCommit, runtimeSha256: next.runtimeSha256
  })
  assert.throws(() => provenanceFromReceipt(record, next, tracked, page.replace("Model.optimal", "Model.other")))
  next.claims.orbit[0].theorems.push("Model.extra")
  assert.throws(() => provenanceFromReceipt(record, next, tracked, page))
})

test("the formal lane's two references to the lab are both read", () => {
  const workflow = [
    "    uses: nteract/semiotic-math-lab/.github/workflows/certify.yml@" + lane,
    "    with:",
    "      lab_sha: " + lab,
    "    uses: actions/checkout@" + "d".repeat(40)
  ].join("\n")
  assert.deepEqual(lanePins(workflow), [lane, lab])
  assert.deepEqual(lanePins("jobs: {}"), [])
})

test("tracked claims round-trip a receipt in registry order and refuse strangers", () => {
  const tracked = claimsFromReceipt(receipt(), lab)
  assert.deepEqual(Object.keys(tracked.claims), [...families])
  assert.deepEqual(modules(tracked), ["network/Model.lean"])
  assert.throws(() => claimsFromReceipt({ ...receipt(), version: 3 }, lab))
  assert.throws(() =>
    claimsFromReceipt({ ...receipt(), claims: { "new-family": [] } }, lab)
  )
  assert.throws(() => claimsFromReceipt(receipt(), "main"))
  const text = page(tracked)
  assert.equal(between(text, "claims").body, familyTable(tracked))
  assert.throws(() => between(text + text, "claims"))
  assert.throws(() => between("no block", "claims"))
})

test("the handbook page lists exactly what claims.json tracks", () => {
  const tracked = readTracked()
  assert.deepEqual(pageErrors(readFileSync(pagePath, "utf8"), tracked), [])
  const hasHeadless = existsSync(new URL("../crates/chart-solvers/Cargo.toml", import.meta.url))
  assert.deepEqual(Object.keys(tracked.claims), hasHeadless ? [...families, "chart-solvers"] : [...families])
  const record = JSON.parse(
    readFileSync(new URL("./provenance.json", import.meta.url), "utf8")
  )
  assert.equal(tracked.labCommit, record.labCommit)
})

test("a checkout with the headless crate requires its own kernel-audited claims", () => {
  const full = { ...local(), headlessPresent: true }
  const lab = remote()
  assert.deepEqual(failing(judgeLocal(full)), ["tracked"])
  assert.deepEqual(failing(judgeRemote(full, lab)), ["policies"])
  assert.throws(() => provenanceFromReceipt(full.record, lab.receipt, full.tracked, full.page, true))
  lab.receipt.claims["chart-solvers"] = lab.receipt.claims.treemap
  lab.laneReceipt.claims = structuredClone(lab.receipt.claims)
  full.tracked = claimsFromReceipt(lab.receipt, full.record.labCommit)
  full.page = page(full.tracked)
  assert.deepEqual(failing(judgeLocal(full)), [])
  assert.deepEqual(failing(judgeRemote(full, lab)), [])
})
