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

test("a linked interval, membership, pin and hover are independent and replayable", () => {
  const links = createLinkedSelection("regions")
  const pins = []
  links.subscribe(pin => pins.push(pin?.id))
  const pin = { scope: "regions", id: 1 }
  const day = { min: 2, max: 3 }
  const region = { values: [1, "South"] }
  links.update({ pin, filters: { day, region } })
  const first = links.state()
  pin.id = 2
  region.values.length = 0
  day.min = 1
  assert.ok(Object.isFrozen(first.filters.region.values))
  assert.equal(first.revision, 1)
  assert.equal(links.update({ filters: { region: { values: ["South", 1, 1] } } }), false)
  assert.equal(first.matches({ day: 2, region: 1 }), true)
  assert.equal(first.matches({ day: 3, region: "South" }), true)
  for (const row of [{ day: 3, region: "1" }, { day: 1, region: 1 }, { region: 1 }, { day: "2", region: 1 }])
    assert.equal(first.matches(row), false)
  links.update({ hover: pin })
  assert.equal(links.state().hover.id, 2)
  assert.equal(links.state().filters, first.filters)
  assert.equal(links.state().matches, first.matches)
  links.update({ hover: null, filters: { day: null } })
  assert.equal(links.state().matches({ region: 1 }), true)
  assert.equal(links.state().matches({ region: "1" }), false)
  assert.equal(first.matches({ region: 1 }), false)
  assert.deepEqual(pins, [undefined, 1])
  assert.equal(links.snapshot(), first.pin)
  links.select(null)
  assert.deepEqual(pins, [undefined, 1, undefined])
  assert.equal(links.state().filters.region, first.filters.region)
})

test("clients intersect fields on the same source row and can see their own alternatives", () => {
  const links = createLinkedSelection("orders")
  const rows = [
    { day: 1, region: "North", shop: 1 },
    { day: 2, region: "South", shop: 1 },
    { day: 2, region: "North", shop: "1" },
    { day: 3, region: "North", shop: 1 },
  ]
  const clauses = {
    dates: { day: { min: 2, max: 2 } },
    key: { region: { values: ["North"] }, day: { min: 1, max: 2 } },
  }
  links.update({ filters: { shop: { values: [1] } }, clauses })
  const all = links.state()
  assert.equal(all.resolution, "intersect")
  assert.equal(rows.some(all.matches), false, "separate records cannot jointly satisfy an intersection")
  assert.equal(all.predicateFor("key"), all.matches)
  links.update({ resolution: "union" })
  const either = links.state()
  assert.deepEqual(rows.filter(either.matches), rows.slice(0, 2))
  assert.equal(either.predicateFor("dates"), either.matches)
  links.update({ resolution: "crossfilter" })
  const facets = links.state()
  const key = facets.predicateFor("key")
  assert.deepEqual(rows.filter(key), [rows[1]])
  assert.deepEqual(rows.filter(facets.predicateFor("dates")), [rows[0]])
  assert.equal(facets.predicateFor("other"), facets.matches)
  assert.equal(rows.some(facets.matches), false)
  assert.equal(links.update({ clauses: { key: { day: { min: 1, max: 2 }, region: { values: ["North", "North"] } } } }), false)
  links.update({ pin: { scope: "orders", id: 0 }, hover: { scope: "orders", id: 1 } })
  assert.equal(links.state().predicateFor("key"), key)
  assert.equal(links.state().matches, facets.matches)
  clauses.key.region.values[0] = "South"
  assert.equal(facets.clauses.key.region.values[0], "North")
  assert.ok(Object.isFrozen(facets.clauses.key.region.values))
  assert.ok(Object.isFrozen(facets.clauses.key))
  assert.ok(Object.isFrozen(facets.clauses))
  links.update({ clauses: { key: { region: { values: ["North"] } }, dates: null } })
  assert.deepEqual(rows.filter(links.state().matches), [rows[0], rows[3]])
  assert.deepEqual(rows.filter(links.state().predicateFor("key")), [rows[0], rows[1], rows[3]])
  assert.deepEqual(rows.filter(key), [rows[1]], "an earlier predicate remains bound to its revision")
  links.update({ clauses: { key: null }, resolution: "union" })
  assert.deepEqual(rows.filter(links.state().matches), [rows[0], rows[1], rows[3]])
})

