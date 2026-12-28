import assert from "node:assert/strict"
import test from "node:test"
import { answerChart, annotateChartAnswer, observeChartAnswer, observeLinkedAnswers, resolveAnswerAnnotation, verifyChartAnswer } from "./answer.mjs"

const data = [
  { id: "1", cells: ["early", 2] },
  { id: 1, cells: ["late", 9] },
  { id: "missing", cells: [99, null] },
  { id: "tie", cells: [3, 9] }
]
function scene(offset = 0, limit = 512, values = data, revision = 2, basis = "render") {
  const rows = values.map(({ id, cells }, rowIndex) => ({
    id, cells: [...cells], rowIndex, missing: cells[1] === null ? ["y"] : [],
    shape: cells[1] === null ? null : { kind: "point", x: rowIndex, y: cells[1], radius: 2 }
  }))
  const end = Math.min(rows.length, offset + limit)
  const drawn = rows.filter(r => r.shape).length
  return {
    version: 1, sourceRevision: revision,
    evidence: { component: "Example", basis, ariaLabel: "Arrivals", drawnRowCount: drawn,
      omittedRowCount: rows.length - drawn, sourceRowCount: rows.length, markCount: drawn },
    table: { offset, nextOffset: end < rows.length ? end : null, totalRows: rows.length,
      columns: ["x", "y"], rows: rows.slice(offset, end) }
  }
}
const request = question => ({ sourceId: "weekly", question })

test("answer witnesses keep provisional states alongside their other evidence", () => {
  const page = scene()
  page.table.rows[0].details = { dataState: "pending" }
  page.table.rows[1].details = { dataState: "projected", category: "North" }
  const answer = answerChart(page, request({ kind: "compare", left: 1, right: "1", column: 1 }))
  assert.match(answer.text, /projected.*9.*pending.*2/)
  assert.deepEqual(answer.table.rows.map(row => row.details), [page.table.rows[1].details, page.table.rows[0].details])
  assert.deepEqual(answer.citations.map(row => row.dataState), ["projected", "pending"])
  assert.deepEqual(answer.chart.styleRules, [
    { when: { field: "id", eq: "row-1" }, style: { dataState: "projected" } },
    { when: { field: "id", eq: "row-0" }, style: { dataState: "pending" } }
  ])
  assert.match(answerChart(page, request({ kind: "lookup", id: 1 })).text, /projected/)
  assert.match(answerChart(page, request({ kind: "extreme", column: 1, operation: "max" })).text, /projected/)
  assert.equal(verifyChartAnswer(answer, page, "weekly"), true)
  delete page.table.rows[0].details
  assert.equal(verifyChartAnswer(answer, page, "weekly"), false)
  page.table.rows[1].details.dataState = "delayed"
  assert.throws(() => answerChart(page, request({ kind: "table" })), /data state/)
})

test("bar lookups retain independent contributor evidence and reject false totals and repeated IDs", async () => {
  const bars = [{ id: "North", cells: ["North", 12] }, { id: "South", cells: ["South", 9] }]
  const build = (offset = 0, limit = 2) => {
    const page = scene(offset, limit, bars)
    page.evidence.component = "BarChart"
    for (const row of page.table.rows) {
      row.shape = { kind: "rect", x: 0, y: 0, width: 4, height: row.cells[1] }
      row.details = { barTrace: { revision: 7, aggregate: "sum", unit: "USD", inputs: row.id === "North"
        ? [{ sourceId: "sale", value: 17 }, { sourceId: "refund", value: -5 }]
        : [{ sourceId: "other", value: 9 }] } }
    }
    return page
  }
  const page = build()
  const lookup = request({ kind: "lookup", id: "North" })
  const answer = answerChart(page, lookup)
  assert.match(answer.text, /sum in USD from 2 records at source revision 7/)
  assert.equal(answer.source.revision, 2)
  assert.deepEqual(answer.table.rows[0].details, page.table.rows[0].details)
  assert.equal(verifyChartAnswer(answer, page, "weekly"), true)
  const trace = page.table.rows[0].details.barTrace
  trace.inputs[1].sourceId = "adjustment"
  assert.equal(verifyChartAnswer(answer, page, "weekly"), false)
  assert.equal(answer.table.rows[0].details.barTrace.inputs[1].sourceId, "refund")
  trace.aggregate = "mean"
  assert.throws(() => answerChart(page, lookup), /bar total/)
  page.table.rows[0].cells[1] = 6
  assert.throws(() => answerChart(page, lookup), /bar snapshot/)
  const owner = { semanticScene(offset, limit) {
    const page = build(offset, limit)
    if (offset) page.table.rows[0].details.barTrace.inputs[0].sourceId = "sale"
    return page
  } }
  await assert.rejects(observeChartAnswer(owner, request({ kind: "lookup", id: "South" }), { pageSize: 1 }),
    /duplicate bar contributor/)
})

