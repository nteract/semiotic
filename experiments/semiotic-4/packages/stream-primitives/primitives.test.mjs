import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { test } from "node:test"
import { createRetention } from "@semiotic-experiment/stream-primitives/retention"
import { createTransactionalFeed } from "@semiotic-experiment/stream-primitives/transaction"
import { createLinkedSelection } from "@semiotic-experiment/stream-primitives/linked"
import { admission, maxPending } from "@semiotic-experiment/stream-primitives/worker"
import { decideFrame } from "@semiotic-experiment/stream-primitives/frame"
import { bindMount } from "@semiotic-experiment/stream-primitives/attachment"
import { trappingEngine } from "../host-core/test/trapping-engine.mjs"

test("independent Rust owners compare revisions, roll back and evict safely", async () => {
  const source = await WebAssembly.compile(await readFile(new URL(import.meta.resolve("@semiotic-experiment/stream-primitives/retention.wasm"))))
  await assert.rejects(createRetention(50_001, { source }), { code: "invalidCapacity" })
  const a = await createRetention(2, { source })
  const b = await createRetention(1, { source })
  assert.equal(a.append(0xffffffff), 1)
  assert.equal(a.select(0xffffffff), 2)
  assert.equal(a.append(0), 3)
  const old = a.snapshot()
  assert.throws(() => a.resize(1, 2), { code: "staleRevision" })
  assert.throws(() => a.append(0), { code: "duplicateId" })
  assert.throws(() => a.select(42), { code: "missingId" })
  assert.throws(() => a.append(-1), RangeError)
  assert.throws(() => a.append(6, null), RangeError)
  assert.deepEqual(a.snapshot(), old)
  a.append(42, 3)
  assert.deepEqual(a.snapshot(), { revision: 4, capacity: 2, ids: [0, 42], selected: null })
  assert.deepEqual(b.snapshot(), { revision: 0, capacity: 1, ids: [], selected: null })
  a.dispose()
  assert.throws(() => a.append(1), /disposed/)
  assert.equal(b.append(7), 1)
  b.dispose()
})

test("typed scoped linkage propagates ordered updates to two charts", () => {
  const links = createLinkedSelection("accounts")
  const first = [], second = []
  links.subscribe(value => {
    first.push(value?.id)
    if (value?.id === 4) links.select({ scope: "accounts", id: "4" })
  })
  const off = links.subscribe(value => second.push(value?.id))
  assert.equal(links.select({ scope: "different", id: 4 }), false)
  assert.equal(links.select({ scope: "accounts", id: 4 }), true)
  assert.equal(links.select({ scope: "accounts", id: "4" }), false)
  assert.deepEqual(first, [undefined, 4, "4"])
  assert.deepEqual(second, first)
  off()
  links.select(null)
  assert.equal(links.snapshot(), null)
  assert.equal(second.length, 3)
})

test("standalone worker, frame, and attachment subpaths use shipped decisions", () => {
  assert.equal(admission(false, maxPending), "full")
  assert.equal(decideFrame(0, 3, 1, false, false, "delta", 3, 2), "requestFull")
  assert.equal(typeof bindMount, "function")
})

test("transactional feed calls the compiled network owner, preserving the accepted report after rejection", async () => {
  const root = new URL("../../", import.meta.url)
  const source = await readFile(process.env.SEMIOTIC_NETWORK_WASM ?? new URL("target/wasm32-unknown-unknown/release/examples/network_author.wasm", root))
  const graph = JSON.parse(await readFile(new URL("fixtures/network/process-arrangement.json", root), "utf8"))
  const owner = await createTransactionalFeed({ ...graph, nodes: [], edges: [] }, { source })
  const accepted = owner.push({ nodes: graph.nodes, edges: graph.edges })
  assert.ok(accepted)
  assert.throws(() => owner.push({ nodes: [graph.nodes[0]] }))
  assert.deepEqual(owner.snapshot(), accepted)
  owner.dispose()
  assert.throws(() => owner.snapshot(), /disposed/)
})

test("offline npm consumer can load every public subpath and use the packed WASM", async () => {
  const consumer = await mkdtemp(join(tmpdir(), "semiotic-stream-primitives-"))
  const cwd = fileURLToPath(new URL(".", import.meta.url))
  const cache = ["--offline", "--cache", join(consumer, "cache")]
  try {
    await writeFile(join(consumer, "package.json"), '{"private":true,"type":"module"}')
    const archive = execFileSync("npm", ["pack", "--silent", ...cache, "--pack-destination", consumer], { cwd, encoding: "utf8" }).trim()
    execFileSync("npm", ["install", ...cache, "--ignore-scripts", "--no-audit", "--no-fund", "--no-package-lock", join(consumer, archive)], { cwd: consumer })
    const script = `
      import { readFile } from "node:fs/promises"
      const pkg = "@semiotic-experiment/stream-primitives"
      for (const name of ["transaction", "worker", "frame", "linked", "attachment"]) await import(pkg + "/" + name)
      const { createRetention } = await import(pkg + "/retention")
      const source = await readFile(new URL(import.meta.resolve(pkg + "/retention.wasm")))
      const owner = await createRetention(1, { source })
      owner.append(12)
      if (owner.snapshot().ids[0] !== 12) throw Error("packed retention failed")
      owner.dispose()
    `
    execFileSync(process.execPath, ["--input-type=module", "-e", script], { cwd: consumer })
  } finally {
    await rm(consumer, { recursive: true, force: true })
  }
})

test("a stopped retention engine reports the fault and is not entered again", async () => {
  const source = await WebAssembly.compile(trappingEngine({ traps: ["retention_step"], constants: {
    retention_abi_version: 1, retention_open: 0, retention_revision: 0, retention_capacity: 2,
    retention_selected: -1, retention_length: 0 } }))
  const owner = await createRetention(2, { source })
  assert.deepEqual(owner.snapshot(), { revision: 0, capacity: 2, ids: [], selected: null })
  const stopped = { code: "engineFault", message: /^The retention engine stopped and cannot continue: / }
  assert.throws(() => owner.append(1), stopped)
  assert.throws(() => owner.snapshot(), stopped)
  owner.dispose()
  assert.throws(() => owner.snapshot(), stopped)
})
