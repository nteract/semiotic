import assert from "node:assert/strict"
import { resolve } from "node:path"
import { withPackedBrowser } from "./packed-browser-consumer.mjs"

const request = {
  version: 2, capacity: 6, idType: "string", plot: { width: 240, height: 180 },
  labels: { title: "Flow", xLabel: "Day", yLabel: "Depth", seriesLabel: "Sites" },
  commands: [{ op: "appendBatch", expectedRevision: 0, rows: [
    { id: "west", x: 0, y: 0 }, { id: "east", x: 10, y: 10 }, { id: "first", x: 5, y: 5 },
    { id: "last", x: 5, y: 5 }, { id: "missing", x: null, y: 8 }
  ] }]
}

async function location(page, id, dx = 0, dy = 0) {
  return page.evaluate(({ id, dx, dy }) => {
    const scene = window.chart.snapshot()
    const handle = scene.sourceMap.find(pair => pair[1] === id)[0]
    const [, x, y] = scene.marks.find(mark => mark[0] === handle)
    const box = document.querySelector("#first [data-scatter-plot] > :first-child").getBoundingClientRect()
    const { viewport, plotRect } = scene.presentation
    return {
      x: box.left + (plotRect.x + x + dx) / viewport.width * box.width,
      y: box.top + (plotRect.y + y + dy) / viewport.height * box.height
    }
  }, { id, dx, dy })
}

async function checkPaint(page) {
  const colors = await page.evaluate(() => {
    const scene = window.chart.snapshot()
    const canvas = document.querySelector("#first canvas")
    const ctx = canvas.getContext("2d")
    const { viewport, plotRect: r, axes, markBleed } = scene.presentation
    const sx = canvas.width / viewport.width
    const sy = canvas.height / viewport.height
    const pixel = (x, y) => [...ctx.getImageData(Math.floor((x + r.x) * sx), Math.floor((y + r.y) * sy), 1, 1).data]
    function hasInk(x, y, w, h) {
      const data = ctx.getImageData(Math.floor((x + r.x) * sx), Math.floor((y + r.y) * sy), Math.ceil(w * sx), Math.ceil(h * sy)).data
      for (let i = 3; i < data.length; i += 4) if (data[i] > 80) return true
      return false
    }
    return {
      drawn: scene.presentation.evidence, dpr: [sx, sy], size: viewport,
      bitmap: [canvas.width, canvas.height], cssWidth: canvas.getBoundingClientRect().width,
      center: pixel(r.width / 2, r.height / 2), edge: pixel(-1.5, r.height + 1.5),
      beyond: pixel(-markBleed - 1.5, r.height + markBleed + 1.5),
      endpoint: pixel(1, r.height - 1), legend: pixel(3, r.height + 64),
      title: hasInk(0, -61, 50, 20), xLabel: hasInk(0, r.height + 27, 50, 17),
      yLabel: hasInk(0, -28, 50, 16), xTick: hasInk(0, r.height + 6, 9, 14),
      yTick: hasInk(-19, axes.y.ticks[0].pixel - 5, 10, 11)
    }
  })
  assert.deepEqual(colors.drawn, { retained: 5, drawn: 4, omitted: 1 })
  assert.deepEqual(colors.bitmap, [Math.ceil(colors.size.width * 2), Math.ceil(colors.size.height * 2)])
  assert.ok(colors.cssWidth < colors.size.width, "Test the canvas with real CSS scaling")
  assert.deepEqual(colors.center, [36, 104, 172, 255])
  assert.deepEqual(colors.legend, colors.center)
  assert.deepEqual(colors.endpoint, colors.center)
  // A point on both domain minima is whole: its ink continues outside the
  // plot, and nothing is painted past the mark clip.
  assert.deepEqual(colors.edge, colors.center)
  assert.notDeepEqual(colors.beyond, colors.center)
  for (const name of ["title", "xLabel", "yLabel", "xTick", "yTick"]) assert.ok(colors[name], name)
}

