import assert from "node:assert/strict"
import { corpus, plot } from "../graduation/chart-solvers/corpus.mjs"
import { assertBesideTooltip } from "./packed-browser-consumer.mjs"
import { solverWitnesses } from "./solver-mount-witnesses.mjs"

export async function checkSolverMotion(page, name) {
  await page.emulateMedia({ reducedMotion: "no-preference" })
  for (const { chart, mount } of solverWitnesses) {
    const [, data] = corpus.find(([id]) => id === chart)
    const result = await page.evaluate(async ({ name, mount, plot, first, next }) => {
      const { [mount]: open } = await import(name)
      const host = document.querySelector("main")
      const chart = await open(host, { data: first, plot, animation: { transition: { durationMs: 45 } } })
      const intro = await chart.animation.finished()
      const changed = chart.push(next)
      const inFlight = chart.semanticScene()
      const moving = chart.animation.transitioning
      const update = (await chart.animation.finished()).reason
      if (chart.presentationError) throw chart.presentationError
      const final = chart.semanticScene()
      const pixels = () => host.querySelector("canvas").toDataURL()
      const settled = pixels()
      chart.dispose()
      const still = await open(host, { data: next, plot })
      const same = settled === pixels()
      still.dispose()
      return [intro, changed.sourceRevision, inFlight.sourceRevision, moving, update, final.sourceRevision, same]
    }, { name, mount, plot, first: data(false), next: data(true) })
    assert.deepEqual(result, [{ reason: "done", entrance: true }, 1, 1, true, "done", 1, true], chart)
  }

  const dial = await page.evaluate(async name => {
    const { mountGauge } = await import(name)
    const host = document.querySelector("main")
    const plot = { width: 480, height: 276 }
    const data = value => ({
      rows: [{ id: "level", value }], sweep: 240, arcWidth: .24, cornerRadius: 40,
      needleColor: "#114455", centerLabel: "Used (%)",
      annotations: [{ value: 80, label: "Limit", type: "needle", color: "#963100" }]
    })
    const gauge = await mountGauge(host, { data: data(25), plot, animation: { transition: { durationMs: 240 } } })
    try {
      await gauge.animation.finished()
      const { gauge: layout, marks: [track] } = gauge.snapshot()
      const [x, y] = track.center
      const canvas = host.querySelector("canvas")
      const ctx = canvas.getContext("2d")
      const rgba = (angle, r) => {
        const u = (x + r * Math.cos(angle)) * canvas.width / plot.width
        const v = (y + r * Math.sin(angle)) * canvas.height / plot.height
        return Array.from(ctx.getImageData(u, v, 1, 1).data)
      }
      const angle = fraction => track.start + (track.end - track.start) * fraction
      const needle = fraction => rgba(angle(fraction), layout.needle * .67).join()
      const first = needle(.25)
      const corner = rgba(track.start + .012, track.outer - 2)[3]
      const filled = rgba(angle(.1), track.outer * .88)[3]
      const start = canvas.toDataURL()
      gauge.push(data(75))
      const samples = new Set()
      while (gauge.animation.transitioning) {
        samples.add(canvas.toDataURL())
        await new Promise(requestAnimationFrame)
      }
      samples.delete(start)
      samples.delete(canvas.toDataURL())
      const last = needle(.75)
      const previous = needle(.25)
      if (!host.textContent.includes("level 75 · Limit at 80")) throw Error("Missing gauge reference summary")
      const stationary = JSON.stringify(layout.annotations) === JSON.stringify(gauge.snapshot().gauge.annotations)
      const cells = gauge.semanticScene().table.rows.map(row => row.cells)
      gauge.reset(data(.9))
      await gauge.animation.finished()
      const escaped = rgba(track.start + .012, track.outer - 2)[3]
      return { first, last, previous, corner, filled, escaped, stationary, moving: samples.size > 0, cells }
    } finally { gauge.dispose() }
  }, name)
  assert.deepEqual(dial, {
    first: "17,68,85,255", last: "17,68,85,255", previous: "0,0,0,0",
    corner: 0, filled: 255, escaped: 0, stationary: true, moving: true,
    cells: [["level · track", 75], ["level · reading", 75]]
  })

  const validation = await page.evaluate(async name => {
    const { mountPie } = await import(name)
    const host = document.querySelector("main")
    const data = { rows: [{ id: "A", value: 2 }] }
    const invalid = [{ transition: { staggerMs: 50 } }, { transition: { enter: "grow" } }, { trail: true }]
    for (const animation of invalid) {
      try {
        const chart = await mountPie(host, { data, animation })
        chart.dispose()
        return false
      } catch (error) {
        if (!(error instanceof TypeError) || host.querySelector("canvas")) return false
      }
    }
    const chart = await mountPie(host, { data, animation: true }, { animation: false })
    const still = chart.animation === undefined
    chart.dispose()
    return still
  }, name)
  assert.equal(validation, true)
  // An area with the same observation IDs must move its actual boundary.
  // A dissolve leaves a translucent ghost at the old height instead.
  const area = await page.evaluate(async ({ name, plot }) => {
    const { mountArea } = await import(name)
    const host = document.querySelector("main")
    const frame = middle => ({ series: ["A"], rows: [
      { id: "a", values: [10] }, { id: "b", values: [middle] }, { id: "c", values: [10] }
    ] })
    const chart = await mountArea(host, { data: frame(2), plot, animation: true })
    await chart.animation.finished()
    const canvas = host.querySelector("canvas")
    const context = canvas.getContext("2d")
    function height() {
      const column = context.getImageData(canvas.width / 2, 0, 1, canvas.height).data
      let count = 0
      for (let i = 3; i < column.length; i += 4) if (column[i] > 125) count++
      return count
    }
    const before = height()
    chart.push(frame(9))
    const heights = new Set()
    while (chart.animation.transitioning) {
      heights.add(height())
      await new Promise(requestAnimationFrame)
    }
    const after = height()
    const intermediate = [...heights].some(h => h > before + 4 && h < after - 4)
    const changed = frame(6)
    changed.rows[1].id = "different"
    chart.push(changed)
    const replaced = chart.semanticScene().table.rows[1].cells
    const exiting = height() > 0
    const end = chart.animation.finished()
    chart.reset(frame(2))
    const stopped = await end
    const restored = height() === before
    chart.animation.replay()
    const replay = chart.animation.finished()
    chart.dispose()
    return [intermediate, replaced, exiting, stopped.reason, restored, (await replay).reason]
  }, { name, plot })
  assert.deepEqual(area, [true, ["A · different", 6], true, "interrupted", true, "interrupted"])
  // A fixed word box still has to animate a change in type size.
  const word = await page.evaluate(async ({ name, plot }) => {
    const { mountWordCloud } = await import(name)
    const host = document.querySelector("main")
    const word = fontSize => [{ id: "H", text: "H", fontSize, weight: 1, width: 48, height: 48 }]
    const chart = await mountWordCloud(host, { plot, data: word(44), animation: true })
    await chart.animation.finished()
    const canvas = host.querySelector("canvas")
    const ctx = canvas.getContext("2d")
    function inkHeight() {
      const { width, height } = canvas
      const pixels = ctx.getImageData(0, 0, width, height).data
      let top = height, bottom = 0
      for (let i = 3; i < pixels.length; i += 4) if (pixels[i] > 100) {
        const y = Math.floor(i / (4 * width))
        top = Math.min(y, top)
        bottom = y
      }
      return bottom - top
    }
    const before = inkHeight()
    chart.push(word(12))
    const heights = new Set()
    while (chart.animation.transitioning) {
      heights.add(inkHeight())
      await new Promise(requestAnimationFrame)
    }
    const after = inkHeight()
    chart.dispose()
    return [...heights].some(h => h > after + 3 && h < before - 3)
  }, { name, plot })
  assert.ok(word, "word height has intermediate values")
  // Keep the scale fixed while the first bar shrinks away from the pointer.
  const canvas = page.locator("main canvas"), tip = page.locator('main [role="tooltip"]')
  await page.evaluate(async ({ name, plot }) => {
    const { mountGroupedBar } = await import(name)
    const first = window.first = { series: ["Sales"], rows: [{ id: "Mon", values: [10] }, { id: "Tue", values: [10] }] }
    window.next = { ...first, rows: [{ id: "Mon", values: [1] }, first.rows[1]] }
    window.owner = await mountGroupedBar(document.querySelector("main"), { plot, data: first,
      animation: { transition: { durationMs: 500, easing: "linear", enter: "none" } } })
    await window.owner.animation.finished()
  }, { name, plot })
  const box = await canvas.boundingBox()
  await page.mouse.move(box.x + box.width / 4, box.y + box.height / 2)
  await tip.waitFor({ timeout: 3000 })
  assert.match(await tip.innerText(), /Mon · Sales · 10/)
  const observed = await page.evaluate(async () => {
    const { owner, next } = window
    const canvas = document.querySelector("main canvas")
    const pixels = () => canvas.toDataURL()
    const start = pixels()
    owner.push(next)
    const moving = owner.animation.transitioning
    const reading = owner.semanticScene().table.rows[0].cells
    let refused = false
    try { owner.push({}) } catch { refused = true }
    const table = document.querySelector("main tbody tr")
    const samples = new Set()
    while (owner.animation.transitioning) {
      samples.add(pixels())
      await new Promise(requestAnimationFrame)
    }
    samples.delete(start)
    samples.delete(pixels())
    return [moving, reading, refused, samples.size > 0, owner.snapshot().sourceRevision, table.isConnected]
  })
  assert.deepEqual(observed, [true, ["Mon · Sales", 1], true, true, 1, true])
  await tip.waitFor({ state: "hidden", timeout: 3000 })
  await page.locator("main").evaluate(el => { el.style.width = "180px" })
  const adjusted = await canvas.boundingBox()
  const mark = await page.evaluate(() => window.owner.semanticScene().table.rows[0].shape)
  const region = { x: adjusted.x + mark.x * adjusted.width / plot.width, y: adjusted.y + mark.y * adjusted.height / plot.height,
    width: mark.width * adjusted.width / plot.width, height: mark.height * adjusted.height / plot.height }
  await page.mouse.move(region.x + region.width / 2, region.y + region.height / 2)
  await tip.waitFor({ timeout: 3000 })
  assert.match(await tip.innerText(), /Mon · Sales · 1/)
  await assertBesideTooltip(canvas, tip, undefined, region)
  await page.keyboard.press("Escape")
  await tip.waitFor({ state: "hidden", timeout: 3000 })
  const lifecycle = await page.evaluate(async () => {
    const { owner, first, next } = window
    owner.push(first)
    const end = owner.animation.finished()
    // The first callback can share the commit timestamp. Interrupt only
    // after the bar has moved away from the value we're returning to.
    const canvas = document.querySelector("main canvas")
    const start = canvas.toDataURL()
    do {
      await new Promise(requestAnimationFrame)
      if (!owner.animation.transitioning) throw Error("No intermediate bar frame to interrupt")
    } while (canvas.toDataURL() === start)
    owner.push(next)
    const retargeted = owner.animation.transitioning
    owner.animation.setReducedMotion("reduce")
    const interrupted = await end
    const still = !owner.animation.transitioning
    owner.animation.setPaused(true)
    owner.push(first)
    const paused = owner.semanticScene().evidence.presentation
    owner.animation.setPaused(false)
    const resumed = owner.semanticScene().evidence.presentation
    owner.dispose()
    return [retargeted, interrupted.reason, still, paused, resumed]
  })
  assert.deepEqual(lifecycle, [true, "interrupted", true,
    { geometry: "committed-target", presentedRevision: 3, paused: true },
    { geometry: "committed-target", presentedRevision: 4, paused: false }])
  console.log("Verified V4 transitions for 27 solver mounts, hover, resize, interruption, pause and reduced motion")
}
