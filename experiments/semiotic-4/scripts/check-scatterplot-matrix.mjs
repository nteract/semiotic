// The scatterplot matrix is a composition of linked charts: a plot for each
// pair of fields and a histogram for each field. This check hovers real
// points and bars, brushes one panel and reads the others, and proves the
// one legend, the one table and the data updates, at both resolutions.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { writeFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { join } from "node:path"
import { auditMountedChart, withPackedBrowser } from "./packed-browser-consumer.mjs"

const [tarball] = process.argv.slice(2)
assert.ok(tarball, "Expected the installed chart-feeds tarball")
const pkg = "@semiotic-experiment/chart-feeds"
const series = ["a", "b", "c"]
// Every pair of a and b is one row, so the a-by-b panel is a six by four lattice of points.
const rows = Array.from({ length: 24 }, (_, i) => ({ id: "r" + i, values: [i % 6, Math.floor(i / 6), (i * 5) % 24], category: i % 2 ? "odd" : "even" }))
const panel = (x, y) => JSON.stringify([x, y])
const theme = { version: 1, colors: { primary: "#7b3fa1", categorical: ["#7b3fa1", "#d1782b", "#2f8f6b"], background: "#fbf7ef", text: "#2a2118" } }
const near = (actual, expected, label) => {
  for (let i = 0; i < 3; i++) assert.ok(Math.abs(actual[i] - expected[i]) <= 3, label + ": " + actual + " vs " + expected)
}
const rgb = text => text.match(/\d+/g).slice(0, 3).map(Number)

async function typed(consumer) {
  await writeFile(join(consumer, "consumer.mts"), `
    import { mountScatterplotMatrix } from "@semiotic-experiment/chart-feeds"
    import type { ScatterplotMatrixState } from "@semiotic-experiment/chart-feeds"
    declare const host: HTMLElement
    const matrix = await mountScatterplotMatrix(host, { brush: "crossfilter", legend: { interaction: "filter" }, axes: { x: { ticks: 3 }, y: false },
      data: { series: ["A", "B"], rows: [{ id: "night", values: [2, 2], category: "late" }] } },
      { format: { A: value => value + " m" }, onChange(state: ScatterplotMatrixState) { void state.passing } })
    const held: readonly (string | number)[] | null = matrix.state().passing
    const shot = await matrix.push({ id: "morning", values: [1, 3] })
    const first: "plot" | "histogram" = shot.panels[0].chart
    matrix.cell("A", "B").brush({ x: [1, 2], y: [1, 2] })
    matrix.cell("A").brush(null)
    matrix.hide?.(["late"])
    // @ts-expect-error a matrix names its axes by their fields
    await mountScatterplotMatrix(host, { axes: { x: { label: "no" } }, data: { series: ["A"] } })
    // @ts-expect-error the brush belongs to the link between panels, not to an axis
    await mountScatterplotMatrix(host, { axes: { x: { brush: true } }, data: { series: ["A"] } })
    // @ts-expect-error rows need a values list
    await matrix.push({ id: "morning" })
    // @ts-expect-error mounting needs data
    await mountScatterplotMatrix(host)
    void held; void first
    matrix.dispose()
  `)
  const tsc = createRequire(import.meta.url).resolve("typescript/bin/tsc")
  execFileSync(process.execPath, [tsc, "--strict", "--noEmit", "--target", "es2022", "--module", "nodenext", "consumer.mts"], { cwd: consumer, stdio: "inherit" })
}