test("signed normalized cells explain the raw reading, including measured and filled zero", () => {
  const bars = ["sale", "refund", "measured", "fill"].map((series, i) => ({
    id: JSON.stringify(["bar", ["A", series]]), cells: ["A · " + series, [5, -2, 0, 0][i]], series
  }))
  const build = (offset, limit) => {
    const page = scene(offset, limit, bars)
    page.evidence.component = "StackedBarChart"
    for (const row of page.table.rows) {
      const { series } = bars[row.rowIndex]
      row.shape = { kind: "rect", x: 0, y: 0, width: 10, height: Math.abs(row.cells[1]) }
      row.details = { barTrace: { revision: 7, unit: "USD", aggregate: "identity", category: "A",
        series, denominator: 7, inputs: series === "fill" ? [] : [{ sourceId: series, value: row.cells[1] }] } }
    }
    return page
  }
  const read = (page, i = 1) => answerChart(page, request({ kind: "lookup", id: bars[i].id }))
  assert.match(read(build(1, 1)).text, /-2.*reading in USD from 1 record.*stack total magnitude 7 USD/)
  assert.match(read(build(), 2).text, /reading in USD from 1 record/)
  assert.match(read(build(), 3).text, /filled zero in USD from 0 records/)
  const page = build()
  const fields = page.table.rows.map(row => row.details.barTrace)
  fields[1].series = "sale"
  assert.throws(() => read(page), /bar cell/)
  fields[1].series = "refund"
  fields[1].denominator = 8
  assert.throws(() => read(page), /bar denominator/)
  for (const trace of fields) trace.denominator = 8
  assert.throws(() => read(page), /bar denominator/)
  page.evidence.component = "GroupedBarChart"
  assert.throws(() => read(page), /bar denominator/)
  for (const trace of fields) delete trace.denominator
  assert.equal(read(page).table.rows[0].details.barTrace.series, "refund")
  fields[1].inputs.push({ sourceId: "another", value: 0 })
  assert.throws(() => read(page), /bar cell/)
})

test("chart-wide counts and table describe their respective scopes on any page", () => {
  const page = scene(2, 1)
  const overview = answerChart(page, request({ kind: "overview" }))
  assert.equal(overview.status, "answered")
  assert.deepEqual(overview.chart.rows.map(row => row.value), [3, 1])
  assert.equal(overview.coverage.complete, false)
  const table = answerChart(page, request({ kind: "table" }))
  assert.deepEqual(table.table.rows.map(row => [row.id, row.cells, row.missing, row.plotted]), [["missing", [99,null], ["y"], false]])
  assert.equal(table.chart, null)
  assert.equal(overview.source.revision, 2)
})

test("typed identity, numeric cell roles, source abstention and finite comparisons", () => {
  const question = { kind: "compare", left: "1", right: 1, column: 1 }
  const run = (payload, q = question) => answerChart(payload, request(q))
  const comparison = run(scene())
  assert.deepEqual(comparison.comparison, { relation: "less", difference: -7 })
  assert.deepEqual(comparison.citations.map(c => c.id), ["1", 1])
  assert.deepEqual(comparison.chart.rows.map(row => [row.category, row.value]), [["early", 2], ["late", 9]])
  const duplicateCaptions = scene()
  duplicateCaptions.table.rows[0].cells[0] = duplicateCaptions.table.rows[1].cells[0] = "East"
  assert.deepEqual(run(duplicateCaptions).chart.rows.map(row => row.category), ["East (Row 1)", "East (Row 2)"])
  assert.equal(run(scene(), { ...question, column: 0 }).status, "non-numeric")
  assert.equal(run(scene(), { ...question, right: "missing" }).status, "non-numeric")
  assert.equal(run(scene(0,1)).status, "incomplete")
  assert.equal(run(scene(), { ...question, left: "unknown" }).status, "not-found")
  const stale = answerChart(scene(), { ...request(question), expectedRevision: 7 })
  assert.equal(stale.status, "stale-source")
  assert.deepEqual([stale.chart, stale.citations, stale.annotations], [null, [], []])
  const extremeValues = scene(0, 2, [{ id: "1", cells: [0,1e308] }, { id: 1, cells: [0,-1e308] }])
  assert.deepEqual(run(extremeValues).comparison, { relation: "greater", difference: null })
})

