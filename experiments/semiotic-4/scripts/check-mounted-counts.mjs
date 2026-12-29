import assert from "node:assert/strict"
import { assertBesideTooltip, checkResizeWrites, withPackedBrowser } from "./packed-browser-consumer.mjs"

// Window properties shared between the page.evaluate callbacks.
/* global chart, mountHeatmap, mountHistogram, original, originalRow, focused, intervalId, intervalRow */

const [tarball] = process.argv.slice(2)
assert.ok(tarball, "Expected the installed chart-feeds tarball")
const pkg = "@semiotic-experiment/chart-feeds"
await withPackedBrowser(tarball, async ({ page, browserEngine }) => {
  const assertDeferredPaint = await checkResizeWrites(page)
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.evaluate(async pkg => {
    const api = await import(pkg)
    // Check keyed SVG elements, native attributes and the SVG roving tab stop.
    window.mountHistogram = (host, request, options) => api.mountHistogram(host, request, { ...options, renderer: "svg" })
    window.mountHeatmap = (host, request, options) => api.mountHeatmap(host, request, { ...options, renderer: "svg" })
    const x = { start: 0, step: 1, bins: 4 }
    window.chart = await mountHistogram(document.querySelector("main"), {
      x, capacity: 4, data: [{ x: 0 }, { x: 0 }, { x: 1 }], title: "Wait times",
      description: "Observations in four one-minute bins.", plot: { width: 340, height: 120 }
    })
    if (!chart.animation) throw Error("Expected default push animation")
    window.original = document.querySelector('rect[data-source-id="bin:1"]')
    window.originalRow = document.querySelector('tr[data-source-id="bin:1"]')
  }, pkg)
  const rect = id => page.locator('rect[data-source-id="' + id + '"]')
  const tip = page.getByRole("tooltip")
  async function readCounts(matchPaint = true) {
    const { reading, state, painted, beyond } = await page.evaluate(() => {
      const native = chart.snapshot()
      const attrs = ["x", "y", "width", "height"]
      return { reading: chart.semanticScene(), beyond: chart.semanticScene(1000000, 1).table,
        state: { retained: native.retained, omitted: native.omitted, counted: native.counted, revision: native.revision },
        painted: [...document.querySelectorAll("main rect[data-source-id]")].map(node => [node.dataset.sourceId,
          ...attrs.map(name => Number(node.getAttribute(name)))]) }
    })
    const { revision, ...totals } = state
    assert.deepEqual(reading.evidence.observations, totals)
    assert.equal(reading.sourceRevision, revision)
    assert.equal(reading.evidence.sourceRowCount, reading.table.totalRows)
    assert.deepEqual([beyond.offset, beyond.nextOffset, beyond.rows], [reading.table.totalRows, null, []])
    const { rows } = reading.table
    assert.equal(rows.reduce((n, row) => n + row.details.bin.count, 0), totals.counted)
    assert.equal(reading.evidence.presentation.geometry, "committed-target")
    if (matchPaint) {
      assert.deepEqual(rows.map(({ id, shape }) => [id, shape.x, shape.y, shape.width, shape.height]), painted)
      assert.equal(reading.evidence.presentation.presentedRevision, revision)
    }
    return reading
  }
  assert.deepEqual((await readCounts()).table.rows.map(r => r.cells), [["[0, 1)", 2], ["[1, 2)", 1]])
  assert.deepEqual(await rect("bin:0").getAttribute("height"), "120")
  assert.deepEqual(await rect("bin:1").getAttribute("height"), "60")
  assert.match(await page.locator("svg desc").textContent(), /four one-minute bins/)
  await rect("bin:1").hover()
  assert.match(await tip.innerText(), /X \[1, 2\), Count 1/)
  await page.mouse.move(1, 1)
  await rect("bin:1").focus()
  await page.evaluate(async () => {
    document.querySelector("main").style.width = "230px"
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  })
  await assertDeferredPaint()
  const bounds = await page.locator('[role="tooltip"]').evaluate(node => {
    const outer = node.parentElement.getBoundingClientRect(), tip = node.getBoundingClientRect()
    return tip.left >= outer.left && tip.right <= outer.right + 1 && tip.top >= outer.top
  })
  assert.ok(bounds, "resizing keeps the focused bin's tooltip inside the plot")
  await rect("bin:1").blur()
  await rect("bin:1").hover()
  assert.match(await tip.innerText(), /Count 1/)
  await page.keyboard.press("Escape")
  assert.equal(await tip.count(), 0)
  await page.mouse.move(0, 0)
  await rect("bin:1").focus()
  assert.match(await tip.innerText(), /Count 1/)
  const update = await page.evaluate(() => {
    const receipt = chart.push({ x: 1 })
    return { changes: receipt.changes, sameMark: original === document.activeElement,
      sameRow: originalRow === document.querySelector('tr[data-source-id="bin:1"]'), transfer: chart.animation.lastTransfer }
  })
  assert.deepEqual(update.changes, [[1, 2]])
  assert.ok(update.sameMark && update.sameRow, "the focused bin and its accessible row survive a push")
  assert.deepEqual([update.transfer.operation, update.transfer.rows], ["patch", 1])
  assert.match(await tip.innerText(), /Count 2/)
  assert.equal(await rect("bin:1").getAttribute("height"), "120")
  assert.match(await page.locator("[data-animation-status]").textContent(), /1 updated/)
  await page.evaluate(() => { chart.animation.setPaused(true); chart.reset([{ x: 3 }]) })
  assert.equal(await rect("bin:3").count(), 0, "pausing freezes the presented bins")
  const paused = await readCounts(false)
  assert.ok(paused.evidence.presentation.paused && paused.evidence.presentation.presentedRevision < paused.sourceRevision)
  assert.deepEqual(paused.table.rows.map(row => row.cells), [["[3, 4)", 1]])
  await page.evaluate(() => chart.animation.setPaused(false))
  assert.equal(await rect("bin:3").count(), 1)
  assert.deepEqual((await readCounts()).table.rows, paused.table.rows)
  assert.equal(await rect("bin:1").count(), 0)
  assert.equal(await tip.count(), 0)
  await page.evaluate(() => chart.clear())
  assert.equal((await readCounts()).evidence.status, "empty")
  assert.equal(await page.locator("tbody tr").count(), 0)
  await page.evaluate(() => { chart.dispose(); document.querySelector("main").style.width = "" })
  assert.equal(await page.locator("#keep").count(), 1)

  // Aggregated cells retain their own native value even when a replacement preserves occupancy.
  await page.evaluate(async () => {
    const axis = { start: 0, step: 1, bins: 2 }
    window.chart = await mountHeatmap(document.querySelector("main"), {
      x: axis, y: axis, xField: "day", yField: "station", valueField: "delay", aggregation: "mean",
      capacity: 3, data: [{ day: 1, station: 0, delay: -6 }, { day: 1, station: 0, delay: 2 }, { day: 0, station: 1, delay: 8 }]
    }, { animation: false })
  })
  assert.equal(await page.evaluate(() => chart.animation === undefined), true)
  const initialMean = (await readCounts()).table.rows.find(row => row.id === "bin:1")
  assert.deepEqual(initialMean.details.bin, { aggregation: "mean", count: 2,
    dimensions: [{ field: "day", label: "≥ 1" }, { field: "station", label: "[0, 1)" }] })
  assert.deepEqual(initialMean.cells, ["≥ 1 · [0, 1)", -2])
  await rect("bin:1").hover()
  assert.match(await tip.innerText(), /day ≥ 1, station \[0, 1\), Count 2, Mean of delay -2/)
  const oldColor = await rect("bin:1").getAttribute("fill")
  await page.evaluate(() => chart.push({ day: 10, station: 0, delay: 6 }))
  assert.equal((await readCounts()).table.rows.find(r => r.id === "bin:1").cells[1], 4)
  assert.match(await tip.innerText(), /Count 2, Mean of delay 4/)
  assert.notEqual(await rect("bin:1").getAttribute("fill"), oldColor)
  await page.locator("summary").click()
  assert.match(await page.locator("table").innerText(), /Mean of delay/)
  const unchanged = await page.evaluate(() => {
    const before = JSON.stringify(chart.snapshot())
    try { chart.push({ day: "invalid", station: 1, delay: 2 }) }
    catch { return before === JSON.stringify(chart.snapshot()) }
    return false
  })
  assert.ok(unchanged)
  await page.evaluate(() => chart.push({ day: null, station: 0, delay: 12 }))
  assert.deepEqual((await readCounts()).evidence.observations, { retained: 3, counted: 2, omitted: 1 })
  await page.evaluate(() => chart.dispose())

  // A corrected order can join an occupied cell even when a different
  // contributor leaves that cell and the count remains unchanged.
  const membership = await page.evaluate(async () => {
    const data = [{ id: "sale", day: "Mon", items: 2 }, { id: "gift", day: "Mon", items: 2 },
      { id: "refund", day: "Tue", items: 2 }, { id: "other", day: "Sun", items: 1 }]
    const owner = await mountHeatmap(document.querySelector("main"), { data, idField: "id", aggregation: "count",
      xField: "day", x: { categories: ["Mon", "Tue"] }, yField: "items", y: { start: 1, step: 2, bins: 2 }
    }, { animation: false })
    const read = () => owner.binTrace({ unit: "orders" })
    try {
      const before = read()
      const corrected = [data[0], { ...data[1], day: "Tue" }, { ...data[2], day: "Mon" }, data[3]]
      owner.reset(corrected)
      const after = read()
      let refused
      try { owner.reset([data[1], data[1]]) } catch (error) { refused = error.message }
      return { before, after, refused, latest: read(), scene: owner.semanticScene() }
    } finally { owner.dispose() }
  })
  assert.equal(membership.refused, "duplicateContributor")
  assert.deepEqual(membership.latest, membership.after)
  assert.deepEqual(membership.before.groups.map(g => g.sourceIds), [["sale", "gift"], ["refund"]])
  assert.deepEqual(membership.after.groups.map(g => g.sourceIds), [["sale", "refund"], ["gift"]])
  assert.equal(membership.after.revision, membership.scene.sourceRevision)
  assert.deepEqual(membership.after.observations, membership.scene.evidence.observations)
  assert.deepEqual(membership.after.groups.map(g => [g.markId, g.value, g.count]),
    membership.scene.table.rows.map(row => [row.id, row.cells[1], row.details.bin.count]))
  assert.deepEqual(membership.after.inputs.at(-1), { sourceId: "other", value: 1, omission: "unknownX" })

  const mixed = await page.evaluate(async () => {
    const root = document.querySelector("main")
    const grid = { x: { categories: ["Mon"] }, y: { categories: ["AM"] }, capacity: 3 }
    const rows = [{x:"Mon",y:"AM"}, {x:"Mon",y:"AM",value:6}, {x:"Mon",y:"AM",value:null}, {x:"Mon",y:"AM",value:-2}]
    const pushed = await mountHeatmap(root, { ...grid, data: rows.slice(0, 2) }, {animation:false})
    const seed = pushed.snapshot()
    const omitted = pushed.push(rows[2]).omitted
    const replacement = pushed.push(rows[3])
    const state = pushed.snapshot()
    pushed.dispose()
    const reference = await mountHeatmap(root, { ...grid, data:rows }, {animation:false})
    const fresh = reference.snapshot()
    reference.dispose()
    const count = await mountHeatmap(root,{...grid,aggregation:"count",data:rows},{animation:false})
    const explicit = count.snapshot()
    count.dispose()
    return {seed:seed.values, omitted, changed:replacement.valueChanges, sameCount:replacement.changes,
      pushed:state.values, fresh:fresh.values, explicit:explicit.counts}
  })
  assert.deepEqual(mixed, {seed:[7], omitted:1, changed:[[0,4]], sameCount:[], pushed:[4], fresh:[4], explicit:[3]})

  // An interval can change slots as the trailing grid advances. Preserve its
  // focused mark and accessible row, including the original decimal bounds.
  await page.evaluate(async () => {
    window.chart=await mountHistogram(document.querySelector("main"), {
      xField:"time",x:{step:0.1,bins:3},data:[{time:0.1},{time:0.2},{time:0.3}],animation:{changes:true}
    })
    window.focused=[...document.querySelectorAll("rect[data-source-id]")].find(n=>n.getAttribute("aria-label").includes("time [0.2, 0.30000000000000004)"))
    window.intervalId=focused.dataset.sourceId
    window.intervalRow=[...document.querySelectorAll("tbody tr")].find(n=>n.dataset.sourceId===intervalId)
    focused.focus()
  })
  assert.match(await tip.innerText(), /Count 2/)
  const slid=await page.evaluate(() => {
    const update=chart.push([{time:3*0.1},{time:0.2}])
    return {first:update.axes.x.firstBin,same:focused===document.activeElement && intervalRow.isConnected,
      id:focused.dataset.sourceId, marks:chart.animation.current.marks.map(m=>m.id),
      rows:[...document.querySelectorAll("tbody tr")].map(r=>r.cells[0].textContent)}
  })
  assert.equal(slid.first,1)
  assert.ok(slid.same && slid.marks.includes(slid.id))
  assert.deepEqual(slid.rows,["[0.1, 0.2)","[0.2, 0.30000000000000004)","[0.30000000000000004, 0.4)"])
  assert.match(await tip.innerText(), /time \[0.2, 0.30000000000000004\), Count 3/)
  await page.keyboard.press("Escape")
  assert.equal(await tip.count(),0)
  await page.evaluate(() => chart.dispose())

  await page.evaluate(async () => {
    window.chart=await mountHeatmap(document.querySelector("main"), {
      x:{categories:["N"]},y:{step:1000,bins:2},data:[{x:"N",y:-1}]
    },{animation:false})
    chart.push({x:"N",y:0})
  })
  await page.locator('rect[data-source-id]').last().hover()
  assert.match(await tip.innerText(), /X N, Y \[0, 1000\)/)
  assert.deepEqual(await page.locator("tbody tr td:nth-child(2)").allTextContents(),["[-1000, 0)","[0, 1000)"])
  await page.evaluate(() => chart.dispose())

  // Category placement, signed bars, source-field naming, and static/push agreement after an automatic rebin.
  const equivalent = await page.evaluate(async () => {
    const rows = [{ t: 1, group: "A", n: 6 }, { t: 1, group: "B", n: -3 }, { t: 8, group: null, n: 0 }]
    const spec = { x: { bins: 2 }, xField: "t", categoryField: "group", categoryLayout: "grouped", aggregation: "sum", valueField: "n" }
    const first = document.querySelector("main"), second = document.querySelector("aside")
    window.chart = await mountHistogram(first, spec, { animation: false })
    chart.push(rows[0]); chart.push(rows.slice(1))
    const reference = await mountHistogram(second, { ...spec, data: rows }, { animation: false })
    const marks = root => Array.from(root.querySelectorAll("rect[data-source-id]"), node =>
      ["data-source-id", "aria-label", "x", "y", "width", "height"].map(key => node.getAttribute(key)))
    const result = { pushed: marks(first), static: marks(second), binned: chart.snapshot().counted }
    reference.dispose()
    return result
  })
  assert.deepEqual(equivalent.pushed, equivalent.static)
  assert.equal(equivalent.binned, 3)
  const a = equivalent.pushed.find(([, label]) => label.includes("group A"))
  const b = equivalent.pushed.find(([, label]) => label.includes("group B"))
  assert.ok(Number(a[2]) + Number(a[4]) <= Number(b[2]) + 1e-8, "categories align side by side within their bin")
  assert.ok(Number(a[3]) + Number(a[5]) <= Number(b[3]) + 1e-8, "negative sums extend below the zero baseline")
  assert.ok(equivalent.pushed.some(([, label]) => label.includes("Uncategorized") && label.includes("Sum of n 0")))
  await page.evaluate(() => chart.dispose())

  // Previously counted buckets are weights. Keep authored labels, category
  // stack positions, keyboard order, and focused identity after insertion.
  await page.evaluate(async () => {
    window.chart = await mountHistogram(document.querySelector("main"), {
      x: { categories: ["0–10", "10–20"] }, xField: "bucket", valueField: "count",
      categoryField: "team", data: [{ bucket: "10–20", count: 5, team: "B" }]
    }, { animation: false })
    window.focused = document.querySelector("rect[data-source-id]")
    focused.focus()
    chart.push([{ bucket: "0–10", count: 3, team: "C" }, { bucket: "10–20", count: 2, team: "A" }])
  })
  const ordered = await page.evaluate(() => {
    const marks = [...document.querySelectorAll("rect[data-source-id]")]
    const rows = [...document.querySelectorAll("tbody tr")]
    return { same: document.activeElement === focused, ids: marks.map(n => n.dataset.sourceId),
      rowIds: rows.map(n => n.dataset.sourceId), labels: marks.map(n => n.getAttribute("aria-label")),
      edges: marks.map(n => ["x","width","y","height"].map(k => Number(n.getAttribute(k)))),
      ticks: [...document.querySelectorAll("svg text")].map(n => n.textContent) }
  })
  assert.ok(ordered.same)
  assert.deepEqual(ordered.ids, ordered.rowIds)
  assert.deepEqual(ordered.labels, ["bucket 0–10, team C, Count 1, Sum of count 3",
    "bucket 10–20, team A, Count 1, Sum of count 2", "bucket 10–20, team B, Count 1, Sum of count 5"])
  assert.ok(ordered.ticks.includes("0–10") && ordered.ticks.includes("10–20"))
  const [firstStack, secondStack] = ordered.edges.slice(1)
  const groupedReading = await readCounts()
  assert.equal(groupedReading.evidence.scope, "occupied bin groups")
  assert.deepEqual(groupedReading.table.rows.map(row => row.cells[1]), [3, 2, 5])
  assert.deepEqual(firstStack.slice(0,2), secondStack.slice(0,2))
  assert.ok(Math.abs(secondStack[2] + secondStack[3] - firstStack[2]) < 1e-8)
  // The chart is one tab stop, held by the focused mark. The keys move inside it.
  const stops = () => page.evaluate(() => Array.from(document.querySelectorAll("rect[data-source-id]"), n => n.getAttribute("tabindex")))
  const focusedId = () => page.evaluate(() => document.activeElement.dataset.sourceId)
  assert.deepEqual(await stops(), ["-1", "-1", "0"])
  await page.keyboard.press("ArrowLeft")
  assert.equal(await focusedId(), ordered.ids[1])
  assert.deepEqual(await stops(), ["-1", "0", "-1"])
  await page.keyboard.press("Home")
  assert.equal(await focusedId(), ordered.ids[0])
  await page.keyboard.press("End")
  assert.equal(await focusedId(), ordered.ids[2])
  // Shift and an arrow follow a plot axis by mark centre, as in every host:
  // down from the top of the tall stack is the shorter bar, then the stack's base.
  await page.keyboard.press("Shift+ArrowDown")
  assert.equal(await focusedId(), ordered.ids[0])
  await page.keyboard.press("Shift+ArrowLeft")
  assert.equal(await focusedId(), ordered.ids[0], "movement stops at the edge of the plot")
  await page.keyboard.press("Shift+ArrowDown")
  assert.equal(await focusedId(), ordered.ids[1])
  await page.keyboard.press("Shift+ArrowDown")
  assert.equal(await focusedId(), ordered.ids[1], "movement stops at the foot of the plot")
  await page.keyboard.press("Shift+ArrowUp")
  assert.equal(await focusedId(), ordered.ids[0])
  await page.keyboard.press("ArrowRight")
  assert.equal(await focusedId(), ordered.ids[1])
  await page.keyboard.press("Tab")
  assert.equal(await page.evaluate(() => document.activeElement.tagName), "SUMMARY", "Tab leaves the marks in one step")
  await page.keyboard.press("Shift+Tab")
  assert.equal(await focusedId(), ordered.ids[1], "Tab returns to the mark that held the stop")
  await page.locator('rect[data-source-id]').first().hover()
  assert.match(await tip.innerText(), /bucket 0–10, team C, Count 1, Sum of count 3/)
  await page.keyboard.press("Escape")
  assert.equal(await tip.count(), 0)
  await page.evaluate(() => chart.dispose())

  await page.evaluate(async () => {
    window.chart = await mountHeatmap(document.querySelector("main"), {
      x: { categories: ["Mon", "Tue"] }, y: { categories: ["AM", "PM"] }, valueField: "value",
      data: [{ x: "Tue", y: "PM", value: -7 }, { x: "Mon", y: "AM", value: 13 }]
    }, { animation: false })
  })
  await rect("bin:3").hover()
  assert.match(await tip.innerText(), /X Tue, Y PM, Count 1, Sum of value -7/)
  await page.evaluate(() => chart.push({ x: "Tue", y: "PM", value: 3 }))
  assert.match(await tip.innerText(), /Count 2, Sum of value -4/)
  await page.evaluate(() => chart.dispose())

  // One portable format for the scale, the hovered cell and its table row.
  // The same mark still links by its exact time bounds and numeric amount.
  await page.evaluate(async () => {
    window.chart = await mountHeatmap(document.querySelector("main"), {
      x: { start: 0, step: 86400000, bins: 4 }, y: { categories: ["Day", "Night"] },
      plot: { width: 480, height: 225 }, valueField: "paid", aggregation: "sum",
      units: { x: { time: "utc" }, value: { currency: "USD" } },
      legend: true, showValues: true, data: [{ x: 1, y: "Day", paid: 120 }]
    }, { animation: false })
  })
  const paid = rect("bin:0")
  assert.deepEqual(await page.locator('[data-layer="legend"] text').allTextContents(),
    ["USD 0.00", "USD 32.00", "USD 64.00", "USD 96.00", "USD 128.00"])
  assert.equal(await page.locator('[data-layer="values"] text').textContent(), "USD 120.00")
  assert.match(await page.locator('tr[data-source-id="bin:0"]').textContent(), /1970-01-01.*USD 120\.00/)
  const units = await page.evaluate(() => ({
    page: chart.semanticScene().table.rows[0].cells,
    link: Array.from(chart.highlightSurface().readMarks().rows)[0].cells
  }))
  assert.deepEqual(units.page, ["[0, 86400000) · Day", 120])
  assert.deepEqual(units.link, units.page)
  await paid.hover()
  assert.match(await tip.innerText(), /1970-01-01.*USD 120\.00/s)
  await assertBesideTooltip(paid, tip)
  await page.evaluate(() => chart.push({ x: 1, y: "Day", paid: -4.5 }))
  assert.match(await tip.innerText(), /USD 115\.50/)
  await page.locator("main").evaluate(el => { el.style.width = "390px" })
  await paid.hover()
  await assertBesideTooltip(paid, tip)
  await page.keyboard.press("Escape")
  assert.equal(await tip.count(), 0)
  await page.evaluate(() => {
    chart.dispose()
    document.querySelector("main").style.removeProperty("width")
  })

  await page.evaluate(async () => {
    window.chart = await mountHistogram(document.querySelector("main"))
    chart.push([{ value: 10 }, { x: null, value: 4 }, { x: 11 }])
  })
  assert.equal(await page.evaluate(() => chart.snapshot().counted), 2)
  await page.evaluate(() => chart.dispose())

  // More bins than a table page. Every bin is a mark; the table shows a hundred
  // rows at a time, and Page Down moves ten marks.
  await page.evaluate(async () => {
    window.chart = await mountHistogram(document.querySelector("main"), {
      x: { start: 0, step: 1, bins: 250 }, data: Array.from({ length: 250 }, (_, x) => ({ x }))
    }, { animation: false })
  })
  const paged = () => page.evaluate(() => {
    const rows = [...document.querySelectorAll("tbody tr")]
    return { marks: document.querySelectorAll("rect[data-source-id]").length, rows: rows.length,
      first: rows[0]?.dataset.sourceId, last: rows.at(-1)?.dataset.sourceId,
      status: document.querySelector("tfoot [role=status]").textContent,
      stops: document.querySelectorAll('rect[data-source-id][tabindex="0"]').length }
  })
  assert.deepEqual(await paged(), { marks: 250, rows: 100, first: "bin:0", last: "bin:99", status: "Rows 1–100 of 250", stops: 1 })
  await page.evaluate(() => { document.querySelector("details").open = true })
  await page.getByRole("button", { name: "Next rows" }).click()
  assert.deepEqual(await paged(), { marks: 250, rows: 100, first: "bin:100", last: "bin:199", status: "Rows 101–200 of 250", stops: 1 })
  await page.evaluate(() => chart.push({ x: 150 }))
  assert.equal(await page.locator('tr[data-source-id="bin:150"] td').last().textContent(), "2", "a push updates the page on screen")
  assert.equal((await paged()).first, "bin:100", "a push keeps the reader's page")
  await rect("bin:0").focus()
  await page.keyboard.press("PageDown")
  assert.equal(await focusedId(), "bin:10")
  await page.keyboard.press("PageDown")
  await page.keyboard.press("PageUp")
  assert.equal(await focusedId(), "bin:10")
  await page.keyboard.press("End")
  assert.equal(await focusedId(), "bin:249")
  assert.match(await tip.innerText(), /Count 1/, "a mark past the table page still has its tooltip")
  await page.keyboard.press("Escape")
  await page.evaluate(() => chart.dispose())

  // Rust decides every color and tick. A theme reaches each chart, pushes draw
  // what a fresh mount of the same rows draws, a refused theme mounts nothing,
  // and a chart without a theme keeps its built-in look.
  const themed = await page.evaluate(async () => {
    const theme = { version: 1, colors: { primary: "#3a5f9a", categorical: ["#1f7a5c", "#a8582a", "#6b4fa0"], sequential: ["#f4f6f8", "#20466e"] } }
    const first = document.querySelector("main"), second = document.querySelector("aside")
    const read = root => ({
      marks: Array.from(root.querySelectorAll("rect[data-source-id]"), node =>
        ["data-source-id", "aria-label", "x", "y", "width", "height", "fill"].map(key => node.getAttribute(key))),
      axes: root.querySelector("[data-rect-chart] svg > g[aria-hidden]").outerHTML,
      rows: Array.from(root.querySelectorAll("tbody tr"), row => Array.from(row.cells, cell => cell.textContent)),
      summary: root.querySelector("[data-rect-chart] > p").textContent })
    const axis = { start: 0, step: 1, bins: 2 }
    const rows = [{ x: 0, team: "B" }, { x: 0, team: "A" }, { x: 1, team: "C" }, { x: 1, team: "A" }]
    const spec = { x: axis, categoryField: "team", theme }
    const pushed = await mountHistogram(first, { ...spec, data: rows.slice(0, 1) }, { animation: false })
    pushed.push(rows.slice(1, 3))
    pushed.push(rows[3])
    const fresh = await mountHistogram(second, { ...spec, data: rows }, { animation: false })
    const histogram = { pushed: read(first), fresh: read(second), tables: [pushed.semanticScene().table, fresh.semanticScene().table] }
    pushed.dispose()
    fresh.dispose()
    const plain = await mountHistogram(first, { x: axis, theme, data: rows }, { animation: false })
    const series = read(first).marks.map(mark => mark[6])
    plain.dispose()
    const heat = await mountHeatmap(first, { x: axis, y: axis, valueField: "v", theme,
      data: [{ x: 0, y: 0, v: 4 }, { x: 1, y: 0, v: 2 }, { x: 1, y: 1, v: 0 }] }, { animation: false })
    const heatmap = read(first)
    heat.dispose()
    let refused
    try { await mountHistogram(first, { theme: { version: 1, colors: { text: "blu" } } }, { animation: false }) }
    catch (error) { refused = { name: error.name, error: error.error, code: typeof error.code, path: error.path, charts: first.querySelectorAll("[data-rect-chart]").length } }
    const tipPaint = root => {
      root.querySelector("rect[data-source-id]").focus()
      const { backgroundColor, color } = getComputedStyle(root.querySelector('[role="tooltip"]'))
      document.activeElement.blur()
      return [backgroundColor, color]
    }
    const tipped = await mountHistogram(first, { x: axis, data: rows,
      theme: { ...theme, tooltip: { background: "#20466e", text: "#f4f6f8" } } }, { animation: false })
    const themedTip = tipPaint(first)
    tipped.dispose()
    const unthemed = await mountHistogram(first, { x: axis, categoryField: "team", data: rows }, { animation: false })
    const builtIn = read(first)
    const plainTip = tipPaint(first)
    unthemed.dispose()
    return { histogram, series, heatmap, refused, builtIn, themedTip, plainTip }
  })
  assert.deepEqual(themed.histogram.pushed, themed.histogram.fresh)
  assert.deepEqual(themed.histogram.tables[0], themed.histogram.tables[1])
  assert.deepEqual(themed.histogram.pushed.marks.map(mark => [mark[0], mark[6]]),
    [['group:[0,"A"]', "#1f7a5c"], ['group:[0,"B"]', "#a8582a"], ['group:[1,"A"]', "#1f7a5c"], ['group:[1,"C"]', "#6b4fa0"]])
  assert.ok(!themed.histogram.pushed.axes.includes("currentColor") && themed.histogram.pushed.axes.includes("font-family="))
  assert.deepEqual(themed.series, ["#3a5f9a", "#3a5f9a"])
  assert.deepEqual(themed.heatmap.marks.map(mark => [mark[0], mark[6]]), [["bin:0", "#20466e"], ["bin:1", "#8a9eb3"], ["bin:3", "#f4f6f8"]])
  assert.deepEqual(themed.refused, { name: "ThemeError", error: "invalidTheme", code: "string", path: "colors.text", charts: 0 })
  assert.ok(themed.builtIn.marks.every(mark => mark[6].startsWith("hsl(")))
  assert.ok(themed.builtIn.axes.startsWith('<g aria-hidden="true" fill="currentColor" font-size="11"><path d="M0 0V200H440" fill="none" stroke="currentColor"'))
  // The tooltip wears the theme the engine resolved, and the built-in look without one.
  assert.deepEqual(themed.themedTip, ["rgb(32, 70, 110)", "rgb(244, 246, 248)"])
  assert.deepEqual(themed.plainTip, ["rgb(255, 255, 255)", "rgb(22, 50, 61)"])

  // Intent chooses the category layout when the request states none, and the
  // handle reports what each aim chose. A request without intent reports none.
  const intended = await page.evaluate(async () => {
    const first = document.querySelector("main"), second = document.querySelector("aside")
    const marks = root => Array.from(root.querySelectorAll("rect[data-source-id]"), node =>
      ["data-source-id", "x", "y", "width", "height"].map(key => node.getAttribute(key)))
    const rows = [{ x: 0, team: "B" }, { x: 0, team: "A" }, { x: 1, team: "C" }, { x: 1, team: "A" }]
    const spec = { x: { start: 0, step: 1, bins: 2 }, categoryField: "team" }
    const drawn = async (request, reference) => {
      const chart = await mountHistogram(first, { ...spec, ...request, data: rows.slice(0, 2) }, { animation: false })
      chart.push(rows.slice(2))
      const other = await mountHistogram(second, { ...spec, ...reference, data: rows }, { animation: false })
      const result = { same: JSON.stringify(marks(first)) === JSON.stringify(marks(second)), marks: marks(first),
        aims: chart.intent?.aims.map(aim => [aim.aim, aim.status, aim.levers?.[0]?.value ?? null]), reported: "intent" in other && other.intent !== undefined }
      chart.dispose(); other.dispose()
      return result
    }
    const groups = await drawn({ intent: { priorities: ["groups", "parts"] } }, { categoryLayout: "grouped" })
    const parts = await drawn({ intent: { priorities: ["parts", "groups"] } }, {})
    const authored = await drawn({ categoryLayout: "stacked", intent: { priorities: ["groups"] } }, {})
    let refused
    try { await mountHistogram(first, { ...spec, intent: { priorities: ["grups"] } }, { animation: false }) }
    catch (error) { refused = { name: error.name, error: error.error, code: error.code, path: error.path, charts: first.querySelectorAll("[data-rect-chart]").length } }
    return { groups, parts, authored, refused }
  })
  assert.ok(intended.groups.same && intended.parts.same && intended.authored.same)
  assert.notDeepEqual(intended.groups.marks, intended.parts.marks)
  assert.deepEqual(intended.groups.aims, [["groups", "set", "grouped"], ["parts", "yielded", "grouped"]])
  assert.deepEqual(intended.parts.aims, [["parts", "set", "stacked"], ["groups", "yielded", "stacked"]])
  assert.deepEqual(intended.authored.aims, [["groups", "overridden", "stacked"]])
  assert.ok(!intended.groups.reported && !intended.parts.reported, "a request without intent reports none")
  assert.deepEqual(intended.refused, { name: "ThemeError", error: "invalidIntent", code: "unknownAim", path: "intent.priorities[0]", charts: 0 })

  await page.emulateMedia({ reducedMotion: "no-preference" })
  await page.clock.install({ time: new Date("2030-01-01T00:00:00Z") })
  await page.clock.pauseAt(new Date("2030-01-01T00:00:01Z"))
  await page.evaluate(async () => {
    window.chart = await mountHistogram(document.querySelector("main"), {
      x: { start: 0, step: 1, bins: 3 }, plot: { width: 240, height: 120 },
      data: [{ x: 0 }, { x: 0 }, { x: 1 }], animation: { transition: { durationMs: 400, easing: "linear" }, changes: true }
    })
  })
  await page.clock.runFor(480)
  await page.evaluate(() => chart.push({ x: 1 }))
  await page.clock.runFor(192)
  const midway = Number(await rect("bin:1").getAttribute("height"))
  assert.ok(midway > 60 && midway < 120, "the visible bar interpolates with the Rust animation clock")
  const moving = await readCounts(false)
  const target = moving.table.rows.find(r => r.id === "bin:1")
  assert.equal(target.shape.height, 120)
  assert.equal(target.cells[1], 2)
  assert.ok(moving.evidence.presentation.presentedRevision === moving.sourceRevision && !moving.evidence.presentation.paused)
  assert.equal(await page.locator('[data-animation-cue="updated"]').count(), 1)
  await page.clock.runFor(480)
  assert.equal(await rect("bin:1").getAttribute("height"), "120")
  await readCounts()
  await page.evaluate(() => chart.dispose())
  // Changing the reading in a fixed cell moves no corner. Its fill still
  // transitions and a second push starts from the currently painted color.
  for (const renderer of ["canvas", "svg"]) {
    await page.evaluate(async ({ pkg, renderer }) => {
      const { mountHeatmap } = await import(pkg)
      window.chart = await mountHeatmap(document.querySelector("main"), {
        plot: { width: 320, height: 140 }, showValues: true,
        x: { start: 0, step: 1, bins: 2 }, y: { start: 0, step: 1, bins: 1 },
        valueField: "v", units: { value: { currency: "USD" } },
        data: [{ x: 0, y: 0, v: 0 }, { x: 1, y: 0, v: 8 }],
        animation: { transition: { durationMs: 400, easing: "linear", enter: "none" } }
      }, { renderer })
    }, { pkg, renderer })
    const color = () => page.evaluate(() => {
      const canvas = document.querySelector("main canvas")
      if (!canvas) return getComputedStyle(document.querySelector('main rect[data-source-id="bin:0"]')).fill.match(/\d+/g).map(Number)
      const { evidence } = chart.semanticScene()
      const x = (evidence.plot.x + 24) * canvas.width / evidence.width
      const y = (evidence.plot.y + 24) * canvas.height / evidence.height
      return Array.from(canvas.getContext("2d").getImageData(x, y, 1, 1).data.slice(0, 3))
    })
    await page.clock.runFor(480)
    const light = await color()
    assert.deepEqual(light, [227, 237, 237])
    await page.evaluate(() => chart.push({ x: 0, y: 0, v: 8 }))
    await page.clock.runFor(192)
    const middle = await color()
    assert.ok(middle[0] > 100 && middle[0] < 145, renderer + " interpolates all the way to the dark stop")
    await page.evaluate(() => chart.push({ x: 0, y: 0, v: -8 }))
    // The new command samples at 192 ms, between displayed animation frames.
    const atRestart = light.map((start, i) => Math.round(start + ([10, 84, 102][i] - start) * 192 / 400))
    assert.deepEqual(await color(), atRestart)
    await page.clock.runFor(480)
    assert.deepEqual(await color(), light)
    await page.evaluate(() => chart.push({ x: 0, y: 0, v: 8 }))
    await page.clock.runFor(480)
    assert.deepEqual(await color(), [10, 84, 102])
    if (renderer === "svg") {
      const label = page.locator('[data-layer="values"] text').first()
      assert.equal(await label.getAttribute("fill"), "#ffffff")
      assert.equal(await label.textContent(), "USD 8.00")
      assert.equal(await rect("bin:0").evaluate(el => el.style.fill), "")
    }
    await page.evaluate(() => chart.dispose())
  }
  console.log(browserEngine + " verified mounted histogram and heatmap bins, stable sparse pushes, aggregate values, interaction, and motion.")
}, pkg)