/** Functions the page keeps for the whole check. */
const helpers = () => {
  const stage = () => document.querySelector("main [data-panels] > div").getBoundingClientRect()
  const settle = async () => { for (let i = 0; i < 6; i++) await new Promise(requestAnimationFrame) }
  Object.assign(window, {
    settle,
    /** Where a row's point is on the page, in the plot of two fields. */
    spot(x, y, id) {
      const page = window.matrix.semanticScene(0, 512), box = stage()
      const { shape } = page.table.rows.find(row => row.id === JSON.stringify([x, y, id]))
      return { x: box.x + page.evidence.plot.x + shape.x, y: box.y + page.evidence.plot.y + shape.y, radius: shape.radius }
    },
    /** Where a field's histogram draws one of its bars, and what the bar reads. */
    bar(field, index) {
      const scene = window.matrix.cell(field).semanticScene(0, 64), row = scene.table.rows.filter(row => row.shape)[index]
      const box = document.querySelector("main [data-panel='" + JSON.stringify([field, field]) + "']").getBoundingClientRect()
      return { x: box.x + scene.evidence.plot.x + row.shape.x + row.shape.width / 2, y: box.y + scene.evidence.plot.y + row.shape.y + row.shape.height / 2, cells: row.cells }
    },
    /** How many marks each panel washes out. */
    veiled() {
      return Object.fromEntries(Array.from(document.querySelectorAll("main [data-panel]"), node =>
        [node.dataset.panel, Number(node.querySelector("[data-link-veiled]")?.dataset.linkVeiled ?? 0)]))
    },
    /** The color drawn at a row's point in one plot. */
    ink(x, y, id) {
      const shot = window.matrix.snapshot(), place = shot.panels.find(p => p.x === x && p.y === y)
      const page = window.matrix.semanticScene(0, 512), { shape } = page.table.rows.find(row => row.id === JSON.stringify([x, y, id]))
      const canvas = document.querySelector("main [data-panel='" + JSON.stringify([x, y]) + "'] canvas"), box = canvas.getBoundingClientRect()
      // A plot's canvas can carry its ticks. Its plot is where the panel says it is.
      const origin = stage(), left = origin.x + page.evidence.plot.x + place.left - box.x, top = origin.y + page.evidence.plot.y + place.top - box.y
      const px = Math.round((left + shape.x - place.left) / box.width * canvas.width), py = Math.round((top + shape.y - place.top) / box.height * canvas.height)
      return [...canvas.getContext("2d").getImageData(px, py, 1, 1).data]
    },
    /** The color drawn in the middle of one bar of a field's histogram. */
    barInk(field, index) {
      const at = window.bar(field, index), canvas = document.querySelector("main [data-panel='" + JSON.stringify([field, field]) + "'] canvas"), box = canvas.getBoundingClientRect()
      return [...canvas.getContext("2d").getImageData(Math.round((at.x - box.x) / box.width * canvas.width), Math.round((at.y - box.y) / box.height * canvas.height), 1, 1).data]
    },
    swatches: (root = "main") => Array.from(document.querySelectorAll(root + " [data-matrix] [role=toolbar] button"), button =>
      [button.textContent, button.getAttribute("aria-pressed"), button.firstElementChild.style.backgroundColor]),
    summary: (root = "main") => document.querySelector(root + " [data-matrix] > p").textContent
  })
}