async function checkInteraction(page) {
  const root = page.locator("#first")
  const tip = root.getByRole("tooltip", { includeHidden: true })
  assert.equal(await root.getByRole("img").getAttribute("aria-label"), "Flow. 4 of 5 records plotted. 1 omitted.")
  assert.match(await root.locator("tbody tr").last().innerText(), /missing.*Missing/s)
  const initial = await location(page, "last")
  await page.mouse.move(initial.x, initial.y)
  await tip.waitFor({ state: "visible" })
  assert.deepEqual((await tip.innerText()).split("\n"), ["last", "Day: 5", "Depth: 5"])
  const box = await tip.boundingBox()
  assert.ok(await page.evaluate(() => window.indexHits > 0), "Canvas consulted the retained Rust spatial index")
  assert.ok(initial.x < box.x || initial.x > box.x + box.width || initial.y < box.y || initial.y > box.y + box.height, "Tooltip leaves the hovered mark visible")
  assert.ok(Math.max(0, box.x - initial.x, initial.x - box.x - box.width) < 15)
  assert.ok(Math.max(0, box.y - initial.y, initial.y - box.y - box.height) < 15)
  await page.mouse.click(initial.x, initial.y)
  assert.equal(await page.evaluate(() => window.chart.snapshot().selected), 3)
  const ring = await page.evaluate(() => {
    const canvas = document.querySelector("#first canvas")
    const { plotRect: r, viewport } = window.chart.snapshot().presentation
    return [...canvas.getContext("2d").getImageData(
      Math.floor((r.x + r.width / 2 + 3) * canvas.width / viewport.width),
      Math.floor((r.y + r.height / 2) * canvas.height / viewport.height), 1, 1).data]
  })
  assert.deepEqual(ring, [18, 29, 40, 255], "Selected outline is painted")
  const plot = root.locator("[data-scatter-plot]")
  await plot.press("ArrowLeft")
  assert.deepEqual((await tip.innerText()).split("\n"), ["first", "Day: 5", "Depth: 5"])
  await plot.press("Escape")
  await tip.waitFor({ state: "hidden" })
  const beyond = await location(page, "west", -3.5, 0)
  await page.mouse.move(beyond.x, beyond.y)
  assert.ok(await tip.isHidden(), "Nothing outside a mark's disk is hit")
  // The half of a boundary mark outside the plot is painted, so it is hit.
  const overhang = await location(page, "west", -1.5, 1.5)
  await page.mouse.move(overhang.x, overhang.y)
  await tip.waitFor({ state: "visible" })
  assert.equal((await tip.innerText()).split("\n")[0], "west")
  // A click on the centre of a point that sits on the plot's corner selects it.
  const corner = await location(page, "west")
  await page.mouse.click(corner.x, corner.y)
  assert.equal(await page.evaluate(() => {
    const scene = window.chart.snapshot()
    return scene.sourceMap.find(pair => pair[0] === scene.selected)?.[1]
  }), "west")
  await page.mouse.move(0, 0)
  await tip.waitFor({ state: "hidden" })
  const inside = await location(page, "west", 1.5, -1.5)
  await page.mouse.move(inside.x, inside.y)
  await tip.waitFor({ state: "visible" })
  assert.match(await tip.innerText(), /^west/)
  const resized = await page.evaluate(() => window.chart.dispatch({
    op: "resizeViewport", expectedRevision: window.chart.committedRevision, plot: { width: 170, height: 140 }
  }))
  assert.ok("revision" in resized)
  await tip.waitFor({ state: "hidden" })
  const next = await location(page, "last")
  await page.mouse.move(next.x, next.y)
  await tip.waitFor({ state: "visible" })
  const nextBox = await tip.boundingBox()
  assert.ok(Math.hypot(next.x - initial.x, next.y - initial.y) > 3)
  assert.ok(Math.max(0, nextBox.y - next.y, next.y - nextBox.y - nextBox.height) < 15)
  await page.mouse.move(2, 2)
  await tip.waitFor({ state: "hidden" })

  const beforeFailure = await page.evaluate(() => {
    const h = window.chart
    const before = h.presentedRevision
    const receipt = h.dispatch({ op: "resizeViewport", expectedRevision: before, plot: { width: 20000, height: 20000 } })
    return [before, receipt.revision, h.presentedRevision, h.committedRevision, h.presentationError?.message]
  })
  const [before, revision, presented, committed, message] = beforeFailure
  assert.deepEqual([revision, presented, committed], [before + 1, before, before + 1])
  assert.match(message, /bitmap dimensions/)
  await page.mouse.click(next.x, next.y)
  assert.equal(await page.evaluate(() => window.chart.committedRevision), committed)
  assert.ok(await tip.isHidden())
  const recovery = await page.evaluate(() => {
    const h = window.chart
    h.dispatch({ op: "resizeViewport", expectedRevision: h.committedRevision, plot: { width: 120, height: 100 } })
    return [h.presentedRevision, h.presentationError]
  })
  assert.deepEqual(recovery, [committed + 1, null])
}

