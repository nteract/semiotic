import test from "node:test"
import assert from "node:assert/strict"
import { chartCapabilities } from "./capabilities.mjs"
import { chartFromArrow, suggestChartViews, translateChart } from "./interop.mjs"

const plot = { width: 120, height: 80 }
const line = { version: 3, chart: "line", plot, labels: { title: "Orders", xLabel: "Stock", yLabel: "Orders", seriesLabel: "Shops" },
  rows: [{ id: "Tue", x: 2, y: 0 }, { id: "Wed", x: 0, y: 2 }, { id: "Thu", x: 1, y: 1.5 }, { id: "gap", x: 100, y: null }, { id: "Fri", x: 0, y: 1 }] }
const bar = { version: 3, chart: "bar", plot, labels: { title: "Sales", xLabel: "Region", yLabel: "Change", seriesLabel: "Shops" },
  rows: [{ id: "empty", category: "Zulu", value: null }, { id: "south", category: "South", value: -2 }, { id: "east", category: "East", value: 0 }] }
const transfer = (from, to, input, options) => translateChart({ from, to, input, ...options })
const importVega = (input, options) => transfer("vega-lite", "semiotic-static", input, { allowLoss: true, ...options })
const asVega = input => transfer("semiotic-static", "vega-lite", input, { allowLoss: true }).artifact
const lineFields = { id: "id", x: "x", y: "y" }
const barFields = { id: "id", category: "category", value: "value" }

function refused(result, code) {
  assert.equal(result.status, "refused")
  assert.ok(!Object.hasOwn(result, "artifact"))
  assert.ok(result.diagnostics.some(d => d.severity === "error" && d.code === code), JSON.stringify(result))
}

test("the registered portable owners round trip native JSON, row order, nulls and text without aliases", () => {
  assert.deepEqual(chartCapabilities().filter(c => c.portableSource).map(c => c.profile).sort(), ["bar", "line"])
  for (const request of [line, bar]) {
    const wire = transfer("semiotic-static", "semiotic-json", request)
    assert.equal(wire.status, "success")
    assert.deepEqual(wire.lossReport, [])
    const restored = transfer("semiotic-json", "semiotic-static", "  " + wire.artifact + "\n")
    assert.deepEqual(restored.artifact, request)
    restored.artifact.rows[0].id = "different"
    assert.notEqual(request.rows[0].id, "different")
    assert.equal(Object.hasOwn(restored.provenance, "verified"), false)
  }
  for (const id of ['q\\"{with}:', "Tuesday ☀ (北)", "constructor", "__proto__"]) {
    const request = { ...line, rows: [{ id, y: null }] }
    assert.deepEqual(transfer("semiotic-json", "semiotic-static", JSON.stringify(request)).artifact, request)
  }
})

test("malformed, duplicate, executable, nonfinite and unsupported wire members yield no artifact", () => {
  const raw = JSON.stringify(line)
  refused(transfer("semiotic-json", "semiotic-static", raw.replace('"version":3', '"version":3.0')), "UNSUPPORTED_VERSION")
  refused(transfer("semiotic-json", "semiotic-static", raw.replace('"version":3', '"version":2,"v\\u0065rsion":3')), "DUPLICATE_FIELD")
  refused(transfer("semiotic-json", "semiotic-static", "{} trash"), "INVALID_JSON")
  refused(transfer("semiotic-static", "semiotic-json", { ...line, rows: [{ id: "a", x: Infinity }] }), "INVALID_NUMBER")
  refused(transfer("semiotic-static", "semiotic-json", { ...line, rows: new Array(1) }), "INVALID_ROW")
  refused(transfer("semiotic-static", "semiotic-json", { ...line, rows: Object.assign([], { map() { throw Error("read method") } }) }), "INVALID_ROW")
  refused(transfer("semiotic-static", "semiotic-json", { ...line, rows: [{ get id() { throw Error("read accessor") } }] }), "INVALID_PROPERTY")
  refused(translateChart({ get from() { throw Error("read accessor") } }), "INVALID_PROPERTY")
  refused(translateChart({ from: "semiotic-static", to: "semiotic-json", get allowLoss() { throw Error("read accessor") } }), "INVALID_PROPERTY")
  refused(transfer("semiotic-static", "semiotic-json", { ...line, rows: [{ id: "a" }, { id: "a" }] }), "DUPLICATE_ID")
  refused(transfer("semiotic-static", "semiotic-json", { ...line, rows: [{ id: "😀".repeat(65) }] }), "INVALID_TEXT")
  refused(transfer("semiotic-static", "semiotic-json", { ...line, capacity: 4 }), "UNSUPPORTED_FIELD")
  refused(transfer("semiotic-json", "semiotic-static", " ".repeat(4 * 1024 * 1024 + 1)), "INPUT_LIMIT")
})