async function check({ page, browserEngine, consumer, wasmRequests }, scale) {
  if (browserEngine === "chromium" && scale === 2) await typed(consumer)
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.evaluate(helpers)

  // A request the matrix cannot draw is refused before anything is put on the page.
  const refusals = [
    [{ scale: "linear", data: { series } }, /Unknown scatterplot matrix option scale/],
    [{}, /data with series/],
    [{ data: { series, rows }, brush: "all" }, /brush as crossfilter, intersect, union or false/],
    [{ data: { series, rows }, axes: { x: { label: "A" } } }, /takes ticks and draw for axes.x, not label/],
    [{ data: { series, rows }, axes: { x: { brush: true } } }, /takes its brush as a member of its own/],
    [{ data: { series, rows }, axes: { y2: true } }, /no y2/],
    [{ data: { series, rows }, mode: "sparkline" }, /not drawn in a line of text/],
    [{ data: { series: ["a", "a"] } }, /Duplicate scatterplot matrix series/],
    [{ data: { series, rows: [rows[0], { ...rows[1], category: undefined }] } }, /category on every scatterplot matrix row or on none/],
    [{ data: { series, rows: [rows[0], rows[0]] } }, /Duplicate scatterplot matrix row r0/],
    [{ data: { series, rows: [{ id: "short", values: [1, 2] }] } }, /finite value for each scatterplot matrix series/],
    [{ data: { series: ["a", "b", "c", "d", "e", "f", "g"] } }, /field limit exceeded/],
    [{ data: { series: ["a", "b", "c", "d", "e", "f"], rows: Array.from({ length: 1001 }, (_, i) => ({ id: i, values: [i, i, i, i, i, i] })) } }, /point limit exceeded/],
    [{ data: { series, rows }, plot: { width: 60, height: 300 } }, /plot wide enough for 3 panels/]
  ]
  for (const [request, expected] of refusals) {
    await assert.rejects(page.evaluate(async request => {
      const { mountScatterplotMatrix } = await import("@semiotic-experiment/chart-feeds")
      await mountScatterplotMatrix(document.querySelector("main"), request)
    }, request), expected)
    assert.equal(await page.evaluate(() => document.querySelector("main [data-matrix]") !== null), false, "a refused matrix leaves nothing: " + expected)
  }

  const initial = await page.evaluate(async ({ series, rows }) => {
    const { mountScatterplotMatrix } = await import("@semiotic-experiment/chart-feeds")
    window.heard = []
    window.matrix = await mountScatterplotMatrix(document.querySelector("main"), { title: "Sessions", description: "Three readings of each session",
      brush: "crossfilter", data: { series, rows } }, { onChange: state => window.heard.push(state) })
    await window.settle()
    const shot = window.matrix.snapshot(), page = window.matrix.semanticScene(0, 512), root = document.querySelector("main [data-matrix]")
    const stage = root.querySelector("[data-panels] > div").getBoundingClientRect()
    return {
      shot, page, state: window.matrix.state(), frame: window.matrix.contributorFrame(),
      summary: window.summary(), headers: Array.from(root.querySelectorAll("thead th"), cell => cell.textContent),
      body: Array.from(root.querySelectorAll("tbody tr"), row => [row.dataset.sourceId, ...Array.from(row.cells, cell => cell.textContent)]),
      canvases: root.querySelectorAll("canvas").length,
      names: Array.from(root.querySelectorAll("[data-panel] [aria-label]"), node => node.getAttribute("aria-label").split(".")[0]),
      captions: Array.from(root.querySelectorAll("[data-field]"), node => node.textContent),
      // Where each panel's plot is on the page, against where the lattice puts it.
      lattice: shot.panels.map(place => {
        const box = root.querySelector("[data-panel='" + JSON.stringify([place.x, place.y]) + "']").getBoundingClientRect()
        const own = window.matrix.cell(place.x, place.y).semanticScene(0, 1).evidence.plot
        return [box.x + own.x - stage.x - page.evidence.plot.x - place.left, box.y + own.y - stage.y - page.evidence.plot.y - place.top, own.width - place.width, own.height - place.height]
      }),
      ticks: root.querySelectorAll("[data-panels] svg text").length,
      swatches: window.swatches(),
      group: [root.querySelector("[data-panels]").getAttribute("role"), root.querySelector("[data-panels]").getAttribute("aria-label"), root.querySelector("[data-panels]").getAttribute("aria-description")]
    }
  }, { series, rows })
  assert.equal(initial.canvases, 9)
  assert.deepEqual(initial.shot.series, series)
  assert.deepEqual([initial.shot.sourceRevision, initial.state.generation, initial.state.sourceRevision], [0, 0, 0])
  assert.deepEqual(initial.state, { highlight: null, brushed: null, brushing: false, passing: null, hidden: [], generation: 0, sourceRevision: 0 })
  assert.deepEqual(initial.shot.panels.map(({ x, y, chart }) => [x, y, chart]).sort(), series.flatMap(x => series.map(y => [x, y, x === y ? "histogram" : "plot"])).sort())
  // Every panel of a field shares its limits, which are the round edges of its bins.
  const places = new Map(initial.shot.panels.map(place => [panel(place.x, place.y), place]))
  assert.deepEqual(places.get(panel("a", "b")).extent, { x: [0, 6], y: [0, 3.5] })
  assert.deepEqual(places.get(panel("c", "a")).extent, { x: [0, 25], y: [0, 6] })
  assert.deepEqual(places.get(panel("a", "a")).bins, { start: 0, step: 1, bins: 6 })
  assert.deepEqual(places.get(panel("b", "b")).bins, { start: 0, step: .5, bins: 7 })
  assert.deepEqual(places.get(panel("c", "c")).bins, { start: 0, step: 5, bins: 5 })
  for (const offsets of initial.lattice) for (const offset of offsets) assert.ok(Math.abs(offset) < .75, "each panel's plot sits on the lattice: " + initial.lattice)
  assert.ok(initial.ticks > 0, "the outer panels draw ticks")
  assert.deepEqual(initial.captions.sort(), series)
  for (const name of ["b by a", "a by c", "Distribution of a", "Distribution of c"]) assert.ok(initial.names.includes(name), name + " names a panel: " + initial.names)
  assert.deepEqual(initial.group, ["group", "Sessions", "Three readings of each session"])
  assert.equal(initial.summary, "24 rows in 9 panels")
  assert.deepEqual(initial.headers, ["Row", "a", "b", "c", "Category"])
  assert.deepEqual(initial.body[8], ["r8", "r8", "2", "1", "16", "even"])
  assert.equal(initial.body.length, 24)
  assert.deepEqual(initial.swatches.map(([name, pressed]) => [name, pressed]), [["even", "false"], ["odd", "false"]])
  // One reading for each row in each plot. Its place is inside the panel it is drawn in.
  const { evidence, table } = initial.page
  assert.deepEqual([evidence.component, evidence.frameType, evidence.basis, evidence.scope, evidence.status, evidence.markCount], ["ScatterplotMatrix", "xy", "render", "panel observations", "ok", 144])
  assert.deepEqual(table.columns, ["X", "Y"])
  assert.equal(table.totalRows, 144)
  assert.deepEqual([table.rows[0].id, table.rows[0].cells], [JSON.stringify(["a", "b", "r0"]), [0, 0]])
  for (const row of table.rows) {
    const [x, y, id] = JSON.parse(row.id), place = places.get(panel(x, y)), source = rows.find(r => r.id === id)
    assert.deepEqual(row.cells, [source.values[series.indexOf(x)], source.values[series.indexOf(y)]], row.id)
    assert.ok(row.shape.x >= place.left && row.shape.x <= place.left + place.width && row.shape.y >= place.top && row.shape.y <= place.top + place.height, row.id + " is inside its panel")
  }
  assert.deepEqual(initial.frame.marks.map(mark => mark.id), table.rows.map(row => row.id))
  assert.deepEqual(initial.frame.marks[0].members, ["r0"])

  // Hover a real point. Its panel words both fields, and the same row is found in every other panel and in the table.
  const tip = page.locator("main [role=tooltip]:visible")
  const r8 = await page.evaluate(() => window.spot("a", "b", "r8"))
  await page.mouse.move(r8.x, r8.y)
  await tip.waitFor()
  assert.equal(await tip.innerText(), "r8 · a 2, b 1 · even")
  const hovered = await page.evaluate(() => {
    const { highlight } = window.matrix.state(), tip = [...document.querySelectorAll("main [role=tooltip]")].find(node => node.getClientRects().length && getComputedStyle(node).visibility !== "hidden")
    // A tooltip takes no pointer, so the page cannot be asked what is on top of it. The panel that holds it is raised instead.
    const raised = Array.from(document.querySelectorAll("main [data-panel]")).filter(node => node.style.zIndex === "1").map(node => node.dataset.panel)
    return { kind: highlight.kind, source: highlight.source, members: highlight.members, views: [...new Set(highlight.matches.map(match => match.view))].sort(),
      raised, holds: tip.closest("[data-panel]").dataset.panel, shared: Array.from(document.querySelectorAll("main tbody [data-link-relation=shared]"), node => node.closest("tr").dataset.sourceId) }
  })
  assert.deepEqual([hovered.kind, hovered.source.view, hovered.source.id, hovered.members], ["preview", panel("a", "b"), "r8", ["r8"]])
  assert.equal(hovered.views.length, 9, "the row is found in every panel: " + hovered.views)
  assert.deepEqual([hovered.raised, hovered.holds], [[panel("a", "b")], panel("a", "b")], "the panel that holds the tooltip is drawn over its neighbors")
  if (process.env.MATRIX_SHOTS) await page.screenshot({ path: process.env.MATRIX_SHOTS + "/hover-" + scale + ".png" })
  assert.deepEqual(hovered.shared, ["r8"])
  await page.mouse.move(2, 2)
  await tip.waitFor({ state: "hidden" })
  assert.equal(await page.evaluate(() => window.matrix.state().highlight), null)

  // Hover a real bar. It reads its field and its count, and its rows are found in the plots.
  const bin = await page.evaluate(() => window.bar("a", 2))
  await page.mouse.move(bin.x, bin.y)
  await tip.waitFor()
  assert.match(await tip.innerText(), /^a · .*4/)
  const counted = await page.evaluate(() => window.matrix.state().highlight)
  assert.deepEqual([counted.source.view, [...counted.members].sort()], [panel("a", "a"), ["r14", "r2", "r20", "r8"]])
  await page.mouse.move(2, 2)
  await tip.waitFor({ state: "hidden" })

  // A keyboard reads a panel the way it reads any chart.
  await page.locator("main [data-panel='" + panel("a", "b") + "'] [role=group]").first().focus()
  await page.keyboard.press("ArrowRight")
  await tip.waitFor()
  assert.equal(await tip.innerText(), "r0 · a 0, b 0 · even")
  await page.keyboard.press("Escape")
  await tip.waitFor({ state: "hidden" })
  await page.evaluate(() => document.activeElement.blur())

  // Drag a brush over four points of one panel. Every other panel keeps those rows and washes out the rest.
  const corners = await page.evaluate(() => [window.spot("a", "b", "r13"), window.spot("a", "b", "r8")])
  await page.evaluate(() => { window.heard.length = 0 })
  await page.mouse.move(corners[0].x - 8, corners[0].y - 8)
  await page.mouse.down()
  await page.mouse.move(corners[1].x + 8, corners[1].y + 8, { steps: 6 })
  await page.mouse.up()
  const brushed = await page.evaluate(async () => {
    await window.settle()
    const state = window.matrix.state()
    return { state, veiled: window.veiled(), summary: window.summary(), dragging: window.heard.some(state => state.brushing),
      rows: Array.from(document.querySelectorAll("main tbody [data-link-relation=brushed]"), node => node.closest("tr").dataset.sourceId).sort() }
  })
  const held = brushed.state.brushed[panel("a", "b")]
  assert.deepEqual(Object.keys(brushed.state.brushed), [panel("a", "b")])
  assert.ok(held.x[0] > 0 && held.x[0] < 1 && held.x[1] > 2 && held.x[1] < 3 && held.y[0] > 0 && held.y[0] < 1 && held.y[1] > 2 && held.y[1] < 3, "the brush holds a 1 to 2 and b 1 to 2: " + JSON.stringify(held))
  assert.deepEqual([...brushed.state.passing].sort(), ["r13", "r14", "r7", "r8"])
  assert.equal(brushed.state.brushing, false)
  assert.equal(brushed.dragging, true, "a listener hears the drag")
  // A panel's own brush hides none of its own marks. The histograms wash each bar by the share it lost.
  for (const [name, count] of Object.entries(brushed.veiled)) {
    const [x, y] = JSON.parse(name)
    if (name === panel("a", "b")) assert.equal(count, 0, "the brushed panel keeps its marks")
    else if (x !== y) assert.equal(count, 20, name)
    else assert.ok(count > 0, name + " washes its bars")
  }
  assert.equal(brushed.summary, "24 rows in 9 panels · 4 in the brush")
  assert.deepEqual(brushed.rows, ["r13", "r14", "r7", "r8"])

  // A second brush on a histogram. Under crossfilter each panel shows the rows inside every other panel's brush.
  const crossed = await page.evaluate(async () => {
    window.matrix.cell("c").brush({ x: [0, 10] })
    await window.settle()
    return { brushed: window.matrix.state().brushed, veiled: window.veiled(), saved: window.matrix.checkpoint() }
  })
  const low = rows.filter(row => row.values[2] < 10).map(row => row.id)
  assert.deepEqual(crossed.brushed[panel("c", "c")], { x: [0, 10] })
  assert.equal(crossed.veiled[panel("a", "b")], 24 - low.length, "the first panel now shows the histogram's rows")
  assert.equal(crossed.veiled[panel("b", "a")], 24 - low.filter(id => ["r13", "r14", "r7", "r8"].includes(id)).length)
  assert.deepEqual(Object.keys(crossed.saved.brushed).sort(), [panel("a", "b"), panel("c", "c")].sort())

  // New rows inside the same limits are drawn by the same charts, and the brushes stay.
  const pushed = await page.evaluate(async rows => {
    const before = window.matrix.cell("a", "b")
    const shot = await window.matrix.push(rows.slice().reverse())
    await window.settle()
    const state = window.matrix.state()
    return { same: before === window.matrix.cell("a", "b"), revision: shot.sourceRevision, generation: state.generation, brushed: Object.keys(state.brushed ?? {}).sort(),
      first: window.matrix.semanticScene(0, 1).table.rows[0].id, idle: (await window.matrix.push([])).sourceRevision }
  }, rows)
  assert.deepEqual(pushed, { same: true, revision: 1, generation: 1, brushed: [panel("a", "b"), panel("c", "c")].sort(), first: JSON.stringify(["a", "b", "r23"]), idle: 1 })

  // Rows past the limits build the panels again. The brushes are carried over, because the fields are the same.
  const rebuilt = await page.evaluate(async ({ series, rows }) => {
    const before = window.matrix.cell("a", "b")
    const shot = await window.matrix.reset({ series, rows: rows.map(row => ({ ...row, values: [row.values[0] * 2, row.values[1], row.values[2]] })) })
    await window.settle()
    const state = window.matrix.state()
    return { same: before === window.matrix.cell("a", "b"), extent: shot.panels.find(p => p.x === "a" && p.y === "b").extent, revision: shot.sourceRevision,
      brushed: Object.keys(state.brushed ?? {}).sort(), panels: document.querySelectorAll("main [data-panel]").length }
  }, { series, rows })
  assert.deepEqual(rebuilt, { same: false, extent: { x: [0, 12], y: [0, 3.5] }, revision: 2, brushed: [panel("a", "b"), panel("c", "c")].sort(), panels: 9 })

  // Other fields are another matrix: no brush carries over. A category that stays keeps its color.
  const before = await page.evaluate(() => window.swatches())
  const narrowed = await page.evaluate(async rows => {
    const shot = await window.matrix.reset({ series: ["a", "c"], rows: rows.filter(row => row.category === "odd").map(row => ({ ...row, values: [row.values[0], row.values[2]] })) })
    await window.settle()
    return { count: shot.panels.length, brushed: window.matrix.state().brushed, swatches: window.swatches(), summary: window.summary(), ink: window.ink("a", "c", "r1"),
      panels: document.querySelectorAll("main [data-panel]").length }
  }, rows)
  assert.deepEqual([narrowed.count, narrowed.panels, narrowed.brushed, narrowed.summary], [4, 4, null, "12 rows in 4 panels"])
  assert.deepEqual(narrowed.swatches.map(([name]) => name), ["odd"])
  assert.equal(narrowed.swatches[0][2], before[1][2], "odd keeps the color it had beside even")
  near(narrowed.ink, rgb(narrowed.swatches[0][2]), "a point is drawn in its legend entry's color")

  // The legend brings a category forward in every panel.
  await page.evaluate(async rows => { await window.matrix.reset({ series: ["a", "b", "c"], rows }); await window.settle() }, rows)
  const keys = page.locator("main [data-matrix] [role=toolbar] button")
  assert.deepEqual(await keys.allTextContents(), ["even", "odd"])
  await keys.nth(1).hover()
  const keyed = await page.evaluate(async () => { await window.settle(); return window.matrix.state().highlight })
  assert.deepEqual([keyed.source.legend, keyed.source.id, keyed.members.length], [true, "odd", 12])
  await page.mouse.move(2, 2)

  // The table pins a row in every panel, and lets go of it.
  await page.locator("main details > summary").click()
  const pick = page.locator("main tbody tr[data-source-id=r5] button")
  await pick.click()
  const pinned = await page.evaluate(async () => { await window.settle(); return window.matrix.state().highlight })
  assert.deepEqual([pinned.kind, pinned.members], ["pin", ["r5"]])
  assert.equal(await pick.getAttribute("aria-pressed"), "true")
  await pick.click()
  assert.equal(await page.evaluate(async () => { await window.settle(); return window.matrix.state().highlight }), null)
  assert.equal(await pick.getAttribute("aria-pressed"), "false")
  await page.locator("main details > summary").click()

  // A theme is worn by every panel and by the one legend. A refused look leaves the one in force.
  const themed = await page.evaluate(async theme => {
    const pending = window.matrix.update({ theme })
    theme.colors.text = "invalid"
    const diagnostics = await pending
    await window.settle()
    let refused, unknown
    try { await window.matrix.update({ theme: { version: 1, colors: { primary: "not a color" } } }) } catch (error) { refused = error.name }
    try { await window.matrix.update({ plot: { width: 200, height: 200 } }) } catch (error) { unknown = error.message }
    await window.settle()
    return { diagnostics, refused, unknown, swatches: window.swatches(), even: window.ink("a", "b", "r8"), odd: window.ink("a", "b", "r7"), bar: window.barInk("a", 0),
      panels: document.querySelectorAll("main [data-panel]").length }
  }, theme)
  assert.ok(Array.isArray(themed.diagnostics))
  assert.equal(themed.refused, "ThemeError")
  assert.match(themed.unknown, /cannot change plot in place/)
  assert.deepEqual(themed.swatches.map(([, , fill]) => rgb(fill)), [[123, 63, 161], [209, 120, 43]])
  near(themed.even, [123, 63, 161], "even wears the theme's first color")
  near(themed.odd, [209, 120, 43], "odd wears the theme's second color")
  // A bar counts the rows of both categories, so it is drawn in neither one's color.
  assert.equal(themed.bar[3], 255, "the bar is painted")
  for (const worn of [[123, 63, 161], [209, 120, 43]])
    assert.ok(worn.some((channel, i) => Math.abs(channel - themed.bar[i]) > 24), "a histogram bar wears no category's color: " + themed.bar)
  assert.equal(themed.panels, 9)

  await auditMountedChart(page, "main")

  // What a reader chose is saved and handed to the next matrix of the same data.
  const resumed = await page.evaluate(async ({ series, rows }) => {
    const { mountScatterplotMatrix } = await import("@semiotic-experiment/chart-feeds")
    window.matrix.cell("b", "c").brush({ x: [1, 2], y: [5, 15] })
    await window.settle()
    const saved = window.matrix.checkpoint(), passing = [...window.matrix.state().passing].sort()
    window.matrix.clear()
    await window.settle()
    const cleared = [window.matrix.state().brushed, Object.values(window.veiled()).reduce((a, b) => a + b, 0)]
    window.matrix.dispose()
    let disposed = ""
    try { window.matrix.state() } catch (error) { disposed = error.message }
    window.matrix.dispose()
    const left = [document.querySelector("main canvas") !== null, document.querySelector("#keep") !== null]
    window.matrix = await mountScatterplotMatrix(document.querySelector("main"), { title: "Sessions", brush: "intersect", data: { series, rows } }, { resume: saved })
    await window.settle()
    return { saved, passing, cleared, disposed, left, state: window.matrix.state() }
  }, { series, rows })
  assert.deepEqual(resumed.passing, rows.filter(row => row.values[1] >= 1 && row.values[1] <= 2 && row.values[2] >= 5 && row.values[2] <= 15).map(row => row.id).sort())
  assert.deepEqual(resumed.cleared, [null, 0])
  assert.match(resumed.disposed, /disposed/)
  assert.deepEqual(resumed.left, [false, true])
  assert.deepEqual(resumed.state.brushed, resumed.saved.brushed)
  assert.deepEqual([...resumed.state.passing].sort(), resumed.passing)
  await page.evaluate(() => window.matrix.dispose())

  // A legend that filters takes a category out of every panel. Its color waits for it.
  const filtered = await page.evaluate(async ({ series, rows }) => {
    const { mountScatterplotMatrix } = await import("@semiotic-experiment/chart-feeds")
    window.matrix = await mountScatterplotMatrix(document.querySelector("main"), { title: "Sessions", legend: { interaction: "filter" }, axes: false,
      data: { series, rows } }, { format: { a: value => value + " m" } })
    await window.settle()
    const start = { swatches: window.swatches(), ticks: document.querySelectorAll("main [data-panels] svg text").length, cell: document.querySelector("main tbody tr[data-source-id=r8] td:nth-child(2)").textContent }
    document.querySelector("main [data-matrix] [role=toolbar] button").click()
    await window.settle()
    const hidden = { state: window.matrix.state(), swatches: window.swatches(), summary: window.summary(), total: window.matrix.semanticScene(0, 1).table.totalRows,
      scope: window.matrix.semanticScene(0, 1).evidence.scope, ink: window.ink("a", "b", "r7"), said: document.querySelector("main [data-matrix] [data-reading]").textContent }
    let every
    try { window.matrix.hide(["even", "odd"]) } catch (error) { every = error.message }
    const shown = window.matrix.hide([])
    await window.settle()
    return { start, hidden, every, shown, after: { swatches: window.swatches(), total: window.matrix.semanticScene(0, 1).table.totalRows, hidden: window.matrix.state().hidden } }
  }, { series, rows })
  assert.equal(filtered.start.ticks, 0, "axes: false draws no ticks")
  assert.equal(filtered.start.cell, "2 m", "a field's format words its column of the table")
  assert.deepEqual(filtered.hidden.state.hidden, ["even"])
  assert.deepEqual(filtered.hidden.swatches.map(([name, pressed, fill]) => [name, pressed, fill === "transparent"]), [["even", "false", true], ["odd", "true", false]])
  assert.equal(filtered.hidden.swatches[1][2], filtered.start.swatches[1][2], "odd keeps its color while even is out")
  near(filtered.hidden.ink, rgb(filtered.start.swatches[1][2]), "odd is drawn in its own color")
  assert.equal(filtered.hidden.summary, "12 rows in 9 panels · 1 of 2 series hidden")
  assert.equal(filtered.hidden.total, 72)
  assert.equal(filtered.hidden.scope, "panel observations, 1 of 2 series hidden in the legend")
  assert.match(filtered.hidden.said, /even hidden\. 1 of 2 series shown/)
  assert.match(filtered.every, /At least one series stays shown/)
  assert.deepEqual([filtered.shown, filtered.after.hidden, filtered.after.total], [[], [], 144])
  assert.deepEqual(filtered.after.swatches, filtered.start.swatches)
  const r8again = await page.evaluate(() => window.spot("a", "b", "r8"))
  await page.mouse.move(r8again.x, r8again.y)
  await tip.waitFor()
  assert.equal(await tip.innerText(), "r8 · a 2 m, b 1 · even")
  await page.mouse.move(2, 2)
  await page.evaluate(() => window.matrix.dispose())

  // One field is one histogram, and a matrix with no rows still draws its panels.
  const edges = await page.evaluate(async rows => {
    const { mountScatterplotMatrix } = await import("@semiotic-experiment/chart-feeds")
    const only = await mountScatterplotMatrix(document.querySelector("main"), { data: { series: ["only"], rows: rows.slice(0, 3).map(row => ({ id: row.id, values: [row.values[2]] })) } })
    const one = [document.querySelectorAll("main canvas").length, window.summary(), only.semanticScene().table.totalRows]
    only.dispose()
    const empty = await mountScatterplotMatrix(document.querySelector("main"), { data: { series: ["a", "b"] } })
    const none = [document.querySelectorAll("main canvas").length, window.summary(), empty.semanticScene().table.totalRows, empty.semanticScene().evidence.empty]
    const filled = await empty.push(rows.slice(0, 2).map(row => ({ id: row.id, values: row.values.slice(0, 2) })))
    const later = [window.summary(), filled.sourceRevision, empty.semanticScene().table.totalRows]
    empty.dispose()
    return { one, none, later }
  }, rows)
  assert.deepEqual(edges.one, [1, "3 rows in 1 panel", 0])
  assert.deepEqual(edges.none, [4, "0 rows in 4 panels", 0, true])
  assert.deepEqual(edges.later, ["2 rows in 4 panels", 1, 4])

  // Each module is fetched once, however many panels use it.
  const fetched = wasmRequests.map(request => request.file.split("/").pop()).sort()
  assert.deepEqual(fetched, [...new Set(fetched)], "each module is fetched once: " + fetched)
  assert.ok(fetched.includes("record-index.wasm") && fetched.includes("rect-view.wasm"), "the link's index and the drawing module are fetched: " + fetched)
  console.log(browserEngine + " at " + scale + "x mounted nine linked panels on one lattice, hovered a point and a bar, brushed two panels as a crossfilter, " +
    "kept brushes and colors through new rows, new limits and a theme, filtered from the one legend, pinned from the one table and resumed a checkpoint.")
}

for (const deviceScaleFactor of [1, 2]) await withPackedBrowser(tarball, context => check(context, deviceScaleFactor), pkg, [], { deviceScaleFactor })
