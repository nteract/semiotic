import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { writeFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { join } from "node:path"
import { assertBesideTooltip, withPackedBrowser } from "./packed-browser-consumer.mjs"

const [tarball] = process.argv.slice(2)
assert.ok(tarball, "Expected a chart-feeds tarball")

const rows = [
  { id: "A", step: "Open", value: 6 },
  { id: "B", step: "Dip", value: -3 },
  { id: "C", step: "Rise", value: 8 }
]

function assertSharedGap(lines, rects, marks, balances) {
  assert.equal(lines.length, balances.length)
  assert.equal(rects.length, marks.length)
  for (let i = 0; i < balances.length; i++) {
    const line = lines[i]
    const curr = rects[i]
    const next = rects[i + 1]
    const mark = marks[i]
    const following = marks[i + 1]
    const end = mark.delta >= 0 ? curr.y : curr.y + curr.height
    const other = mark.delta >= 0 ? curr.y + curr.height : curr.y
    const start = following.delta >= 0 ? next.y + next.height : next.y
    assert.equal(mark.cumEnd, balances[i])
    assert.equal(following.baseline, balances[i])
    assert.ok(curr.height > 1 && next.height > 1)
    assert.equal(end, start)
    assert.notEqual(end, other)
    const sharedEdge = mark.delta >= 0 && following.delta < 0 ? line.y1 - .5
      : mark.delta < 0 && following.delta >= 0 ? line.y1 + .5 : line.y1
    assert.equal(line.y1, line.y2)
    assert.equal(sharedEdge, end)
    assert.equal(sharedEdge, start)
    assert.equal(line.x1, curr.x + curr.width)
    assert.equal(line.x2, next.x)
    assert.ok(line.x2 > line.x1)
    assert.equal(line.tabindex, null)
    assert.equal(line.source, null)
    assert.equal(line.pointerEvents, "none")
  }
}

function geometry(paint, scene) {
  return {
    rects: paint.rects.map(({ id, x, y, width, height, label, tabindex, role }) =>
      ({ id, x, y, width, height, label, tabindex, role })),
    lines: paint.lines,
    table: paint.table,
    summary: paint.summary,
    chart: scene.chart,
    baseline: scene.baseline,
    ids: scene.rows.map(row => row.id),
    marks: scene.marks.map(({ id, delta, baseline, cumEnd }) => ({ id, delta, baseline, cumEnd }))
  }
}

await withPackedBrowser(tarball, async ({ page, browserEngine, consumer }) => {
  if (browserEngine === "chromium") {
    await writeFile(join(consumer, "consumer.mts"), `
      import { mountWaterfall, type WaterfallRequest } from "@semiotic-experiment/chart-feeds"
      declare const host: HTMLElement
      const request: WaterfallRequest = {
        connectors: true, initialValue: 20, capacity: 2,
        data: [{ id: "A", step: "Open", value: 6 }, { id: "B", step: "Dip", value: -3 }]
      }
      const chart = await mountWaterfall(host, request)
      const scene = chart.push({ id: "C", step: "Rise", value: 8 })
      const identity: "waterfall" = scene.chart
      await chart.update({ connectors: false })
      scene.rows.map(row => row.id)
      chart.dispose()
      void identity
    `)
    const tsc = createRequire(import.meta.url).resolve("typescript/bin/tsc")
    execFileSync(process.execPath, [tsc, "--strict", "--noEmit", "--target", "es2022", "--module", "nodenext",
      "consumer.mts"], { cwd: consumer, stdio: "inherit" })
  }
  await page.emulateMedia({ reducedMotion: "reduce" })
  const result = await page.evaluate(async rows => {
    const api = await import("@semiotic-experiment/chart-feeds")
    const mountWaterfall = (host, request, options) => api.mountWaterfall(host, request, { ...options, renderer: "svg" })
    const plot = { width: 240, height: 160 }
    const base = { plot, initialValue: 20, capacity: 2, animation: false, title: "Waterfall" }
    function paint(root) {
      return {
        rects: [...root.querySelectorAll('rect[data-source-id]')].map(mark => ({
          id: mark.getAttribute("data-source-id"),
          x: Number(mark.getAttribute("x")),
          y: Number(mark.getAttribute("y")),
          width: Number(mark.getAttribute("width")),
          height: Number(mark.getAttribute("height")),
          label: mark.getAttribute("aria-label"),
          tabindex: mark.getAttribute("tabindex"),
          role: mark.getAttribute("role")
        })),
        lines: [...root.querySelectorAll('[data-layer="connectors"] line')].map(line => ({
          x1: Number(line.getAttribute("x1")),
          y1: Number(line.getAttribute("y1")),
          x2: Number(line.getAttribute("x2")),
          y2: Number(line.getAttribute("y2")),
          tabindex: line.getAttribute("tabindex"),
          source: line.getAttribute("data-source-id"),
          pointerEvents: line.getAttribute("pointer-events")
        })),
        table: [...root.querySelectorAll("tbody tr")].map(row => ({
          id: row.dataset.sourceId,
          cells: [...row.cells].map(cell => cell.textContent)
        })),
        summary: root.querySelector("[data-rect-chart] > p")?.textContent ?? ""
      }
    }
    async function mount(request) {
      const host = document.createElement("div")
      document.body.append(host)
      const chart = await mountWaterfall(host, request)
      const drawn = { paint: paint(host), scene: chart.snapshot(), reading: chart.semanticScene() }
      chart.dispose()
      host.remove()
      return drawn
    }
    function open(request) {
      let sync = null
      let value
      try { value = mountWaterfall(scratch, request) }
      catch (error) { sync = error instanceof Error ? error.message : String(error) }
      const promised = value && typeof value.then === "function"
        ? value.then(() => "fulfilled", error => error instanceof Error ? error.message : String(error))
        : "not-a-promise"
      return Promise.resolve(promised).then(message => ({ sync, message }))
    }
    const scratch = document.createElement("div")
    document.body.append(scratch)
    const unknown = await open({ ...base, connectorStroke: "#999" })
    const badConnectors = await open({ ...base, connectors: "yes" })
    const optionPainted = scratch.querySelector("svg") !== null
    scratch.remove()

    const pushedHost = document.createElement("div")
    document.body.append(pushedHost)
    const pushed = await mountWaterfall(pushedHost, { ...base, connectors: true })
    const empty = { paint: paint(pushedHost), scene: pushed.snapshot() }
    const singleScene = pushed.push(rows[0])
    const single = { paint: paint(pushedHost), scene: singleScene }
    const pairScene = pushed.push(rows[1])
    const pair = { paint: paint(pushedHost), scene: pairScene }
    const evictedScene = pushed.push(rows[2])
    const evicted = { paint: paint(pushedHost), scene: evictedScene }
    pushed.dispose()
    pushedHost.remove()

    const main = document.querySelector("main")
    main.style.width = "40vw"
    const chart = await mountWaterfall(main, { ...base, connectors: true, data: rows })
    window.chart = chart
    const initial = { paint: paint(main), scene: chart.snapshot(), reading: chart.semanticScene() }
    const disabled = await mount({ ...base, connectors: false, data: rows })
    const omitted = await mount({ ...base, data: rows })
    const full = await mount({
      plot, initialValue: 20, connectors: true, animation: false,
      data: rows
    })
    const missing = await mount({
      plot, initialValue: 20, connectors: true, animation: false,
      data: [
        { id: "A", step: "Open", value: 6 },
        { id: "M", step: "Gap", value: null },
        { id: "B", step: "Dip", value: -3 }
      ]
    })
    return {
      unknown, badConnectors, optionPainted,
      empty, single, pair, evicted, initial, disabled, omitted, full, missing
    }
  }, rows)

  assert.deepEqual(result.unknown, { sync: null, message: "Unknown waterfall option connectorStroke" })
  assert.deepEqual(result.badConnectors, { sync: null, message: "Expected a boolean connectors option" })
  assert.equal(result.optionPainted, false)
  assert.equal(result.empty.scene.chart, "waterfall")
  assert.equal(result.empty.scene.baseline, 20)
  assert.deepEqual(result.empty.scene.rows, [])
  assert.deepEqual(result.empty.scene.marks, [])
  assert.deepEqual(result.empty.paint.rects, [])
  assert.deepEqual(result.empty.paint.lines, [])
  assert.deepEqual(result.empty.paint.table, [])
  assert.equal(result.single.paint.lines.length, 0)
  assert.deepEqual(result.single.paint.rects.map(mark => mark.id), ["A"])
  assert.equal(result.single.scene.baseline, 20)
  assert.equal(result.single.scene.marks[0].cumEnd, 26)

  assertSharedGap(result.pair.paint.lines, result.pair.paint.rects, result.pair.scene.marks, [26])
  assert.deepEqual(result.pair.scene.rows.map(row => row.id), ["A", "B"])
  assert.equal(result.pair.scene.chart, "waterfall")

  const kept = geometry(result.evicted.paint, result.evicted.scene)
  const opened = geometry(result.initial.paint, result.initial.scene)
  assert.deepEqual(opened, kept)
  assert.deepEqual(kept.ids, ["B", "C"])
  assert.equal(kept.chart, "waterfall")
  assert.equal(kept.baseline, 26)
  assert.deepEqual(kept.marks, [
    { id: "B", delta: -3, baseline: 26, cumEnd: 23 },
    { id: "C", delta: 8, baseline: 23, cumEnd: 31 }
  ])
  assertSharedGap(result.initial.paint.lines, result.initial.paint.rects, result.initial.scene.marks, [23])
  assert.equal(result.initial.paint.summary, "Starting balance 26. 2 changes drawn from 2 retained readings.")
  assert.deepEqual(result.initial.paint.table, [
    { id: "B", cells: ["Dip", "-3", "26", "23"] },
    { id: "C", cells: ["Rise", "8", "23", "31"] }
  ])
  assert.equal(result.initial.paint.rects[1].label, "C · Rise · change 8, 23 to 31")
  assert.deepEqual(result.initial.paint.rects.map(mark => mark.tabindex), ["0", "-1"])
  assert.equal(result.initial.paint.rects[1].role, "img")
  const reading = result.initial.reading
  assert.equal(reading.evidence.component, "WaterfallChart")
  assert.equal(reading.evidence.ariaLabel, "Waterfall")
  assert.deepEqual(reading.evidence.markCountByType, { rect: 2 })
  assert.equal(reading.evidence.sourceRowCount, 2)
  assert.equal(reading.evidence.drawnRowCount, 2)
  assert.equal(reading.evidence.omittedRowCount, 0)
  assert.equal(reading.evidence.presentation.geometry, "committed-target")
  assert.equal(reading.evidence.presentation.presentedRevision, reading.sourceRevision)
  const rise = reading.table.rows[1]
  assert.equal(rise.id, "C")
  assert.deepEqual(rise.cells, ["Rise", 8])
  assert.deepEqual(rise.details.change, { before: 23, after: 31 })
  for (const key of ["x", "y", "width", "height"]) {
    assert.equal(rise.shape[key], result.initial.paint.rects[1][key])
  }
  assert.equal(reading.table.rows[0].navigation.next, 1)
  assert.equal(rise.navigation.previous, 0)
  assert.equal(result.missing.reading.evidence.omittedRowCount, 1)
  assert.equal(result.missing.reading.table.rows[1].id, "M")
  assert.equal(result.missing.reading.table.rows[1].shape, null)
  assert.deepEqual(result.missing.reading.table.rows[1].missing, ["value"])
  for (const quiet of [result.disabled, result.omitted]) {
    assert.deepEqual(quiet.paint.rects, result.initial.paint.rects)
    assert.deepEqual(quiet.paint.table, result.initial.paint.table)
    assert.deepEqual(quiet.paint.lines, [])
    assert.equal(quiet.scene.chart, "waterfall")
    assert.deepEqual(quiet.scene.rows.map(row => row.id), ["B", "C"])
  }

  assert.deepEqual(result.full.scene.rows.map(row => row.id), ["A", "B", "C"])
  assert.deepEqual(result.full.scene.marks.map(mark => ({ id: mark.id, baseline: mark.baseline, cumEnd: mark.cumEnd })), [
    { id: "A", baseline: 20, cumEnd: 26 },
    { id: "B", baseline: 26, cumEnd: 23 },
    { id: "C", baseline: 23, cumEnd: 31 }
  ])
  assertSharedGap(result.full.paint.lines, result.full.paint.rects, result.full.scene.marks, [26, 23])

  assert.deepEqual(result.missing.scene.rows.map(row => ({ id: row.id, value: row.value })), [
    { id: "A", value: 6 }, { id: "M", value: null }, { id: "B", value: -3 }
  ])
  assert.deepEqual(result.missing.paint.rects.map(mark => mark.id), ["A", "B"])
  assert.deepEqual(result.missing.paint.table.map(row => row.id), ["A", "B"])
  assertSharedGap(result.missing.paint.lines, result.missing.paint.rects, result.missing.scene.marks, [26])

  const mark = page.locator('main rect[data-source-id="C"]')
  const tip = page.locator("main").getByRole("tooltip")
  await mark.hover()
  await tip.waitFor()
  assert.equal(await tip.innerText(), "C · Rise · change 8, 23 to 31")
  await assertBesideTooltip(mark, tip)
  const graphic = page.locator("main svg").first()
  const wide = await graphic.boundingBox()
  await page.setViewportSize({ width: 640, height: 700 })
  const narrow = await graphic.boundingBox()
  assert.ok(narrow && wide && narrow.width < wide.width, "The plotted SVG shrank")
  await page.mouse.move(0, 0)
  await tip.waitFor({ state: "hidden" })
  const box = await mark.boundingBox()
  await page.mouse.move(Math.round(box.x + box.width / 2), Math.round(box.y + box.height / 2))
  await tip.waitFor()
  await assertBesideTooltip(mark, tip)
  await page.mouse.move(0, 0)
  await tip.waitFor({ state: "hidden" })
  await mark.focus()
  await tip.waitFor()
  assert.equal(await tip.innerText(), "C · Rise · change 8, 23 to 31")
  await page.keyboard.press("Escape")
  await tip.waitFor({ state: "hidden" })

  const edgeCases = await page.evaluate(async () => {
    const api = await import("@semiotic-experiment/chart-feeds")
    const mountWaterfall = (host, request, options) => api.mountWaterfall(host, request, { ...options, renderer: "svg" })
    const root = document.createElement("div")
    document.body.append(root)
    const chart = await mountWaterfall(root, { x: "time", connectors: true, animation: { transition: false },
      data: [{ id: "late", time: 8, value: 4 }, { id: "early", time: 2, value: -2 }] })
    const lines = () => [...root.querySelectorAll('[data-layer="connectors"] line')].map(line =>
      ["x1", "x2", "y1"].map(key => Number(line.getAttribute(key))))
    const initial = lines()
    const rects = [...root.querySelectorAll("rect[data-source-id]")].map(rect =>
      [Number(rect.getAttribute("x")), Number(rect.getAttribute("width"))])
    chart.animation.setPaused(true)
    const ahead = chart.push({ id: "overlap", time: 2, value: 1 })
    ahead.marks[0].x = 999999
    chart.push([])
    chart.update({ connectors: false })
    chart.update({ connectors: true })
    const paused = lines()
    chart.animation.setPaused(false)
    const resumed = lines()
    const dirty = chart.push([])
    chart.update({ connectors: false })
    chart.update({ connectors: true })
    const revision = chart.semanticScene().evidence.presentation.presentedRevision
    chart.dispose()
    root.remove()
    return { initial, paused, resumed, rects, revision, expected: dirty.revision }
  })
  assert.equal(edgeCases.initial.length, 1)
  assert.deepEqual(edgeCases.initial[0].slice(0, 2), [edgeCases.rects[0][0], edgeCases.rects[1][0] + edgeCases.rects[1][1]])
  assert.deepEqual(edgeCases.paused, edgeCases.initial)
  assert.equal(edgeCases.resumed.length, 1)
  assert.ok(edgeCases.resumed[0][0] < 999999)
  assert.equal(edgeCases.revision, edgeCases.expected)

  const toggled = await page.evaluate(async () => {
    const chart = window.chart
    const read = () => ({
      rects: [...document.querySelectorAll("main rect[data-source-id]")].map(mark => mark.getAttribute("data-source-id") + ":" + mark.getAttribute("x") + ":" + mark.getAttribute("aria-label") + ":" + mark.getAttribute("tabindex")),
      rows: [...document.querySelectorAll("main tbody tr")].map(row => row.dataset.sourceId + ":" + [...row.cells].map(cell => cell.textContent).join("|")),
      lines: [...document.querySelectorAll('main [data-layer="connectors"] line')].map(line => [line.getAttribute("x1"), line.getAttribute("y1"), line.getAttribute("x2"), line.getAttribute("y2")].join(","))
    })
    const before = read()
    const beforeReading = JSON.stringify(chart.semanticScene())
    let badToggle = null
    try { await chart.update({ connectors: "no" }) }
    catch (error) { badToggle = error.message }
    const unchanged = read()
    await chart.update({ connectors: false })
    const off = read()
    const offReading = JSON.stringify(chart.semanticScene())
    await chart.update({ connectors: true })
    const on = read()
    const retained = chart.snapshot()
    let sync = null
    let promise = false
    try {
      const value = chart.push([{ id: "D", step: "Next", value: 4 }, { id: null, value: 2 }])
      promise = !!(value && typeof value.then === "function")
    } catch (error) {
      sync = error instanceof Error ? error.message : String(error)
    }
    const afterRejection = chart.snapshot()
    const rejectedReading = JSON.stringify(chart.semanticScene())
    const recovered = chart.push({ id: "D", step: "Next", value: 4 })
    const recoveredReading = chart.semanticScene()
    return {
      badToggle, before, unchanged, off, on, sync, promise,
      sameSnapshot: JSON.stringify(retained) === JSON.stringify(afterRejection),
      sameReading: beforeReading === offReading && beforeReading === rejectedReading,
      recoveredReading: {
        component: recoveredReading.evidence.component,
        revision: recoveredReading.sourceRevision,
        ids: recoveredReading.table.rows.map(row => row.id),
        marks: recoveredReading.evidence.markCountByType
      },
      recovered: {
        chart: recovered.chart,
        baseline: recovered.baseline,
        ids: recovered.rows.map(row => row.id),
        marks: recovered.marks.map(mark => ({ id: mark.id, delta: mark.delta, baseline: mark.baseline, cumEnd: mark.cumEnd })),
        paint: read()
      }
    }
  })
  assert.equal(toggled.badToggle, "Expected a boolean connectors option")
  assert.deepEqual(toggled.unchanged, toggled.before)
  assert.deepEqual(toggled.off.rects, toggled.before.rects)
  assert.deepEqual(toggled.off.rows, toggled.before.rows)
  assert.deepEqual(toggled.off.lines, [])
  assert.deepEqual(toggled.on, toggled.before)
  assert.equal(toggled.sync, "invalidRows")
  assert.equal(toggled.promise, false)
  assert.equal(toggled.sameSnapshot, true)
  assert.equal(toggled.sameReading, true)
  assert.equal(toggled.recoveredReading.component, "WaterfallChart")
  assert.deepEqual(toggled.recoveredReading.ids, ["C", "D"])
  assert.deepEqual(toggled.recoveredReading.marks, { rect: 2 })
  assert.equal(toggled.recoveredReading.revision, result.initial.reading.sourceRevision + 1)
  assert.equal(toggled.recovered.chart, "waterfall")
  assert.equal(toggled.recovered.baseline, 23)
  assert.deepEqual(toggled.recovered.ids, ["C", "D"])
  assert.deepEqual(toggled.recovered.marks, [
    { id: "C", delta: 8, baseline: 23, cumEnd: 31 },
    { id: "D", delta: 4, baseline: 31, cumEnd: 35 }
  ])
  const recoveredRects = toggled.recovered.paint.rects
  const recoveredLines = toggled.recovered.paint.lines.map(line => line.split(",").map(Number))
  assert.deepEqual(recoveredRects, [
    "C:" + recoveredRects[0].split(":")[1] + ":C · Rise · change 8, 23 to 31:0",
    "D:" + recoveredRects[1].split(":")[1] + ":D · Next · change 4, 31 to 35:-1"
  ])
  assert.equal(recoveredLines.length, 1)
  const [x1, y1, x2, y2] = recoveredLines[0]
  const c = await page.locator('main rect[data-source-id="C"]').evaluate(mark => ({
    x: Number(mark.getAttribute("x")), y: Number(mark.getAttribute("y")),
    width: Number(mark.getAttribute("width")), height: Number(mark.getAttribute("height"))
  }))
  const d = await page.locator('main rect[data-source-id="D"]').evaluate(mark => ({
    x: Number(mark.getAttribute("x")), y: Number(mark.getAttribute("y")),
    width: Number(mark.getAttribute("width")), height: Number(mark.getAttribute("height"))
  }))
  assert.equal(y1, c.y)
  assert.equal(y2, c.y)
  assert.notEqual(y1, c.y + c.height)
  assert.equal(y1, d.y + d.height)
  assert.notEqual(y1, d.y)
  assert.equal(x1, c.x + c.width)
  assert.equal(x2, d.x)
  assert.ok(x2 > x1)
  assert.deepEqual(toggled.recovered.paint.rows, [
    "C:Rise|8|23|31",
    "D:Next|4|31|35"
  ])

  await mark.hover()
  await tip.waitFor()
  assert.equal(await tip.innerText(), "C · Rise · change 8, 23 to 31")
  await page.evaluate(() => window.chart.update({ connectors: false }))
  await mark.hover()
  await tip.waitFor()
  assert.equal(await tip.innerText(), "C · Rise · change 8, 23 to 31")
  assert.equal(await page.locator('main [data-layer="connectors"] line').count(), 0)
  const disposed = await page.evaluate(() => {
    const chart = window.chart
    chart.dispose()
    let sync = null
    try { chart.push({ id: "Z", step: "After", value: 1 }) }
    catch (error) { sync = error.message }
    return { sync, svg: document.querySelector("main svg") !== null }
  })
  assert.equal(disposed.sync, "Chart is disposed")
  assert.equal(disposed.svg, false)
  await page.evaluate(async () => {
    const { mountWaterfall } = await import("@semiotic-experiment/chart-feeds")
    window.chart = await mountWaterfall(document.querySelector("main"), {
      data: [{ id: "first", step: "Open", value: 30 }, { id: "next", step: "Cost", value: -6 }],
      units: { value: { currency: "EUR" } }, connectors: true, plot: { width: 580, height: 240 }
    }, { animation: false, renderer: "svg" })
  })
  const cost = page.locator('main rect[data-source-id="next"]')
  await cost.hover()
  assert.equal(await tip.innerText(), "next · Cost · change EUR -6.00, EUR 30.00 to EUR 24.00")
  await assertBesideTooltip(cost, tip)
  await page.keyboard.press("Escape")
  assert.equal(await tip.count(), 0)
  await page.evaluate(() => window.chart.dispose())
  console.log(browserEngine + " drew the retained waterfall connector at balance 23, kept bars when connectors were off, and checked rejection, hover, resize, focus and disposal.")
}, "@semiotic-experiment/chart-feeds")
