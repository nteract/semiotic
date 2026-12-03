import test from "node:test"
import assert from "node:assert/strict"
import { verifyReceipt, verifyRun } from "./promotion.mts"
import { generated } from "../tooling/check-wall.mts"

const commit = "f".repeat(40)
const run = {
  head_sha: commit,
  head_branch: "main",
  event: "push",
  conclusion: "success",
  status: "completed",
  path: ".github/workflows/certify.yml",
  head_repository: { id: 7 }
}
test("math approval requires the exact main workflow run and repository", () => {
  verifyRun([run], commit, 7)
  for (const update of [
    { head_sha: "a".repeat(40) },
    { head_branch: "other" },
    { status: "pending" },
    { event: "pull_request" },
    { conclusion: "failure" },
    { head_repository: { id: 8 } },
    { path: ".github/workflows/other.yml" }
  ])
    assert.throws(() => verifyRun([{ ...run, ...update }], commit, 7))
})
test("the protected receipt binds runtime sources, exports and the affected solver", () => {
  const policies = Object.fromEntries(
    generated.map((path) => [
      path,
      { sourceSha256: "a".repeat(64), bodySha256: "b".repeat(64) }
    ])
  )
  const record = { policies }
  const receipt = {
    version: 1,
    runtimeCommit: commit,
    runtimeSha256: "c".repeat(64),
    policies,
    claims: { treemap: ["network/TreemapStrips.lean"] }
  }
  verifyReceipt(receipt, record, receipt.runtimeSha256, ["treemap"])
  assert.throws(() =>
    verifyReceipt(receipt, record, "d".repeat(64), ["treemap"])
  )
  assert.throws(() =>
    verifyReceipt(receipt, record, receipt.runtimeSha256, ["physics"])
  )
  assert.throws(() =>
    verifyReceipt(receipt, { policies: {} }, receipt.runtimeSha256, ["treemap"])
  )
})