test("numeric extrema quantify only drawn rows, preserve ties and reject partial coverage", () => {
  const q = request({ kind: "extreme", column: 1, operation: "max" })
  assert.equal(answerChart(scene(0,3), q).status, "incomplete")
  const max = answerChart(scene(), q)
  assert.deepEqual(max.extreme, { tiedRows: 2, value: 9 })
  assert.equal(max.citations[0].id, 1)
  assert.equal(max.annotations[0].pointId, 1)
  assert.match(max.annotations[0].label, /Maximum y/)
  const x = answerChart(scene(), request({ ...q.question, column: 0 }))
  assert.equal(x.extreme.value, 3)
  assert.equal(answerChart(scene(0, 10, []), q).status, "no-plotted-values")
  const missing = answerChart(scene(), request({ kind: "lookup", id: "missing" }))
  assert.equal(missing.status, "answered")
  assert.deepEqual([missing.chart, missing.annotations], [null, []])
  const layout = scene(0, 512, data, 2, "layout")
  layout.evidence.scope = "node anchors"
  const positioned = answerChart(layout, q)
  assert.equal(positioned.annotations.length, 0)
  assert.match(positioned.text, /among node anchors/)
  layout.evidence.basis = "projection"
  layout.evidence.scope = "body masses"
  layout.evidence.measure = { id: "mass", label: "y", scope: "body masses", origin: "physics-projection" }
  assert.match(answerChart(layout, request({ kind: "overview" })).text, /3 represented.*4 body masses/)
  const projection = answerChart(layout, q)
  assert.match(projection.text, /among body masses/)
  assert.deepEqual(projection.annotations, [])
  assert.deepEqual(projection.evidence.measure, layout.evidence.measure)
  assert.match(answerChart(layout, request({ kind: "lookup", id: "missing" })).text, /omitted from this measure/)
  layout.evidence.measure.origin = "unattributed"
  assert.equal(verifyChartAnswer(projection, layout, "weekly"), false)
})

test("scatter answers preserve size, omissions and coordinate coincidences", () => {
  const page = scene()
  page.evidence.component = "Scatterplot"
  const [zero, other, missing, single] = page.table.rows
  zero.cells = other.cells = [2, 3]
  zero.shape = other.shape = { kind: "point", x: 12, y: 20, radius: 2 }
  zero.details = { category: "North", size: 0, sizeLabel: "Units", coincident: 1 }
  other.details = { size: 5, sizeLabel: "Units", coincident: 1 }
  missing.missing.push("size")
  missing.details = { size: null, sizeLabel: "Units", coincident: null }
  single.details = { size: 3, sizeLabel: "Units", coincident: 0 }
  const table = answerChart(page, request({ kind: "table" }))
  assert.deepEqual(table.table.rows.map(r => r.details), page.table.rows.map(r => r.details))
  const lookup = id => answerChart(page, request({ kind: "lookup", id }))
  assert.match(lookup("1").text, /Units: 0, Other points at these coordinates: 1/)
  assert.match(lookup("missing").text, /Units: missing.*omitted/)
  assert.equal(verifyChartAnswer(table, page, "weekly"), true)
  other.details.size = 7
  assert.equal(table.table.rows[1].details.size, 5)
  assert.equal(verifyChartAnswer(table, page, "weekly"), false)
  other.details.coincident = page.evidence.drawnRowCount
  assert.throws(() => lookup(1), /scatter size/)
  other.details.coincident = 1
  missing.missing.pop()
  assert.throws(() => lookup("missing"), /scatter size/)
})

test("window aggregates retain provenance in serialized rows", () => {
  const page = scene()
  page.table.rows[0].details = { window: { start: 0, end: 100, partial: true, count: 3 } }
  const answer = answerChart(page, request({ kind: "lookup", id: "1" }))
  assert.deepEqual(answer.table.rows[0].details, page.table.rows[0].details)
  page.table.rows[0].details.window.count = 19
  assert.equal(answer.table.rows[0].details.window.count, 3)
})

