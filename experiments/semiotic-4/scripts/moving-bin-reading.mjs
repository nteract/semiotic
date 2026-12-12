import assert from "node:assert/strict"
import { hoverCanvasReading } from "./canvas-mark-check.mjs"

// Headless pages, rendered geometry and chart questions must name one bin,
// even if it moves to another slot while the reader pauses the drawing.
async function followBin(page, renderer) {
  const main = page.locator("main")
  const tip = main.getByRole("tooltip")
  await page.evaluate(async renderer => {
    const { createCountChart, mountHistogram } = await import("@semiotic-experiment/chart-feeds")
    const { readingAnnotations } = await import("@semiotic-experiment/static-host/reading-annotations")
    const { annotateChartAnswer, observeChartAnswer } = await import("@semiotic-experiment/communication")
    const config = { x: { step: 1, bins: 3 }, capacity: 5, data: [{ x: 0 }, { x: 1 }, { x: 2 }] }
    const raw = await createCountChart({ chart: "histogram", ...config }, { animation: false })
    const chart = await mountHistogram(document.querySelector("main"), config, {
      renderer, annotations: await readingAnnotations(), tooltip: mark => mark.text
    })
    const id = raw.observationPage(1, 1).rows[0].id
    const request = { sourceId: "queue", question: { kind: "lookup", id } }
    const events = []
    chart.subscribe(state => events.push(state))
    window.bins = { chart, raw, id, events,
      push(rows) { raw.push(rows); chart.push(rows) },
      ask: () => annotateChartAnswer(chart, request, { pageSize: 1 }),
      read: options => observeChartAnswer(chart, { ...request, ...options }, { pageSize: 1 }) }
  }, renderer)
  try {
    const hovered = /X \[1, 2\), Count 1/
    if (renderer === "canvas") await hoverCanvasReading(main, hovered)
    else await main.locator("rect[data-source-id]").nth(1).hover()
    assert.match(await tip.innerText(), hovered)
    const id = await page.evaluate(() => bins.id)
    assert.equal(await page.evaluate(() => bins.chart.state().hovered?.id), id)
    await page.mouse.move(0, 0)
    await main.locator('[tabindex="0"]').first().focus()
    await page.keyboard.press("Home")
    await page.keyboard.press("ArrowRight")
    const first = await page.evaluate(async () => {
      const { answer, applied } = await bins.ask()
      return [applied, answer.text, bins.chart.annotationScene().annotations.map(a => a.pointId)]
    })
    assert.deepEqual(first, [true, "X [1, 2), 1 observation", [id]])
    await page.evaluate(() => {
      bins.chart.animation.setPaused(true)
      bins.push([{ x: 3 }, { x: 1 }])
      bins.events.length = 0
    })
    // Move through the frozen drawing, including a cell the new grid omits.
    await page.keyboard.press("ArrowLeft")
    assert.match(await tip.innerText(), /X \[0, 1\), Count 1/)
    await page.keyboard.press("ArrowRight")
    await page.keyboard.press("Enter")
    assert.match(await tip.innerText(), hovered)
    const held = await page.evaluate(async () => {
      const { chart, raw } = bins
      const answer = await bins.ask()
      return { ...answer, overlay: chart.annotationScene(), state: chart.state(), page: raw.observationPage(),
        stale: (await bins.read({ expectedRevision: 0 })).status }
    })
    const old = { id, cells: ["[1, 2)", "1"] }
    assert.deepEqual([held.state.sourceRevision, held.state.selected, held.state.focused], [0, old, old])
    assert.deepEqual([held.applied, held.stale, held.overlay.sourceRevision, held.overlay.presentedRevision,
      held.overlay.paused, held.overlay.annotations], [false, "stale-source", 1, 0, true, []])
    assert.equal(await main.locator("[data-annotation-id]").count(), 0)
    assert.equal(held.page.rows[0].id, id)
    assert.deepEqual(held.page.observations, { retained: 5, counted: 4, omitted: 1 })
    assert.deepEqual(held.answer.evidence.observations, held.page.observations)
    assert.deepEqual(held.answer.evidence.presentation, { geometry: "committed-target", presentedRevision: 0, paused: true })
    assert.deepEqual(held.answer.citations.map(c => [c.id, c.cells]), [[id, ["[1, 2)", 2]]])
    const resumed = await page.evaluate(async () => {
      const { chart, events } = bins
      events.length = 0
      chart.animation.setPaused(false)
      const { answer, applied } = await bins.ask()
      return { events, applied, text: answer.text, notes: chart.annotationScene().annotations.map(n => n.pointId),
        cells: [...document.querySelector("main tbody tr").cells].map(c => c.textContent) }
    })
    const fresh = { id, cells: ["[1, 2)", "2"] }
    assert.deepEqual(resumed.events.map(e => [e.sourceRevision, e.focused, e.selected]), [[1, fresh, fresh]])
    assert.deepEqual(resumed.cells, fresh.cells)
    assert.deepEqual([resumed.applied, resumed.text, resumed.notes], [true, "X [1, 2), 2 observations", [id]])
    assert.match(await tip.innerText(), /X \[1, 2\), Count 2/)
    assert.equal(await main.locator("[data-reading]").textContent(), "X [1, 2), Count 2, selected")
    const end = await page.evaluate(async () => {
      const { chart, raw, events } = bins
      let rejected = 0
      for (const owner of [raw, chart]) {
        try { owner.push([{ x: 9 }, { x: "invalid" }]) } catch { rejected++ }
      }
      const kept = chart.annotationScene().annotations.length
      bins.push([])
      const empty = [raw.observationPage().sourceRevision, chart.state().sourceRevision, chart.annotationScene().annotations.length]
      events.length = 0
      bins.push([{ x: 5 }])
      return { rejected, kept, empty, events, status: (await bins.read()).status }
    })
    assert.deepEqual([end.rejected, end.kept, end.empty, end.status], [2, 1, [2, 2, 0], "not-found"])
    assert.deepEqual(end.events.map(e => [e.sourceRevision, e.focused, e.selected]), [[3, null, null]])
    assert.equal(await main.locator("[data-reading]").textContent(), "")
    assert.equal(await tip.count(), 0)
    const replacement = await page.evaluate(async () => {
      const { chart } = bins
      chart.animation.setPaused(true)
      await chart.reset([{ x: 1 }])
      const displayed = chart.state().generation
      const committed = (await bins.read()).source.generation
      chart.animation.setPaused(false)
      return [displayed, committed, chart.state().generation]
    })
    assert.deepEqual(replacement, [0, 1, 1], "a paused replacement belongs to the new generation")
  } finally {
    await page.evaluate(() => { bins.chart.dispose(); bins.raw.dispose(); delete window.bins })
  }
}

