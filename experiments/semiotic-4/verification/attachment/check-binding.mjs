import assert from "node:assert/strict"
import { setImmediate as settled } from "node:timers/promises"
import { bindMount } from "../../packages/layout-feed/attachment.mjs"

function gate() {
  let resolve, reject
  const promise = new Promise((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}

// Deliberately small DOM boundary. Framework/browser checks cover real mounting and rendering.
function host() {
  const children = new Set()
  return { children, appendChild(surface) { children.add(surface) }, ownerDocument: {
    createElement(tag) {
      assert.equal(tag, "div")
      return { remove() { assert(children.delete(this), "surface removed twice") },
        setAttribute(key, value) { this[key] = value } }
    },
  } }
}

const parent = host()
function mounting(open, { changed, failed } = {}) {
  const calls = []
  let surface
  const data = []
  const detach = bindMount((target, config) => {
    assert(parent.children.has(target))
    assert.equal(config.data, data)
    surface = target
    return open()
  })(parent, { request: { data: [] }, data }, value => {
    calls.push(value === null ? "clear" : "publish")
    changed?.(value)
  }, error => {
    calls.push("report")
    failed?.(error)
  })
  return { detach, calls, surface }
}

// Two owners share a container; an older promise settles after its replacement was published.
const oldGate = gate()
const old = mounting(() => oldGate.promise)
old.detach()
const currentOwner = { dispose() { current.calls.push("release") } }
const current = mounting(() => currentOwner, { changed(value) { assert(value === null || value === currentOwner) } })
await settled()
const oldReady = gate()
oldGate.resolve({ ready: oldReady.promise, dispose() {
  old.calls.push("release")
  oldReady.reject(Error("readiness cancelled by disposal"))
} })
await settled()
assert.deepEqual(old.calls, ["release"])
assert.deepEqual([...parent.children], [current.surface])
assert.deepEqual(current.calls, ["publish"])
current.detach()
current.detach()
assert.deepEqual(current.calls, ["publish", "release", "clear"])

// A readiness failure releases its owner and reports the original error on its own surface.
const pending = gate()
const error = Error("chart failed")
const broken = mounting(() => ({ ready: pending.promise, dispose() { broken.calls.push("release") } }),
  { failed(value) { assert.equal(value, error) } })
await settled()
pending.reject(error)
await settled()
assert.deepEqual(broken.calls, ["release", "report"])
assert.equal(broken.surface.role, "alert")
assert.equal(broken.surface.textContent, error.message)
broken.detach()

// A reentrant detach while releasing a failed owner suppresses the old error notification.
const rejected = gate()
const cancelled = mounting(() => ({ ready: rejected.promise, dispose() {
  cancelled.calls.push("release")
  cancelled.detach()
} }))
await settled()
rejected.reject(error)
await settled()
assert.deepEqual(cancelled.calls, ["release"])
assert.equal(cancelled.surface.role, undefined)

// A readiness rejection plus a throwing cleanup reaches the same error channel once.
const twoFailures = gate()
const disposalError = Error("dispose failed")
let reported
const failedCleanup = mounting(() => ({ ready: twoFailures.promise, dispose() {
  failedCleanup.calls.push("release")
  throw disposalError
} }), { failed(value) { reported = value } })
await settled()
twoFailures.reject(error)
await settled()
assert.deepEqual(failedCleanup.calls, ["release", "report"])
assert(reported instanceof AggregateError)
assert.deepEqual(reported.errors, [error, disposalError])
assert.equal(reported.cause, error)
failedCleanup.detach()

// Clearing the published handle still happens when a third-party dispose throws.
const throws = mounting(() => ({ dispose() { throws.detach(); throw error } }))
await settled()
assert.throws(throws.detach, value => value === error)
throws.detach()
assert.deepEqual(throws.calls, ["publish", "clear"])
assert.equal(parent.children.size, 0)
console.log("Checked the shipped attachment on Promise settlement, replacement, failure, reentry and exceptional teardown.")