test("a bin citation names its measure and contributors, and only a mounted rectangle supplies an anchor", () => {
  const page = scene(0, 1, [{ id: "range:opaque", cells: ["[0, 1)", -2] }], 3, "aggregate")
  const row = page.table.rows[0]
  page.table.columns = ["Bin", "Mean of delay"]
  row.details = { bin: { dimensions: [{ field: "Hour", label: "[0, 1)" }], count: 4, aggregation: "mean" } }
  row.shape = { kind: "rect", x: 0, y: 1, width: 12, height: 5 }
  const lookup = () => answerChart(page, request({ kind: "lookup", id: row.id }))
  assert.deepEqual(lookup().annotations, [])
  page.evidence.presentation = { geometry: "committed-target", presentedRevision: 3, paused: false }
  const answer = lookup()
  assert.equal(answer.text, "Hour [0, 1), Mean of delay -2, 4 observations")
  assert.deepEqual(answer.annotations, [{ type: "callout", pointId: row.id, label: answer.text }])
  assert.ok(verifyChartAnswer(answer, page, "weekly"))
  row.shape.height = 0
  assert.deepEqual(lookup().annotations, [])
  assert.equal(lookup().citations.length, 1)
})

test("aggregate summaries distinguish occupied bins from retained observations", () => {
  const page = scene(0, 512, data, 2, "aggregate")
  page.evidence.scope = "occupied bins"
  page.evidence.observations = { retained: 240, counted: 230, omitted: 10 }
  page.evidence.presentation = { geometry: "committed-target", paused: true, presentedRevision: 1 }
  page.table.rows[0].details = { bin: { aggregation: "sum", count: 12, dimensions: [{ field: "Region", label: "East" }] } }
  const overview = answerChart(page, request({ kind: "overview" }))
  assert.match(overview.text, /4 occupied bins.*240 retained observations, 230 were counted and 10 were omitted/)
  assert.deepEqual(overview.evidence.observations, page.evidence.observations)
  const lookup = answerChart(page, request({ kind: "lookup", id: "1" }))
  assert.deepEqual(lookup.table.rows[0].details, page.table.rows[0].details)
  assert.deepEqual(lookup.evidence.presentation, page.evidence.presentation)
  page.evidence.presentation.presentedRevision = 3
  assert.equal(verifyChartAnswer(lookup, page, "weekly"), false)
  page.evidence.presentation.presentedRevision = 1
  assert.equal(overview.chart.axes.y.label, "occupied bins")
  page.evidence.observations.omitted = 11
  assert.equal(verifyChartAnswer(overview, page, "weekly"), false)
  assert.throws(() => answerChart(page, request({ kind: "table" })), /observation counts/)
})

test("serialized answers are replayed against the originating scene and an independent identity", () => {
  const page = scene()
  const answer = answerChart(page, request({ kind: "extreme", operation: "min", column: 1 }))
  const wire = JSON.parse(JSON.stringify(answer))
  assert.equal(verifyChartAnswer(wire, page, "weekly"), true)
  assert.equal(verifyChartAnswer(wire, page, "other"), false)
  assert.equal(verifyChartAnswer(wire, null, "weekly"), false)
  assert.equal(verifyChartAnswer(wire, { sourceRevision: 2 }, "weekly"), false)
  assert.equal(verifyChartAnswer(wire, scene(0,512,data,3), "weekly"), false)
  assert.equal(resolveAnswerAnnotation(wire, page, "weekly")[0].pointId, "1")
  wire.annotations[0].label = "fake"
  assert.deepEqual(resolveAnswerAnnotation(wire, page, "weekly"), [])
  assert.equal(verifyChartAnswer({ ...answer, chart: { chart: "line" } }, page, "weekly"), false)
})

test("reading paged answers checks source epochs, contiguity, budget and cancellation", async () => {
  const query = request({ kind: "extreme", operation: "max", column: 1 })
  const reads = []
  const owner = { semanticScene(offset, limit) { reads.push(offset); return scene(offset, limit) } }
  assert.deepEqual(await observeChartAnswer(owner, query, { pageSize: 1 }), answerChart(scene(), query))
  assert.deepEqual(reads, [0, 1, 2, 3])
  const limited = await observeChartAnswer(owner, query, { pageSize: 1, maxRows: 3 })
  assert.equal(limited.status, "incomplete")
  assert.equal(limited.coverage.observedRows, 3)
  const lookup = await observeChartAnswer(owner, request({ kind: "lookup", id: 1 }), { pageSize: 1 })
  assert.equal(lookup.coverage.observedRows, 2)
  assert.equal(lookup.status, "answered")
  const revised = { semanticScene: (offset, limit) => scene(offset, limit, data, offset ? 3 : 2) }
  assert.equal((await observeChartAnswer(revised, query, { pageSize: 2 })).status, "stale-source")
  const unversioned = { semanticScene: (offset, limit) => scene(offset, limit, data, null) }
  assert.equal((await observeChartAnswer(unversioned, query, { pageSize: 2 })).status, "incomplete")
  let generation = 1
  const replacement = { state: () => ({ generation }),
    semanticScene: (offset, limit) => { if (offset) generation++; return scene(offset, limit) } }
  assert.equal((await observeChartAnswer(replacement, query, { pageSize: 2 })).status, "stale-source")
  const broken = { semanticScene: (offset, limit) => scene(0, limit) }
  await assert.rejects(observeChartAnswer(broken, query, { pageSize: 2 }), /page bounds/)
  const controller = new AbortController()
  controller.abort()
  await assert.rejects(observeChartAnswer(owner, query, { signal: controller.signal }), { name: "AbortError" })
})

