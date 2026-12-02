import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { readFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { createAxisSolver } from "../packages/axis-labels/solver.mjs"

const require = createRequire(import.meta.url)
const Ajv = require("ajv/dist/2020")
const schema = JSON.parse(await readFile(new URL("../contracts/axis-labels.schema.json", import.meta.url)))
const validate = new Ajv({ strict: true }).compile(schema)
const solve = await createAxisSolver(await readFile("target/wasm32-unknown-unknown/release/semiotic_static_wasm.wasm"))
function native(input) {
  return spawnSync("target/release/semiotic4-static", ["axis-labels"], { input: JSON.stringify(input), encoding: "utf8" })
}
const left = { start: -4, end: 6, weight: 1, required: true }
const right = { start: 8, end: 19, weight: 3, required: true }
const request = { gap: 2, plans: [{ penalty: 5, labels: [left, right] }] }
assert.ok(validate(request))
const result = { plan: 0, selected: [0, 1], score: -1, weight: 4, count: 2 }
assert.deepEqual(solve(request), result)
assert.deepEqual(JSON.parse(native(request).stdout), result)
const malformed = [null, [], {}, { ...request, gap: -1 }, { ...request, plans: [] },
  { gap: 0, plans: [{ penalty: 0, labels: [{ ...left, end: 1.5 }] }] },
  { gap: 0, plans: [{ penalty: 0, labels: [{ ...left, unknown: 1 }] }] }]
for (const input of malformed) {
  assert.equal(validate(input), false)
  assert.notEqual(native(input).status, 0)
  assert.throws(() => solve(input))
}
for (const [bad, code] of [[{ ...request, gap: 3 }, "requiredLabelsCannotFit"],
  [{ gap: 0, plans: [{ penalty: 0, labels: [{ ...left, end: -8 }] }] }, "invalidInput"]]) {
  assert.equal(validate(bad), true)
  assert.equal(JSON.parse(native(bad).stderr).error, code)
  assert.throws(() => solve(bad), error => error.code === code)
}
assert.deepEqual(solve(request), result)
console.log("Axis wire schema, signed scoring, required-gap boundary, invalid inputs and WASM recovery passed")
