import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { withPackedBrowser } from "./packed-browser-consumer.mjs"

// Window property shared between the page.evaluate callbacks.
/* global charts */

const pkg = "@semiotic-experiment/chart-feeds"
const graph = JSON.parse(readFileSync("fixtures/network-author/families.json"))[0].input
const recipe = JSON.parse(readFileSync("fixtures/physics/review.json"))[0].source
await withPackedBrowser(process.argv[2], async ({ page, wasmRequests }) => {
  await page.evaluate(async pkg => {
    const charts = await import(pkg)
    window.charts = { ...charts, mountWaterfall: (host, request, options) => charts.mountWaterfall(host, request, { ...options, renderer: "svg" }) }
  }, pkg)
  assert.equal(wasmRequests.length, 0)
  const traced = await page.evaluate(async () => {
    const chart = await charts.createCountChart({ chart: "histogram", idField: "id", categoryField: "team",
      x: { start: 0, step: 1, bins: 2 }, valueField: "amount", aggregation: "mean", capacity: 513,
      data: [{ id: 1, x: 1, amount: 3, team: "A" }, { id: "zero", x: 1, amount: 0 },
        { id: "1", x: 1, amount: -9, team: "A" }, { id: "low", x: -1, amount: 5 },
        { id: "pending", x: 0, amount: null }] })
    try {
      const read = () => chart.binTrace({ unit: "USD" })
      const first = read()
      const frame = chart.contributorFrame()
      let invalid
      try { chart.binTrace({ unit: " " }) } catch (error) { invalid = error.message }
      chart.push([])
      const next = read()
      next.groups[0].dimensions[0].lower = -20
      next.groups[1].sourceIds.length = 0
      const reread = read()
      chart.clear()
      const empty = read()
      chart.reset(Array.from({ length: 513 }, (_, id) => ({ id, x: 0, team: String(id), amount: id })))
      const complete = read()
      return { first, frame, invalid, revision: next.revision, reread, empty,
        last: complete.groups.at(-1), length: complete.groups.length, page: chart.observationPage(512, 1) }
    } finally { chart.dispose() }
  })
  const { first, frame } = traced
  assert.match(traced.invalid, /unit/)
  assert.deepEqual(traced.reread, { ...first, revision: 1 })
  assert.deepEqual([first.revision, traced.revision, traced.empty.revision], [0, 1, 2])
  assert.deepEqual([first.unit, first.component, first.aggregate], ["USD", "Histogram", "mean"])
  assert.deepEqual(first.groups.map(g => ({ id: g.markId, members: g.sourceIds })), frame.marks)
  assert.deepEqual(first.groups.map(g => [g.group.category, g.value, g.meanDivisor, g.dimensions[0].lower]),
    [[null, 0, 1, 1], ["A", -3, 2, 1]])
  assert.deepEqual(first.inputs.map(r => [r.sourceId, r.value, r.markId ?? r.omission]), [
    [1, 3, frame.marks[1].id], ["zero", 0, frame.marks[0].id], ["1", -9, frame.marks[1].id],
    ["low", 5, "outsideBins"], ["pending", null, "missingValue"]
  ])
  assert.deepEqual([traced.empty.inputs, traced.empty.groups], [[], []])
  assert.equal(traced.length, 513)
  assert.equal(traced.last.markId, traced.page.rows[0].id)
  const results = await page.evaluate(async ({ graph, recipe }) => {
    const { createCountChart, createNetworkChart, createPhysicsChart } = window.charts
    const config = { chart: "histogram", capacity: 2, x: { start: 0, step: 1, bins: 3 } }
    const [a, b] = await Promise.all([createCountChart(config), createCountChart({ ...config, data: [{ x: 1 }] })])
    const one = a.push([{ x: 0 }, { x: 1 }])
    const after = a.push({ x: null })
    const stayed = b.snapshot().counts
    a.dispose()
    b.dispose()
    const { nodes, edges, ...opts } = graph
    const g = await createNetworkChart(opts)
    const network = g.push({ nodes, edges })
    const p = await createPhysicsChart(recipe)
    const physical = p.snapshot()
    p.dispose()
    g.dispose()
    return { one, after, stayed, kind: network.kind, bodies: physical.projection.request.bodies.length }
  }, { graph, recipe })
  assert.deepEqual(results.one.changes, [[0, 1], [1, 1]])
  assert.deepEqual(results.after.changes, [[0, 0]])
  assert.equal(results.after.omitted, 1)
  assert.deepEqual(results.stayed, [0, 1, 0])
  assert.equal(results.kind, graph.kind)
  assert.ok(results.bodies > 0)
  assert.deepEqual(wasmRequests.map(r => r.file.split("/").at(-1)).sort(), ["count-feed.wasm", "network-author.wasm", "physics-feed.wasm"])
  const waterfall = await page.evaluate(async () => {
    const request = { animation: false, capacity: 2, xField: "phase", valueField: "amount", initialValue: 100 }
    const host = document.getElementById("first")
    const chart = await charts.mountWaterfall(host, { ...request, data: [{phase: "Opening", amount: 10}] })
    try {
      chart.push({phase: "Sales", amount: 25})
      let rejected = false
      try { chart.push([{phase: "ignored", amount: 2}, {id: null, amount: 7}]) } catch { rejected = true }
      const next = chart.push({phase: "Costs", amount: -5})
      return { rejected, ids: next.rows.map(row => row.id), baseline: next.baseline,
        labels: [...host.querySelectorAll("tbody tr")].map(tr => [...tr.cells].map(td => td.textContent)) }
    } finally { chart.dispose() }
  })
  assert.deepEqual(waterfall, { rejected: true, ids: ["step-2", "step-3"], baseline: 110,
    labels: [["Sales", "25", "110", "135"], ["Costs", "-5", "135", "130"]] })
  // A waterfall has no setting an aim chooses. It reports the readings its
  // steps carry as fixed and the rest as absent, and draws the same chart.
  const intended = await page.evaluate(async () => {
    const request = { animation: false, xField: "phase", valueField: "amount", data: [{phase: "Opening", amount: 10}, {phase: "Sales", amount: 25}] }
    const host = document.getElementById("first")
    const marks = () => [...host.querySelectorAll("rect[data-source-id]")].map(node => ["x", "y", "width", "height"].map(key => node.getAttribute(key)))
    const plain = await charts.mountWaterfall(host, request)
    const drawn = marks(), unreported = plain.intent === undefined
    plain.dispose()
    const chart = await charts.mountWaterfall(host, { ...request, intent: { priorities: ["sequences", "parts"] } })
    try {
      return { unreported, same: JSON.stringify(marks()) === JSON.stringify(drawn),
        aims: chart.intent.aims.map(aim => [aim.aim, aim.status]) }
    } finally { chart.dispose() }
  })
  assert.deepEqual(intended, { unreported: true, same: true, aims: [["sequences", "fixed"], ["parts", "absent"]] })
  await page.emulateMedia({ reducedMotion: "reduce" })
  const observations = await page.evaluate(async () => {
    const host = document.getElementById("first")
    const chart = await charts.mountWaterfall(host, { x: "time", capacity: 2, initialValue: 100 })
    function read() {
      const page = chart.semanticScene()
      const native = chart.snapshot()
      const painted = [...host.querySelectorAll("rect[data-source-id]")].map(node => ({
        id: node.dataset.sourceId, shape: { kind: "rect", ...Object.fromEntries(["x", "y", "width", "height"]
          .map(key => [key, Number(node.getAttribute(key))])) }
      }))
      return { page, native, painted }
    }
    try {
      const empty = read()
      chart.push([{ id: "opening", time: 8, value: 10 }, { id: "unreported", time: 9, value: null }])
      const initial = read()
      chart.animation.setPaused(true)
      chart.push({ id: "costs", time: 10, value: -3 })
      const paused = read()
      chart.animation.setPaused(false)
      const resumed = read()
      chart.push([])
      const noop = read()
      const clipped = await charts.mountWaterfall(host, { gap: 2000,
        data: [{ id: "complete", value: -4 }, { id: "unknown", value: null }], animation: false })
      try { return { empty, initial, paused, resumed, noop, clipped: clipped.semanticScene() } }
      finally { clipped.dispose() }
    } finally { chart.dispose() }
  })
  for (const [stage, reading] of Object.entries(observations)) {
    if (stage === "clipped") continue
    const { native, page, painted } = reading
    assert.equal(page.sourceRevision, native.revision)
    assert.equal(page.evidence.scope, "retained changes")
    assert.deepEqual(page.table.rows.map(row => [row.id, ...row.cells]), native.rows.map(row => [row.id, row.time, row.value]))
    const targets = page.table.rows.filter(row => row.shape).map(({ id, shape }) => ({ id, shape }))
    assert.deepEqual(targets, native.marks.map(({ id, x, y, width, height }) => ({ id, shape: { kind: "rect", x, y, width, height } })))
    if (stage !== "paused") {
      assert.deepEqual(painted, targets)
      assert.equal(page.evidence.presentation.presentedRevision, page.sourceRevision)
    }
  }
  assert.deepEqual(observations.initial.page.table.rows[0].details.change, { before: 100, after: 110 })
  assert.deepEqual(observations.initial.page.table.rows[1].missing, ["value"])
  assert.deepEqual(observations.paused.page.table.rows[1].details.change, { before: 110, after: 107 })
  assert.deepEqual(observations.paused.painted, observations.initial.painted)
  assert.equal(observations.paused.page.evidence.presentation.presentedRevision, observations.initial.page.sourceRevision)
  assert.equal(observations.paused.page.evidence.presentation.paused, true)
  assert.deepEqual(observations.clipped.table.rows.map(row => [row.cells[1], row.missing, row.shape]), [[-4, [], null], [null, ["value"], null]])
  // A theme colors gains and losses in Rust. A reset and the pushes after it
  // draw what a fresh mount of the same rows draws, and a reader's revision
  // never goes back.
  const themed = await page.evaluate(async () => {
    const theme = { version: 1, colors: { success: "#2d7d46", danger: "#b03a2e" } }
    const first = document.getElementById("first"), second = document.getElementById("second")
    const read = root => ({
      marks: Array.from(root.querySelectorAll("rect[data-source-id]"), node =>
        ["data-source-id", "aria-label", "x", "y", "width", "height", "fill"].map(key => node.getAttribute(key))),
      axes: root.querySelector("[data-rect-chart] svg > g[aria-hidden]").outerHTML,
      rows: Array.from(root.querySelectorAll("tbody tr"), row => Array.from(row.cells, cell => cell.textContent)),
      summary: root.querySelector("[data-rect-chart] > p").textContent })
    const rows = [{ id: "open", value: 7 }, { id: "fee", value: -2 }, { id: "sale", value: 4 }]
    const request = { capacity: 4, initialValue: 10, theme, animation: false }
    const live = await charts.mountWaterfall(first, { ...request, data: [{ id: "old", value: 1 }] })
    const fresh = await charts.mountWaterfall(second, { ...request, data: rows })
    try {
      const opened = live.snapshot().revision
      live.push({ id: "older", value: -1 })
      const reset = await live.reset(rows.slice(0, 2))
      live.push(rows[2])
      const refused = await live.reset([{ id: null, value: 1 }]).then(() => false, () => true)
      return { live: read(first), fresh: read(second), refused, ids: live.snapshot().rows.map(row => row.id),
        revisions: [opened, reset.revision, live.snapshot().revision, live.semanticScene().sourceRevision],
        tables: [live.semanticScene().table, fresh.semanticScene().table] }
    } finally { live.dispose(); fresh.dispose() }
  })
  assert.deepEqual(themed.live, themed.fresh)
  assert.deepEqual(themed.tables[0], themed.tables[1])
  assert.deepEqual(themed.live.marks.map(mark => [mark[0], mark[6]]), [["open", "#2d7d46"], ["fee", "#b03a2e"], ["sale", "#2d7d46"]])
  assert.ok(!themed.live.axes.includes("currentColor"))
  assert.deepEqual(themed.ids, ["open", "fee", "sale"])
  assert.ok(themed.refused, "a refused reset leaves the chart as it was")
  const [opened, reset, pushed, read] = themed.revisions
  assert.ok(opened < reset && reset < pushed && pushed === read, "a reset never takes a reader's revision back")
  // A waterfall has the keys, the single tab stop and the tooltip of every chart.
  await page.evaluate(async () => {
    window.fall = await charts.mountWaterfall(document.getElementById("first"),
      { data: [{ id: "open", value: 7 }, { id: "fee", value: -2 }, { id: "sale", value: 4 }], animation: false })
    document.querySelector('#first rect[data-source-id="open"]').focus()
  })
  const fall = () => page.evaluate(() => ({
    focused: document.activeElement.getAttribute("data-source-id"),
    label: document.activeElement.getAttribute("aria-label"),
    stops: Array.from(document.querySelectorAll("#first rect[data-source-id]"), node => node.getAttribute("tabindex")).join(" "),
    tip: document.querySelector('#first [role="tooltip"]:not([hidden])')?.textContent ?? null }))
  await page.keyboard.press("ArrowRight")
  const second = await fall()
  assert.deepEqual([second.focused, second.stops, second.tip], ["fee", "-1 0 -1", second.label])
  assert.match(second.label, /-2/)
  await page.keyboard.press("End")
  assert.deepEqual([(await fall()).focused, (await fall()).stops], ["sale", "-1 -1 0"])
  await page.keyboard.press("PageUp")
  assert.equal((await fall()).focused, "open")
  // Escape closes a hover tooltip wherever focus is.
  await page.evaluate(() => document.activeElement.blur())
  await page.locator('#first rect[data-source-id="sale"]').hover()
  assert.match((await fall()).tip ?? "", /4/)
  await page.keyboard.press("Escape")
  assert.equal((await fall()).tip, null)
  await page.mouse.move(0, 0)
  // A reset that a disposal overtakes is an abort, which no adapter reports.
  assert.equal(await page.evaluate(() => {
    const pending = window.fall.reset([{ id: "late", value: 1 }])
    window.fall.dispose()
    return pending.then(() => "resolved", error => error.name)
  }), "AbortError")
  assert.equal(wasmRequests.filter(request => request.file.endsWith("rect-view.wasm")).length, 1,
    "every histogram, heatmap and waterfall shares one compiled presentation module")
}, pkg)
console.log("Installed chart-feeds tarball lazily loads one shared module per family with private chart state.")