test("client updates validate atomically, including prototype names and queued replacements", () => {
  const links = createLinkedSelection("places")
  const seen = []
  links.subscribeState(state => {
    seen.push(state)
    if (state.revision === 1) {
      links.update({ clauses: { constructor: { id: { values: [] } } } })
      links.update({ clauses: { ["__proto__"]: null }, resolution: "crossfilter" })
    }
  })
  const pin = { scope: "places", id: "A" }
  const owner = { ["__proto__"]: { values: ["A"] } }
  for (const patch of [
    { resolution: "and" }, { resolution: null }, { clauses: [] }, { clauses: null },
    { clauses: new Map([["map", owner]]) }, { clauses: { map: new Set() } },
    { clauses: { "": owner } }, { clauses: { map: {} } }, { clauses: { map: { city: null } } },
    { clauses: { map: owner, key: { id: { min: 2, max: 1 } } } },
  ]) assert.throws(() => links.update({ pin, filters: { city: { values: [] } }, ...patch }), TypeError)
  assert.equal(links.state(), seen[0])
  assert.throws(() => links.state().predicateFor(""), TypeError)
  links.update({ pin, clauses: { ["__proto__"]: owner } })
  assert.deepEqual(seen.map(s => s.revision), [0, 1, 2, 3])
  assert.equal(seen[1].matches({ ["__proto__"]: "A" }), true)
  assert.equal(seen[2].matches({ ["__proto__"]: "A" }), false)
  assert.equal(seen[3].matches({}), false)
  assert.equal(seen[3].predicateFor("constructor")({}), true)
  assert.deepEqual(links.snapshot(), pin)
})

test("dates filter by instant, stay apart from numbers and strings, and cannot be edited from outside", () => {
  const links = createLinkedSelection("sales")
  const at = day => new Date(Date.UTC(2026, 2, day))
  const rows = [{ day: at(1) }, { day: at(2) }, { day: Number(at(2)) }, { day: at(2).toISOString() },
    { day: new Date(NaN) }, { day: null }, {}]
  const start = at(2), end = at(3)
  links.update({ filters: { day: { min: start, max: end } } })
  const interval = links.state()
  assert.deepEqual(interval.filters.day, { min: Number(at(2)), max: Number(at(3)) })
  assert.deepEqual(rows.filter(interval.matches), [rows[1], rows[2]])
  start.setUTCDate(1)
  assert.deepEqual(rows.filter(interval.matches), [rows[1], rows[2]])
  assert.equal(links.update({ filters: { day: { min: Number(at(2)), max: at(3) } } }), false)

  const chosen = at(2)
  links.update({ filters: { day: { values: [chosen, at(2)] } } })
  const listed = links.state()
  assert.equal(listed.filters.day.values.length, 1)
  assert.deepEqual(rows.filter(listed.matches), [rows[1]], "a number with the same value is another kind of ID")
  chosen.setUTCDate(1)
  listed.filters.day.values[0].setUTCDate(1)
  assert.deepEqual(rows.filter(listed.matches), [rows[1]])
  assert.equal(links.update({ filters: { day: { values: [at(2)] } } }), false)
  assert.equal(links.update({ filters: { day: { values: [Number(at(2))] } } }), true)
  assert.deepEqual(rows.filter(links.state().matches), [rows[2]])

  const before = links.state()
  for (const day of [{ values: [new Date(NaN)] }, { min: new Date(NaN), max: at(3) }, { min: at(3), max: at(2) }])
    assert.throws(() => links.update({ clauses: { brush: { day } } }), TypeError)
  assert.equal(links.state(), before)
})

test("stale and foreign snapshots are silent while explicit patches can restore a pin", () => {
  const links = createLinkedSelection("places")
  const empty = links.state()
  links.select({ scope: "places", id: "North" })
  const earlier = links.state()
  links.select({ scope: "places", id: "South" })
  const latest = links.state()
  const other = createLinkedSelection("orders")
  other.update({ filters: { day: { min: 1, max: 2 } } })
  for (const snapshot of [empty, earlier, other.state(), { ...earlier }]) {
    assert.equal(links.update(snapshot), false)
    assert.equal(links.state(), latest)
  }
  assert.equal(links.update({ pin: earlier.pin }), true)
  assert.equal(links.snapshot().id, "North")
})