test("a same-generation update while awaiting the final page withholds the answer and its callouts", async () => {
  for (const question of [{ kind: "lookup", id: "1" }, { kind: "extreme", column: 1, operation: "max" }]) {
    let sourceRevision = 2
    const result = await annotateChartAnswer({
      state: () => ({ generation: 7, sourceRevision }),
      semanticScene(offset, limit) {
        const page = scene(offset, limit)
        if (question.kind === "lookup" || page.table.nextOffset === null) queueMicrotask(() => sourceRevision++)
        return page
      },
      setAnswerAnnotations() { assert.fail("Presented a superseded callout") }
    }, request(question), { pageSize: 1 })
    assert.equal(result.applied, false)
    assert.equal(result.answer.status, "stale-source")
    assert.deepEqual(result.answer.citations, [])
  }
})

test("linked questions use independent sources and complete tables, or withhold every answer", async () => {
  const questions = { first: { kind: "lookup", id: 1 }, second: { kind: "table" } }
  const reads = []
  let current = true
  const reading = {
    scope: "arrivals", isCurrent: () => current, members: (_, id) => [id],
    async page(view, offset, limit) {
      reads.push([view, offset])
      const rev = view === "first" ? 6 : 4
      return { ...scene(offset, limit, data, rev), sourceGeneration: rev + 1 }
    }
  }
  const links = { reading: () => reading }
  const pending = observeLinkedAnswers(links, questions, { pageSize: 1 })
  questions.second.kind = "overview"
  const result = await pending
  assert.equal(result.status, "answered")
  assert.equal(result.scope, "arrivals")
  assert.equal(result.answers.first.source.generation, 7)
  assert.equal(result.answers.first.citations[0].id, 1)
  assert.equal(result.answers.second.source.revision, 4)
  assert.deepEqual(result.answers.second.table.rows.map(r => r.id), ["1", 1, "missing", "tie"])
  assert.deepEqual(reads, [["first", 0], ["first", 1], ["second", 0], ["second", 1], ["second", 2], ["second", 3]])
  assert.equal((await observeChartAnswer({ semanticScene: scene }, request({ kind: "table" }), { pageSize: 1 })).table.rows.length, 1)
  questions.second.kind = "table"
  assert.deepEqual(await observeLinkedAnswers(links, questions, { maxRows: 3 }), { status: "incomplete", view: "second" })
  const absent = { ...questions, second: { kind: "lookup", id: "absent" } }
  assert.deepEqual(await observeLinkedAnswers(links, absent), { status: "not-found", view: "second" })
  assert.deepEqual(await observeLinkedAnswers({ reading: () => null }, questions), { status: "stale-source" })
  await assert.rejects(observeLinkedAnswers(links, {}), /questions/)
  await assert.rejects(observeLinkedAnswers(links, { ...questions, second: { kind: "invented" } }), /question/)
  const controller = new AbortController()
  const aborted = observeLinkedAnswers(links, questions, { signal: controller.signal })
  controller.abort()
  await assert.rejects(aborted, { name: "AbortError" })
  const retired = observeLinkedAnswers(links, questions)
  current = false
  assert.deepEqual(await retired, { status: "stale-source" })
  assert.equal(result.isCurrent(), false)
})

test("reject malformed and contradictory evidence without issuing an answer", async () => {
  const q = request({ kind: "table" })
  assert.throws(() => answerChart(scene(), { ...q, question: { kind: ["overview"] } }), /question/)
  assert.throws(() => answerChart(scene(), { ...q, question: { kind: "table", limit: 9 } }), /question/)
  for (const corrupt of [
    p => { p.table.rows[0].shape.x = Infinity }, p => { p.table.nextOffset = 0 },
    p => { p.table.rows[2].rowIndex = 0 }, p => { p.table.rows[0].id = 1 },
    p => { p.table.rows[0].cells[1] = NaN }, p => { p.table.rows[1] = null },
    p => { p.evidence.drawnRowCount = 1; p.evidence.omittedRowCount = 3 }
  ]) {
    const page = scene()
    corrupt(page)
    assert.throws(() => answerChart(page, q), /Invalid semantic scene/)
  }
  const duplicate = { semanticScene(offset, limit) {
    const p = scene(offset, limit)
    if (offset === 2) p.table.rows[0].id = "1"
    return p
  } }
  await assert.rejects(observeChartAnswer(duplicate, request({ kind: "extreme", operation: "min", column: 1 }), { pageSize: 2 }), /Duplicate source ID/)
})