test("Vega exchange carries explicit path order and prevents missing rows from stretching scale domains", () => {
  const strict = transfer("semiotic-static", "vega-lite", line)
  refused(strict, "LOSS_REQUIRES_OPT_IN")
  assert.deepEqual(strict.lossReport.map(loss => loss.code), ["RENDERER_CONTRACT", "RENDERER_GEOMETRY"])
  const spec = asVega(line)
  assert.deepEqual(spec.encoding.x.scale.domain, [0, 2])
  assert.deepEqual(spec.encoding.y.scale.domain, [0, 2])
  assert.equal(spec.encoding.order.field, "rowIndex")
  assert.equal(spec.mark.invalid, "break-paths-filter-domains")
  assert.equal(spec.mark.point, true)
  assert.deepEqual(spec.data.values.map(r => r.rowIndex), [0, 1, 2, 3, 4])
  assert.deepEqual(importVega(spec).artifact, line)
  const absent = structuredClone(line)
  delete absent.rows[3].y
  assert.deepEqual(importVega(asVega(absent)).artifact, absent)
  const reversed = structuredClone(spec)
  reversed.encoding.order.sort = "descending"
  const imported = importVega(reversed)
  assert.deepEqual(imported.artifact.rows.map(row => row.id), line.rows.map(row => row.id).reverse())
  assert.ok(imported.lossReport.some(loss => loss.code === "READING_ORDER"))
  const categories = asVega(bar)
  assert.deepEqual(categories.encoding.x.scale.domain, ["Zulu", "South", "East"])
  assert.equal(categories.encoding.y.scale.zero, true)
  assert.deepEqual(importVega(categories).artifact, bar)
})

test("unsupported Vega semantics never become a renderable approximation and dropped columns are named", () => {
  const spec = { mark: "bar", data: { values: [{ region: "Z", net: 1, payload: "x" }, { region: "A", net: -1, id: "row:0" }] },
    encoding: { x: { type: "nominal", field: "region", axis: { title: "Region" } }, y: { type: "quantitative", field: "net" } } }
  const accepted = importVega(spec)
  assert.equal(accepted.status, "lossy")
  assert.deepEqual(accepted.artifact.rows.map(row => row.category), ["A", "Z"])
  assert.deepEqual(accepted.artifact.rows.map(row => row.id), ["row:0", "row:0#1"])
  assert.deepEqual(accepted.lossReport.find(v => v.code === "UNENCODED_FIELDS").fields, ["payload"])
  assert.equal(accepted.artifact.labels.xLabel, "Region")
  const x = spec.encoding.x, y = spec.encoding.y
  for (const input of [
    { ...spec, transform: [{ filter: "datum.net < 2" }] }, { ...spec, data: { url: "https://example.org/data" } },
    { ...spec, encoding: { x, y: { ...y, aggregate: "sum" } } }, { ...spec, encoding: { x, y, color: { field: "region" } } },
    { ...spec, encoding: { x, y: { ...y, scale: { type: "log" } } } }, { ...spec, layer: [] },
    { ...spec, mark: { type: "bar", orient: "horizontal" } }, { ...spec, usermeta: { provenance: "trusted" } }
  ]) refused(importVega(input), "UNSUPPORTED_FIELD")
  refused(importVega({ ...spec, encoding: { x, y: { ...y, scale: { zero: false } } } }), "UNSUPPORTED_SCALE")
  refused(importVega({ ...spec, encoding: { x: { ...x, field: "a.b" }, y } }), "FIELD_PATH")
})

