import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { createRequire } from "node:module"

// Uses the repository's development dependency. The native engine has no JS dependency.
const Ajv2020 = createRequire(import.meta.url)("ajv/dist/2020")
const read = path => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"))
const ajv = new Ajv2020({ strict: true })
const validate = ajv.compile(read("../contracts/live-scatter.schema.json"))
const base = { version: 2, capacity: 1, plot: { width: 1, height: 1 }, commands: [] }
const request = (commands, overrides = {}) => ({ ...base, ...overrides, commands })
const command = (op, payload = {}) => ({ op, expectedRevision: 0, ...payload })

function check(input, expected, name) {
  assert.equal(validate(input), expected, `${name}: ${ajv.errorsText(validate.errors)}`)
}

check(read("../examples/live-scatter.json"), true, "live scatter example")
const { traces } = read("../fixtures/live-scatter-v1.json")
let accepted = 0
for (const { name, capacity, plot, idType = "u32", steps } of traces) {
  const commands = steps.filter(step => "revision" in step.result).map(step => step.command)
  check(request(commands, { capacity, plot, idType }), true, name)
  accepted += commands.length
}
assert.ok(accepted > 0)

const clear = command("clear")
const zero = command("append", { row: { id: 0, x: -1, y: null } })
const selectNone = command("select", { id: null })
const source = "🐚".repeat(64)
check(request([zero, selectNone]), true, "default numeric identities")
check(request([command("replace", { rows: [{ id: source }] }), command("remove", { id: source }), selectNone], {
  idType: "string", labels: { title: "X".repeat(120), seriesLabel: "測量" }
}), true, "string identities and optional labels")
check(request([command("select", { id: 7 }), zero, zero]), true, "well-formed missing ID and duplicate ID")
check(request(Array(4096).fill(clear)), true, "command limit")
check(request([], { capacity: 4294967295 }), true, "maximum capacity")

for (const cmd of [
  { op: "clear" }, command("rotate"), command("retainSelected", { id: null }),
  { ...clear, expectedRevision: -1 }, { ...clear, expectedRevision: 1.5 },
  { ...clear, id: null }, command("select"), command("remove", { id: null }), command("select", { id: "7" }),
  command("append", { row: { id: 4294967296 } }), command("append", { row: { id: 7, z: 2 } }),
  command("append", { rows: [] }), command("update", { row: { id: 7, x: "2" } }),
  command("replace", { rows: [{ id: 1 }, { id: "2" }] }), command("setCapacity", { capacity: 0 }),
  command("resizeViewport", { plot: { width: 1, height: 0 } })
]) check(request([cmd]), false, JSON.stringify(cmd))

for (const cmd of [
  zero, command("select", { id: 0 }), command("remove", { id: "" }),
  command("replace", { rows: [{ id: "A" }, { id: 2 }] }),
  command("append", { row: { id: "a\u0000" } }), command("select", { id: "a".repeat(257) })
]) check(request([cmd], { idType: "string" }), false, JSON.stringify(cmd))

for (const overrides of [
  { version: 1 }, { idType: null }, { capacity: 0 }, { plot: { ...base.plot, x: 4 } },
  { rows: [] }, { labels: { axis: "Y" } }, { labels: { title: "  " } }, { labels: { xLabel: "\n" } },
  { labels: { seriesLabel: "🚲".repeat(121) } }
]) check(request([], overrides), false, JSON.stringify(overrides))
check(request([command("append", {row:{id:1,x:4,y:2,category:"North"}})], {
  points: {radius:4.5, opacity:0.7, colors:{North:"#468abc"}, fill:"#333"}
}), true, "ordinary scatterplot encodes a category at a time/value coordinate")
check(request([], {points:{colors:{North:"url(external)"}}}), false, "solid category color")
check(request(Array(4097).fill(clear)), false, "excess commands")
check(request([command("appendBatch", { rows: Array(50001).fill({ id: 0 }) })]), false, "excess batch rows")

console.log(`Validated the v2 authoring schema, ${accepted} accepted fixture commands and wire boundary cases.`)