// The table stays on the page requested by its reader. A selected interval
// can cross that page boundary without losing its keyboard position.
async function crossPage(page, renderer) {
  const main = page.locator("main")
  const id = await page.evaluate(async renderer => {
    const { mountHistogram } = await import("@semiotic-experiment/chart-feeds")
    window.distribution = await mountHistogram(document.querySelector("main"), {
      x: { step: 1, bins: 102 }, data: Array.from({ length: 102 }, (_, x) => ({ x }))
    }, { renderer, animation: false })
    return distribution.semanticScene(100, 1).table.rows[0].id
  }, renderer)
  try {
    await main.locator("summary").press("Enter")
    await main.getByRole("button", { name: "Next rows" }).press("Enter")
    const first = main.locator("tbody tr").first()
    assert.equal(await first.getAttribute("data-source-id"), id)
    await main.locator('[tabindex="0"]').first().focus()
    await page.keyboard.press("End")
    await page.keyboard.press("ArrowLeft")
    await page.keyboard.press("Enter")
    const reading = await page.evaluate(async id => {
      const { observeChartAnswer } = await import("@semiotic-experiment/communication")
      const query = { sourceId: "many", question: { kind: "lookup", id } }
      const lookup = () => observeChartAnswer(distribution, query, { pageSize: 100 })
      const before = await lookup()
      distribution.push([{ x: 102 }, { x: 100 }])
      const after = await lookup()
      const { focused, selected } = distribution.state()
      return [before.citations[0].rowIndex, after.citations[0].rowIndex, focused, selected]
    }, id)
    const moved = { id, cells: ["[100, 101)", "2"] }
    assert.deepEqual(reading, [100, 99, moved, moved])
    assert.equal(await first.locator("td").first().textContent(), "[101, 102)")
    await page.keyboard.press("ArrowRight")
    assert.match(await main.getByRole("tooltip").innerText(), /\[101, 102\)/)
    await main.getByRole("button", { name: "Previous rows" }).press("Enter")
    const last = main.locator("tbody tr").last()
    assert.equal(await last.getAttribute("data-source-id"), id)
    assert.deepEqual(await last.locator("td").allTextContents(), moved.cells)
  } finally {
    await page.evaluate(() => { distribution.dispose(); delete window.distribution })
  }
}