async function checkResize(page) {
  await page.evaluate(() => {
    window.chart.dispose()
    for (const [id, renderer] of [["first", "canvas"], ["second", "svg"]]) {
      const el = document.getElementById(id)
      el.style.width = "440px"
      window[id + "Chart"] = window.mount(el, window.runtime, window.request, { renderer, autoResize: true })
    }
  })
  await page.waitForFunction(() => window.firstChart.presentedRevision === 2 && window.secondChart.presentedRevision === 2)
  const initial = await page.evaluate(() => window.firstChart.snapshot())
  assert.ok(initial.plot.width > request.plot.width)
  assert.equal(initial.plot.height, Math.round(initial.plot.width * request.plot.height / request.plot.width))
  const revisionDuringDelivery = await page.evaluate(() => new Promise(resolve => {
    const first = document.getElementById("first")
    const observed = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width !== 330) return
      observed.disconnect()
      resolve(window.firstChart.committedRevision)
    })
    observed.observe(first)
    first.style.width = "330px"
    document.getElementById("second").style.width = "330px"
  }))
  assert.equal(revisionDuringDelivery, 2, "The host must not commit a chart layout during ResizeObserver delivery")
  await page.waitForFunction(() => window.firstChart.presentedRevision === 3 && window.secondChart.presentedRevision === 3)
  const resized = await page.evaluate(() => [window.firstChart.snapshot(), window.secondChart.snapshot()])
  assert.deepEqual(resized[0], resized[1])
  assert.equal(resized[0].plot.width, initial.plot.width - 110)
  assert.equal(resized[0].plot.height, Math.round(resized[0].plot.width * request.plot.height / request.plot.width))
  await page.evaluate(async () => {
    document.getElementById("first").style.height = "1000px"
    await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))
  })
  assert.equal(await page.evaluate(() => window.firstChart.committedRevision), 3, "Table/container height has no feedback into plot revisions")
  const afterDispose = await page.evaluate(() => new Promise(resolve => {
    const first = document.getElementById("first")
    const observed = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width !== 50) return
      observed.disconnect()
      // The host observer has seen the new width and scheduled its animation frame.
      window.firstChart.dispose()
      window.secondChart.dispose()
      requestAnimationFrame(() => requestAnimationFrame(() => resolve(window.firstChart.committedRevision)))
    })
    observed.observe(first)
    first.style.width = "50px"
  }))
  assert.equal(afterDispose, 3, "Disposal cancels the pending chart resize")
  assert.equal(await page.locator("[data-semiotic-scatter]").count(), 0)
}

