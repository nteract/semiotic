import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { canRequestFrame, confirmsRevision, decideFrame, followsFrame, matchesFrame, nextFrameRequest, validFullFrame, validRevision } from "../../packages/browser/src/frame-policy.ts"

const { replies, requests, tickets } = JSON.parse(readFileSync(process.argv[2], "utf8"))
assert.ok(replies.length && requests.length && tickets.length)
for (const [minimum, committed, shown, paused, fullOnly, kind, revision, base, scene, expected, confirms, full, retry] of replies) {
  const action = decideFrame(minimum, committed, shown, paused, fullOnly, kind, revision, base ?? undefined, scene ?? undefined)
  assert.equal(validFullFrame(revision, scene ?? undefined), full)
  assert.equal(action, expected)
  assert.equal(confirmsRevision(action), confirms)
  assert.equal(nextFrameRequest(action, fullOnly), retry ?? undefined)
}
for (const [active, paused, pending, expected] of requests) {
  assert.equal(canRequestFrame(active, paused, pending), expected)
}
for (const [expected, received, matches] of tickets) {
  assert.equal(matchesFrame(expected === null ? undefined : BigInt(expected), BigInt(received)), matches)
}

// Structured-clone numbers outside the unsigned wire range have no Lean Nat revision in the protocol.
const max = 0xffffffff
for (const invalid of [NaN, Infinity, -Infinity, -1, 0.5, max + 1]) {
  assert.equal(validRevision(invalid), false)
  assert.equal(validFullFrame(invalid, invalid), false)
  assert.equal(decideFrame(0, 0, 0, false, false, "full", invalid, undefined, invalid), "invalid")
  assert.equal(followsFrame(invalid, invalid, invalid + 1), false)
}
assert.equal(validRevision(max), true)
assert.equal(followsFrame(max - 1, max - 1, max), true)
assert.equal(followsFrame(max, max, max + 1), false)
console.log(`Compared ${replies.length} frame replies, ${requests.length} request gates and ${tickets.length} private ticket cases with Lean.`)
