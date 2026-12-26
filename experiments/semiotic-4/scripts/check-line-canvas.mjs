import assert from "node:assert/strict"
import { withPackedBrowser } from "./packed-browser-consumer.mjs"

import { traceLine } from "../packages/host-core/dist/svg-marks.js"

// The near-vertical middle span doubles back, so its endpoints alone
// underestimate the reveal dash. Compare with the browser's own SVG metric.
const [tarball] = process.argv.slice(2)
await withPackedBrowser(tarball, async ({ page, browserEngine }) => {
  const d = []
  const knots = [[0, 0], [200, 0], [200, 1], [400, 1]]
  const points = knots.map(([x, y], i) => {
    const [dx, dy] = i === 0 || i === 3 ? [0, 0] : [200 / 6, 1 / 6]
    return { x, y, id: String(i), spline: [x-dx, y-dy, x, y, x+dx, y+dy] }
  })
  const pen = { moveTo: (x, y) => d.push("M" + x + " " + y), bezierCurveTo: (...args) => d.push("C" + args.join(" ")) }
  const { length } = traceLine(pen, { points, curve: "cardinal" }, new Map())
  const measured = await page.evaluate(d => {
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path")
    path.setAttribute("d", d)
    return path.getTotalLength()
  }, d.join(" "))
  assert.ok(length > 438 && Math.abs(length - measured) < 0.2, [length, measured].join(" vs "))
  if (process.argv.includes("--measure")) {
    const timings = await page.evaluate(async () => {
      const { mountLine } = await import("@semiotic-experiment/static-host")
      const row = x => ({ id: String(x), x, y: x % 17 === 0 ? null : x % 31 })
      const data = Array.from({ length: 512 }, (_, i) => row(i))
      const renderers = ["canvas", "svg"]
      const measurements = { canvas: [], svg: [] }
      const charts = renderers.map(renderer => mountLine(document.querySelector(renderer === "canvas" ? "main" : "aside"),
        { data, capacity: 512, plot: { width: 640, height: 240 }, animation: false }, { renderer }))
      try {
        await Promise.all(charts.map(c => c.ready))
        for (let i = 0; i < 36; i++) {
          for (const n of (i % 2 ? [0, 1] : [1, 0])) {
            const start = performance.now()
            await charts[n].push(row(512 + i))
            const pushed = performance.now()
            await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))
            if (i >= 6) measurements[renderers[n]].push([pushed - start, performance.now() - start])
          }
        }
        return Object.fromEntries(renderers.map(renderer => {
          const times = measurements[renderer]
          const p95 = i => times.map(row => row[i]).sort((a,b) => a-b)[Math.ceil(times.length * 0.95) - 1]
          return [renderer, { pushP95ms: p95(0), twoFramesP95ms: p95(1) }]
        }))
      } finally { charts.forEach(c => c.dispose()) }
    })
    console.log(browserEngine + " line update timings at 512 retained rows", timings)
  }
  await page.clock.install({ time: new Date("2030-01-01T00:00:00Z") })
  await page.clock.pauseAt(new Date("2030-01-01T00:00:01Z"))
  await page.evaluate(async () => {
    const { mountLine } = await import("@semiotic-experiment/static-host")
    const data = [[0,0],[1,2],[2,null],[3,2],[4,0]].map(([x,y], i) => ({ id: "P" + i, x, y }))
    const host = document.querySelector("main")
    window.fallback = document.createElement("div")
    host.before(window.fallback)
    const after = document.createElement("input")
    after.id = "after-line"
    host.after(after)
    const request = window.lineRequest = { plot: { width: 240, height: 120 }, data, animation: false }
    window.chart = mountLine(host, request, { fallbackElement: window.fallback })
    if (window.fallback.hidden) throw Error("Fallback hidden before WASM is ready")
    await window.chart.ready
    window.probe = (x, y) => {
      const canvas = host.querySelector("canvas")
      const clip = canvas.parentElement.querySelector('svg[data-layer="marks"]').viewBox.baseVal
      const fx = (x - clip.x) / clip.width, fy = (y - clip.y) / clip.height
      const box = canvas.getBoundingClientRect()
      return { x: box.left + fx * box.width, y: box.top + fy * box.height,
        rgba: [...canvas.getContext("2d").getImageData(Math.floor(fx * canvas.width), Math.floor(fy * canvas.height), 1, 1).data] }
    }
    const svg = mountLine(document.querySelector("aside"), request, { renderer: "svg" })
    await svg.ready
    if (!document.querySelector('aside circle[data-source-id="P1"]')) throw Error("Explicit SVG failed")
    svg.dispose()
    const getContext = HTMLCanvasElement.prototype.getContext
    let withoutCanvas
    try {
      HTMLCanvasElement.prototype.getContext = function(type, ...args) {
        return type === "2d" ? null : getContext.call(this, type, ...args)
      }
      const aside = document.querySelector("aside")
      withoutCanvas = mountLine(aside, request)
      await withoutCanvas.ready
      if (!aside.querySelector('[data-source-id="P0"][tabindex="0"]')) throw Error("SVG fallback is not keyboard accessible")
      await withoutCanvas.push({ id: "fallback-update", x: 5, y: 3 })
      if (!aside.querySelector('[data-source-id="fallback-update"]')) throw Error("SVG fallback missed a retained update")
    } finally {
      HTMLCanvasElement.prototype.getContext = getContext
      withoutCanvas?.dispose()
    }
  })
  const root = page.locator("main")
  const plot = root.locator('[role="group"][tabindex="0"]')
  assert.equal(await root.locator('tbody button[tabindex="0"]').count(), 1, "The table has its own keyboard entry point")
  const tip = root.getByRole("tooltip")
  assert.equal(await root.locator('svg [data-source-id]').count(), 0)
  assert.equal(await page.evaluate(() => window.fallback.hidden), true)
  // The first two readings project to (40,90) and (80,30). Only one vertical leg
  // has ink, and the gap between the high readings stays blank in all three modes.
  for (const [curve, leg] of [["stepBefore", 40], ["step", 60], ["stepAfter", 80]]) {
    await page.evaluate(curve => window.chart.update({
      curve, axes: { x: { extent: [-1, 5] }, y: { extent: [-1, 3] } }
    }), curve)
    const { pixels, point } = await page.evaluate(() => ({
      pixels: [[40,60], [60,60], [80,60], [50,90], [70,30], [120,30]].map(([x, y]) => window.probe(x, y).rgba[3] > 0),
      point: window.probe(80, 30)
    }))
    assert.deepEqual(pixels, [leg === 40, leg === 60, leg === 80, leg > 40, leg < 80, false], curve)
    await page.mouse.move(point.x, point.y)
    assert.match(await tip.innerText(), /P1.*2/)
    await page.mouse.move(1, 1)
    assert.equal(await tip.count(), 0)
  }
  const zoned = await page.evaluate(async () => {
    const { zonedTime } = await import("@semiotic-experiment/static-host")
    const start = Date.parse("2026-11-01T06:00Z")
    const x = zonedTime("America/Chicago", start, start + 10800000)
    await window.chart.update({ curve: "monotoneX", directLabel: true,
      fillArea: ["North"], areaOpacity: 0.4, series: ["North","South"], units: { x },
      axes: { y: { extent: [0, 4] } }, data: [
        {id: "a", series: "North", x: start, y: 1}, {id: "b", series: "North", x: start+1800000, y: 3},
        {id: "c", series: "North", x: start+3600000, y: 1}, {id: "d", series: "South", x: start, y: 2},
        {id: "e", series: "South", x: start+5400000, y: 1}
      ] })
    const next = await window.chart.push({id: "delivery", series: "North", x: start+7200000, y: 2})
    return { transitions: x.transitions, labels: next.scene.directLabels, area: next.scene.areaSegments,
      inside: window.probe(60, 100).rgba, outside: window.probe(60, 12).rgba, point: window.probe(60, 30) }
  })
  assert.deepEqual(zoned.transitions, [[Date.parse("2026-11-01T07:00Z"), -360]])
  assert.deepEqual(zoned.labels.map(l => l.pointId), ["delivery", "e"])
  assert.deepEqual(zoned.area, [0])
  assert.ok(zoned.inside[3] >= 100 && zoned.inside[3] <= 104 && zoned.outside[3] === 0)
  assert.equal(await root.locator('[data-layer="direct-label"]').count(), 2)
  assert.match(await root.innerText(), /01:30-06:00/)
  await page.mouse.move(zoned.point.x, zoned.point.y)
  assert.match(await tip.innerText(), /North.*01:30-05:00/)
  await page.mouse.move(1, 1)
  await page.evaluate(() => window.chart.update({ ...window.lineRequest, axes: undefined, curve: undefined,
    directLabel: undefined, fillArea: undefined, areaOpacity: undefined, series: undefined, units: undefined }))
  const scaledWidth = await page.evaluate(async () => {
    const canvas = document.querySelector("main canvas")
    canvas.style.transform = "scaleX(500)"
    await window.chart.update({ styleRules: [{ when: { field: "y", gte: 2 }, style: { fill: "#336644", radius: 6 } }] })
    const width = canvas.width
    canvas.style.removeProperty("transform")
    return width
  })
  assert.ok(scaledWidth > 32000 && scaledWidth <= 32767, "Backing bitmap respects the browser dimension budget")
  await page.evaluate(() => window.chart.update({ styleRules: [{ when: { field: "y", gte: 2 }, style: { fill: "#a93344", radius: 6 } }] }))
  const styled = await page.evaluate(() => window.probe(63, 1).rgba)
  assert.deepEqual(styled, [169, 51, 68, 255], "The themed point uses its source rule and radius")
  const fallbackRow = await page.evaluate(async () => {
    const { staticFallback } = await import("@semiotic-experiment/static-host")
    await window.chart.update({ styleRules: [
      { when: { field: "id", eq: "P0" }, style: { dataState: "pending" } },
      { when: { field: "id", eq: "P1" }, style: { dataState: "projected", radius: 3, strokeWidth: 20, stroke: "#4433aa", strokeDasharray: [] } }
    ] })
    // An empty push returns the frame in view and leaves its revision alone.
    const frame = await window.chart.push([])
    return staticFallback(frame).rows.find(row => row.id === "P1").cells.at(-1)
  })
  assert.match(fallbackRow, /projected/)
  assert.match(await root.getByRole("row").filter({ hasText: "P0" }).innerText(), /pending/)
  await plot.focus()
  await page.keyboard.press("ArrowRight")
  assert.match(await tip.innerText(), /P1.*projected/)
  assert.equal(await plot.getAttribute("aria-describedby"), await tip.getAttribute("id"))
  await page.keyboard.press("Escape")
  const edge = await page.evaluate(() => window.probe(60, 10))
  assert.ok(edge.rgba[3] > 0, "The pointer fixture is on the thick point outline")
  await page.mouse.move(edge.x, edge.y)
  assert.match(await tip.innerText(), /P1.*projected/, "Hover reads the source at the outer edge of the point stroke")
  await page.evaluate(() => window.chart.update({ styleRules: undefined }))
  assert.doesNotMatch(await root.getByRole("row").filter({ hasText: "P1" }).innerText(), /projected/)
  await page.locator("#after-line").focus()
  const [ink, gap, point] = await page.evaluate(() => [window.probe(30,60), window.probe(120,0), window.probe(60,0)])
  assert.ok(ink.rgba[3] > 0 && point.rgba[3] > 0, "A real segment and its endpoint have ink")
  assert.equal(gap.rgba[3], 0, "A missing reading breaks the path")
  await page.mouse.move(point.x, point.y)
  assert.match(await tip.innerText(), /P1.*2/)
  await page.mouse.move(1, 1)
  await plot.focus()
  await page.keyboard.press("ArrowRight")
  assert.match(await tip.innerText(), /P1/)
  await page.keyboard.press("Shift+ArrowRight")
  assert.match(await tip.innerText(), /P3/)
  await page.evaluate(async () => {
    await window.chart.push({ id: "next", x: 8, y: 1 })
    document.querySelector("main").style.width = "200px"
  })
  await page.clock.runFor(64)
  assert.match(await tip.innerText(), /P3/)
  const pos = await page.evaluate(() => window.probe(90, 0))
  const bounds = await tip.boundingBox()
  assert.ok(Math.hypot(Math.max(bounds.x - pos.x, pos.x - bounds.x - bounds.width, 0),
    Math.max(bounds.y - pos.y, pos.y - bounds.y - bounds.height, 0)) < 30, "Resized tooltip faces the surviving point")
  await page.keyboard.press("Escape")
  assert.equal(await tip.count(), 0)
  const tab = browserEngine === "webkit" && process.platform === "darwin" ? "Alt+Tab" : "Tab"
  await page.keyboard.press(tab)
  assert.equal(await root.locator("thead button:focus").getAttribute("data-column-chart"), "histogram")
  await page.keyboard.press(tab)
  const trend = root.locator('thead button[data-column-chart="line"]')
  assert.equal(await trend.evaluate(el => el === document.activeElement), true)
  assert.equal((await trend.locator("path").getAttribute("d")).match(/M/g).length, 2, "The trend breaks at P2")
  await page.keyboard.press("Enter")
  const readings = root.locator("dialog[open] tbody tr")
  assert.deepEqual(await readings.nth(2).locator("td").allTextContents(), ["3", "Missing"])
  assert.deepEqual(await readings.last().locator("td").allTextContents(), ["6", "1"])
  await page.keyboard.press("Escape")
  assert.equal(await trend.evaluate(el => el === document.activeElement), true, "Escape restores header focus")
  await page.keyboard.press(tab)
  assert.equal(await root.locator("tbody button:focus").innerText(), "P0", "Tab moves from the column charts into the rows")
  await page.keyboard.press("ArrowDown")
  assert.equal(await root.locator("tbody button:focus").innerText(), "P1", "Arrow keys move within the table")
  await page.keyboard.press(tab)
  assert.equal(await page.locator(":focus").getAttribute("id"), "after-line")
  await page.emulateMedia({ reducedMotion: "no-preference" })
  await page.evaluate(async () => {
    window.chart.setAnimation({ transition: { durationMs: 400, easing: "linear" }, changes: true,
      highlight: { when: "change", durationMs: 400, color: "#ff00aa", radius: 7 } })
    await window.chart.animation.ready
  })
  await page.clock.runFor(480)
  await page.evaluate(() => window.chart.push({ id: "far", x: 16, y: 2 }))
  await page.clock.runFor(208)
  const motion = await page.evaluate(() => {
    const p = window.chart.animation.current.marks.find(m => m.id === "P3")
    return { x: p.x, alpha: window.probe(p.x, p.y).rgba[3] }
  })
  assert.ok(motion.x > 45 && motion.x < 90 && motion.alpha > 0, "Paint at intermediate geometry: " + JSON.stringify(motion))
  const moving = await page.evaluate(() => { const p = window.chart.animation.current.marks.find(m => m.id === "P3"); return window.probe(p.x,p.y) })
  await page.mouse.move(moving.x, moving.y)
  assert.match(await tip.innerText(), /P3/)
  // A focusable annotation can cover a moving point between pointer events.
  const overlay = await page.evaluate(({ x, y }) => {
    const button = document.createElement("button")
    button.textContent = "Inspect annotation"
    button.style.cssText = "position:fixed;z-index:2"
    button.style.left = x - 4 + "px"
    button.style.top = y - 4 + "px"
    document.querySelector("main canvas").closest("[tabindex]").append(button)
    return button.textContent
  }, moving)
  await page.getByRole("button", { name: overlay }).hover({ position: { x: 4, y: 4 } })
  await page.clock.runFor(64)
  assert.equal(await tip.count(), 0, "A motion frame must respect the interactive element under the pointer")
  await page.evaluate(() => window.chart.dispose())
  assert.equal(await root.locator("canvas").count(), 0)
  assert.equal(await page.evaluate(() => window.fallback.hidden), false)

  // One stream of two regions takes a late reading and a second reading at a time it already holds,
  // then a reader hides a region and brings it back. Canvas and SVG must agree at every step.
  const replay = await page.evaluate(async () => {
    const { mountLine } = await import("@semiotic-experiment/static-host")
    const request = { plot: { width: 240, height: 120 }, animation: false, sort: "x", series: ["North", "South"],
      seriesField: "region", axes: { x: { extent: [0, 5] }, y: { extent: [0, 10] } } }
    const start = [["n0", "North", 0, 8], ["s0", "South", 0, 2], ["n1", "North", 1, 8], ["n2", "North", 2, null],
      ["s2", "South", 2, 4], ["n3", "North", 3, 6], ["n4", "North", 4, 6], ["s4", "South", 4, 4]]
    const row = ([id, region, x, y]) => ({ id, region, x, y })
    const hosts = ["main", "aside"].map(name => document.querySelector(name))
    const charts = ["canvas", "svg"].map((renderer, i) => mountLine(hosts[i], { ...request, data: start.map(row) }, { renderer }))
    await Promise.all(charts.map(chart => chart.ready))
    // An empty push returns the frame in view and leaves its revision alone.
    const show = async (chart, data) => { await chart.update({ ...request, data }); return chart.push([]) }
    // The painted segments of each region, as runs of source IDs.
    const read = frames => {
      const runs = frames.map(({ scene }) => scene.segments.map(points => points.map(p => p.id)))
      if (JSON.stringify(runs[0]) !== JSON.stringify(runs[1])) throw Error("Canvas and SVG disagree on a path")
      const strokes = [...frames[1].svg.matchAll(/<path data-layer="line" stroke="([^"]+)"/g)].map(match => match[1])
      return { runs: runs[0], strokes, gap: window.probe(96, 24).rgba[3], north: window.probe(24, 24).rgba, south: window.probe(168, 72).rgba }
    }
    const steps = {}
    steps.start = read(await Promise.all(charts.map(chart => show(chart, start.map(row)))))
    const late = [["s1", "South", 1, 6], ["n1b", "North", 1, 5]]
    let frames
    for (const next of late) frames = await Promise.all(charts.map(chart => chart.push(row(next))))
    steps.late = read(frames)
    const all = [...start, ...late].map(row)
    steps.hidden = read(await Promise.all(charts.map(chart => show(chart, all.filter(row => row.region === "South")))))
    steps.shown = read(await Promise.all(charts.map(chart => show(chart, all))))
    const refused = await charts[0].push(row(["s1", "South", 3, 1])).then(() => null, error => String(error.code ?? error.message))
    charts.forEach(chart => chart.dispose())
    return { ...steps, refused }
  })
  const [north, south] = ["#2468ac", "#b3541e"]
  assert.deepEqual([replay.start.runs, replay.start.strokes], [[["n0", "n1"], ["n3", "n4"], ["s0", "s2", "s4"]], [north, north, south]])
  assert.equal(replay.start.gap, 0, "The default break stays open")
  // Late readings take their place in time. North's second reading at 1 arrived after the gap at 2.
  // It joins the run before the gap, beside the first reading at that time, and both are kept.
  assert.deepEqual([replay.late.runs, replay.late.strokes], [[["n0", "n1", "n1b"], ["n3", "n4"], ["s0", "s1", "s2", "s4"]], [north, north, south]])
  assert.equal(replay.late.gap, 0, "No path crosses the missing observation")
  // South keeps its own color while it is alone, and the hidden region returns with the paths it had.
  assert.deepEqual([replay.hidden.runs, replay.hidden.strokes], [[["s0", "s1", "s2", "s4"]], [south]])
  assert.deepEqual([replay.hidden.north[3], replay.hidden.south], [0, [179, 84, 30, 255]])
  assert.deepEqual(replay.shown, replay.late)
  assert.equal(replay.refused, "duplicateId")
  console.log(browserEngine + " verified Canvas step curves, gaps, intermediate geometry, hover, keyboard, resize, revision and fallback")
}, "@semiotic-experiment/static-host", [], { deviceScaleFactor: 2 })
