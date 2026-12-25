import assert from "node:assert/strict"
import { withPackedBrowser } from "./packed-browser-consumer.mjs"

const [scatterTarball, staticTarball] = process.argv.slice(2)
assert.ok(scatterTarball && staticTarball, "Usage: node scripts/check-animation-hosts.mjs SCATTER_TGZ STATIC_TGZ")

const animation = {
  transition: { durationMs: 400, easing: "linear", enter: "grow", exit: "fade" },
  highlight: { when: "change", durationMs: 400, color: "#ff00aa", radius: 7 },
  stale: { afterMs: 2000, graded: true }, changes: true
}
async function clock(page) {
  await page.clock.install({ time: new Date("2030-01-01T00:00:00Z") })
  await page.clock.pauseAt(new Date("2030-01-01T00:00:01Z"))
}
async function changeCues(page, pending, projected) {
  assert.equal(await page.evaluate(() => {
    try { chart.setAnimation(null) } catch (error) { return error instanceof TypeError }
    return false
  }), true, "an invalid JSON configuration is rejected before replacing the working chart")
  const before = await page.locator("tbody").textContent()
  const status = await page.evaluate(async ({ pending, projected }) => {
    chart.setAnimation(false)
    if (chart.animation) throw Error("animation was not disabled")
    chart.setAnimation({
      dataState: { [pending]: "pending", [projected]: "projected" },
      highlight: { when: "attention", warningAbove: 1, criticalAbove: 3 }
    })
    await chart.animation.ready
    return document.querySelector("[data-animation-status]").textContent
  }, { pending, projected })
  assert.match(status, /1 pending, 1 projected/)
  assert.match(status, /[1-9]\d* warning|[1-9]\d* critical/)
  assert.equal(await page.locator("tbody").textContent(), before, "reconfiguring animation preserves committed data")
}
await withPackedBrowser(scatterTarball, async ({ page }) => {
  await clock(page)
  for (const worker of [false, true]) for (const renderer of ["svg", "canvas"]) {
    await page.evaluate(async ({ worker, renderer, animation }) => {
      const { mountScatter, mountWorkerScatter, loadScatterRuntime } = await import("@semiotic-experiment/scatter-host")
      const request = { version: 3, capacity: 5, animation: renderer === "svg" ? animation : false, idType: "string", plot: { width: 200, height: 90 },
        data: [{ id: "low", x: 0, y: 0 }, { id: "reading", x: 2, y: 1 }, { id: "high", x: 10, y: 2 }] }
      const el = document.querySelector("main")
      const options = renderer === "svg" ? { renderer } : { animation }
      window.chart = worker ? mountWorkerScatter(el, request, options)
        : mountScatter(el, await loadScatterRuntime(), request, options)
      await chart.ready
      await chart.animation.ready
    }, { worker, renderer, animation })
    await page.clock.runFor(480)
    await page.evaluate(async () => {
      const receipt = await chart.dispatch({ op: "update", row: { id: "reading", x: 8, y: 1 }, expectedRevision: chart.committedRevision })
      if ("error" in receipt) throw Error(receipt.error)
      await chart.presented?.(receipt.revision)
    })
    await page.clock.runFor(208)
    const location = await page.evaluate(renderer => {
      const s = chart.snapshot()
      const mark = document.querySelector('[data-scatter-plot] > ' + renderer)
      const box = mark.getBoundingClientRect()
      const sample = chart.animation.current.marks.find(m => m.id === "reading")
      const x = renderer === "svg" ? +mark.querySelector('[data-source-id="reading"]').getAttribute("cx") : sample.x
      const y = sample.y
      if (renderer === "canvas") {
        const { plotRect, viewport } = s.presentation
        const ringX = x + Math.max(2, Math.min(sample.width, sample.height) / 2) + 7
        const px = Math.floor((plotRect.x + ringX) * mark.width / viewport.width)
        const py = Math.floor((plotRect.y + y) * mark.height / viewport.height)
        const [r, g, b] = mark.getContext("2d").getImageData(px, py, 1, 1).data
        if (!(r > g + 40 && b > g + 25)) throw Error("Missing sampled highlight on Canvas at " + [px, py] + " RGB " + [r, g, b])
      }
      return { x, clientX: box.left + (s.presentation.plotRect.x + x) * box.width / s.presentation.viewport.width,
        clientY: box.top + (s.presentation.plotRect.y + y) * box.height / s.presentation.viewport.height }
    }, renderer)
    assert.ok(location.x > 78 && location.x < 120, renderer + " intermediate position")
    if (renderer === "canvas") assert.equal(await page.locator("[data-animation-overlay]").count(), 0, "Canvas paints cues on the mark surface")
    await page.mouse.move(location.clientX, location.clientY)
    assert.match(await page.locator('[role="tooltip"]').innerText(), /reading[\s\S]*8/)
    await page.keyboard.press("Escape")
    await page.clock.runFor(300)
    const state = await page.evaluate(async () => {
      chart.animation.setPaused(true)
      const before = chart.presentedRevision
      const receipt = await chart.push({ id: "paused", x: 4, y: 1 })
      return { before, shown: chart.presentedRevision, committed: receipt.revision, text: document.querySelector("tbody").textContent }
    })
    assert.equal(state.shown, state.before)
    assert.ok(state.committed > state.before)
    assert.ok(!state.text.includes("paused"))
    await page.evaluate(async () => {
      chart.animation.setPaused(false)
      await chart.presented?.(chart.committedRevision)
    })
    assert.match(await page.locator("tbody").innerText(), /paused/)
    await page.emulateMedia({ reducedMotion: "reduce" })
    await page.clock.runFor(32)
    await page.waitForFunction(() => matchMedia("(prefers-reduced-motion: reduce)").matches)
    await page.evaluate(async () => {
      const result = await chart.dispatch({ op: "update", row: { id: "reading", x: 3, y: 1 }, expectedRevision: chart.committedRevision })
      await chart.presented?.(result.revision)
    })
    if (renderer === "svg") assert.equal(Number(await page.locator('circle[data-source-id="reading"]').getAttribute("cx")), 60, "system reduced motion settles on the committed target")
    await page.clock.runFor(4400)
    assert.match(await page.locator("[data-animation-status]").innerText(), /Source (stale|expired)/)
    await changeCues(page, "reading", "paused")
    const selected = await page.evaluate(renderer => {
      const scene = chart.snapshot()
      const { viewport, plotRect } = scene.presentation
      const [id] = scene.sourceMap.find(([, name]) => name === "reading")
      const [, x, y] = scene.marks.find(([key]) => key === id)
      const box = document.querySelector("[data-scatter-plot] > " + renderer).getBoundingClientRect()
      return { id, x: box.left + (plotRect.x + x) * box.width / viewport.width,
        y: box.top + (plotRect.y + y) * box.height / viewport.height }
    }, renderer)
    await page.mouse.click(selected.x, selected.y)
    await page.waitForFunction(id => chart.snapshot().selected === id, selected.id)
    assert.match(await page.locator('[role="tooltip"]').innerText(), /reading/)
    await page.mouse.move(2, 2)
    await page.locator('[role="tooltip"]').waitFor({ state: "hidden" })
    await page.evaluate(() => chart.dispose())
    await page.emulateMedia({ reducedMotion: "no-preference" })

    // A second commit must not replace a still-fading square with a circle.
    await page.evaluate(async ({ worker, renderer, transition }) => {
      const { mountScatter, mountWorkerScatter, loadScatterRuntime } = await import("@semiotic-experiment/scatter-host")
      const request = { version: 3, capacity: 5, idType: "u32", plot: { width: 200, height: 90 },
        points: { radius: 14, fill: "#2468ac" }, animation: { transition },
        data: [{ id: 1, x: 0, y: 0 }, { id: 0, x: 5, y: 5, symbol: "square" }, { id: 2, x: 10, y: 10 }] }
      const el = document.querySelector("main")
      window.chart = worker ? mountWorkerScatter(el, request, { renderer })
        : mountScatter(el, await loadScatterRuntime(), request, { renderer })
      await chart.ready
      await chart.animation.ready
    }, { worker, renderer, transition: animation.transition })
    await page.clock.runFor(480)
    for (const op of [{ op: "remove", id: 0 }, { op: "append", row: { id: 3, x: 1, y: 2 } }]) {
      await page.evaluate(async op => {
        const receipt = await chart.dispatch({ ...op, expectedRevision: chart.committedRevision })
        if ("error" in receipt) throw Error(receipt.error)
        await chart.presented?.(receipt.revision)
      }, op)
      await page.clock.runFor(80)
      if (renderer === "svg") assert.equal(await page.locator("path[data-animation-exit]").count(), 1)
      else {
        const [red, , blue] = await page.evaluate(() => {
          const canvas = document.querySelector("[data-scatter-plot] > canvas")
          const { plotRect, viewport } = chart.snapshot().presentation
          // Eleven pixels along both axes is outside the fourteen-pixel disc.
          return Array.from(canvas.getContext("2d").getImageData((plotRect.x + 111) * canvas.width / viewport.width,
            (plotRect.y + 56) * canvas.height / viewport.height, 1, 1).data)
        })
        assert.ok(blue > red + 40, "the fading square retains its corner on Canvas")
      }
    }
    await page.clock.runFor(480)
    assert.equal(await page.locator("[data-animation-exit]").count(), 0)
    await page.evaluate(() => chart.dispose())
  }
})
await withPackedBrowser(staticTarball, async ({ page }) => {
  await clock(page)
  for (const renderer of ["svg", "canvas"]) {
    await page.evaluate(async ({ renderer, animation }) => {
      const { mountChart } = await import("@semiotic-experiment/static-host")
      const ctx = CanvasRenderingContext2D.prototype
      const draw = ctx.bezierCurveTo
      window.cubics = []
      if (renderer === "canvas") ctx.bezierCurveTo = function (...args) {
        window.cubics.push(args)
        return draw.apply(this, args)
      }
      window.chart = mountChart(document.querySelector("main"), {
        version: 4, chart: "line", capacity: 3, animation, curve: "monotoneX", directLabel: { position: "start" },
        plot: { width: 200, height: 90 },
        data: [100, 1, 2].map((y, x) => ({ id: String(x), x, y }))
      }, { renderer })
      await chart.ready
      await chart.animation.ready
      window.restore = () => { chart.dispose(); ctx.bezierCurveTo = draw }
    }, { renderer, animation })
    await page.clock.runFor(480)
    // Eviction changes the vertical scale by almost 50x. The first span
    // joins two surviving points less than one pixel apart at the start.
    await page.evaluate(() => { window.cubics = []; return chart.push({ id: "3", x: 3, y: 3 }) })
    for (const elapsed of [16, 160, 240]) {
      await page.clock.runFor(elapsed)
      const handles = await page.evaluate(renderer => {
        if (renderer === "canvas") return window.cubics.slice(-2)[0]
        const d = document.querySelector('[data-layer="line"]').getAttribute("d")
        return d.split("C")[1].trim().split(/[ ,]+/).map(Number)
      }, renderer)
      const leader = page.locator('[data-layer="direct-label"][data-record-id="1"] line')
      // The first two retained points stay 100 pixels apart as they move left.
      assert.ok(Math.abs(Number(await leader.getAttribute("x1")) - (handles[4] - 100)) < 1e-6,
        renderer + " label leader follows the surviving endpoint")
      assert.equal(Number(await leader.getAttribute("y1")), 90)
      const [, ay, , by, , end] = handles
      assert.ok(90 + 1e-6 >= ay && ay >= by - 1e-6 && by >= end - 1e-6,
        renderer + " control handles remain inside the sampled span " + handles)
      if (elapsed === 16) assert.ok(end > 85 && end < 90)
      if (elapsed === 240) assert.equal(end, 45)
    }
    await page.evaluate(() => window.restore())
  }
  for (const [kind, curve] of [["line"], ["line", "step"], ["line", "cardinal"], ["bar"]]) {
    await page.mouse.move(1, 1)
    await page.evaluate(async ({ kind, curve, animation }) => {
      const { mountChart } = await import("@semiotic-experiment/static-host")
      window.row = (id, x, y) => kind === "line" ? { id, x, y } : { id, category: id, value: y }
      window.chart = mountChart(document.querySelector("main"), { version: 4, chart: kind, capacity: 5, animation, ...(curve && { curve }), ...(curve === "cardinal" && { fillArea: true }),
        plot: { width: 200, height: 90 }, data: [row("first", 0, 1), row("mid", 1, 2), row("third", 2, 3)] }, { renderer: "svg" })
      await chart.ready
      await chart.animation.ready
    }, { kind, curve, animation })
    await page.clock.runFor(480)
    const mid = page.locator('[data-source-id="mid"]')
    const attr = kind === "line" ? "cx" : "x"
    const initial = Number(await mid.getAttribute(attr))
    await page.evaluate(y => chart.push(row("fourth", 4, y)), curve === "cardinal" ? -3 : 4)
    await page.clock.runFor(208)
    const between = Number(await mid.getAttribute(attr))
    assert.ok(between < initial, kind + " starts moving on push")
    if (kind === "line") {
      const path = await page.locator('[data-layer="line"]').getAttribute("d")
      if (curve === "step") {
        const y = await mid.getAttribute("cy")
        assert.ok(path.includes("H" + between / 2 + "V" + y + "H" + between), "step follows the sampled point " + path)
      } else if (curve === "cardinal") {
        assert.match(path, /C/)
        assert.ok(path.includes(" " + between + " " + await mid.getAttribute("cy")))
        const area = await page.locator('[data-layer="area"]').getAttribute("d")
        assert.ok(area.startsWith(path) && area.endsWith("Z"))
        assert.match(area, /L[\d.]+ 45L0 45Z$/, "fill closes on the committed zero tick during motion")
      } else assert.ok(path.includes("L" + between + " "), "line geometry follows its sampled point")
    }
    const box = await mid.boundingBox()
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    assert.match(await page.locator('[role="tooltip"]').innerText(), /mid/)
    await page.clock.runFor(480)
    assert.ok(Number(await mid.getAttribute(attr)) < between)
    if (kind === "line") assert.ok(await page.locator('[role="tooltip"]').isHidden(), "pointer tooltip dismisses when the sampled point moves away")
    await page.evaluate(async () => {
      chart.animation.setPaused(true)
      await chart.push(row("fifth", 5, 5))
      await chart.push(row("sixth", 6, 6))
    })
    assert.equal(await page.locator('[data-source-id="sixth"]').count(), 0)
    await page.evaluate(() => chart.animation.setPaused(false))
    assert.equal(await page.locator('[data-source-id="sixth"]').count(), 1)
    assert.equal(await page.locator('[data-source-id="first"]').count(), 0)
    assert.equal(await page.locator("tbody tr").count(), 5)
    await changeCues(page, "mid", "sixth")
    await page.evaluate(() => chart.dispose())
  }
}, "@semiotic-experiment/static-host")
console.log("Verified intermediate SVG/Canvas/worker/line/bar marks, tooltip geometry, reduced motion, stale status and pause/resume in packed charts.")