test("paused answers cite the committed generation and reject mixed or replaced pages", async () => {
  const owner = {
    state: () => ({ generation: 0 }),
    semanticScene: (offset, limit) => ({ ...scene(offset, limit), sourceGeneration: offset ? 2 : 1 })
  }
  const query = request({ kind: "lookup", id: "1" })
  const first = await observeChartAnswer(owner, query)
  assert.equal(first.source.generation, 1)
  const page = owner.semanticScene()
  assert.ok(verifyChartAnswer(first, page, "weekly"))
  assert.ok(verifyChartAnswer(first, page, { id: "weekly" }))
  assert.ok(!verifyChartAnswer(first, page, { id: "weekly", generation: 0 }))
  page.sourceGeneration = 2
  assert.ok(!verifyChartAnswer(first, page, { id: "weekly", generation: 1 }))
  const extreme = request({ kind: "extreme", operation: "max", column: 1 })
  assert.equal((await observeChartAnswer(owner, extreme, { pageSize: 2 })).status, "stale-source")
  page.sourceGeneration = -1
  assert.throws(() => answerChart(page, query), /source generation/)
})

test("a revision changing between observation and presentation leaves the answer unapplied", async () => {
  let revisionAtPresentation = 3
  const owner = { semanticScene: () => scene(), setAnswerAnnotations(notes, expectedRevision) {
    assert.equal(notes[0].pointId, "1")
    return Promise.resolve(expectedRevision === revisionAtPresentation)
  } }
  const query = request({ kind: "lookup", id: "1" })
  assert.equal((await annotateChartAnswer(owner, query)).applied, false)
  revisionAtPresentation = 2
  assert.equal((await annotateChartAnswer(owner, query)).applied, true)
})

test("a window's threshold answer uses its contributor range and identifies the revision", async () => {
  const page = scene(0, 4)
  const window = { start: 0, end: 10, count: 2, partial: true, sampleRange: { minimum: 0, maximum: 10 } }
  page.table.rows[1].details = { window }
  page.evidence.presentation = { geometry: "committed-target", presentedRevision: 1, paused: true }
  const ask = (quantifier, threshold) => request({ kind: "window-threshold", id: 1, threshold, quantifier })
  for (const [mode, threshold, expected] of [["any", 9, true], ["any", 10, false], ["all", -1, true], ["all", 0, false]]) {
    const answer = answerChart(page, ask(mode, threshold))
    assert.equal(answer.status, "answered")
    assert.deepEqual(answer.threshold, { exceeded: expected, window })
    assert.equal(answer.citations[0].id, 1)
    assert.equal(answer.evidence.presentation.presentedRevision, 1)
    assert.ok(verifyChartAnswer(answer, page, "weekly"))
  }
  assert.equal(answerChart(page, { ...ask("any", 8), expectedRevision: 3 }).status, "stale-source")
  assert.equal(answerChart(page, request({ ...ask("any", 8).question, id: "1" })).status, "incomplete")
  assert.throws(() => answerChart(page, ask("any", Infinity)), TypeError)
  assert.throws(() => answerChart(page, ask("sometimes", 0)), TypeError)
  const query = ask("any", 8)
  const paged = { semanticScene(offset, limit) {
    const chunk = scene(offset, limit)
    for (const row of chunk.table.rows) if (row.id === 1) row.details = { window }
    return chunk
  } }
  assert.equal((await observeChartAnswer(paged, query, { pageSize: 1, maxRows: 1 })).status, "incomplete")
  const found = await observeChartAnswer(paged, query, { pageSize: 1, maxRows: 2 })
  assert.equal(found.threshold.exceeded, true)
  assert.equal(found.coverage.complete, false)
  const original = answerChart(page, query)
  window.sampleRange = { minimum: 5, maximum: 5 }
  assert.equal(verifyChartAnswer(original, page, "weekly"), false)
  delete window.sampleRange
  assert.equal(answerChart(page, query).status, "incomplete")
  for (const bad of [null, { minimum: 3, maximum: 2 }, { minimum: -Infinity, maximum: 2 }]) {
    window.sampleRange = bad
    assert.throws(() => answerChart(page, query), /window sample range/)
  }
})