test("linked writes validate the entire patch and keep filter names distinct from object properties", () => {
  const links = createLinkedSelection("places")
  const pin = { scope: "places", id: "A" }
  assert.equal(links.update({ pin, hover: { scope: "other", id: "B" } }), false)
  for (const day of [{ min: 4, max: 3 }, { min: NaN, max: 5 }, { values: [null] }, { values: [], min: 0, max: 1 }])
    assert.throws(() => links.update({ pin, filters: { place: { values: ["A"] }, day } }), TypeError)
  assert.equal(links.state().revision, 0)
  links.update({ filters: { ["__proto__"]: { values: [] } } })
  assert.equal(links.state().matches({}), false)
  links.update({ filters: { ["__proto__"]: null } })
  assert.equal(links.state().matches({}), true)
})

test("reentrant chart adapters merge queued changes and ignore echoes even if a listener fails", () => {
  const links = createLinkedSelection("regions")
  const pin = id => ({ scope: "regions", id })
  const seen = []
  links.subscribeState(state => {
    if (state.revision !== 1) return
    links.select(pin("South"))
    links.update({ filters: { day: { min: 2, max: 4 } } })
    throw Error("consumer failed")
  })
  const stop = links.subscribeState(state => {
    assert.equal(links.state(), state)
    seen.push([state.revision, state.pin?.id, state.filters.day?.min])
    assert.equal(links.update(state), false)
  })
  assert.throws(() => links.update({ pin: pin("North"), filters: { day: { min: 1, max: 4 } } }), AggregateError)
  assert.deepEqual(seen, [[0, undefined, undefined], [1, "North", 1], [2, "South", 1], [3, "South", 2]])
  stop()
  links.select(null)
  assert.equal(seen.length, 4)
})

test("explicit reentrant writes can restore a pin, hover and interval before delivery", () => {
  const links = createLinkedSelection("regions")
  const region = id => ({ scope: "regions", id })
  const start = { pin: region("North"), hover: null, filters: { day: { min: 1, max: 4 } } }
  const seen = []
  links.subscribeState(state => {
    seen.push([state.pin?.id, state.hover?.id, state.filters.day?.min])
    if (state.revision !== 1) return
    links.select(region("South"))
    links.select(region("North"))
    links.update({ hover: region("South"), filters: { day: null } })
    links.update(start)
  })
  links.update(start)
  assert.deepEqual(seen.slice(1), [
    ["North", undefined, 1], ["South", undefined, 1], ["North", undefined, 1],
    ["North", "South", undefined], ["North", undefined, 1],
  ])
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
    await writeFile(join(consumer, "echo.mts"), `
      import { createLinkedSelection } from "@semiotic-experiment/stream-primitives/linked"
      const links = createLinkedSelection("regions")
      links.subscribeState(state => links.update(state))
      links.update({ resolution: "crossfilter", clauses: { key: { region: { values: ["West"] } } } })
      const visible = [{ region: "East" }].filter(links.state().predicateFor("key"))
      const mode: "intersect" | "union" | "crossfilter" = links.state().resolution
    `)
    execFileSync("tsc", ["--noEmit", "--strict", "--module", "NodeNext", "--target", "ES2022", "echo.mts"], { cwd: consumer })
    const script = `
      import { readFile } from "node:fs/promises"
      const pkg = "@semiotic-experiment/stream-primitives"
      for (const name of ["transaction", "worker", "frame", "linked", "attachment"]) await import(pkg + "/" + name)
      const { createLinkedSelection } = await import(pkg + "/linked")
      const links = createLinkedSelection("regions")
      links.update({ pin: { scope: "regions", id: "North" }, filters: { day: { min: 2, max: 4 } } })
      links.update({ hover: { scope: "regions", id: "South" } })
      links.update({ hover: null })
      if (links.state().matches({ day: 1 }) || links.snapshot().id !== "North") throw Error("packed linkage failed")
      links.update({ resolution: "crossfilter", clauses: { key: { region: { values: ["West"] } } } })
      const east = { day: 2, region: "East" }
      if (links.state().matches(east) || !links.state().predicateFor("key")(east))
        throw Error("packed client filtering failed")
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
