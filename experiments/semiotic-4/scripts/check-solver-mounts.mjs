import { checkNetworkMotion } from "./check-network-motion.mjs"
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { writeFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { join } from "node:path"
import { corpus, plot } from "../graduation/chart-solvers/corpus.mjs"
import { withPackedBrowser, auditMountedChart } from "./packed-browser-consumer.mjs"
import { checkPatternPaint } from "./check-pattern-paint.mjs"
import { checkSceneMotion } from "./check-scene-motion.mjs"
import { checkSpecializedMotion } from "./check-specialized-motion.mjs"
import { checkSolverMotion } from "./check-solver-motion.mjs"
import { solverWitnesses } from "./solver-mount-witnesses.mjs"

// Logical positions and expected source readings in the independent graduation fixtures.
const probes = {
  bump: [30, 140, "A · morning · rank 2 · 1"], area: [24, 110, "B · morning · 3"],
  difference: [30, 80, "B higher"], "stacked-area": [24, 150, "A · morning · 1"],
  "multi-axis-line": [30, 140, "A · morning · 1"], "grouped-bar": [30, 135, "morning · A · 1"],
  "stacked-bar": [30, 135, "morning · A · 1"], likert: [120, 80, "q · neutral · 2"],
  swimlane: [30, 20, "morning · A · 1"], dot: [120, 157, "sample 0 · 1"], swarm: [120, 157, "sample 0 · 1"],
  box: [80, 80, "median · 2"], violin: [120, 80, "density · 4"], pie: [160, 40, "A · 1"],
  donut: [160, 40, "A · 1"], gauge: [48, 88, "level · reading · 50"], funnel: [120, 40, "A · 1"],
  choropleth: [106, 80, "island · 7"], "proportional-symbol-map": [130, 80, "east · 4"],
  "flow-map": [198, 80, "170, 0 → -170, 0"], "distance-cartogram": [200, 80, "east · 4"],
  "tile-map": [40, 40, "Tile 1/0/0 · 0"], "word-cloud": [118, 80, "B · 3"],
  "motif-braid": [120, 60, "one · A → B"], "dependency-forest": [120, 80, "B · 2"],
  "resolution-atlas": [80, 80, "B · group A at 2"], "boundary-loom": [40, 27, "ab · A → B · source"]
}
const name = "@semiotic-experiment/chart-feeds"
const [tarball] = process.argv.slice(2)
await withPackedBrowser(tarball, async ({ page, consumer, wasmRequests }) => {
  const sampleTypes = solverWitnesses.map(({ chart, mount }) => {
    const [, data] = corpus.find(([id]) => id === chart)
    return "await " + mount + "(host, { data: " + JSON.stringify(data(false)) + " })"
  })
  await writeFile(join(consumer, "consumer.mts"), [
    "import { " + solverWitnesses.map(w => w.mount).join(", ") + " } from '" + name + "'",
    "declare const host: HTMLElement", ...sampleTypes,
    "const gauge = await mountGauge(host, { data: { rows: [{ id: 'level', value: 35 }], sweep: 240, arcWidth: .24, cornerRadius: 12,",
    "  centerLabel: 'Used', annotations: [{ value: 80, label: 'Limit', type: 'needle' }] } })",
    "gauge.push({ rows: [{ id: 'level', value: 40 }], showNeedle: false })",
    "// @ts-expect-error A reference belongs on the gauge scale",
    "gauge.push({ rows: [{ id: 'level', value: 40 }], annotations: [{ label: 'Limit' }] })",
    "import { mountSankey } from '" + name + "'",
    "const transfers = await mountSankey(host, { edgePulseBy: 'source' })",
    "transfers.setEdgePulseBy('either')",
    "transfers.setEdgeStyleBy('source')",
    "transfers.setEdgeStyleBy({ pending: 'either', projected: 'target' })",
    "// @ts-expect-error unsupported node state",
    "transfers.setEdgeStyleBy({ future: 'source' })",
    "// @ts-expect-error pulse follows the named endpoints",
    "transfers.setEdgePulseBy('node')",
    "import { prepareBoxPlot, type BoxTrace } from '" + name + "'",
    "const prepared = prepareBoxPlot({data: [{id:'sale',region:'North',amount:25}], categoryField:'region', valueField:'amount', unit:'USD', revision:1})",
    "const trace: BoxTrace = prepared.trace",
    "await mountViolin(host, {data: {groups: [], orientation: 'radial', valueExtent: [0, 10], bins: 25, showIQR: true}})",
    "await mountViolin(host, {data: {groups: [], orientation: 'horizontal', ridge: 1.5}})",
    "await mountBox(host, {data: {...prepared.data, orientation: 'horizontal', outlierRadius: 6, showOutliers: true}})",
    "const box = await mountBox(host, {data: prepared.data, animation: {transition: {durationMs: 200, easing: 'easeInOut'}}})",
    "await box.animation?.finished()",
    "// @ts-expect-error staggering individual vertices would split shared boundaries",
    "await mountBox(host, {data: prepared.data, animation: {transition: {staggerMs: 10}}})",
    "await mountChoropleth(host, {data: [], animation: true})",
    "box.select(trace.groups[0].median.markId)",
    "await mountPie(host, { data: { rows: [{ id: 'a', value: 1 }] }, legend: { interaction: 'highlight' } })",
    "// @ts-expect-error a value ramp has no named series to highlight",
    "await mountChoropleth(host, { data: [], legend: { interaction: 'highlight' } })",
    "// @ts-expect-error a donut needs identified part values",
    "await mountDonut(host, { data: { rows: [{ id: 'a', values: [1] }] } })",
    "const owner = await mountWordCloud(host, {data: [{id:'a', text:'alpha', fontSize:16, weight:1}]})",
    "owner.push([]).marks", "owner.semanticScene().evidence", "owner.dispose()"
  ].join("\n"))
  execFileSync(process.execPath, [createRequire(import.meta.url).resolve("typescript/bin/tsc"),
    "--strict", "--noEmit", "--target", "es2022", "--module", "nodenext", "consumer.mts"], { cwd: consumer, stdio: "inherit" })
  assert.deepEqual(solverWitnesses.map(w => w.chart).sort(), corpus.map(([id]) => id)
    .filter(id => !["bubble", "quadrant", "candlestick", "radar", "scatterplot-matrix"].includes(id)).sort())
  for (const { chart, mount, cells } of solverWitnesses) {
    const [, data, validate] = corpus.find(([id]) => id === chart)
    const initial = data(false), next = data(true)
    const result = await page.evaluate(async ({ name, mount, plot, data }) => {
      const entry = await import(name)
      const owner = window.owner = await entry[mount](document.querySelector("main"), { plot, data, title: "Source chart" })
      const scene = owner.snapshot(), page = owner.semanticScene()
      return { scene, page, dom: [...document.querySelectorAll("main tbody tr")].map(r =>
        [r.dataset.sourceId, [...r.cells].map(cell => cell.textContent)]) }
    }, { name, mount, plot, data: initial })
    validate(result.scene, false)
    assert.equal(result.scene.sourceRevision, 0)
    assert.deepEqual(result.scene.data, initial)
    const rows = result.page.table.rows
    assert.deepEqual(result.dom, rows.map(r => [r.id, r.cells.map(String)]), chart)
    assert.equal(new Set(rows.map(r => r.id)).size, rows.length)
    assert.deepEqual(rows[0].cells, cells, chart)
    const canvas = page.locator("main canvas"), group = page.getByRole("group", { name: "Source chart" })
    const tip = page.locator('main [role="tooltip"]')
    await group.focus()
    await page.keyboard.press("Home")
    assert.ok((await tip.innerText()).includes(cells.join(" · ")), chart + " keyboard source")
    await page.keyboard.press("Escape")
    assert.equal(await tip.isVisible(), false, chart + " keyboard dismissal")
    if (chart === "choropleth") {
      await page.evaluate(() => window.owner.push([{ id: "island", value: 7, rings: [
        [[-40,-40],[40,-40],[40,40],[-40,40],[-40,-40]],
        [[-10,-10],[10,-10],[10,10],[-10,10],[-10,-10]]
      ] }]))
    }
    const [x, y, text] = probes[chart]
    const box = await canvas.boundingBox()
    const png = await canvas.screenshot({ scale: "css" })
    const ink = await page.evaluate(async ({ chart, x, y, png }) => {
      const image = new Image()
      image.src = "data:image/png;base64," + png
      await image.decode()
      const copy = document.createElement("canvas")
      copy.width = image.width
      copy.height = image.height
      const ctx = copy.getContext("2d")
      ctx.drawImage(image, 0, 0)
      if (chart === "box") {
        // The probe is inside the box, away from the vertical whisker.
        // A solid box in the line's color also passes a presence-only check.
        const red = y => ctx.getImageData(x, y, 1, 1).data[0]
        return red(y - 8) - Math.min(red(y - 1), red(y)) > 60
      }
      const pixels = ctx.getImageData(x - 3, y - 3, 7, 7).data
      for (let i = 0; i < pixels.length; i += 4) if (pixels[i] < 235 && pixels[i + 3]) return true
      return false
    }, { chart, x, y, png: png.toString("base64") })
    assert.ok(ink, chart + " visible painted witness")
    await page.mouse.move(box.x + x, box.y + y)
    assert.ok(await tip.isVisible() && (await tip.innerText()).includes(text), chart + " pointer: " + await tip.textContent())
    if (["donut", "choropleth"].includes(chart)) {
      await page.mouse.move(box.x + 120, box.y + 80)
      assert.equal(await tip.isVisible(), false, chart + " hole is empty")
    }
    await page.locator("main").evaluate(el => { el.style.width = "180px" })
    const scaled = await canvas.boundingBox()
    await page.mouse.move(scaled.x + x * scaled.width / plot.width, scaled.y + y * scaled.height / plot.height)
    assert.ok(await tip.isVisible() && (await tip.innerText()).includes(text), chart + " resized pointer")
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    // The tooltip stays inside the chart's frame: the plot and the axes and legend around it.
    const placed = await tip.boundingBox(), around = await group.boundingBox()
    assert.ok(placed.x >= around.x - 2 && placed.x + placed.width <= around.x + around.width + 2, chart + " resized placement: " + JSON.stringify({ around, placed }))
    await page.mouse.move(800, 500)
    assert.equal(await tip.isVisible(), false)
    await page.locator("main").evaluate(el => { el.style.width = "" })
    const update = await page.evaluate(async ({ name, mount, next, plot }) => {
      const owner = window.owner, before = owner.snapshot()
      let refused = false
      try { owner.push(null) } catch { refused = true }
      const rollback = JSON.stringify(before) === JSON.stringify(owner.snapshot())
      const shot = owner.push(next)
      const page = owner.semanticScene()
      const fresh = await (await import(name))[mount](document.querySelector("aside"), { plot, data: next })
      const same = JSON.stringify(shot.marks) === JSON.stringify(fresh.snapshot().marks) &&
        JSON.stringify(page.table) === JSON.stringify(fresh.semanticScene().table)
      fresh.dispose()
      page.table.rows[0].cells.fill("mutated")
      shot.data = null
      return { shot: owner.snapshot(), same, rollback, refused, detached: owner.semanticScene().table.rows[0].cells[0] !== "mutated" }
    }, { name, mount, next, plot })
    validate(update.shot, true)
    assert.equal(update.shot.sourceRevision, chart === "choropleth" ? 2 : 1)
    assert.deepEqual(update.shot.data, next)
    for (const key of ["same", "rollback", "refused", "detached"]) assert.ok(update[key], chart + " " + key)
    if (chart === "box") {
      const result = await page.evaluate(async name => {
        const { prepareBoxPlot } = await import(name)
        const data = [20, 26, 28, 80, -7, null].map((amount, i) => ({ id: String(i), region: "South", amount }))
        const prepared = prepareBoxPlot({ data, categoryField: "region", valueField: "amount", inset: 8,
          unit: "USD", revision: 3 })
        const scene = window.owner.reset(prepared.data)
        const { median, quartiles, whisker, outliers } = prepared.trace.groups[0]
        const rows = new Map(window.owner.semanticScene().table.rows.map(row => [row.id, row]))
        const readings = [median, quartiles, whisker, whisker.lower, whisker.upper, ...outliers]
        return {
          range: scene.scales.find(scale => scale.id === "value").range,
          readings: readings.map(r => rows.get(r.markId).cells[1]),
          selected: readings.map(r => window.owner.select(r.markId) && window.owner.state().selected.id === r.markId),
        }
      }, name)
      assert.deepEqual(result.range, [plot.height - 8, 8])
      assert.deepEqual(result.readings, [26, "20 to 28", "20 to 28", 20, 28, 80, -7])
      assert.deepEqual(result.selected, Array(7).fill(true))
    }
    if (chart === "word-cloud") {
      const measured = await page.evaluate(() => window.owner.push([{ id: "w", text: "Weight", fontSize: 20, weight: 3 }]))
      assert.ok(measured.marks[0].width > 20 && measured.marks[0].height > 5)
    }
    await auditMountedChart(page, "main")
    if (chart === "bump") {
      const tied = await page.evaluate(() => window.owner.semanticScene().table.rows
        .filter(row => JSON.parse(row.id)[2] === "night").map(row => row.cells))
      assert.deepEqual(tied, [["A · night · rank 1", 2], ["B · night · rank 1", 2]])
      await group.focus()
      await page.keyboard.press("Home")
      const retained = await page.evaluate(() => {
        const owner = window.owner, { data, sourceRevision } = owner.snapshot()
        const id = owner.semanticScene(0, 1).table.rows[0].id
        const before = document.querySelector('[role="tooltip"]').textContent
        let refused = false
        try { owner.push({ ...data, rows: [...data.rows, { id: "bad", values: [] }] }) } catch { refused = true }
        const intact = owner.snapshot().sourceRevision === sourceRevision && before === document.querySelector('[role="tooltip"]').textContent
        const changed = owner.push({ series: [...data.series].reverse(),
          rows: data.rows.map(row => ({ ...row, values: [...row.values].reverse() })) })
        const moved = owner.semanticScene().table.rows.find(row => row.id === id)
        return { refused, intact, moved, revision: changed.sourceRevision, tip: document.querySelector('[role="tooltip"]').textContent }
      })
      assert.ok(retained.refused && retained.intact && retained.moved.rowIndex > 0)
      assert.ok(retained.tip.includes(retained.moved.cells.join(" · ")))
      await page.evaluate(() => window.owner.push({ series: ["A", "B"], rows: [] }))
      assert.equal(await tip.isVisible(), false)
      assert.equal(await page.locator("main tbody tr").count(), 0)
    }
    if (["pie", "donut", "gauge"].includes(chart)) {
      const empty = await page.evaluate(chart => {
        const owner = window.owner
        const data = value => ({ rows: [{ id: "A", value }, ...(chart === "gauge" ? [] : [{ id: "B", value: 2 }])] })
        owner.push(data(1))
        const index = chart === "gauge" ? 1 : 0
        const id = owner.semanticScene().table.rows[index].id
        const selected = owner.select(id)
        owner.push(data(0))
        const reading = owner.semanticScene().table.rows[index]
        const disabled = document.querySelectorAll("main tbody button")[index].getAttribute("aria-disabled")
        return { selected, disabled, shape: reading.shape, again: owner.select(id), current: owner.state().selected }
      }, chart)
      assert.deepEqual(empty, { selected: true, disabled: "true", shape: null, again: false, current: null }, chart)
      await group.focus()
      await page.keyboard.press(chart === "gauge" ? "End" : "Home")
      assert.equal(await page.evaluate(() => window.owner.state().focused?.id),
        await page.locator('main tbody tr:has(button:not([aria-disabled]))').getAttribute("data-source-id"), chart)
    }
    if (chart === "stacked-area") {
      const crossings = await page.evaluate(() => {
        const owner = window.owner
        owner.push({ series: ["A", "B"], rows: [
          { id: "start", x: .1, values: [-1, 3] }, { id: "middle", x: .7, values: [2, 1] },
          { id: "end", x: 4.3, values: [-4, -2] }] })
        return owner.semanticScene().table.rows.map(row => row.cells).sort()
      })
      assert.deepEqual(crossings, [["A · start", -1], ["A · middle", 2], ["A · end", -4],
        ["B · start", 3], ["B · middle", 1], ["B · end", -2]].sort())
    }
    await page.evaluate(() => { window.owner.dispose(); window.owner.dispose() })
    assert.equal(await canvas.count(), 0)
  }
  {
    // Two ridges overlap. The pointer reads the one in front, and each name stands at its own foot.
    const ridge = await page.evaluate(async ({ name }) => {
      const { mountViolin } = await import(name), samples = (id, at) => [-2, -1, -.5, 0, 0, .5, 1, 2].map((n, i) => ({ id: id + i, value: at + n }))
      const data = { orientation: "horizontal", ridge: 2, valueExtent: [0, 10], groups: [
        { id: "Back", samples: samples("b", 5) }, { id: "Front", samples: samples("f", 5) }, { id: "Empty", samples: [] }] }
      const owner = window.owner = await mountViolin(document.querySelector("main"), { plot: { width: 300, height: 200 }, data })
      const main = document.querySelector("main"), refused = []
      const ticks = Array.from(main.querySelectorAll('text[data-axis="y"]'), text => [text.textContent, Number(text.getAttribute("y"))])
      for (const bad of [{ ridge: 0 }, { ridge: 9 }, { orientation: "vertical" }]) {
        try { owner.reset({ ...data, ...bad }) } catch (error) { refused.push(error.message) }
      }
      const feet = owner.snapshot().marks.map(mark => mark.points[0][1])
      return { ticks, feet, refused: refused.length, revision: owner.snapshot().sourceRevision, ids: owner.contributorFrame().marks.map(mark => mark.members.length) }
    }, { name })
    const band = 200 / 4.15
    assert.deepEqual(ridge.ticks.map(([label]) => label), ["Back", "Front", "Empty"])
    ridge.ticks.forEach(([, y], i) => assert.ok(Math.abs(y - band * (i + 2)) < 0.02, "name " + i + " stands at " + y))
    ridge.feet.forEach((y, i) => assert.ok(Math.abs(y - band * (i + 2)) < 1e-6))
    assert.equal(ridge.refused, 3)
    assert.equal(ridge.revision, 0, "a refused ridge keeps the chart")
    assert.deepEqual(ridge.ids, [8, 8])
    const tip = page.locator('main [role="tooltip"]')
    for (const width of ["", "180px"]) {
      await page.locator("main").evaluate((el, w) => { el.style.width = w }, width)
      const box = await page.locator("main canvas").boundingBox()
      for (const [y, reads] of [[0.6, "Back"], [2.5, "Front"], [1.6, "Front"]]) {
        await page.mouse.move(box.x + box.width / 2, box.y + box.height * y * band / 200)
        await tip.waitFor({ timeout: 3000 })
        assert.match(await tip.innerText(), new RegExp("^" + reads + " · density · 8 · samples"))
      }
      await page.keyboard.press("Escape")
      await tip.waitFor({ state: "hidden" })
      await page.mouse.move(800, 500)
    }
    await page.evaluate(() => { document.querySelector("main").style.width = ""; window.owner.dispose() })
  }
  for (const mount of ["mountDot", "mountSwarm", "mountBox", "mountViolin"]) {
    for (const orientation of ["horizontal", "radial"]) {
      const { domain, role, ids } = await page.evaluate(async ({ name, mount, plot, orientation }) => {
        const entry = await import(name)
        const samples = [1,2,3,4,5].map(value => ({ id: "s" + value, value }))
        const data = { groups: [{ id: "A", samples }, { id: "empty", samples: [] }],
          valueExtent: [0, 6], orientation,
          ...(mount === "mountViolin" && { showIQR: true, bins: 25 }) }
        const owner = window.owner = await entry[mount](document.querySelector("main"), { plot, data })
        const { marks, scales } = owner.snapshot()
        const ids = owner.semanticScene().table.rows.map(row => row.id)
        const role = marks.some(mark => mark.role === "median") ? "median" : "sample s3"
        return { domain: scales[0].domain, role, ids }
      }, { name, mount, plot, orientation })
      assert.deepEqual(domain, [0, 6])
      assert.ok(ids.every(id => id.includes('"A"')))
      if (orientation === "horizontal") {
        assert.deepEqual(await page.locator('main text[data-axis="y"]').allTextContents(), ["A", "empty"])
      } else assert.equal(await page.locator("main [data-axis]").count(), 0)
      const tip = page.locator('main [role="tooltip"]')
      for (const width of ["", "180px"]) {
        await page.locator("main").evaluate((el, w) => { el.style.width = w }, width)
        const box = await page.locator("main canvas").boundingBox()
        await page.mouse.move(box.x + box.width / 2, box.y + box.height * (orientation === "horizontal" ? 40 : 30) / plot.height)
        await tip.waitFor({ timeout: 3000 })
        assert.ok((await tip.innerText()).includes("A · " + role + " · 3"), [mount, orientation, await tip.innerText()].join(" "))
        const rect = await tip.boundingBox()
        assert.ok(rect.width && rect.x >= 0 && rect.x + rect.width <= page.viewportSize().width + 1)
        await page.keyboard.press("Escape")
        await tip.waitFor({ state: "hidden" })
        await page.mouse.move(800, 500)
      }
      if (orientation === "horizontal" && mount === "mountSwarm") {
        const { ticks, centers } = await page.evaluate(() => {
          const { data } = window.owner.snapshot()
          const samples = ["one", "two"].map(id => ({ id, value: 3 }))
          const { marks } = window.owner.reset({ ...data, groups: [{ id: "A", samples }, data.groups[1]] })
          const ticks = Array.from(document.querySelectorAll('main text[data-axis="y"]'), el => Number(el.getAttribute("y")))
          return { ticks, centers: marks.map(mark => mark.y) }
        })
        assert.deepEqual(centers.slice().sort((a,b) => a - b), [34, 40])
        assert.deepEqual(ticks, [37, 120], "ticks center on packed marks or the reserved empty band")
      }
      if (orientation === "radial" && mount === "mountViolin") {
        await page.evaluate(() => {
          const { data } = window.owner.snapshot()
          window.owner.reset({ ...data, groups: [data.groups[0]], bandwidth: 100, bins: 2, showIQR: false })
        })
        const box = await page.locator("main canvas").boundingBox()
        await page.mouse.move(box.x + box.width / 2, box.y + box.height * 30 / plot.height)
        await tip.waitFor({ timeout: 3000 })
        assert.match(await tip.innerText(), /A · density · 5/)
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
        await tip.waitFor({ state: "hidden", timeout: 3000 })
      }
      const filtered = await page.evaluate(() => {
        const owner = window.owner
        const { data } = owner.snapshot()
        const groups = data.groups.map(g => ({ ...g, samples: [] }))
        const cleared = owner.reset({ ...data, groups })
        let rejected = false
        try { owner.reset({ ...data, valueExtent: [0, 2] }) } catch { rejected = true }
        const unchanged = owner.snapshot().sourceRevision === cleared.sourceRevision
        const restored = owner.reset(data)
        owner.dispose()
        document.querySelector("main").style.width = ""
        return [cleared.scales, restored.scales, cleared.marks.length, rejected, unchanged]
      })
      assert.deepEqual(filtered.slice(1), [filtered[0], 0, true, true])
    }
  }
  // Horizontal groups and divergent stacks must put the category on the
  // vertical axis. Inspect the negative mark at the position the reader sees.
  for (const mount of ["mountGroupedBar", "mountStackedBar"]) {
    const rows = await page.evaluate(async ({ name, mount, plot }) => {
      const data = { series: ["Sales", "Refunds"], orientation: "horizontal",
        rows: [{ id: "Mon", values: [5, -2] }, { id: "Tue", values: [4, -3] }] }
      window.owner = await (await import(name))[mount](document.querySelector("main"), { plot, data, animation: false })
      return window.owner.semanticScene().table.rows
    }, { name, mount, plot })
    assert.deepEqual(await page.locator('main text[data-axis="y"]').allTextContents(), ["Mon", "Tue"])
    const [gain, refund] = rows.map(row => row.shape)
    assert.ok(Math.abs(refund.x + refund.width - gain.x) < 1e-8)
    assert.equal(gain.y === refund.y, mount === "mountStackedBar")
    const tip = page.locator('main [role="tooltip"]')
    for (const width of ["", "180px"]) {
      await page.locator("main").evaluate((el, w) => { el.style.width = w }, width)
      const box = await page.locator("main canvas").boundingBox()
      await page.mouse.move(box.x + (refund.x + refund.width / 2) * box.width / plot.width,
        box.y + (refund.y + refund.height / 2) * box.height / plot.height)
      await tip.waitFor()
      assert.match(await tip.innerText(), /Mon · Refunds · -2/)
      await page.keyboard.press("Escape")
      await tip.waitFor({ state: "hidden" })
      await page.mouse.move(800, 500)
    }
    await page.evaluate(() => { window.owner.dispose(); document.querySelector("main").style.width = "" })
  }
  // Each module is fetched once: the solver, and the furniture view every chart's frame shares.
  assert.deepEqual(wasmRequests.map(r => r.file.split("/").pop()).sort(), ["chart-solvers.wasm", "rect-view.wasm"])
  await checkSolverMotion(page, name)
  await checkSpecializedMotion(page, name)
  await checkSceneMotion(page, name)
  await checkPatternPaint(page, name)
  await checkNetworkMotion(page, name)
  assert.equal(wasmRequests.filter(r => r.file.endsWith("semiotic_motion.wasm")).length, 1)
}, name, [], { deviceScaleFactor: 2 })
console.log("Verified source readings, Canvas pixels, real hover, resize, keyboard and replacement for all 27 mounts")
