import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { writeFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { join } from "node:path"
import { assertBesideTooltip, withPackedBrowser } from "./packed-browser-consumer.mjs"

// Window properties shared between the page.evaluate callbacks.
/* global chart, pair, nodes */

const [tarball] = process.argv.slice(2)
assert.ok(tarball, "Expected the installed chart-feeds tarball")
const pkg = "@semiotic-experiment/chart-feeds"
const grid = {
  aggregation: "count",
  capacity: 3,
  animation: false,
  x: { start: 0, step: 1, bins: 3 },
  y: { start: 0, step: 1, bins: 3 }
}
const plot = { width: 660, height: 210 }
const arrivals = [{ x: 1, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 0 }]

await withPackedBrowser(tarball, async ({ page, browserEngine, consumer }) => {
  if (browserEngine === "chromium") {
    await writeFile(join(consumer, "consumer.mts"), `
      import { mountHeatmap, mountHistogram, type HeatmapRequest, type BinTrace } from "@semiotic-experiment/chart-feeds"
      import { createBinDashboard } from "@semiotic-experiment/chart-feeds/linked"
      import { trendView, mountPlot } from "@semiotic-experiment/chart-feeds"
      import type { createCountChart } from "@semiotic-experiment/chart-feeds/counts"
      const request = {
        idField: "id",
        showValues: true,
        aggregation: "count",
        capacity: 3,
        x: { start: 0, step: 1, bins: 3 },
        y: { start: 0, step: 1, bins: 3 }
      } satisfies HeatmapRequest
      declare const host: HTMLElement
      const chart = await mountHeatmap(host, request)
      const pushed = chart.push({ id: "one", x: 1, y: 0 })
      const receipt: typeof pushed = pushed
      void receipt.revision
      void receipt.changes
      void chart.update({ showValues: false })
      function inspectBins(owner: Pick<Awaited<ReturnType<typeof createCountChart>>, "binTrace">) {
        const trace: BinTrace = owner.binTrace({ unit: "orders" })
        return trace.inputs.map(row => row.omission ?? row.markId)
      }
      inspectBins(chart)
      chart.dispose()
      const board = createBinDashboard(host)
      const edition = await board.replace({ scope: "orders", revision: 1, idField: "id",
        data: [{ id: 1, x: 1 }], views: { Waits: { chart: "histogram", unit: "orders" } } })
      edition.recordsOf("Waits", edition.snapshot().views.Waits.groups[0].markId)
      board.dispose()
      const trend = trendView({ id: "station", label: "Station", unit: "kg",
        note: { id: "a", text: "Opening" }, data: [{ id: "a", x: 1, y: 1 }, { id: "b", x: 2, y: 4 }] })
      const parent = await mountPlot(host, { data: [{ id: trend.id, x: 1, y: 3 }], members: () => trend.members,
        mark: (_, {x, y}) => trend.mark({ x, y, width: 120, height: 40 }) })
      const detail = await trend.open(host, parent)
      detail.chart.toSVG()
      detail.back()
      parent.dispose()
      const histogram = await mountHistogram(host, { idField: "id" })
      inspectBins(histogram)
      histogram.dispose()
    `)
    const tsc = createRequire(import.meta.url).resolve("typescript/bin/tsc")
    execFileSync(process.execPath, [tsc, "--strict", "--noEmit", "--target", "es2022", "--module", "nodenext",
      "consumer.mts"], { cwd: consumer, stdio: "inherit" })
  }
  await page.emulateMedia({ reducedMotion: "reduce" })
  // Selection fades the other Canvas fills. Measure the printed digit against
  // its immediate surroundings on a white page, away from the selection ring.
  const contrast = await page.evaluate(async pkg => {
    const { mountHeatmap } = await import(pkg)
    const host = document.querySelector("main")
    const request = { showValues: true, animation: false, plot: { width: 280, height: 90 },
      x: { start: 0, step: 1, bins: 2 }, y: { start: 0, step: 1, bins: 1 },
      data: [{ x: 0, y: 0, value: 8 }, { x: 1, y: 0, value: 1 }] }
    const chart = await mountHeatmap(host, request)
    function digitContrast() {
      const { evidence, table } = chart.semanticScene()
      const box = table.rows[0].shape
      const canvas = host.querySelector("canvas")
      const x = (evidence.plot.x + box.x + box.width / 2) * canvas.width / evidence.width
      const y = (evidence.plot.y + box.y + box.height / 2) * canvas.height / evidence.height
      const pixels = canvas.getContext("2d").getImageData(x - 12, y - 12, 24, 24).data
      let low = 1, high = 0
      for (let i = 0; i < pixels.length; i += 4) {
        const [r, g, b] = [0, 1, 2].map(channel => {
          const v = 1 - (1 - pixels[i + channel] / 255) * pixels[i + 3] / 255
          return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
        })
        const light = 0.2126 * r + 0.7152 * g + 0.0722 * b
        low = Math.min(low, light)
        high = Math.max(high, light)
      }
      return (high + 0.05) / (low + 0.05)
    }
    try {
      const before = digitContrast()
      if (!chart.select("bin:1")) throw Error("Expected a selectable second cell")
      const selected = digitContrast()
      chart.select(null)
      await chart.update({ styleRules: [{ when: true, style: { fillOpacity: 0.25 } }] })
      const translucent = digitContrast()
      await chart.update({ showValues: false })
      return { before, selected, translucent, hidden: digitContrast() }
    } finally { chart.dispose() }
  }, pkg)
  assert.ok(contrast.before >= 4.5 && contrast.selected >= 4.5 && contrast.translucent >= 4.5 &&
    contrast.hidden === 1, JSON.stringify(contrast))
  console.log(browserEngine + " painted heatmap label contrast", contrast)
  const opened = await page.evaluate(async ({ grid, plot, arrivals }) => {
    const api = await import("@semiotic-experiment/chart-feeds")
    const mountHeatmap = (host, request, options) => api.mountHeatmap(host, request, { ...options, renderer: "svg" })
    const mountHistogram = (host, request, options) => api.mountHistogram(host, request, { ...options, renderer: "svg" })
    const main = document.querySelector("main")
    const aside = document.querySelector("aside")
    function call(run) {
      try {
        const result = run()
        if (result && typeof result.then === "function") {
          const failure = result.then(() => ({ rejected: false }), error => ({ rejected: true, message: error.message }))
          return failure
        }
        return { rejected: false }
      } catch (error) {
        return { rejected: true, sync: true, message: error.message }
      }
    }
    function values() {
      return [...document.querySelectorAll('[data-layer="values"] text')].map(node => ({
        text: node.textContent,
        hidden: node.getAttribute("aria-hidden"),
        events: node.getAttribute("pointer-events"),
        source: node.hasAttribute("data-source-id"),
        tab: node.hasAttribute("tabindex")
      }))
    }
    function cells(root) {
      return [...root.querySelectorAll("rect[data-source-id]")].map(rect => {
        const x = Number(rect.getAttribute("x")), y = Number(rect.getAttribute("y"))
        const width = Number(rect.getAttribute("width")), height = Number(rect.getAttribute("height"))
        const label = [...root.querySelectorAll('[data-layer="values"] text')].find(node =>
          Number(node.getAttribute("x")) === x + width / 2 && Number(node.getAttribute("y")) === y + height / 2)
        return { id: rect.dataset.sourceId, x, y, width, height, text: label ? label.textContent : null,
          label: rect.getAttribute("aria-label") }
      })
    }
    const badType = await call(() => mountHeatmap(aside, { ...grid, showValues: "yes", plot }))
    const unknown = await call(() => mountHeatmap(aside, { ...grid, notAValue: true, plot }))
    const omitted = await mountHeatmap(aside, { ...grid, showValues: undefined, plot, data: arrivals })
    const omittedCells = cells(aside)
    omitted.dispose()
    aside.replaceChildren()
    const hidden = await mountHeatmap(aside, { ...grid, showValues: false, plot, data: arrivals })
    const hiddenCells = cells(aside)
    const hiddenScene = hidden.semanticScene()
    hidden.dispose()
    aside.replaceChildren()
    const cramped = await mountHeatmap(aside, { ...grid, showValues: true, plot: { width: 36, height: 36 }, data: arrivals })
    const crampedCells = cells(aside)
    cramped.dispose()
    aside.replaceChildren()
    const contrastChart = await mountHeatmap(aside, {
      x: { start: 0, step: 1, bins: 5 }, y: { start: 0, step: 1, bins: 1 }, plot, showValues: true,
      data: [1, 2, 3, 4, 5].map((value, x) => ({ x, y: 0, value }))
    })
    const marks = [...aside.querySelectorAll("rect[data-source-id]")]
    const labels = [...aside.querySelectorAll('[data-layer="values"] text')]
    if (labels.length !== 5) throw Error("Expected a label for each contrast fixture")
    function luminance(node) {
      const [r, g, b] = getComputedStyle(node).fill.match(/[0-9.]+/g).map(Number).map(byte => {
        const s = byte / 255
        return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
      })
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    for (const [i, mark] of marks.entries()) {
      const [low, high] = [luminance(mark), luminance(labels[i])].sort((a, b) => a - b)
      if ((high + 0.05) / (low + 0.05) < 4.5) throw Error("Insufficient painted value contrast")
    }
    const mutations = new MutationObserver(() => {})
    mutations.observe(labels[4], { attributes: true, childList: true, subtree: true })
    contrastChart.push({ x: 1, y: 0, value: 1 })
    if (mutations.takeRecords().length) throw Error("An unrelated label was rewritten")
    mutations.disconnect()
    await contrastChart.update({ styleRules: [{ when: true, style: { fillOpacity: 0.25 } }] })
    const outlined = aside.querySelectorAll('[data-layer="values"] text')
    if (outlined.length !== 5) throw Error("Restyling lost cell labels")
    for (const label of outlined) {
      if (label.getAttribute("paint-order") !== "stroke" ||
          label.getAttribute("stroke") === label.getAttribute("fill")) throw Error("Missing contrast outline")
    }
    await contrastChart.update({ styleRules: undefined })
    if (aside.querySelector('[data-layer="values"] text[stroke]')) throw Error("Stale contrast outline")
    contrastChart.dispose()
    const histogram = await mountHistogram(aside, { x: grid.x, capacity: 3, data: [{ x: 1 }, { x: 1 }], animation: false })
    const histogramTexts = aside.querySelectorAll('[data-layer="marks"] text').length
    histogram.dispose()
    aside.replaceChildren()
    window.chart = await mountHeatmap(main, { ...grid, showValues: true, plot })
    const pushed = chart.push(arrivals)
    if (pushed && typeof pushed.then === "function") throw Error("push returned a promise")
    window.pair = () => {
      const labels = [...main.querySelectorAll('[data-layer="values"] text')]
      return Object.fromEntries([...main.querySelectorAll("rect[data-source-id]")].map(rect => {
        const x = Number(rect.getAttribute("x")) + Number(rect.getAttribute("width")) / 2
        const y = Number(rect.getAttribute("y")) + Number(rect.getAttribute("height")) / 2
        const label = labels.find(node => Number(node.getAttribute("x")) === x && Number(node.getAttribute("y")) === y)
        return [rect.dataset.sourceId, { rect, label }]
      }))
    }
    window.nodes = pair()
    const scene = chart.semanticScene()
    return { badType, unknown, omittedCells, hiddenCells, hiddenRows: hiddenScene.evidence.markCount,
      crampedCells, histogramTexts, pushed: { revision: pushed.revision, counted: pushed.counted,
        snapshot: chart.snapshot().revision }, values: values(), cells: cells(main),
      scene: { rows: scene.table.rows.map(row => ({ id: row.id, cells: row.cells, count: row.details.bin.count,
        shape: row.shape })), marks: scene.evidence.markCount, types: scene.evidence.markCountByType,
        presented: scene.evidence.presentation.presentedRevision, revision: scene.sourceRevision } }
  }, { grid, plot, arrivals })

  assert.deepEqual(opened.badType, { rejected: true, sync: true, message: "Expected a boolean showValues option" })
  assert.equal(opened.unknown.rejected, true)
  assert.equal(opened.unknown.message, "invalidInput")
  assert.equal(opened.unknown.sync, undefined)
  assert.deepEqual(opened.omittedCells.map(cell => cell.text), [null, null])
  assert.equal(opened.omittedCells.length, 2)
  assert.deepEqual(opened.hiddenCells.map(cell => cell.text), [null, null])
  assert.equal(opened.hiddenRows, 2)
  assert.deepEqual(opened.crampedCells.map(cell => [cell.text, cell.width < 20 && cell.height < 20]), [[null, true], [null, true]])
  assert.equal(opened.histogramTexts, 0)
  assert.equal(opened.pushed.revision, opened.pushed.snapshot)
  assert.equal(opened.pushed.counted, 3)
  const byId = Object.fromEntries(opened.cells.map(cell => [cell.id, cell]))
  assert.equal(byId["bin:1"].text, "2")
  assert.equal(byId["bin:3"].text, "1")
  assert.deepEqual(opened.values.map(value => value.text).sort(), ["1", "2"])
  for (const value of opened.values) {
    assert.equal(value.hidden, "true")
    assert.equal(value.events, "none")
    assert.equal(value.source, false)
    assert.equal(value.tab, false)
  }
  assert.deepEqual(opened.scene.types, { rect: 2 })
  assert.equal(opened.scene.marks, 2)
  assert.equal(opened.scene.presented, opened.scene.revision)
  assert.deepEqual(opened.scene.rows.map(row => [row.id, row.count, row.cells[1]]), [["bin:1", 2, 2], ["bin:3", 1, 1]])
  for (const row of opened.scene.rows) {
    const painted = byId[row.id]
    assert.equal(painted.label.includes("Count " + row.count), true)
    assert.deepEqual(row.shape, { kind: "rect", x: painted.x, y: painted.y, width: painted.width, height: painted.height })
  }

  const mark = page.locator('main rect[data-source-id="bin:3"]')
  const tip = page.locator("main").getByRole("tooltip")
  await mark.hover()
  await tip.waitFor()
  const hovered = await mark.getAttribute("aria-label")
  assert.equal(await tip.innerText(), hovered)
  assert.match(hovered, /Count 1/)
  const graphic = page.locator("main svg")
  const wide = await graphic.boundingBox()
  await page.evaluate(() => { document.querySelector("main").style.width = "640px" })
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  const narrow = await graphic.boundingBox()
  assert.ok(narrow && wide && narrow.width < wide.width, "svg bounds changed from " + wide?.width + " to " + narrow?.width)
  await assertBesideTooltip(mark, tip)
  await page.mouse.move(0, 0)
  await tip.waitFor({ state: "hidden" })
  await mark.focus()
  await tip.waitFor()
  assert.equal(await tip.innerText(), hovered)
  await page.keyboard.press("Escape")
  await tip.waitFor({ state: "hidden" })
  assert.equal(await page.getByRole("tooltip").count(), 0)

  const updated = await page.evaluate(async () => {
    function scene() { return chart.semanticScene() }
    const pushed = chart.push({ x: 0, y: 1 })
    if (pushed && typeof pushed.then === "function") throw Error("push returned a promise")
    const after = pair()
    const read = id => after[id].label.textContent
    const moved = { bin1: read("bin:1"), bin3: read("bin:3"),
      sameRect1: nodes["bin:1"].rect === after["bin:1"].rect, sameRect3: nodes["bin:3"].rect === after["bin:3"].rect,
      sameLabel1: nodes["bin:1"].label === after["bin:1"].label, sameLabel3: nodes["bin:3"].label === after["bin:3"].label,
      rows: scene().table.rows.map(row => [row.id, row.details.bin.count]) }
    const stable = JSON.stringify(scene())
    const labels = [...document.querySelectorAll('[data-layer="values"] text')].map(node => node.textContent).sort()
    const snap = JSON.stringify(chart.snapshot())
    let rejected
    try {
      const result = chart.push([{ x: 0, y: 1 }, { x: "no", y: 0 }])
      if (result && typeof result.then === "function") result.catch(() => {})
      rejected = { sync: false }
    } catch (error) {
      rejected = { sync: true, message: error.message }
    }
    const sceneSame = JSON.stringify(scene()) === stable
    const labelsSame = [...document.querySelectorAll('[data-layer="values"] text')].map(node => node.textContent).sort().join() === labels.join()
    const snapshotSame = JSON.stringify(chart.snapshot()) === snap
    let badToggle
    try { await chart.update({ showValues: "no" }) } catch (error) { badToggle = error.message }
    await chart.update({ showValues: false })
    const hidden = { texts: document.querySelectorAll('[data-layer="values"] text').length,
      rects: [nodes["bin:1"].rect, nodes["bin:3"].rect].every(rect => rect.isConnected),
      scene: JSON.stringify(scene()) === stable }
    await chart.update({ showValues: true })
    const restored = pair()
    const on = { texts: [restored["bin:1"].label.textContent, restored["bin:3"].label.textContent],
      rects: restored["bin:1"].rect === nodes["bin:1"].rect && restored["bin:3"].rect === nodes["bin:3"].rect,
      scene: JSON.stringify(scene()) === stable }
    window.nodes = restored
    const recovered = chart.push([{ x: 0, y: 1 }, { x: 0, y: 1 }])
    const left = pair()
    return { moved, rejected, sceneSame, labelsSame, snapshotSame, badToggle, hidden, on,
      recovered: { counted: recovered.counted, counts: chart.snapshot().counts.filter(Boolean) },
      left: { bin1: Boolean(left["bin:1"]), bin3: left["bin:3"]?.label.textContent,
        label1: nodes["bin:1"].label.isConnected, sameLabel3: nodes["bin:3"].label === left["bin:3"].label,
        rect3: nodes["bin:3"].rect === left["bin:3"].rect, rect1: nodes["bin:1"].rect.isConnected } }
  })
  assert.deepEqual(updated.moved, { bin1: "1", bin3: "2", sameRect1: true, sameRect3: true, sameLabel1: true, sameLabel3: true,
    rows: [["bin:1", 1], ["bin:3", 2]] })
  assert.deepEqual(updated.rejected, { sync: true, message: "invalidInput" })
  assert.equal(updated.sceneSame, true)
  assert.equal(updated.labelsSame, true)
  assert.equal(updated.snapshotSame, true)
  assert.equal(updated.badToggle, "Expected a boolean showValues option")
  assert.deepEqual(updated.hidden, { texts: 0, rects: true, scene: true })
  assert.deepEqual(updated.on, { texts: ["1", "2"], rects: true, scene: true })
  assert.equal(updated.left.bin1, false)
  assert.equal(updated.left.bin3, "3")
  assert.equal(updated.left.label1, false)
  assert.equal(updated.left.sameLabel3, true)
  assert.equal(updated.left.rect3, true)
  assert.equal(updated.left.rect1, false)
  assert.deepEqual(updated.recovered.counts, [3])
  await page.evaluate(() => { chart.dispose(); document.querySelector("main").style.width = "" })
  // Asked for a legend, a heatmap lists its color scale above the plot, and the list follows the data.
  const key = await page.evaluate(async pkg => {
    const { mountHeatmap } = await import(pkg), host = document.querySelector("main")
    const request = { animation: false, valueField: "v", aggregation: "sum", x: { start: 0, step: 1, bins: 2 }, y: { start: 0, step: 1, bins: 2 },
      data: [{ x: 0, y: 0, v: 4 }, { x: 1, y: 0, v: 2 }] }
    const texts = () => Array.from(host.querySelectorAll('[data-layer="legend"] text'), text => text.textContent)
    const swatches = () => Array.from(host.querySelectorAll('[data-layer="legend"] rect'), rect => rect.getAttribute("fill"))
    const plain = await mountHeatmap(host, request)
    const without = [texts(), plain.semanticScene().evidence.plot.y]
    plain.dispose()
    const keyed = await mountHeatmap(host, { ...request, legend: true })
    const first = [texts(), swatches(), keyed.semanticScene().evidence.plot.y, keyed.semanticScene().table.totalRows]
    keyed.push([{ x: 1, y: 1, v: -8 }])
    await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))
    const later = texts()
    keyed.dispose()
    const small = await mountHeatmap(host, { ...request, legend: true, mode: "sparkline" })
    const entries = Array.from(host.querySelectorAll('[data-layer="legend"] text'))
    const sparkline = { labels: texts(), swatches: swatches().length,
      rows: new Set(entries.map(label => label.getAttribute("y"))).size }
    small.dispose()
    return { without, first, later, sparkline }
  }, pkg)
  assert.deepEqual(key.without[0], [])
  // Each stop is painted, from the color of an empty cell to the color of the fullest.
  assert.deepEqual(key.first[0], ["0", "1", "2", "3", "4"])
  assert.deepEqual([key.first[1].length, new Set(key.first[1]).size, key.first[1][0], key.first[1][4]], [5, 5, "#e3eded", "#0a5466"])
  assert.ok(key.first[2] > key.without[1], "the key takes its row above the plot")
  assert.equal(key.first[3], 2)
  assert.deepEqual(key.later, ["-8", "-4", "0", "2", "4"])
  // An explicit key wins over sparkline mode. Even at 120 pixels its high end remains visible.
  assert.deepEqual(key.sparkline.labels, ["0", "1", "2", "3", "4"])
  assert.equal(key.sparkline.swatches, 5)
  assert.ok(key.sparkline.rows > 1)
  assert.equal(await page.locator("#keep").count(), 1)
  assert.equal(await page.locator("main svg").count(), 0)
  console.log(browserEngine + " heatmap cells read 2 and 1, then 1 and 2, then 3 after eviction")
}, pkg)
