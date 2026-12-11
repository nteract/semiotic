import assert from "node:assert/strict"
import { hoverCanvasReading } from "./canvas-mark-check.mjs"

export async function checkLiveWindowReading(page) {
  const main = page.locator("main")
  const traces = []
  for (const renderer of ["canvas", "svg"]) {
    await page.emulateMedia({ reducedMotion: renderer === "svg" ? "reduce" : "no-preference" })
    await page.evaluate(async renderer => {
      const { mountLine } = await import("@semiotic-experiment/static-host")
      const { observeChartAnswer, annotateChartAnswer } = await import("@semiotic-experiment/communication")
      const chart = mountLine(document.querySelector("main"), {
        intent: { purpose: { intents: [{ id: "trend", source: "author" }] },
          audience: { receptionModality: "screen-reader" } },
        eventTime: { lateness: 0, latePolicy: "keep" },
        aggregate: { size: 10, stat: "mean", retain: 2 },
        data: [{ x: 1, y: 0 }, { x: 6, y: 10 }]
      }, { renderer })
      await Promise.all([chart.ready, chart.animation.ready])
      const request = { sourceId: "meter", question: { kind: "window-threshold", id: "window:0", quantifier: "any", threshold: 8 } }
      const events = []
      chart.subscribe(state => events.push(state))
      window.meter = {
        chart, events,
        read: () => observeChartAnswer(chart, request),
        annotate: () => annotateChartAnswer(chart, request),
        previous: revision => observeChartAnswer(chart, { ...request, expectedRevision: revision })
      }
    }, renderer)
    try {
      if (renderer === "canvas") await hoverCanvasReading(main, /sample range 0 to 10/)
      else await main.locator('[data-source-id="window:0"]').first().hover()
      const tip = main.getByRole("tooltip")
      assert.match(await tip.innerText(), /2 observations/)
      const hover = await page.evaluate(() => meter.chart.state().hovered)
      assert.equal(hover.id, "window:0")
      assert.equal(hover.cells[2], "5")
      await page.mouse.move(0, 0)
      await page.keyboard.press("Escape")
      assert.equal(await main.getByRole("tooltip").count(), 0)
      await page.evaluate(() => meter.chart.focusMark("window:0"))
      await page.keyboard.press("Enter")
      const result = await page.evaluate(async () => {
        const { chart, read, annotate, previous, events } = meter
        async function capture() {
          const answer = await read()
          const frame = await chart.push([])
          return {
            state: chart.state(), changes: events.splice(0), answer,
            intent: frame.scene.intent.aims.find(a => a.aim === "sequences").status,
            table: Array.from(document.querySelectorAll("main tbody tr:first-child td"), td => td.textContent),
            status: document.querySelector("main [data-reading]")?.textContent,
            tip: document.querySelector("main [role=tooltip]")?.innerText
          }
        }
        const first = await capture()
        chart.animation.setPaused(true)
        await chart.push({ x: 7, y: 2 })
        const paused = await capture()
        const old = await previous(first.state.sourceRevision)
        const annotation = await annotate()
        chart.animation.setPaused(false)
        const resumed = await capture()
        await chart.push({ x: 21, y: 9 })
        const closed = await capture()
        await chart.push({ x: 4, y: 20 })
        const late = await capture()
        await chart.push({ x: 31, y: 1 })
        const evicted = { state: chart.state(), answer: await read() }
        return { first, paused, stale: old.status, applied: annotation.applied, resumed, closed, late, evicted }
      })
      traces.push({ renderer, ...result })
      const { first, paused, resumed, closed, late, evicted } = result
      assert.equal(first.intent, "absent")
      assert.equal(closed.intent, "fixed")
      assert.deepEqual(paused.state, first.state)
      assert.deepEqual(paused.changes, [])
      assert.deepEqual(paused.table, first.table)
      assert.equal(paused.status, first.status)
      assert.equal(paused.tip, first.tip)
      assert.equal(paused.answer.source.revision, resumed.state.sourceRevision)
      assert.equal(paused.answer.evidence.presentation.presentedRevision, first.state.sourceRevision)
      assert.ok(paused.answer.evidence.presentation.paused)
      assert.deepEqual(paused.answer.citations[0].cells, [5, 4])
      assert.equal(result.stale, "stale-source")
      assert.equal(result.applied, false)
      for (const [step, value, count, partial] of [
        [first, 5, 2, true], [resumed, 4, 3, true], [closed, 4, 3, false], [late, 8, 4, false]
      ]) {
        const { state, answer, table, tip } = step
        if (step !== first) assert.deepEqual(step.changes, [state], renderer + " publishes one restored reading")
        assert.equal(state.sourceRevision, answer.source.revision)
        assert.equal(state.sourceRevision, answer.evidence.presentation.presentedRevision)
        assert.equal(answer.threshold.exceeded, true)
        assert.equal(answer.threshold.window.count, count)
        assert.equal(answer.threshold.window.partial, partial)
        assert.deepEqual(answer.citations[0].cells, [5, value])
        const detail = count + " observations, " + (partial ? "partial" : "complete")
        assert.ok(table[3].includes(detail))
        assert.equal(table[2], String(value))
        assert.ok(tip.includes(detail))
        assert.ok(tip.includes("Y: " + value))
        for (const mark of [state.focused, state.selected]) {
          assert.equal(mark.id, answer.citations[0].id)
          assert.equal(mark.cells[2], String(value))
          assert.deepEqual(mark.cells, table)
        }
      }
      assert.match(resumed.status, /Y: 4.*3 observations.*selected/, renderer + " reports the resumed selection")
      assert.equal(late.status, "")
      assert.equal(evicted.state.selected, null)
      assert.notEqual(evicted.state.focused?.id, "window:0")
      assert.equal(evicted.answer.status, "not-found")
    } finally {
      await page.evaluate(() => { meter.chart.dispose(); delete window.meter })
    }
  }
  const replacement = await page.evaluate(async () => {
    const { mountChart } = await import("@semiotic-experiment/static-host")
    const bar = value => ({ version: 3, chart: "bar", plot: { width: 380, height: 180 },
      rows: [{ id: "north", category: "North", value }] })
    // SVG must keep keyboard focus on replacement even without a visual tooltip.
    const chart = mountChart(document.querySelector("main"), bar(12), { renderer: "svg", animation: false, tooltip: false })
    try {
      await chart.ready
      chart.focusMark("north")
      chart.select("north")
      const table = () => Array.from(document.querySelectorAll("main tbody tr:first-child td"), td => td.textContent)
      const original = table()
      const before = chart.state()
      const changes = []
      chart.subscribe(state => changes.push(state))
      await chart.setRequest(bar(18))
      return { before, original, changes, after: chart.state(), current: table(),
        spoken: document.querySelector("main [data-reading]")?.textContent,
        focused: document.activeElement?.getAttribute("data-source-id") }
    } finally { chart.dispose() }
  })
  const { before, after, changes } = replacement
  assert.equal(replacement.focused, "north")
  assert.match(replacement.spoken, /18.*selected/)
  assert.deepEqual(changes, [after])
  assert.equal(after.generation, before.generation + 1)
  assert.ok(after.sourceRevision > before.sourceRevision)
  assert.ok(before.selected.cells.includes("12"))
  assert.ok(after.selected.cells.includes("18"))
  assert.deepEqual(after.focused, after.selected)
  assert.deepEqual(before.selected.cells, replacement.original)
  assert.deepEqual(after.selected.cells, replacement.current)
  await page.emulateMedia({ reducedMotion: "no-preference" })
  return { traces, replacement }
}
