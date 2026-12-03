import assert from "node:assert/strict"
import { checkResizeWrites, withPackedBrowser } from "./packed-browser-consumer.mjs"

const [tarball] = process.argv.slice(2)
assert.ok(tarball, "Expected the installed chart-feeds tarball")
const pkg = "@semiotic-experiment/chart-feeds"
await withPackedBrowser(tarball, async ({ page, browserEngine }) => {
  const assertDeferredPaint = await checkResizeWrites(page)
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.evaluate(async pkg => {
    const { mountHistogram, mountHeatmap } = await import(pkg)
    window.mountHistogram = mountHistogram
    window.mountHeatmap = mountHeatmap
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
  await page.evaluate(() => chart.animation.setPaused(false))
  assert.equal(await rect("bin:3").count(), 1)
  assert.equal(await rect("bin:1").count(), 0)
  assert.equal(await tip.count(), 0)
  await page.evaluate(() => chart.clear())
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
  await rect("bin:1").hover()
  assert.match(await tip.innerText(), /day ≥ 1, station \[0, 1\), Count 2, Mean of delay -2/)
  const oldColor = await rect("bin:1").getAttribute("fill")
  await page.evaluate(() => chart.push({ day: 10, station: 0, delay: 6 }))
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
  await page.evaluate(() => chart.dispose())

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
  assert.deepEqual(firstStack.slice(0,2), secondStack.slice(0,2))
  assert.ok(Math.abs(secondStack[2] + secondStack[3] - firstStack[2]) < 1e-8)
  await page.keyboard.press("Shift+Tab")
  assert.equal(await page.evaluate(() => document.activeElement.dataset.sourceId), ordered.ids[1])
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

  await page.evaluate(async () => {
    window.chart = await mountHistogram(document.querySelector("main"))
    chart.push([{ value: 10 }, { x: null, value: 4 }, { x: 11 }])
  })
  assert.equal(await page.evaluate(() => chart.snapshot().counted), 2)
  await page.evaluate(() => chart.dispose())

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
  assert.equal(await page.locator('[data-animation-cue="updated"]').count(), 1)
  await page.clock.runFor(480)
  assert.equal(await rect("bin:1").getAttribute("height"), "120")
  await page.evaluate(() => chart.dispose())
  console.log(browserEngine + " verified mounted histogram and heatmap bins, stable sparse pushes, aggregate values, interaction, and motion.")
}, pkg)