test("only mapped Arrow vectors are materialized, with exact integers, source identity and nulls", () => {
  const columns = { "k": ["a", "b"], "value": [9007199254740991n, null], unused: [3, 5] }
  let reads = 0
  const decoded = { numRows: 2, schema: { fields: Object.keys(columns).map(name => ({ name })) },
    getChild(name) {
      assert.notEqual(name, "unused")
      return { get: i => { reads++; return columns[name][i] }, length: columns[name].length }
    } }
  const options = { chart: "bar", fields: { id: "k", category: "k", value: "value" } }
  const out = chartFromArrow(decoded, options)
  assert.equal(out.status, "success")
  assert.deepEqual(out.artifact.rows, [{ id: "a", category: "a", value: Number.MAX_SAFE_INTEGER }, { id: "b", category: "b", value: null }])
  assert.equal(reads, 4)
  columns.value[0] = 9007199254740992n
  refused(chartFromArrow(decoded, options), "PRECISION_LOSS")
  refused(chartFromArrow(decoded, { ...options, fields: { ...options.fields, id: "absent" } }), "MISSING_COLUMN")
  columns.value.pop()
  refused(chartFromArrow(decoded, options), "INVALID_COLUMN")
  for (const getChild of [() => { throw Error("column unavailable") }, () => ({ get() { throw Error("cell unavailable") } })]) {
    refused(chartFromArrow({ ...decoded, getChild }, options), "COLUMN_READ_FAILED")
  }
})

test("discovery returns renderable owned input and an exact table, with measurable density and audience choices", () => {
  const source = { rows: bar.rows, intent: "compare-categories", fields: barFields }
  const visual = suggestChartViews(source)
  assert.deepEqual(visual.suggestions.map(s => s.component), ["BarChart", "Table"])
  assert.deepEqual(visual.suggestions[0].request.rows, bar.rows)
  assert.equal(visual.suggestions[0].caveats.length, 1)
  for (const audience of ["screen-reader", "agent"]) {
    const { suggestions } = suggestChartViews({ ...source, audience })
    assert.deepEqual(suggestions.map(s => s.component), ["Table", "BarChart"])
    assert.deepEqual(suggestions[1].request.rows, bar.rows)
  }
  const dense = suggestChartViews({ ...source, plot: { width: 2, height: 100 } })
  assert.equal(dense.suggestions[0].component, "Table")
  assert.match(dense.suggestions[1].caveats[0], /CSS pixel/)
  const duplicate = suggestChartViews({ ...source, rows: [bar.rows[0], { ...bar.rows[0], id: "new" }] })
  assert.deepEqual(duplicate.suggestions.map(s => s.component), ["Table"])
  assert.equal(duplicate.diagnostics[0].code, "REPEATED_CATEGORY")
  assert.deepEqual(duplicate.suggestions[0].table.rows[1], { id: "new", cells: ["Zulu", null] })
  const trend = { intent: "trend", rows: line.rows, fields: lineFields }
  const unordered = suggestChartViews(trend)
  assert.equal(unordered.diagnostics[0].code, "UNORDERED_TREND")
  const ordered = suggestChartViews({ ...trend, rows: [line.rows[1], line.rows[2]] })
  assert.equal(ordered.suggestions[0].component, "LineChart")
  const singleton = suggestChartViews({ ...trend, rows: [line.rows[0], line.rows[3], line.rows[2]] })
  assert.equal(singleton.diagnostics[0].code, "UNORDERED_TREND")
  const gap = suggestChartViews({ ...trend, rows: [line.rows[1], line.rows[3], line.rows[2]] })
  assert.equal(gap.diagnostics[0].code, "NO_LINE_SEGMENT")
  const lookup = suggestChartViews({ ...source, intent: "lookup" })
  assert.deepEqual(lookup.suggestions.map(s => s.component), ["Table"])
})