const trailing = { step: 1, bins: 3 }
const samples = (...values) => values.map(x => ({ x }))
const pairs = (...rows) => rows.map(([x, y]) => ({ x, y }))

// The integer cases also feed the math lab's replay. Each trace contains
// requests and actual WASM answers. No expected counts come from the owner.
const cases = [
  { x: trailing, data: samples(2, 1, 1), batches: [samples(1), samples(3), samples(4), samples(-1, 1, 2, 4)] },
  { x: trailing, data: samples(2, -1, 1), batches: [samples(1), [], samples(0), samples(-10, -8, -9)] },
  { x: trailing, y: { step: 1, bins: 2 }, data: pairs([2,0], [0,0], [1,1], [1,1]),
    batches: [pairs([0,2]), pairs([1,0], [0,1]), pairs([0,3], [2,2], [2,2], [-1,-1], [null,0])] },
  { x: { bins: 2 }, data: samples(0, 1, 2), batches: [samples(3), samples(-4)] },
  { x: { step: 0.1, bins: 3 }, categoryField: "team", valueField: "v", aggregation: "mean",
    data: [{ x: 0.2, team: null, v: -1 }, { x: 0.3, team: 'A "β"', v: 4 }, { x: 0.2, team: "null", v: 3 }],
    batches: [[{ x: 3 * 0.1, team: null, v: 2 }]] },
  { x: { start: 0, step: 1, bins: 2 }, y: { step: 0.1, bins: 2 },
    data: pairs([99,0.2], [1,0.3]), batches: [pairs([2,3 * 0.1])] },
  { x: { categories: ["A", "B"] }, y: { bins: 2 },
    data: pairs(["B",2], ["A",0]), batches: [pairs(["B",8])] }
]

export async function checkMovingBins(page) {
  await page.emulateMedia({ reducedMotion: "reduce" })
  for (const renderer of ["svg", "canvas"]) {
    await followBin(page, renderer)
    await crossPage(page, renderer)
  }
  const traces = []
  for (const { batches, ...input } of cases) {
    const config = { capacity: input.data.length, aggregation: "count", ...input }
    const frames = await page.evaluate(async ({ config, batches }) => {
      const { createCountChart, mountHistogram, mountHeatmap } = await import("@semiotic-experiment/chart-feeds")
      const raw = await createCountChart({ ...config, chart: config.y ? "heatmap" : "histogram" }, { animation: false })
      const mount = config.y ? mountHeatmap : mountHistogram
      const chart = await mount(document.querySelector("main"), config, { animation: false })
      const read = () => ({ page: raw.observationPage(), frame: raw.snapshot(), scene: chart.semanticScene() })
      try {
        const history = [read()]
        for (const batch of batches) {
          raw.push(batch)
          chart.push(batch)
          history.push(read())
        }
        return history
      } finally { raw.dispose(); chart.dispose() }
    }, { config, batches })
    for (const { page: bins, frame, scene } of frames) {
      assert.equal(bins.sourceRevision, frame.revision)
      assert.equal(bins.sourceRevision, scene.sourceRevision)
      assert.deepEqual(bins.observations, scene.evidence.observations)
      assert.equal(frame.retained, frame.omitted + frame.counted)
      assert.equal(bins.rows.reduce((n, r) => n + r.count, 0), frame.counted)
      assert.deepEqual(bins.rows.map(r => [r.id, r.count, r.value]),
        scene.table.rows.map(r => [r.id, r.details.bin.count, r.cells[1]]))
    }
    if (!config.y && config.x.bins === 2) {
      const closed = frames[0].page.rows.at(-1)
      const open = frames[1].page.rows[0]
      assert.deepEqual([closed.dimensions[0].upperInclusive, open.dimensions[0].upperInclusive], [true, false])
      assert.equal(closed.dimensions[0].lower, open.dimensions[0].lower)
      assert.equal(closed.dimensions[0].upper, open.dimensions[0].upper)
      assert.notEqual(closed.id, open.id, "including the right endpoint changes the bin")
    }
    if (config.x.step === 1 && config.x.start === undefined) {
      traces.push({ config, batches, frames: frames.map(f => f.frame) })
    }
  }
  return traces
}
