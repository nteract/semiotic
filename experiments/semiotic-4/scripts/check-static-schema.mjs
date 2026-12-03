import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { createRequire } from "node:module"

const Ajv2020 = createRequire(import.meta.url)("ajv/dist/2020")
const read = path => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"))
const ajv = new Ajv2020({ strict: true })
const validate = ajv.compile(read("../contracts/static-chart.schema.json"))
const line = read("../examples/line.json")
const bar = read("../examples/bar.json")
function check(input, valid) {
  assert.equal(validate(input), valid, ajv.errorsText(validate.errors))
}
for (const { input } of read("../fixtures/static-breadth-v3.json")) check(input, true)
check(line, true)
check(bar, true)
check({ ...line, forecastSteps: 2, yExtent: [-5, 10], rows: [{id: "a", x: 1, y: 4, lowerBounds: 2, upperBounds: 6}] }, true)
check({ ...bar, labels: {title: "🐚".repeat(120)} }, true)
check({ ...line, rows: [{id: "🐚".repeat(64)}] }, true)
for (const invalid of [
  { ...bar, forecastSteps: 1 }, { ...line, forecastSteps: 257 }, { ...line, yExtent: [1] },
  { ...line, radius: 4 }, { ...line, chart: "area" }, { ...bar, version: 2 },
  { ...bar, rows: [["a", "A", 2]] }, { ...line, rows: bar.rows }, { ...bar, rows: line.rows },
  { ...line, rows: [{id: "a", x: "5"}] }, { ...bar, rows: [{id: 1, category: "A"}] },
  { ...bar, rows: [{id: "A", category: "\u0080"}] }, { ...bar, labels: {title: "\u2003"} },
  { ...bar, rows: [{id: "\ud800", category: "A"}] }, { ...line, rows: [{id: "a".repeat(257)}] },
  { ...line, labels: {title: "🐚".repeat(121)} }, { ...line, labels: {title: null} },
  { ...line, plot: {width: 0, height: 1} }, { ...bar, plot: {width: 1, height: 16385} },
  { ...line, rows: Array(50001).fill({id: "x"}) }
]) check(invalid, false)
console.log("Validated the static chart schema against the breadth fixtures and wire boundary cases.")
