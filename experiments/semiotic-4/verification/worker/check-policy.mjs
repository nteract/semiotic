import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { admission, consume, presentation, presentationProgress } from "../../packages/browser/src/worker-policy.ts"

const rows = JSON.parse(readFileSync(process.argv[2], "utf8"))
assert(rows.length > 0)
for (const [closed, size, revision, shown, failed, enter, take, decision, progress] of rows) {
  assert.equal(admission(closed, size), enter)
  assert.equal(consume(closed, shown !== null), take)
  // The Lean input none includes every JavaScript number outside the naturals.
  const requests = revision === null ? [NaN, Infinity, -Infinity, -1, 0.5] : [revision]
  for (const requested of requests) {
    assert.equal(presentation(closed, requested, shown ?? undefined, failed ?? undefined, size), decision)
  }
  if (revision !== null) {
    assert.equal(presentationProgress(revision, shown ?? undefined, failed ?? undefined), progress)
  }
}
console.log(`Compared ${rows.length} Lean decision cases with the shipping worker policy.`)
