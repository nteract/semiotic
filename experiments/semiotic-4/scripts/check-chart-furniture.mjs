// Each furnished mount draws its axes and legend, takes a theme,
// tells its listeners what the reader does, and stays usable when the system
// forces its colors or the pixel ratio changes.
//
//   node scripts/check-chart-furniture.mjs <chart-feeds tarball> <static-host tarball>
//
// The source readings, the pixels of each mark and its hover are checked
// chart by chart elsewhere (check-solver-mounts and the checks beside it).
// This check asks the same questions of all of them.
import { checkDashboardPaths } from "./check-dashboard-paths.mjs"
import { checkMountedLayout } from "./check-mounted-layout.mjs"
import assert from "node:assert/strict"
import { chartFeedRequest, furnishedCharts, recordCharts } from "./chart-feed-requests.mjs"
import { auditMountedChart, checkResizeWrites, withPackedBrowser } from "./packed-browser-consumer.mjs"

const [feeds, staticHost] = process.argv.slice(2)
assert.ok(feeds && staticHost, "Pass the chart-feeds and static-host tarballs")
const name = "@semiotic-experiment/chart-feeds"
const answers = "@semiotic-experiment/static-host/reading-annotations"

const rects = ["histogram", "heatmap", "waterfall", "treemap"]
// A chart colored by value alone is drawn in a ramp, and an area is drawn translucent: neither
// holds a pixel of exactly one of the theme's named colors.
const blended = ["heatmap", "choropleth", "area"]
const fitted = ["area", "bump", "stacked-area", "difference", "multi-axis-line", "grouped-bar", "stacked-bar",
  "likert", "swimlane", "box", "dot", "violin"]
// The charts with a linear axis or a value ramp, whose numbers a `format` words.
const numeric = ["plot", "area", "stacked-area", "difference", "multi-axis-line", "grouped-bar", "stacked-bar", "likert", "swimlane",
  "dot", "swarm", "box", "violin", "bubble", "quadrant", "candlestick", "choropleth", "process"]
// What each chart draws around its plot unless it is told not to: axis ticks at the bottom (x) and
// the left (y), a legend (l), and notes beside its marks (n). A chart that is not listed draws none.
const furniture = {
  plot: "xy", bump: "xyl", area: "xyl", "stacked-area": "xyl", difference: "xyl", "multi-axis-line": "xyl",
  "grouped-bar": "xyl", "stacked-bar": "xyl", likert: "xyl", swimlane: "xyl",
  dot: "xy", swarm: "xy", box: "xy", violin: "xy", bubble: "xy", quadrant: "xy", candlestick: "xy",
  pie: "l", donut: "l", funnel: "l", radar: "nl", choropleth: "l",
  histogram: "xyl", heatmap: "xy", waterfall: "xy", process: "xy"
}
// The charts whose marks stand in bands along one axis. Each band's tick is centered on its marks.
const banded = { "grouped-bar": "x", "stacked-bar": "x", dot: "x", swarm: "x", box: "x", violin: "x", likert: "y", swimlane: "y", process: "y" }
// The charts whose ticks stand where their bins are, which take none of their own.
const binnedCharts = ["histogram", "heatmap", "waterfall"]
// The charts that drew more than three ticks on a numeric axis when their request asked for eight.
const denser = new Set()
const charts = furnishedCharts.map(([kind, mount]) => {
  const [request, next] = chartFeedRequest(kind)
  const rect = rects.includes(kind)
  // The rect family animates a change of look. This check reads the pixels it settles on.
  return { kind, mount, request: { ...request, title: "Furnished chart", ...(rect && { animation: false }) }, next, rect, drawn: furniture[kind] ?? "" }
})
assert.equal(charts.length, 45)
assert.equal(recordCharts.length, 5)

const theme = { version: 1, selection: { strokeWidth: 5 }, colors: { primary: "#7b3fa1", categorical: ["#7b3fa1", "#d1782b", "#2f8f6b", "#c43d5a"],
  background: "#fbf7ef", text: "#2a2118", grid: "#d9cfbd", border: "#8a7a62", success: "#2f8f6b", danger: "#c43d5a" } }
const refusedTheme = { version: 1, colors: { primary: "not a color" } }

/** Functions the page keeps for the whole check. */
const helpers = () => {
  const texts = nodes => Array.from(nodes, node => node.textContent)
  /** What is drawn around the plot inside `root`. */
  window.census = root => {
    const frame = root.querySelector("svg[data-furniture]"), rect = root.querySelector("svg[role=group]")
    const legend = texts(root.querySelectorAll('[data-layer="legend"] text'))
    const titles = texts(root.querySelectorAll('text[data-layer="axis-title"]'))
    // The rect family words its ticks in the same drawing as its marks.
    const ticks = frame ? { x: texts(frame.querySelectorAll('text[data-axis="x"]')), y: texts(frame.querySelectorAll('text[data-axis="y"]')) }
      : { all: texts(rect?.querySelectorAll("text") ?? []).filter(text => !legend.includes(text) && !titles.includes(text)) }
    const notes = texts(root.querySelectorAll('text[data-layer="note"]'))
    return { frame: Boolean(frame), ticks, legend, titles, notes, canvases: root.querySelectorAll("canvas").length }
  }
  /** How many pixels of the chart's bitmaps are drawn in one of these colors. */
  window.inked = (root, colors) => {
    const wanted = colors.map(hex => [1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16)))
    let count = 0
    for (const canvas of root.querySelectorAll("canvas")) {
      if (!canvas.width || !canvas.height) continue
      const { data } = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height)
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] > 200 && wanted.some(rgb => rgb.every((c, k) => Math.abs(c - data[i + k]) <= 3))) count++
      }
    }
    return count
  }
  /** A number that differs when any pixel of the chart's bitmaps does. */
  window.digest = root => {
    let sum = 0
    for (const canvas of root.querySelectorAll("canvas")) {
      if (!canvas.width || !canvas.height) continue
      const words = new Uint32Array(canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data.buffer)
      for (let i = 0; i < words.length; i++) sum = (Math.imul(sum, 31) + words[i]) | 0
    }
    return sum
  }
  window.frames = () => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 20))))
  window.refusal = async opening => {
    try { (await opening()).dispose(); return null }
    catch (error) { return { name: error.name, error: error.error, code: error.code, path: error.path, message: error.message } }
  }
}

