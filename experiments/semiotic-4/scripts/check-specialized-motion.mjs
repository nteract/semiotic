import assert from "node:assert/strict"
import { assertBesideTooltip } from "./packed-browser-consumer.mjs"

const values = (start, end) => [start, end].map(v => ({ rows: v }))
const point = (id, x, y) => ({ id, x, y })
const points = end => [point("West", 1, 1), point("East", 10, 10), point("Center", 5, end)]
const prices = (low, high, open, close) => ({ id: "Tue", x: 2, low, high, open, close })
const extent = { id: "Mon", x: 1, low: 1, high: 11, open: 2, close: 5 }
const port = lon => ({ id: "Harbor", lon, lat: 0, value: 4 })
const coast = value => ({ id: "Coast", value, rings: [[[-15, -10], [15, -10], [15, 10], [-15, 10], [-15, -10]],
  [[-3, -3], [-3, 3], [3, 3], [3, -3], [-3, -3]]] })
const viewport = { center: [0, 0], zoom: 2 }
const geo = { view: viewport }
const cases = [
  ["mountBubble", {}, ...values(...[3, 8].map(y => points(y).map(p => ({ ...p, size: p.y }))))],
  ["mountQuadrant", {}, ...values(points(2), points(9))],
  ["mountCandlestick", {}, ...values([extent, prices(3, 10, 4, 9)], [extent, prices(2, 8, 7, 5)])],
  ["mountCandlestick", {}, ...values(...[3, 8].map(high => [{ id: "Mon", x: 1, low: 1, high: 10 }, { id: "Tue", x: 2, low: 2, high }]))],
  ["mountRadar", {}, ...[2, 8].map(n => ({ series: ["a", "b", "c"], rows: [{ id: "A", values: [n, 4, 10] }] }))],
  ["mountGeoFrame", { ...geo, pointLabels: true }, ...[-15, 15].map(lon => ({ points: [port(lon)] }))],
  ["mountGeoCustomChart", { ...geo, layout: "identity" }, ...[-15, 15].map(lon => ({ points: [port(lon)] }))],
  ["mountProportionalSymbolMap", { geo }, [port(-15)], [port(15)]],
  ["mountFlowMap", { geo }, ...[-10, 10].map(lat => [{ id: "route", from: [-15, lat], to: [15, -lat], value: 2 }])],
  ["mountChoropleth", { geo }, ...[1, 9].map(value => [coast(value), { ...coast(5), id: "other",
    rings: [[[16, -5], [22, -5], [22, 5], [16, 5], [16, -5]]] }])],
  ["mountDistanceCartogram", { geo: {} }, ...[4, 12].map(value => ({ origin: [0, 0],
    rows: [{ ...port(15), value }, { id: "North", lon: 0, lat: 10, value: 8 }] }))],
  ["mountTileMap", { geo: {} }, viewport, { center: [20, 0], zoom: 2 }]
]

export async function checkSpecializedMotion(page, name) {
  await page.mouse.move(950, 800)
  for (const [mount, extra, data, next] of cases) {
    const result = await page.evaluate(async ({ name, mount, extra, data, next }) => {
      const open = (await import(name))[mount]
      const host = document.querySelector("main")
      host.style.width = ""
      const request = { plot: { width: 320, height: 220 }, ...extra, data }
      const chart = await open(host, { ...request, animation: { transition: { durationMs: 180, enter: "fade" } } })
      await chart.animation.finished()
      const ink = () => host.querySelector("canvas").toDataURL()
      const first = ink()
      const revision = chart.snapshot().sourceRevision
      chart.push(next)
      const moving = chart.animation.transitioning
      const table = chart.semanticScene()
      const samples = new Set()
      while (chart.animation.transitioning) {
        samples.add(ink())
        await new Promise(requestAnimationFrame)
      }
      if (chart.presentationError) throw chart.presentationError
      const last = ink()
      samples.delete(last)
      samples.delete(first)
      const stable = JSON.stringify(chart.semanticScene()) === JSON.stringify(table)
      chart.dispose()
      const still = await open(host, { ...request, data: next })
      const exact = ink() === last
      still.dispose()
      return { moving, changed: first !== last, distinct: samples.size > 0, exact, stable,
        revisions: table.sourceRevision - revision }
    }, { name, mount, extra, data, next })
    assert.deepEqual(result, { moving: true, changed: true, distinct: true, exact: true, stable: true,
      revisions: mount === "mountTileMap" ? 0 : 1 }, mount)
  }
  await page.evaluate(async ({ name, data, view }) => {
    const { mountGeoFrame } = await import(name)
    window.map = await mountGeoFrame(document.querySelector("main"), { data, view, zoomable: true,
      plot: { width: 320, height: 220 }, animation: { transition: { durationMs: 350, enter: "none" } } })
  }, { name, data: { points: [port(-15)] }, view: viewport })
  const canvas = page.locator("main canvas"), tip = page.locator('main [role="tooltip"]')
  async function hover() {
    const { x, y, radius } = await page.evaluate(() => window.map.semanticScene().table.rows[0].shape)
    const box = await canvas.boundingBox()
    const { width, height } = await page.evaluate(() => window.map.snapshot())
    const sx = box.width / width, sy = box.height / height
    await page.mouse.move(box.x + x * sx, box.y + y * sy)
    await tip.waitFor({ timeout: 3000 })
    assert.match(await tip.innerText(), /Harbor.*4/)
    await assertBesideTooltip(canvas, tip, undefined, { x: box.x + (x - radius) * sx, y: box.y + (y - radius) * sy,
      width: radius * 2 * sx, height: radius * 2 * sy })
  }
  await hover()
  await page.evaluate(next => window.map.push(next), { points: [port(15)] })
  await tip.waitFor({ state: "hidden", timeout: 3000 })
  await page.evaluate(async () => {
    const chart = window.map
    await chart.animation.finished()
    chart.zoomBy(.25)
    chart.pan(-12, 5)
    chart.resize({ width: 360, height: 240 })
  })
  await hover()
  await page.keyboard.press("Escape")
  await tip.waitFor({ state: "hidden", timeout: 3000 })
  await page.emulateMedia({ reducedMotion: "reduce" })
  try {
    const reduced = await page.evaluate(data => {
      const before = document.querySelector("main canvas").toDataURL()
      window.map.push(data)
      return [window.map.animation.transitioning, before !== document.querySelector("main canvas").toDataURL()]
    }, { points: [port(-15)] })
    assert.deepEqual(reduced, [false, true])
  } finally {
    await page.evaluate(() => window.map.dispose())
    await page.emulateMedia({ reducedMotion: "no-preference" })
  }
  console.log("Verified specialized charts and geographic transitions on both map APIs")
}