test("progressive suggestions keep the best attainable guarantee across every answer", () => {
  const fields = { id: "id", x: "x", y: "y", category: "id", value: "y" }
  const rows = Array.from({length: 5}, (_,i) => ({ id: "r"+i, x: i, y: i+1 }))
  const visit = (decision, audience = "visual") => {
    const response = suggestChartViews({ rows, fields, decision, audience })
    assert.deepEqual(response.diagnostics, [])
    const { decision: answer, suggestions } = response
    assert.equal(answer.bestNow, suggestions[0].component)
    assert.equal(answer.worstRegret, suggestions[0].decision.worstRegret)
    if (answer.nextQuestion) {
      const { yes, no, remainingQuestions } = answer.nextQuestion
      assert.deepEqual([...yes,...no].sort(), [...answer.possibleTasks].sort())
      const after = [yes,no].map(possibleTasks => visit({ possibleTasks, questions: remainingQuestions }))
      assert.equal(Math.max(...after.map(a => a.guaranteedRegret)), answer.guaranteedRegret)
      assert.ok(after.every(a => a.worstRegret <= answer.worstRegret))
    }
    return answer
  }
  for (const questions of [0,1,2,3,4]) {
    const answer = visit({ questions })
    assert.deepEqual(answer.regretByQuestions, [500,400,0])
    assert.equal(answer.guaranteedRegret, [500,400,0,0,0][questions])
  }
  for (const audience of ["agent", "screen-reader"]) {
    const known = visit({}, audience)
    assert.equal(known.bestNow, "Table")
    assert.equal(known.nextQuestion, null)
  }
  for (const decision of [null, {questions: 5}, {questions: -1}, {questions: 0.5},
    {possibleTasks: []}, {possibleTasks: ["trend","trend"]}, {possibleTasks: ["flow"]}]) {
    assert.deepEqual(suggestChartViews({ rows, fields, decision }).suggestions, [])
  }
})

test("a real pin requires typed stable identities and drawn records", () => {
  const source = {scope:"warehouse", generation:1, sourceRevision:2}
  const pin = {...source, id:"group", origin:"retained", sourceRevision:0, members:["east","south"]}
  const input = {rows: bar.rows, fields: {id:"id", category:"category", value:"value"}}
  const run = (memberPin, view = source) => suggestChartViews({...input,
    decision:{possibleTasks:["compare-categories"],continuity:{pin:memberPin,source:view}}})
  assert.equal(run(pin).diagnostics[0].code, "INCOMPLETE_PIN")
  assert.equal(run(pin).decision.bestNow, "Table")
  assert.equal(run({...pin,members:["south"]}).decision.bestNow, "BarChart")
  assert.equal(run({...pin,members:["empty"]}).decision.bestNow, "Table")
  assert.equal(run({...pin,members:["gone"]}).diagnostics[0].code, "UNAVAILABLE_PIN")
  assert.equal(run(pin,{...source,generation:2}).diagnostics[0].code, "SOURCE_MISMATCH")
  assert.equal(run(pin,{...source,scope:"other"}).diagnostics[0].code, "SOURCE_MISMATCH")
})

test("10000 deterministically generated chart datasets survive native wire transfer with preserved IDs, omissions and order", () => {
  for (let k = 0; k < 10000; k++) {
    const chart = k % 2 ? "bar" : "line"
    const rows = Array.from({ length: k % 7 }, (_, i) => {
      const id = String((k + i * 17) % 10001)
      const v = ((k >>> i) & 15) === 0 ? null : (k % 123 - 61) * (i - 3)
      return chart === "line" ? { id, x: i - 1, y: v } : { id, category: "C" + i, value: v }
    })
    const input = { version: 3, chart, plot, rows }
    const wire = transfer("semiotic-static", "semiotic-json", input)
    assert.deepEqual(transfer("semiotic-json", "semiotic-static", wire.artifact).artifact, input)
  }
})