await withPackedBrowser(feeds, async ({ page, browserEngine, wasmRequests }) => {
  const assertDeferredPaint = await checkResizeWrites(page)
  await page.evaluate(helpers)
  const main = page.locator("main"), tip = page.locator('main [role="tooltip"]')
  const modules = () => [...new Set(wasmRequests.map(request => request.file.split("/").pop()))].sort()

  const layer = await page.evaluateHandle(async answers => (await import(answers)).readingAnnotations(), answers)
  // Exercise the complete record registry through the installed package.
  for (const [kind, mount] of recordCharts) {
    const [request, next] = chartFeedRequest(kind)
    await page.evaluate(async ({ name, mount, request, layer, kind }) => {
      window.owner = await (await import(name))[mount](document.querySelector("main"), request, { annotations: layer })
      // A reader can focus a mark before the first ResizeObserver delivery.
      const first = document.querySelector('main [data-record-mark="0"]')
      first.focus()
      await window.frames()
      const tip = document.querySelector('main [role="tooltip"]')
      if (tip.hidden || first.getAttribute("aria-describedby") !== tip.id) throw Error(kind + " lost the first keyboard reading")
      const host = document.querySelector("main")
      host.style.width = "360px"
      await window.frames()
      const box = tip.getBoundingClientRect(), plot = host.getBoundingClientRect()
      if (tip.hidden || !tip.textContent.includes("Ada") || box.left < plot.left - 1 || box.right > plot.right + 1)
        throw Error("Keyboard reading lost after resize")
      host.style.width = ""
      await window.frames()
      first.blur()
    }, { name, mount, request, layer, kind })
    await auditMountedChart(page, "main")
    await checkMountedLayout(page, "owner", kind)
    const first = main.locator('[data-record-mark="0"]')
    await first.focus()
    const id = await page.evaluate(() => window.owner.semanticScene().table.rows[0].id)
    assert.equal(await page.evaluate(() => window.owner.state().focused?.id), id, kind)
    await tip.waitFor()
    assert.ok((await tip.innerText()).includes("Ada"), kind)
    await page.keyboard.press("Escape")
    await tip.waitFor({ state: "hidden" })
    await page.keyboard.press("Enter")
    assert.equal(await page.evaluate(() => window.owner.state().selected?.id), id, kind)
    const answer = await page.evaluate(async pointId => {
      const chart = window.owner, { sourceRevision } = chart.state()
      const painted = await chart.setAnswerAnnotations([{ type: "callout", label: "Selected", pointId }], sourceRevision)
      const refused = await chart.setAnswerAnnotations([], sourceRevision + 1)
      let rejected = false
      try { chart.push({ id: null }) } catch (error) { rejected = error instanceof TypeError }
      const note = chart.annotationScene().annotations[0]
      return [painted, refused, rejected, note?.pointId, note?.placement?.width > 0]
    }, id)
    assert.deepEqual(answer, [true, false, true, id, true], kind + " paints answers for the current reading")
    const reading = main.locator("tbody button").first()
    assert.equal(await reading.getAttribute("aria-pressed"), "true", kind)
    const pin = await page.evaluate(rows => window.owner.push(rows).selection.members, next)
    assert.ok(pin.includes("Ada"), kind)
    assert.deepEqual(await page.evaluate(() => window.owner.annotationScene().annotations), [], kind)
    assert.equal(await first.getAttribute("data-match"), kind === "intersections" ? "part" : "exact", kind)
    assert.equal(await reading.getAttribute("aria-pressed"), kind === "intersections" ? "mixed" : "true", kind)
    await main.locator("summary").click()
    await reading.focus()
    await page.keyboard.press("Enter")
    assert.ok(await reading.evaluate(button => document.activeElement === button), kind)
    if (kind === "intersections") {
      assert.deepEqual(await page.evaluate(() => window.owner.frame.state().selection.members), ["Eli"])
      await page.keyboard.press("Enter")
    }
    assert.equal(await page.evaluate(() => window.owner.frame.state().selection), null, kind)
    const moved = await page.evaluate(async () => {
      const chart = window.owner, reader = window.layoutReader
      const host = document.querySelector("main")
      const before = await reader.captureLayout(chart)
      host.style.width = "360px"
      const after = await reader.captureLayout(chart)
      host.style.width = ""
      const delta = reader.layoutStability(before, after)
      return [before.sourceRevision === after.sourceRevision, delta.plotChanged, delta.matched === after.plotted,
        delta.maxDisplacement > 0]
    })
    assert.deepEqual(moved, [true, true, true, true], kind + " detects a resize within a revision")
    const reset = await page.evaluate(data => window.owner.reset(data), request.data)
    assert.equal(reset.generation, 1, kind)
    assert.equal(reset.selection, null, kind)
    await page.evaluate(() => window.owner.dispose())
    assert.equal(await main.locator("[data-record-view]").count(), 0, kind)
  }

  // ---- A chart asked for its marks alone draws nothing around them and fetches no drawing module.
  for (const { kind, mount, request, rect } of charts) {
    if (rect) continue
    const bare = await page.evaluate(async ({ name, mount, request }) => {
      const host = document.querySelector("aside")
      const owner = await (await import(name))[mount](host, { ...request, axes: false, legend: false })
      const drawn = window.census(host)
      owner.dispose()
      return { drawn, left: host.childElementCount }
    }, { name, mount, request })
    assert.deepEqual(bare, { drawn: { frame: false, ticks: { all: [] }, legend: [], titles: [], notes: [], canvases: 1 }, left: 0 }, kind + " asked for its marks alone")
  }
  assert.ok(!modules().includes("rect-view.wasm"), "marks alone need no drawing module: " + modules())

  for (const [kind, mount] of recordCharts) {
    const [request] = chartFeedRequest(kind)
    const result = await page.evaluate(async ({ name, mount, request, theme, refusedTheme }) => {
      const host = document.querySelector("main")
      const chart = await (await import(name))[mount](host, { ...request, theme, intent: { priorities: ["groups"] } })
      try {
        const first = host.querySelector("[data-record-mark]")
        first.focus()
        const color = () => getComputedStyle(first).color
        const base = color()
        const initial = chart.geometryRevision
        const styleRules = [{ when: { field: "value", gt: 0 }, style: { fill: "#aa1111", stroke: "#aa1111" } }]
        const pending = chart.update({ styleRules })
        styleRules[0].style.fill = "invalid"
        await Promise.all([pending, chart.update({ theme })])
        let refused = false
        const applied = chart.geometryRevision
        try { await chart.update({ theme: refusedTheme }) } catch { refused = true }
        if (!(applied > initial) || applied !== chart.geometryRevision) throw Error("Invalid record geometry revision")
        return [Boolean(chart.intent), base, color(), refused, document.activeElement === first]
      } finally { chart.dispose() }
    }, { name, mount, request, theme, refusedTheme })
    assert.deepEqual(result, [true, "rgb(123, 63, 161)", "rgb(170, 17, 17)", true, true], kind + " accepts theme and intent")
  }
  // All four mounts use the rectangle host. A replacement may finish while
  // the old drawing is paused, even on the asynchronous treemap owner.
  for (const { kind, mount, request, next, rect } of charts) {
    if (!rect) continue
    const result = await page.evaluate(async ({ name, mount, request, next, layer }) => {
      const chart = await (await import(name))[mount](document.querySelector("main"),
        { ...request, animation: { changes: true } }, { annotations: layer, renderer: "svg" })
      try {
        const first = chart.semanticScene()
        const id = first.table.rows.find(r => r.shape?.height > 0).id
        const notes = [{ type: "callout", pointId: id, label: "First reading" }]
        chart.select(id)
        const painted = await chart.setAnswerAnnotations(notes, first.sourceRevision)
        const before = chart.state()
        chart.animation.setPaused(true)
        await chart.reset(next)
        const page = chart.semanticScene()
        const held = chart.annotationScene()
        const unchanged = chart.state() === before
        const early = await chart.setAnswerAnnotations(notes, page.sourceRevision)
        chart.animation.setPaused(false)
        return { painted, unchanged, early, advanced: page.sourceRevision > first.sourceRevision,
          held: [held.paused, held.annotations.length, held.sourceRevision === page.sourceRevision, page.sourceGeneration,
            held.presentedRevision === first.sourceRevision, page.evidence.presentation?.paused,
            page.evidence.presentation?.presentedRevision === first.sourceRevision],
          resumed: [chart.state().generation, chart.annotationScene().presentedRevision === page.sourceRevision] }
      } finally { chart.dispose() }
    }, { name, mount, request, next, layer })
    assert.deepEqual(result, { painted: true, unchanged: true, early: false, advanced: true,
      held: [true, 0, true, 1, true, true, true], resumed: [1, true] }, kind + " keeps answers on the displayed revision")
  }
  // Only Chromium can change the pixel ratio of an open page.
  const display = browserEngine === "chromium" ? await page.context().newCDPSession(page) : null
  const failures = []
  /** Run one chart's questions. A failure is kept, and the next chart starts from an empty page. */
  async function ask(kind, questions) {
    try { await questions() }
    catch (error) {
      failures.push(kind + ": " + (error.message ?? String(error)).split("\n")[0])
      await page.evaluate(() => {
        try { window.owner?.dispose() } catch { /* Preserve the original failure and clear both test surfaces. */ }
        for (const host of document.querySelectorAll("main, aside")) host.replaceChildren()
      })
    }
  }
  for (const { kind, mount, request, next, rect, drawn } of charts) await ask(kind, async () => {
    const opened = await page.evaluate(async ({ name, mount, request, layer }) => {
      const heard = window.heard = []
      const owner = window.owner = await (await import(name))[mount](document.querySelector("main"), request,
        { onChange: state => heard.push(state), annotations: layer })
      await owner.ready
      await window.frames()
      const state = owner.state()
      const rows = owner.semanticScene(0, 200).table.rows
      const lanes = rows.filter(row => row.details?.inventory)
      const bands = []
      if (lanes.length) {
        // An anchor can belong to a thin interval of partial stock. Ticks
        // center the full lane allocated to its peak, including handoffs.
        const height = owner.sizes.box[1]
        const gap = height * .25 / lanes.length
        const unit = height * .75 / lanes.reduce((sum, row) => sum + row.details.inventory.peak, 0)
        let top = gap / 2
        for (const row of lanes) {
          const bottom = top + unit * row.details.inventory.peak
          bands.push([row.cells[0], top, bottom])
          top = bottom + gap
        }
      }
      const places = axis => Array.from(document.querySelectorAll('main svg[data-furniture] text[data-axis="' + axis + '"]'),
        tick => ({ label: tick.textContent, at: Number(tick.getAttribute(axis)) }))
      return { census: window.census(document.querySelector("main")), state, frozen: Object.isFrozen(state),
        bands, places: { x: places("x"), y: places("y") }, shapes: rows.filter(row => row.shape).map(row => [String(row.cells[0]), row.shape]),
        rows: rows.length, plotted: rows.filter(row => row.shape).map(row => row.id), revision: owner.semanticScene(0, 1).sourceRevision }
    }, { name, mount, request, layer })
    await checkMountedLayout(page, "owner", kind)
    const { census } = opened
    // ---- Furniture.
    const ticks = census.frame ? census.ticks : { x: census.ticks.all, y: census.ticks.all }
    if (rect) assert.equal(census.frame, false, kind + " words its ticks in its own drawing")
    else assert.equal(census.frame, drawn !== "", kind + " draws a frame only when it has furniture")
    for (const axis of ["x", "y"]) {
      if (drawn.includes(axis)) assert.ok(ticks[axis].length >= 1 && ticks[axis].every(text => text.trim() !== ""), kind + " words its " + axis + " ticks: " + JSON.stringify(census.ticks))
      else if (census.frame) assert.deepEqual(ticks[axis], [], kind + " has no " + axis + " axis")
    }
    if (!drawn.includes("x") && !drawn.includes("y") && rect) assert.deepEqual(census.ticks.all, [], kind + " has no axes")
    assert.equal(census.notes.length > 0, drawn.includes("n"), kind + " names its spokes: " + JSON.stringify(census.notes))
    if (drawn.includes("l")) assert.ok(census.legend.length >= 2, kind + " lists its legend: " + JSON.stringify(census.legend))
    else assert.deepEqual(census.legend, [], kind + " has no legend")
    assert.equal(census.canvases, 1, kind)
    if (banded[kind]) {
      const axis = banded[kind], size = axis === "x" ? "width" : "height"
      assert.ok(opened.places[axis].length > 0, kind + " has band ticks")
      for (const { label, at } of opened.places[axis]) {
        // A reading names its band among the parts of its first cell.
        const spans = opened.shapes.filter(([cell]) => cell.split(" · ").includes(label)).map(([, shape]) =>
          shape.kind === "point" ? [shape[axis] - shape.radius, shape[axis] + shape.radius] : [shape[axis], shape[axis] + shape[size]])
        assert.ok(spans.length > 0, kind + " has marks in the band " + label)
        if (kind === "process") {
          const [, top, bottom] = opened.bands.find(([name]) => name === label)
          assert.ok(spans.every(([lo, hi]) => lo >= top - 1e-6 && hi <= bottom + 1e-6), label + " holds its stock anchor")
          assert.ok(Math.abs(at - (top + bottom) / 2) <= 1.5, label + " centers its tick on the peak stock band")
          continue
        }
        const low = Math.min(...spans.map(span => span[0])), high = Math.max(...spans.map(span => span[1]))
        assert.ok(Math.abs(at - (low + high) / 2) <= 1.5, kind + " centers the tick " + label + " at " + at + " on its marks, which span " + low + " to " + high)
      }
    }
    assert.ok(opened.rows > 0 && opened.plotted.length > 0, kind + " has readings")

    // ---- State: the keyboard cursor, a selection, and the listeners that hear of them.
    assert.deepEqual([opened.frozen, opened.state.generation, opened.state.hovered, opened.state.focused, opened.state.selected],
      [true, 0, null, null, null], kind + " starts with nothing chosen")
    await main.locator('[tabindex="0"]').first().focus()
    await page.keyboard.press("Home")
    await assert.doesNotReject(tip.waitFor({ state: "visible", timeout: 3000 }), kind + " shows the cursor's reading")
    const words = await tip.innerText()
    const focused = await page.evaluate(() => window.owner.state().focused)
    assert.ok(focused && words.trim() !== "", kind + " tells where its cursor is")
    assert.equal(await main.locator('tbody tr[aria-current="true"]').getAttribute("data-source-id", { timeout: 1500 }), focused.id, kind)
    await page.keyboard.press("Enter")
    assert.equal(await page.evaluate(() => window.owner.state().selected?.id), focused.id, kind + " selects with Enter")
    await page.keyboard.press("Enter")
    assert.equal(await page.evaluate(() => window.owner.state().selected), null, kind + " clears with Enter")
    await page.keyboard.press("Escape")
    assert.equal(await tip.isVisible(), false, kind + " dismisses its tooltip")
    const selection = await page.evaluate(id => {
      const owner = window.owner, told = []
      const stop = owner.subscribe(state => told.push(state.selected?.id ?? null))
      const results = [owner.select(id), owner.state().selected?.id, owner.select("no such mark"), owner.state().selected?.id]
      stop()
      results.push(owner.select(null), owner.state().selected)
      return { results, told, heard: window.heard.map(state => [state.focused?.id ?? null, state.selected?.id ?? null]) }
    }, focused.id)
    assert.deepEqual(selection.results, [true, focused.id, false, focused.id, true, null], kind + " selects by ID")
    assert.deepEqual(selection.told, [focused.id], kind + " tells a subscriber until it stops listening")
    assert.ok(selection.heard.some(([cursor]) => cursor === focused.id) && selection.heard.some(([, chosen]) => chosen === focused.id),
      kind + " tells onChange of the cursor and the selection")

    // Chart and table share one selection. No chart ref or ID decoding needed by the reader.
    const row = main.locator('tbody button:not([aria-disabled])').first()
    const rowId = await row.evaluate(button => button.closest("tr").dataset.sourceId)
    await main.locator("details").first().evaluate(node => { node.open = true })
    await row.focus()
    await page.keyboard.press("Enter")
    assert.equal(await page.evaluate(() => window.owner.state().selected?.id), rowId, kind + " selects from a table")
    assert.equal(await row.getAttribute("aria-pressed"), "true", kind)
    await page.keyboard.press("Space")
    assert.equal(await page.evaluate(() => window.owner.state().selected), null, kind)
    await page.evaluate(id => window.owner.select(id), rowId)
    assert.equal(await row.getAttribute("aria-pressed"), "true", kind + " mirrors programmatic selection")
    await page.evaluate(() => window.owner.select(null))
    assert.equal(await row.getAttribute("aria-pressed"), "false", kind)
    await main.locator("details").first().evaluate(node => { node.open = false })

    // ---- A painted answer beside a reading.
    const answered = await page.evaluate(async ({ id, revision }) => {
      const owner = window.owner
      const applied = await owner.setAnswerAnnotations([{ type: "callout", pointId: id, label: "Named reading" }], revision)
      const scene = owner.annotationScene()
      const stale = await owner.setAnswerAnnotations([{ type: "callout", pointId: id, label: "Late" }], revision + 7)
      const result = { applied, stale, placed: scene.annotations.map(note => [note.text, Boolean(note.placement)]) }
      await owner.setAnswerAnnotations([], revision)
      return result
    }, { id: opened.plotted[0], revision: opened.revision })
    assert.deepEqual(answered, { applied: true, stale: false, placed: [["Named reading", true]] }, kind + " paints an answer")

    // ---- A theme, and one that is refused.
    const colors = [...theme.colors.categorical, theme.colors.text, theme.colors.grid, theme.colors.border]
    const looks = await page.evaluate(async ({ kind, theme, refused, colors }) => {
      const owner = window.owner, root = document.querySelector("main")
      const ink = async () => { await window.frames(); return [window.inked(root, colors), window.digest(root)] }
      const plain = await ink()
      const selectionWidths = [owner.sizes.used.selection]
      const initial = owner.geometryRevision
      const diagnostics = await owner.update({ theme })
      const applied = owner.geometryRevision
      selectionWidths.push(owner.sizes.used.selection)
      const themed = await ink()
      const census = window.census(root)
      let refusal = null
      try { await owner.update({ theme: refused }) } catch (error) { refusal = { name: error.name, code: error.code, path: error.path } }
      const kept = await ink()
      if (!(applied > initial) || applied !== owner.geometryRevision) throw Error("Invalid frame geometry revision")
      await owner.update({ theme: undefined })
      selectionWidths.push(owner.sizes.used.selection)
      const restored = await ink()
      const setting = { heatmap: "showValues", waterfall: "connectors" }[kind]
      if (setting) {
        const before = owner.geometryRevision
        const denied = await owner.update({ theme, [setting]: 1 }).then(() => false, error => error instanceof TypeError)
        if (!denied || owner.geometryRevision !== before) throw Error("Invalid " + setting + " partially applied the theme")
      }
      const pending = owner.update({ theme })
      theme.colors.text = "invalid"
      await Promise.all([pending, owner.update({ styleRules: undefined })])
      const queued = await ink()
      return { plain, themed, kept, restored, queued, refusal, diagnostics: Array.isArray(diagnostics), census, selectionWidths }
    }, { kind, theme, refused: refusedTheme, colors })
    assert.equal(looks.plain[0], 0, kind + " is drawn in its own colors without a theme")
    assert.notEqual(looks.themed[1], looks.plain[1], kind + " is redrawn under a theme")
    if (!blended.includes(kind)) assert.ok(looks.themed[0] > 0, kind + " is drawn in its theme's colors")
    assert.deepEqual(looks.kept, looks.themed, kind + " keeps its look when a theme is refused")
    assert.deepEqual(looks.restored, looks.plain, kind + " returns to its own colors")
    assert.deepEqual(looks.queued, looks.themed, kind + " merges overlapping changes in call order and captures the inputs")
    assert.equal(looks.refusal?.name, "ThemeError", kind + " refuses a bad theme: " + JSON.stringify(looks.refusal))
    assert.ok(looks.diagnostics, kind + " answers a theme with its diagnostics")
    if (!["histogram", "heatmap", "waterfall"].includes(kind))
      assert.deepEqual(looks.selectionWidths, [3, 5, 3], kind + " reports the selection width of its current theme")
    assert.deepEqual([looks.census.legend.length >= 2, looks.census.frame], [drawn.includes("l"), census.frame || !rect], kind + " keeps its furniture under a theme")
    await auditMountedChart(page, "main")
    await page.evaluate(() => window.owner.update({ theme: undefined }))

    // ---- New data replaces the old in the mounted chart.
    const replaced = await page.evaluate(async next => {
      const owner = window.owner, root = document.querySelector("main")
      const table = root.querySelector("table"), canvas = root.querySelector("canvas")
      window.heard.length = 0
      await owner.reset(next)
      await window.frames()
      return { generation: owner.state().generation, table: root.querySelector("table") === table, canvas: root.querySelector("canvas") === canvas,
        told: window.heard.some(state => state.generation === 1), rows: owner.semanticScene(0, 200).table.rows.length }
    }, next)
    assert.deepEqual({ ...replaced, rows: replaced.rows > 0 }, { generation: 1, table: true, canvas: true, told: true, rows: true }, kind + " replaces its data in place")
    await page.evaluate(() => { window.owner.dispose(); window.owner.dispose() })
    assert.equal(await main.locator("canvas, svg, table").count(), 0, kind + " leaves nothing behind")

    // ---- What a mount refuses, and the options that word it.
    if (fitted.includes(kind)) {
      const measured = await page.evaluate(async ({ name, mount, request }) => {
        const entry = await import(name), host = document.querySelector("aside")
        host.style.width = "300px"
        const word = n => "USD " + n
        const view = await entry[mount](host, { ...request, fitWidth: true, legend: false,
          plot: { width: 600, height: 200 } }, { format: { y: word, value: word } })
        try {
          const reading = view.semanticScene()
          return { width: view.snapshot().width, raw: reading.table.rows.map(r => r.cells),
            text: host.querySelector("table").textContent }
        } finally { view.dispose(); host.style.width = "" }
      }, { name, mount, request })
      assert.ok(measured.width > 0 && measured.width < 300, kind + " fits inside measured axes")
      assert.doesNotMatch(JSON.stringify(measured.raw), /USD/, kind + " keeps raw readings")
      if (request.data.normalize || kind === "violin") assert.doesNotMatch(measured.text, /USD/, kind)
      else assert.match(measured.text, /USD /, kind + " formats table values")
    }
    const live = ["network", "plot", "difference", "geo-frame", "geo-custom-chart"].includes(kind)
    const told = await page.evaluate(async ({ name, mount, request, refused, formatted, live }) => {
      const entry = await import(name), host = document.querySelector("aside")
      const open = (more, options) => () => entry[mount](host, { ...request, ...more }, options)
      const theme = await window.refusal(open({ theme: refused }))
      const intent = await window.refusal(open({ intent: { priorities: ["no such aim"] } }))
      const option = await window.refusal(open({}, { tooltip: "always" }))
      const empty = host.childElementCount
      const stated = await open({ intent: { priorities: ["groups", "parts"] } })()
      const receipt = stated.intent
      stated.dispose()
      const ticks = formatted ? await (async () => {
        const owner = await open({}, { format: { x: value => "x" + value, y: value => "y" + value, value: value => "v" + value } })()
        const { ticks, legend } = window.census(host)
        owner.dispose()
        return [...ticks.x ?? [], ...ticks.y ?? [], ...legend]
      })() : null
      // The ticks a request asks of its numeric axes: the values it names, or a count of round ones.
      const asked = formatted ? await (async () => {
        const format = { x: value => "x" + value, y: value => "y" + value, value: value => "v" + value }
        const numbers = texts => texts.filter(text => /^[xyv]-?\d/.test(text)).map(text => Number(text.slice(1)))
        const read = async more => {
          const owner = await open(more, { format })()
          const { ticks } = window.census(host)
          owner.dispose()
          return { x: numbers(ticks.x ?? []), y: numbers(ticks.y ?? []) }
        }
        const usual = await read({})
        const ends = dimension => usual[dimension].length > 1 ? [Math.min(...usual[dimension]), Math.max(...usual[dimension])] : undefined
        const named = await read({ axes: { ...(ends("x") && { x: { ticks: ends("x") } }), ...(ends("y") && { y: { ticks: ends("y") } }) } })
        const counted = await read({ axes: { x: { ticks: 8 }, y: { ticks: 8 } } })
        return { ends: { x: ends("x"), y: ends("y") }, named, counted }
      })() : null
      const unread = await window.refusal(open({ axes: { x: { ticks: "many" } } }))
      const sparse = await window.refusal(open({ axes: { x: { ticks: Array(2) } } }))
      if (sparse?.name !== "TypeError") throw Error("A sparse list cannot name numeric ticks")
      const binned = await window.refusal(open({ axes: { x: { ticks: 4 } } }))
      let currency = "USD"
      const price = value => currency + " " + value
      window.owner = await open({}, {
        ...(live && { format: { y: price, value: price } }),
        tooltip: reading => "Reading " + reading.id + " of " + reading.columns.length + ": " + reading.text
      })()
      currency = "EUR"
      return { theme, intent, option, empty, receipt: Boolean(receipt) && typeof receipt === "object", ticks, asked, unread, binned }
    }, { name, mount, request, refused: refusedTheme, formatted: numeric.includes(kind), live })
    assert.equal(told.unread?.name, "TypeError", kind + " refuses ticks that are neither a count nor a list of numbers")
    // A histogram, heatmap or waterfall words its ticks where its bins are.
    if (binnedCharts.includes(kind)) assert.equal(told.binned?.name, "TypeError", kind + " takes no ticks of its own")
    else assert.equal(told.binned, null, kind + " is drawn when its request asks for ticks: " + JSON.stringify(told.binned))
    for (const dimension of ["x", "y"]) {
      const ends = told.asked?.ends[dimension]
      if (!ends) continue
      const { named, counted } = told.asked
      assert.ok(named[dimension].length > 0 && named[dimension].every(value => ends.includes(value)),
        kind + " draws the " + dimension + " ticks its request names: " + JSON.stringify(named[dimension]))
      assert.ok(counted[dimension].length > 0 && counted[dimension].every(value => value >= ends[0] && value <= ends[1]),
        kind + " draws round " + dimension + " ticks inside its domain: " + JSON.stringify(counted[dimension]))
      if (counted[dimension].length > 3) denser.add(kind)
    }
    assert.equal(told.theme?.name, "ThemeError", kind + " refuses a bad theme at its mount: " + JSON.stringify(told.theme))
    assert.ok(told.theme.code && told.theme.path !== undefined, kind + " says what is wrong with the theme")
    assert.ok(told.intent && /intent/i.test([told.intent.error, told.intent.code, told.intent.message].join(" ")), kind + " refuses a bad intent: " + JSON.stringify(told.intent))
    assert.equal(told.option?.name, "TypeError", kind + " refuses a tooltip that is neither false nor a function")
    assert.equal(told.empty, 0, kind + " leaves nothing behind a refused mount")
    assert.ok(told.receipt, kind + " answers a stated intent")
    await page.locator('aside [tabindex="0"]').first().focus()
    await page.keyboard.press("Home")
    const custom = page.locator('aside [role="tooltip"]')
    await assert.doesNotReject(custom.waitFor({ state: "visible", timeout: 3000 }), kind + " shows a worded tooltip")
    assert.match(await custom.innerText(), /^Reading .+ of \d+: \S/, kind + " words its tooltip with the function it was given")
    if (live) {
      const text = await custom.innerText()
      assert.match(text, /EUR /, kind + " reads with the current formatter")
      assert.doesNotMatch(text, /USD /)
      const table = page.locator("aside table tbody")
      assert.match(await table.textContent(), /USD /, kind + " formats visible table values")
      await page.locator("aside details > summary").click()
      await page.waitForFunction(() => document.querySelector("aside table tbody").textContent.includes("EUR "))
      assert.doesNotMatch(await table.textContent(), /USD /, kind + " refreshes the current page on open")
      const cells = await page.evaluate(() => window.owner.semanticScene().table.rows.map(row => row.cells))
      assert.doesNotMatch(JSON.stringify(cells), /(?:USD|EUR) /, kind + " retains raw semantic values")
    }
    await page.keyboard.press("Escape")
    await page.evaluate(() => window.owner.dispose())
    if (told.ticks) assert.ok(told.ticks.some(text => /^[xyv]-?\d/.test(text)), kind + " words its numbers with the format it was given: " + JSON.stringify(told.ticks))
    const silent = await page.evaluate(async ({ name, mount, request }) => {
      window.owner = await (await import(name))[mount](document.querySelector("aside"), request, { tooltip: false })
    }, { name, mount, request })
    assert.equal(silent, undefined)
    await page.locator('aside [tabindex="0"]').first().focus()
    await page.keyboard.press("Home")
    await page.evaluate(() => window.frames())
    assert.equal(await page.locator('aside [role="tooltip"]').isVisible(), false, kind + " shows no tooltip when told to show none")
    assert.ok(await page.evaluate(() => window.owner.state().focused), kind + " still moves its cursor without a tooltip")
    await page.evaluate(() => window.owner.dispose())
  })

  // ---- The pixel ratio changes under a mounted chart. Headless Chromium tells a page of the change
  // only when an override is lifted, so each chart is mounted under one.
  if (display) for (const { kind, mount, request } of charts) await ask(kind, async () => {
    await display.send("Emulation.setDeviceMetricsOverride", { width: 1024, height: 900, deviceScaleFactor: 2, mobile: false })
    const backing = () => page.evaluate(async () => {
      await window.frames()
      const canvas = document.querySelector("main canvas")
      return canvas.width / canvas.getBoundingClientRect().width
    })
    await page.evaluate(async ({ name, mount, request }) => {
      window.owner = await (await import(name))[mount](document.querySelector("main"), request)
      await window.owner.ready
    }, { name, mount, request })
    const dense = await backing()
    await display.send("Emulation.clearDeviceMetricsOverride")
    const plain = await backing()
    assert.ok(Math.abs(dense - 2) < 0.05 && Math.abs(plain - 1) < 0.05, kind + " redraws its bitmap for a new pixel ratio: " + dense + " then " + plain)
    await page.evaluate(() => window.owner.dispose())
  })
  await display?.send("Emulation.clearDeviceMetricsOverride")

  // A categorical key changes emphasis only, including for stacks, parts and paths.
  // A point chart has a key once its rows name a category.
  const grouped = charts.filter(({ kind }) => ["bubble", "quadrant"].includes(kind)).map(chart => ({ ...chart, drawn: "l",
    request: { ...chart.request, data: { ...chart.request.data,
      rows: chart.request.data.rows.map((row, i) => ({ ...row, category: i ? "West" : "East" })) } } }))
  assert.equal(grouped.length, 2)
  for (const { kind, mount, request, drawn } of [...charts, ...grouped]) {
    if (!drawn.includes("l") || ["histogram", "choropleth"].includes(kind)) continue
    await ask(kind, async () => {
      const before = await page.evaluate(async ({ name, mount, request }) => {
        const host = document.querySelector("main")
        const chart = window.owner = await (await import(name))[mount](host, { ...request, legend: { interaction: "highlight" } })
        await window.frames()
        window.plainCanvas = host.querySelector("canvas").toDataURL()
        return chart.semanticScene()
      }, { name, mount, request })
      await page.evaluate(async () => {
        const { linkCharts } = await import("@semiotic-experiment/static-host")
        window.linked = await linkCharts("series", { plot: { chart: window.owner, members: "id" } })
      })
      const keys = main.locator('[role="toolbar"][aria-label^="Highlight a series"] button')
      assert.ok(await keys.count() >= 2, kind + " exposes the key")
      assert.equal(await keys.evaluateAll(nodes => nodes.filter(n => n.tabIndex === 0).length), 1, kind)
      const state = () => page.evaluate(() => window.linked.state().highlight)
      await page.mouse.move(0, 0)
      await keys.first().hover()
      const first = await state()
      assert.ok(first?.source.legend && first.source.id === await keys.first().textContent(), kind + " previews a series")
      assert.equal(first.kind, "preview")
      assert.equal(await keys.first().getAttribute("data-link-relation"), "shared")
      await keys.nth(1).focus()
      assert.equal((await state()).source.id, await keys.nth(1).textContent())
      await page.keyboard.press("Tab")
      assert.equal((await state())?.source.id, first.source.id, kind + " restores the hovered key on blur")
      await page.mouse.move(0, 0)
      assert.equal(await state(), null)
      await keys.first().focus()
      await page.keyboard.press("ArrowRight")
      assert.ok(await keys.nth(1).evaluate(button => button === document.activeElement), kind)
      const second = await state()
      assert.equal(second.source.id, await keys.nth(1).textContent())
      await page.keyboard.press("Home")
      await page.keyboard.press("Enter")
      assert.equal(await keys.first().getAttribute("aria-pressed"), "true", kind)
      const restored = () => main.locator("canvas:not([data-link-highlights])").evaluate(canvas => canvas.toDataURL() === window.plainCanvas)
      assert.equal(await restored(), false, kind + " dims peers")
      assert.deepEqual(await page.evaluate(() => window.owner.semanticScene()), before, kind + " preserves the readings and scale")
      await keys.nth(1).click()
      await page.mouse.move(0, 0)
      const locked = await state()
      assert.equal(locked.kind, "pin")
      assert.equal(locked.locks.length, 2)
      assert.deepEqual(new Set(locked.members), new Set([...first.members, ...second.members]))
      assert.equal(await main.locator('[role="toolbar"] [aria-pressed="true"]').count(), 2)
      await keys.first().click()
      assert.deepEqual((await state()).members, second.members)
      await keys.first().press("Escape")
      assert.equal(await state(), null)
      assert.equal(await restored(), true, kind + " restores every pixel")
      await page.evaluate(id => window.linked.preview({ view: "plot", id }), first.members[0])
      assert.equal(await keys.first().getAttribute("data-link-relation"), first.members.length === 1 ? "shared" : "part-of")
      assert.equal(await keys.first().getAttribute("aria-pressed"), "false")
      await page.evaluate(() => window.linked.dispose())
      assert.equal(await keys.first().getAttribute("data-link-relation"), null)
      await page.evaluate(() => window.owner.dispose())
      assert.equal(await keys.count(), 0, kind)
    })
  }

  // Insert a series before both survivors, then reduce the comparison to one.
  // Read real pixels, matching keys and a real tooltip after the layout changes.
  for (const themed of [false, true]) {
    const [request] = chartFeedRequest("grouped-bar")
    const data = series => ({ series, rows: [{ id: "morning", values: series.map(s => s === "B" ? 3 : 1) }] })
    await page.evaluate(async ({ name, request, theme }) => {
      const host = document.querySelector("main")
      window.owner = await (await import(name)).mountGroupedBar(host, { ...request, theme, legend: { interaction: "highlight" } })
      await window.frames()
    }, { name, request, theme: themed ? theme : undefined })
    const keys = main.locator('[aria-label^="Highlight a series"] button')
    const key = keys.filter({ hasText: /^B$/ })
    const center = () => main.locator("canvas").evaluate(canvas => {
      const scene = window.owner.snapshot()
      const bar = scene.marks.find(m => m.key[0] === "morning" && m.key[1] === "B")
      const x = (bar.x + bar.width / 2) / scene.width, y = (bar.y + bar.height / 2) / scene.height
      const rgb = canvas.getContext("2d").getImageData(x * canvas.width, y * canvas.height, 1, 1).data
      return { x, y, color: "rgb(" + [...rgb.slice(0, 3)].join(", ") + ")" }
    })
    const { color } = await center()
    assert.equal(color, themed ? "rgb(209, 120, 43)" : "rgb(166, 83, 37)")
    await key.focus()
    await page.keyboard.press("Space")
    for (const series of [["C", "A", "B"], ["B"]]) {
      await page.evaluate(data => window.owner.reset(data), data(series))
      assert.deepEqual(await keys.allTextContents(), series)
      assert.equal(await key.getAttribute("aria-pressed"), "true")
      assert.ok(await key.evaluate(button => button === document.activeElement))
      assert.equal(await key.locator("span").evaluate(span => getComputedStyle(span).backgroundColor), color)
      assert.equal((await center()).color, color)
    }
    await main.evaluate(host => { host.style.width = "205px" })
    const pos = await center()
    const box = await main.locator("canvas").boundingBox()
    await page.mouse.move(box.x + box.width * pos.x, box.y + box.height * pos.y)
    await tip.waitFor({ timeout: 2000 })
    assert.match(await tip.innerText(), /morning · B · 3/)
    assert.equal(await page.evaluate(() => window.owner.state().hovered?.id),
      await main.locator('tbody tr[aria-current="true"]').getAttribute("data-source-id"))
    await page.keyboard.press("Escape")
    await tip.waitFor({ state: "hidden", timeout: 2000 })
    await page.mouse.move(0, 0)
    await page.evaluate(async () => {
      const { linkCharts } = await import("@semiotic-experiment/static-host")
      window.linked = await linkCharts("replacement", { plot: { chart: window.owner, members: "id" } })
    })
    await key.focus()
    await page.evaluate(data => window.owner.reset(data), data(["C", "A"]))
    assert.deepEqual(await keys.evaluateAll(nodes => nodes.map(n => n.getAttribute("aria-pressed"))), ["false", "false"])
    assert.ok(await keys.first().evaluate(button => button === document.activeElement && button.hasAttribute("data-preview")))
    await page.waitForFunction(() => window.linked.state().highlight?.source.id === "C")
    assert.equal(await keys.first().getAttribute("data-link-relation"), "shared")
    await keys.nth(1).hover()
    assert.equal(await page.evaluate(() => window.linked.state().highlight?.source.id), "A")
    await page.evaluate(data => window.owner.reset(data), data(["C"]))
    await page.waitForFunction(() => window.linked.state().highlight?.source.id === "C")
    assert.ok(await keys.first().evaluate(button => button === document.activeElement && button.hasAttribute("data-preview")))
    await page.evaluate(() => window.linked.dispose())
    await page.evaluate(() => window.owner.push({ series: ["C", "A"], rows: [] }))
    assert.equal(await keys.count(), 0)
    assert.ok(await main.evaluate(host => host.querySelector('[role="group"]') === document.activeElement))
    await main.evaluate(host => { window.owner.dispose(); host.style.width = "" })
  }

  // ---- Forced colors: the ink a chart draws for itself is the system's.
  await page.emulateMedia({ forcedColors: "active" })
  for (const [kind, mount] of recordCharts) {
    const [request] = chartFeedRequest(kind)
    const result = await page.evaluate(async ({ name, mount, request, theme }) => {
      const host = document.querySelector("main")
      const chart = await (await import(name))[mount](host, { ...request, theme })
      try {
        const mark = host.querySelector("[data-record-mark]")
        const probe = document.createElement("span")
        host.append(probe)
        probe.style.color = "CanvasText"
        const normal = getComputedStyle(mark).color === getComputedStyle(probe).color
        chart.select(chart.semanticScene().table.rows[0].id)
        probe.style.color = "Highlight"
        const selected = getComputedStyle(mark).color === getComputedStyle(probe).color
        probe.remove()
        return [normal, selected]
      } finally { chart.dispose() }
    }, { name, mount, request, theme })
    assert.deepEqual(result, [true, true], kind + " draws marks in system colors")
  }
  for (const { kind, mount, request } of charts) await ask(kind, async () => {
    const forced = await page.evaluate(async ({ name, mount, request, theme }) => {
      const host = document.querySelector("main")
      const owner = window.owner = await (await import(name))[mount](host, { ...request, theme })
      await owner.ready
      await window.frames()
      const probe = document.createElement("i")
      probe.style.color = "Highlight"
      host.append(probe)
      // The system's highlight may be translucent. A Canvas then paints it over what is there.
      const [red, green, blue, alpha = 1] = getComputedStyle(probe).color.match(/[\d.]+/g).map(Number)
      probe.remove()
      const canvas = host.querySelector("canvas")
      const pixels = () => canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data
      const before = pixels()
      host.querySelector('[tabindex="0"]').focus()
      host.querySelector('[tabindex="0"]').dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true }))
      await window.frames()
      const after = pixels()
      let changed = 0, highlighted = 0
      for (let i = 0; i < after.length; i += 4) {
        if (after[i] === before[i] && after[i + 1] === before[i + 1] && after[i + 2] === before[i + 2] && after[i + 3] === before[i + 3]) continue
        changed++
        const now = [after[i], after[i + 1], after[i + 2]], was = [before[i], before[i + 1], before[i + 2]], ink = [red, green, blue]
        // On an empty part of the bitmap the ring is the highlight itself, as far as it covers the pixel.
        if (after[i + 3] >= 100 && ink.every((value, k) => Math.abs(value - now[k]) <= 5)) highlighted++
        // A 1.75px horizontal path can have *only* antialiased pixels. Recover the
        // coverage from the two alphas and independently check all three channels
        // against the source-over equation in premultiplied color.
        else if (before[i + 3] > 0 && before[i + 3] < 255 && after[i + 3] >= 100) {
          const a = before[i + 3] / 255, b = after[i + 3] / 255
          const share = (b - a) / (1 - a)
          if (share >= 0.25 && share <= alpha + 0.05 &&
            ink.every((value, k) => Math.abs(now[k] * b - (value * share + was[k] * a * (1 - share))) <= 4)) highlighted++
        }
        // Over an opaque pixel it is the highlight mixed in, by its own opacity and the share of the pixel it covers.
        else if (before[i + 3] === 255 && after[i + 3] === 255) {
          const far = [0, 1, 2].reduce((best, k) => Math.abs(ink[k] - was[k]) > Math.abs(ink[best] - was[best]) ? k : best, 0)
          const share = (now[far] - was[far]) / (ink[far] - was[far])
          if (share >= 0.25 && share <= alpha + 0.05 && ink.every((value, k) => Math.abs(was[k] + share * (value - was[k]) - now[k]) <= 6)) highlighted++
        }
      }
      return { changed, highlighted, focused: Boolean(owner.state().focused), highlight: [red, green, blue, alpha] }
    }, { name, mount, request, theme })
    assert.ok(forced.focused, kind + " moves its cursor while colors are forced")
    assert.ok(forced.highlighted > 0, kind + " rings its cursor in the system's highlight: " + JSON.stringify(forced))
    await page.evaluate(() => window.owner.dispose())
  })
  await page.emulateMedia({ forcedColors: "none" })
  assert.ok(modules().includes("rect-view.wasm"))
  await checkDashboardPaths(page, name)
  await assertDeferredPaint()
  assert.deepEqual(failures, [])
}, name, ["@semiotic-experiment/static-host", answers].map(specifier => ({ name: "@semiotic-experiment/static-host", specifier, tarball: staticHost })))
assert.ok(denser.size >= 8, "a count of ticks draws more than three on the numeric axes of most charts that have one: " + [...denser])
console.log("Verified axes, requested ticks, legends, themes, refusals, tooltip and format options, state, selection, painted answers, replacement, pixel ratio and forced colors on all 45 furnished mounts, plus layout capture on all 51 feeds and accessible, themed, revision-bound callouts on all five record views.")
