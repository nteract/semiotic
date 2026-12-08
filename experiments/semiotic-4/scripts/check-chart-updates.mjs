import { hoverCanvasMark, hoverCanvasReading } from "./canvas-mark-check.mjs"
import assert from "node:assert/strict"
import { pathToFileURL } from "node:url"
import { resolve } from "node:path"
import { createRequire } from "node:module"
const { chromium, firefox, webkit } = createRequire(import.meta.url)("playwright")

const engine = process.env.STREAM_BROWSER ?? "chromium"
const browser = await ({chromium, firefox, webkit}[engine]).launch()
try {
  const page = await browser.newPage({ viewport: {width: 1260, height: 900}, reducedMotion: "reduce" })
  const errors = []
  let scenario = "initial mount"
  page.on("pageerror", error => errors.push(scenario + " · " + String(error)))
  await page.goto(process.argv[2] ?? pathToFileURL(resolve("target/chart-updates/index.html")).href)
  const live = page.locator("#live")
  const fresh = page.locator("#fresh")
  async function hoverLineRow(scope, index) {
    const canvas = scope.locator("canvas")
    await canvas.scrollIntoViewIfNeeded()
    const point = await scope.evaluate((root, i) => {
      const rows = [...root.querySelectorAll("tbody tr")].map(row => [...row.cells].map(cell => cell.textContent))
      const [id, x, y] = rows[i]
      const domain = column => rows.map(row => Number(row[column]))
      const fraction = (value, values) => (value - Math.min(...values)) / (Math.max(...values) - Math.min(...values))
      const c = root.querySelector("canvas")
      const clip = c.parentElement.querySelector('svg[data-layer="marks"]').viewBox.baseVal
      const fx = (370 * fraction(Number(x), domain(1)) - clip.x) / clip.width
      const fy = (190 * (1 - fraction(Number(y), domain(2))) - clip.y) / clip.height
      const box = c.getBoundingClientRect()
      return { id, x: box.left + box.width * fx, y: box.top + box.height * fy,
        alpha: c.getContext("2d").getImageData(Math.floor(c.width * fx), Math.floor(c.height * fy), 1, 1).data[3] }
    }, index)
    assert.ok(point.alpha > 0, "Line point has paint for " + point.id)
    await page.mouse.move(point.x, point.y)
    const tip = scope.getByRole("tooltip")
    assert.ok((await tip.innerText()).startsWith(point.id + " · "), "Tooltip names the source reading")
    return tip
  }
  const ready = () => page.waitForFunction(() => !document.querySelector("#push").disabled)
  for (const [kind, field, value] of [
    ["histogram"], ["histogram","bin","time"], ["histogram","measure","sum"],
    ["heatmap"], ["heatmap","measure","mean"], ["line"], ["scatterplot"],
    ["waterfall"], ["waterfall","positions","time"]
  ]) {
    if (process.env.CHART_KIND && process.env.CHART_KIND !== kind) continue
    scenario = [kind, field, value].filter(Boolean).join(" ")
    await page.locator("#kind").selectOption(kind)
    if (field) await page.locator("#" + field).selectOption(value)
    await ready()
    for(let i=0;i<2;i++) {
      await page.getByRole("button", {name:"Push three readings"}).click()
      await ready()
    }
    assert.match(await page.locator("#status").innerText(), /11 observations supplied · 8 retained/, kind)
    assert.deepEqual(await live.locator("tbody").allTextContents(), await fresh.locator("tbody").allTextContents(), kind)
    const colors = [0x216c75, 0xaa521e]
    if (kind === "scatterplot") {
      const reference = fresh.locator("canvas"), canvas = live.locator("canvas")
      const ids = await fresh.locator("tbody tr td:first-child").allTextContents()
      assert.equal(ids.length, 8)
      for (const id of ids) {
        const point = await hoverCanvasMark(reference, id, colors)
        const from = await reference.boundingBox()
        await canvas.scrollIntoViewIfNeeded()
        const to = await canvas.boundingBox()
        await page.mouse.move(to.x + (point.x - from.x) / from.width * to.width,
          to.y + (point.y - from.y) / from.height * to.height)
        assert.equal((await live.getByRole("tooltip").innerText()).split("\n")[0], id, "Live and fresh scatter hit the same reading")
      }
    } else if (kind === "line") {
      for (let i = 0; i < 8; i++) {
        await hoverLineRow(live, i)
        await hoverLineRow(fresh, i)
      }
    } else {
      // The retained chart can show change cues and the fresh chart has no history.
      // Compare the drawn bounds and source readings of every keyboard-reachable mark.
      const total = await live.locator("tbody tr").count()
      for (let i = 0; i < total; i++) {
        const a = await hoverCanvasReading(live, undefined, i, true)
        const b = await hoverCanvasReading(fresh, undefined, i, true)
        assert.equal(a.text, b.text, scenario)
        for (const key of ["x","y","width","height"])
          assert.ok(Math.abs(a.box[key]-b.box[key]) <= 1, scenario + " " + a.text + " " + key)
      }
    }
    for(const width of [1260,720]) {
      scenario = [kind, field, value, width].filter(Boolean).join(" ")
      await page.setViewportSize({width,height:900})
      if (kind === "scatterplot") {
        await hoverCanvasMark(live.locator("canvas"), "R7", colors)
        assert.match(await live.getByRole("tooltip").innerText(), /R7[\s\S]*Reading: 1/)
        await page.mouse.move(1, 1)
        await live.getByRole("tooltip").waitFor({ state: "hidden" })
        continue
      }
      if (kind === "line") {
        const tip = await hoverLineRow(live, 3)
        assert.match(await tip.innerText(), /R7.*Reading: 1/)
        const box = await tip.boundingBox()
        assert.ok(box.x >= -1 && box.x + box.width <= width + 1)
        await page.mouse.move(1,1)
        await tip.waitFor({ state: "hidden" })
        continue
      }
      const reading = await hoverCanvasReading(live, /\d/)
      assert.equal(await hoverCanvasReading(fresh, /\d/), reading)
      await hoverCanvasReading(live, /\d/)
      const tip = live.getByRole("tooltip")
      const bounds = await tip.boundingBox()
      assert.ok(bounds && bounds.x >= -1 && bounds.x + bounds.width <= width + 1, kind)
      await page.mouse.move(1,1)
      await tip.waitFor({state:"hidden"})
    }
    await page.getByRole("button", {name:"Reset example"}).click()
    await ready()
  }
  assert.deepEqual(errors, [])
  console.log(engine + " verified " + (process.env.CHART_KIND ?? "all five charts") + " for geometry and table parity after eviction and real mark hovers before and after resize.")
} finally { await browser.close() }