async function checkTableIdentity(page, renderer) {
  const steps = await page.evaluate(renderer => {
    const container = document.getElementById("first")
    let failFrame = false
    const runtime = { createOwner(request) {
      const owner = window.runtime.createOwner(request)
      const check = () => { if (failFrame) throw new Error("Presentation failed") }
      return {
        dispatch: cmd => owner.dispatch(cmd), dispose: () => owner.dispose(),
        frame() { check(); return owner.frame() }, scene() { check(); return owner.scene() }
      }
    } }
    const chart = window.mount(container, runtime, window.request, { renderer })
    const table = container.querySelector("table")
    const row = id => [...table.tBodies[0].rows].find(tr => tr.cells[0].textContent === id)
    const selectedRow = row("last")
    const selectedCell = selectedRow.cells[1]
    selectedCell.tabIndex = -1
    selectedCell.focus()
    const neither = row("west")
    const results = []
    const order = () => [...table.tBodies[0].rows].map(tr => tr.cells[0].textContent)
    function observe() {
      if (container.querySelector("table") !== table || row("last") !== selectedRow ||
          selectedRow.cells[1] !== selectedCell || document.activeElement !== selectedCell) {
        throw new Error("A surviving record lost its table, row, cell, or focus")
      }
      results.push({ ids: order(), x: selectedCell.textContent, presented: chart.presentedRevision })
    }
    function apply(op, payload = {}) {
      const result = chart.dispatch({ op, expectedRevision: chart.committedRevision, ...payload })
      if ("error" in result) throw new Error(result.error)
      observe()
    }
    apply("select", { id: "last" })
    apply("resizeViewport", { plot: { width: 350, height: 200 } })
    apply("appendBatch", { rows: [{ id: "a" }, { id: "b" }, { id: "c" }] })
    if (neither.isConnected) throw new Error("An evicted record still has an HTML row")
    apply("update", { row: { id: "last", x: null, y: 12 } })
    apply("replace", { rows: [{ id: "last", x: 3, y: 12 }, { id: "a" }, { id: "missing" }, { id: "first" }] })
    const stale = chart.dispatch({ op: "clear", expectedRevision: 0 })
    if (stale.error !== "staleRevision") throw new Error("Expected stale rejection")
    observe()
    failFrame = true
    apply("remove", { id: "a" })
    if (!chart.presentationError || chart.committedRevision === chart.presentedRevision) throw new Error("Expected failed paint")
    failFrame = false
    apply("append", { row: { id: "new" } })
    chart.dispose()
    return results
  }, renderer)
  const initial = ["west", "east", "first", "last", "missing"]
  const bounded = ["first", "last", "missing", "a", "b", "c"]
  const reordered = ["last", "a", "missing", "first"]
  const recovered = ["last", "missing", "first", "new"]
  assert.deepEqual(steps.map(s => s.ids), [initial, initial, bounded, bounded, reordered, reordered, reordered, recovered])
  assert.deepEqual(steps.map(s => s.x), ["5", "5", "5", "Missing", "3", "3", "3", "3"])
  assert.deepEqual(steps.map(s => s.presented), [2, 3, 4, 5, 6, 6, 6, 8])
}