test("a rewired or reparented reading invalidates a citation even if its value and position stay fixed", () => {
  const page = scene(0, 1, [{ id: "A", cells: ["Store", 4] }], 2, "layout")
  const sourceId = "stores"
  const q = { sourceId, question: { kind: "lookup", id: "A" } }
  const row = page.table.rows[0]
  row.details = { relationships: { kind: "hierarchy", ancestors: ["All", "North"], children: [] } }
  const before = answerChart(page, q)
  assert.equal(verifyChartAnswer(before, page, sourceId), true)
  row.details.relationships.ancestors[1] = "South"
  assert.equal(verifyChartAnswer(before, page, sourceId), false)
  assert.deepEqual(before.citations[0].relationships.ancestors, ["All", "North"])
  row.details.relationships.ancestors.push("A")
  assert.throws(() => answerChart(page, q), /hierarchy references/)
  const edge = { id: "ab", source: "A", target: "B", value: 5 }
  row.details = { relationships: { kind: "node", id: "A", links: [edge] } }
  const graph = answerChart(page, q)
  assert.match(graph.text, /A → B/)
  edge.target = "C"
  assert.equal(verifyChartAnswer(graph, page, sourceId), false)
  edge.source = "B"
  assert.throws(() => answerChart(page, q), /incident links/)
})

test("a request can pin the dataset it is looking at, beyond the revision number", async () => {
  const query = { ...request({ kind: "lookup", id: "1" }), expectedRevision: 2 }
  const page = scene()
  // A one-shot report has no generation to compare, so a pinned request cannot be confirmed.
  assert.equal(answerChart(page, { ...query, expectedGeneration: 0 }).status, "stale-source")
  page.sourceGeneration = 4
  assert.equal(answerChart(page, { ...query, expectedGeneration: 4 }).status, "answered")
  assert.equal(answerChart(page, { ...query, expectedGeneration: 3 }).status, "stale-source")
  for (const bad of [-1, 1.5, "4", null]) {
    assert.throws(() => answerChart(page, { ...query, expectedGeneration: bad }), /expected generation/)
  }
  // The drawing is paused on generation 3. The rows already come from its
  // replacement, which happens to stand at the same revision number.
  const paused = { state: () => ({ generation: 3 }), semanticScene: () => ({ ...scene(), sourceGeneration: 4 }) }
  const unpinned = await observeChartAnswer(paused, query)
  assert.deepEqual([unpinned.status, unpinned.source.generation], ["answered", 4])
  const pinned = await observeChartAnswer(paused, { ...query, expectedGeneration: 3 })
  assert.deepEqual([pinned.status, pinned.source.generation, pinned.annotations], ["stale-source", 4, []])
  let reads = 0
  const counted = { state: paused.state, semanticScene(offset, limit) { reads++; return { ...scene(offset, limit), sourceGeneration: 4 } } }
  const extreme = { ...request({ kind: "extreme", column: 1, operation: "max" }), expectedGeneration: 3 }
  assert.equal((await observeChartAnswer(counted, extreme, { pageSize: 1 })).status, "stale-source")
  assert.equal(reads, 1)
})

test("an answer reaches the chart with its generation, and only when the question was answered", async () => {
  const calls = []
  const owner = { state: () => ({ generation: 6 }),
    semanticScene: (offset, limit) => ({ ...scene(offset, limit), sourceGeneration: 6 }),
    setAnswerAnnotations(...args) { calls.push(args); return Promise.resolve(true) } }
  const found = await annotateChartAnswer(owner, request({ kind: "lookup", id: "1" }))
  assert.equal(found.applied, true)
  assert.deepEqual(calls.map(([notes, revision, generation]) => [notes.length, revision, generation]), [[1, 2, 6]])
  // A question with no answer leaves the previous callout on the chart.
  for (const question of [{ kind: "lookup", id: "absent" }, { kind: "compare", column: 1, left: "1", right: "missing" }]) {
    const unanswered = await annotateChartAnswer(owner, request(question))
    assert.notEqual(unanswered.answer.status, "answered")
    assert.equal(unanswered.applied, false)
  }
  assert.equal(calls.length, 1)
  const stale = await annotateChartAnswer(owner, { ...request({ kind: "lookup", id: "1" }), expectedGeneration: 5 })
  assert.deepEqual([stale.answer.status, stale.applied, calls.length], ["stale-source", false, 1])
  // An answered question about an undrawn row clears the layer: it is the latest answer and has no anchor.
  const undrawn = await annotateChartAnswer(owner, request({ kind: "lookup", id: "missing" }))
  assert.deepEqual([undrawn.applied, calls.at(-1)[0]], [true, []])
  // A source with no generation passes none.
  const plain = { semanticScene: () => scene(), setAnswerAnnotations(...args) { calls.push(args); return Promise.resolve(true) } }
  await annotateChartAnswer(plain, request({ kind: "lookup", id: "1" }))
  assert.equal(calls.at(-1)[2], undefined)
})

test("an answer observed over several pages verifies against those pages", async () => {
  const owner = { semanticScene: (offset, limit) => scene(offset, limit) }
  const query = request({ kind: "lookup", id: "tie" })
  const first = await observeChartAnswer(owner, query, { pageSize: 2 })
  assert.deepEqual([first.status, first.coverage.observedRows, first.citations[0].rowIndex], ["answered", 4, 3])
  const pages = [scene(0, 2), scene(2, 2)]
  assert.equal(verifyChartAnswer(first, pages, "weekly"), true)
  assert.deepEqual(resolveAnswerAnnotation(first, pages, "weekly"), first.annotations)
  // One page of it is a different observation, and so is the same rows in one read.
  assert.equal(verifyChartAnswer(first, pages[0], "weekly"), false)
  assert.equal(verifyChartAnswer(first, [pages[1], pages[0]], "weekly"), false)
  assert.equal(verifyChartAnswer(first, [pages[0], pages[0]], "weekly"), false)
  assert.equal(verifyChartAnswer(first, [], "weekly"), false)
  assert.equal(verifyChartAnswer(first, [scene(0, 4)], "weekly"), true)
  const moved = scene(2, 2)
  // Each page fits the reported total on its own. Together the pages
  // claim four drawn rows while the evidence says there are only three.
  const inconsistent = scene(2, 2)
  inconsistent.table.rows[0].shape = { kind: "point", x: 2, y: 0, radius: 2 }
  assert.equal(verifyChartAnswer(first, [pages[0], inconsistent], "weekly"), false)
  moved.table.rows[1].cells[1] = 8
  moved.table.rows[1].shape.y = 8
  assert.equal(verifyChartAnswer(first, [pages[0], moved], "weekly"), false)
  const later = scene(2, 2, data, 3)
  assert.equal(verifyChartAnswer(first, [pages[0], later], "weekly"), false)
  // A whole-table extreme read in pages of one row.
  const extreme = await observeChartAnswer(owner, request({ kind: "extreme", column: 1, operation: "max" }), { pageSize: 1 })
  assert.equal(extreme.coverage.complete, true)
  assert.equal(verifyChartAnswer(extreme, [0, 1, 2, 3].map(offset => scene(offset, 1)), "weekly"), true)
})

test("an extreme cites every tied row up to a bound and says which rows were compared", () => {
  const q = request({ kind: "extreme", column: 1, operation: "max" })
  const max = answerChart(scene(), q)
  assert.deepEqual(max.citations.map(c => c.id), [1, "tie"])
  assert.deepEqual(max.table.rows.map(row => row.id), [1, "tie"])
  // One callout, on the first of them, and the answer chart shows that row.
  assert.deepEqual(max.annotations.map(note => note.pointId), [1])
  assert.equal(max.chart.rows.length, 1)
  assert.doesNotMatch(max.text, /are cited/)
  const many = Array.from({ length: 11 }, (_, i) => ({ id: "r" + i, cells: [i, 5] }))
  const crowded = answerChart(scene(0, 512, many), q)
  assert.equal(crowded.extreme.tiedRows, 11)
  assert.equal(crowded.citations.length, 8)
  assert.match(crowded.text, /11 rows share this value\. The first 8 are cited\.$/)
  assert.equal(verifyChartAnswer(crowded, scene(0, 512, many), "weekly"), true)
  const later = answerChart(scene(0, 512, [...many, ...data]), q)
  assert.equal(later.extreme.tiedRows, 2)
  assert.deepEqual(later.citations.map(c => c.id), [1, "tie"])
  // "missing" has x = 99 and no position. A layout that leaves it out must not
  // claim the maximum over every anchor.
  const layout = scene(0, 512, data, 2, "layout")
  layout.evidence.scope = "node anchors"
  const x = answerChart(layout, request({ kind: "extreme", column: 0, operation: "max" }))
  assert.equal(x.extreme.value, 3)
  assert.match(x.text, /^Maximum x among positioned node anchors: 3/)
  assert.match(answerChart(layout, q).text, /among node anchors/)
})