async function checkKeyboardDismissal(page, renderer) {
  await page.evaluate(renderer => {
    const el = document.getElementById("first")
    el.style.width = "400px"
    el.style.height = "auto"
    window.chart = window.mount(el, window.runtime, window.request, { renderer })
  }, renderer)
  const pos = await location(page, "last")
  await page.mouse.click(pos.x, pos.y)
  const plot = page.locator("#first [data-scatter-plot]")
  const tip = page.locator("#first [role=tooltip]")
  // Firefox can generate pointerover on a newly presented surface even when
  // the physical mouse stays still. Exercise this event sequence on every engine.
  async function boundaryEvent() {
    await page.evaluate(async ({ x, y }) => {
      document.elementFromPoint(x, y).dispatchEvent(new PointerEvent("pointerover", {
        clientX: x, clientY: y, bubbles: true
      }))
      await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))
    }, pos)
  }
  await plot.press("Home")
  await boundaryEvent()
  assert.match(await tip.innerText(), /^west/)
  await plot.press("Escape")
  await boundaryEvent()
  assert.equal(await tip.isHidden(), true, renderer + " should keep Escape dismissal under a stationary mouse")
  await page.mouse.move(pos.x + 18, pos.y)
  await page.mouse.move(pos.x, pos.y)
  await tip.waitFor({ state: "visible" })
  assert.match(await tip.innerText(), /^last/)
  // Escape with focus outside the chart closes the tooltip and changes nothing else.
  await page.evaluate(() => document.activeElement.blur())
  await page.mouse.move(pos.x + 18, pos.y)
  await page.mouse.move(pos.x, pos.y)
  await tip.waitFor({ state: "visible" })
  const held = await page.evaluate(() => JSON.stringify(window.chart.snapshot()))
  await page.keyboard.press("Escape")
  await tip.waitFor({ state: "hidden" })
  await boundaryEvent()
  assert.equal(await tip.isHidden(), true, renderer + " should keep a dismissal made without focus")
  assert.equal(await page.evaluate(() => JSON.stringify(window.chart.snapshot())), held)
  await page.evaluate(() => window.chart.dispose())
}

await withPackedBrowser(resolve(process.argv[2]), async ({ browser, url }) => {
  const context = await browser.newContext({ deviceScaleFactor: 2, viewport: { width: 640, height: 850 } })
  try {
    const page = await context.newPage()
    const errors = []
    page.on("pageerror", error => errors.push(error.message))
    await page.goto(url)
    await page.evaluate(async request => {
      const { loadScatterRuntime, mountScatter } = await import("@semiotic-experiment/scatter-host")
      window.request = request
      window.mount = mountScatter
      window.runtime = await loadScatterRuntime()
      const container = document.getElementById("first")
      container.style.width = "210px"
      // A Canvas-only host must work without ever requesting Rust SVG serialization.
      window.indexHits = 0
      const sceneRuntime = { createOwner(request) {
        const owner = window.runtime.createOwner(request)
        return { dispatch: cmd => owner.dispatch(cmd), scene: () => owner.scene(), dispose: () => owner.dispose(),
          hit(revision, x, y) { window.indexHits++; return owner.hit(revision, x, y) },
          frame() { throw new Error("Canvas requested an SVG frame") } }
      } }
      window.chart = mountScatter(container, sceneRuntime, request, { renderer: "canvas" })
    }, request)
    const hits = await page.evaluate(() => {
      const owner = window.runtime.createOwner(window.request)
      const scene = owner.scene()
      const [id, x, y] = scene.marks.at(-1)
      const hit = owner.hit(scene.sceneRevision, x, y)
      const outside = owner.hit(scene.sceneRevision, x + 3.5, y)
      const { revision } = owner.dispatch({ op: "select", id: "last", expectedRevision: scene.sceneRevision })
      const stale = owner.hit(scene.sceneRevision, x, y)
      const expanded = owner.hit(revision, x + 3.5, y)
      owner.dispose()
      return [hit === id, outside === null, stale === undefined, expanded === id]
    })
    assert.deepEqual(hits, [true, true, true, true], "Native hits distinguish paint order, misses, stale revisions and selected radius")
    await checkPaint(page)
    await checkInteraction(page)
    await checkResize(page)
    await checkKeyboardDismissal(page, "canvas")
    await checkKeyboardDismissal(page, "svg")
    await checkTableIdentity(page, "canvas")
    await checkTableIdentity(page, "svg")
    assert.deepEqual(errors, [])
  } finally {
    await context.close()
  }
})
console.log("Packed Canvas: clipped pixels, axes and labels, HiDPI, hit order, hover after resize, keyboard, accessible rows, container resize and disposal passed.")
