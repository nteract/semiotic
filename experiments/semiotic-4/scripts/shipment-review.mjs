import assert from "node:assert/strict"
import { cp, readFile, writeFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { join } from "node:path"
import { hoverCanvasReading } from "./canvas-mark-check.mjs"
import routes from "../examples/frameworks/shipments/routes.json" with { type: "json" }
import { serve } from "./serve-consumer.mjs"

const { expect } = createRequire(import.meta.url)("@playwright/test")
const source = new URL("../examples/frameworks/shipments/", import.meta.url)

export async function writeShipments(app, kind) {
  await cp(new URL(kind, source), app, { recursive: true })
  for (const file of ["demo.css", "routes.json", "shipments.mts"])
    await cp(new URL(file, source), join(app, file))
  const index = join(app, "index.html")
  await writeFile(index, (await readFile(index, "utf8")).replace("Chart updates", "Branch deliveries"))
}

export async function checkShipments(browser, directory) {
  const server = await serve(directory)
  const page = await browser.newPage()
  const errors = []
  page.on("pageerror", e => errors.push(e.message))
  page.on("console", msg => { if (/hydrat/i.test(msg.text()) && msg.type() !== "log") errors.push(msg.text()) })
  try {
    await page.goto(server.url)
    const flow = page.locator('[data-semiotic-chart="sankey"]')
    const [first, second] = ["DG", "DL"].map(id => routes.find(r => r.id === id).target)
    await expect(page.getByRole("list", { name: "Route key" }).getByRole("listitem"))
      .toHaveText(["Depot", "Mill", first, second])
    const bars = page.locator('[data-semiotic-chart="stacked-bar"]')
    for (const [width, amount, firstTotal, secondTotal] of [[1100, 18, 22, 13], [390, 10, 14, 21], [390, 18, 22, 13]]) {
      await page.setViewportSize({ width, height: 812 })
      const tip = flow.getByRole("tooltip")
      await expect(flow.locator("tbody tr")).toHaveCount(8)
      await expect(flow.locator('tr[data-source-id="node:' + first + '"] td').last()).toHaveText(String(firstTotal))
      await expect(flow.locator('tr[data-source-id="node:' + second + '"] td').last()).toHaveText(String(secondTotal))
      await expect(bars.locator("tbody tr")).toHaveText([
        first + " · Depot" + amount, first + " · Mill4", second + " · Depot" + (24 - amount), second + " · Mill7"
      ])
      await hoverRoute(flow, amount)
      await page.mouse.move(0, 0)
      await expect(tip).toBeHidden()
      await hoverCanvasReading(bars, new RegExp("Grove.*Depot.*" + amount, "s"))
      await page.keyboard.press("Escape")
      await expect(bars.getByRole("tooltip")).toBeHidden()
      if (width === 1100 || amount === 10)
        await page.getByRole("button", { name: amount === 18 ? "Apply correction" : "Undo correction" }).click()
    }
    assert.deepEqual(errors, [])
  } catch (error) {
    console.error(errors, (await page.locator("main").innerText()).slice(0, 900))
    throw error
  } finally {
    await page.close()
    await server.close()
  }
}

// The two routes cross at the midpoint after correction. Sample the painted
// DG strip near the supplier, then check the tooltip at the link anchor.
async function hoverRoute(flow, amount) {
  const page = flow.page()
  const canvas = flow.locator("canvas")
  const tip = flow.getByRole("tooltip")
  const text = "DG · Depot → Grove · " + amount
  await page.mouse.move(0, 0)
  await canvas.scrollIntoViewIfNeeded()
  await flow.getByRole("group", { name: "Sankey", exact: true }).press("Home")
  await expect(tip).toHaveText(text)
  const { x, y, cx, cy, radius } = await canvas.evaluate(c => {
    const { width, height } = c
    const ctx = c.getContext("2d")
    const pixels = () => new Uint32Array(ctx.getImageData(0, 0, width, height).data.buffer)
    const selected = pixels()
    c.closest('[tabindex="0"]').dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
    const normal = pixels()
    const bounds = c.getBoundingClientRect()
    function column(fraction) {
      const index = Math.floor(width * fraction)
      const ink = []
      for (let i = index; i < normal.length; i += width)
        if (normal[i] !== selected[i]) ink.push(Math.floor(i / width))
      if (!ink.length) throw Error("Expected a painted route")
      return { x: bounds.left + index * bounds.width / width,
        y: bounds.top + (ink[0] + ink.at(-1) + 1) / 2 * bounds.height / height,
        radius: ink.length / 2 * bounds.height / height }
    }
    const center = column(.5)
    return { ...column(.3), cx: center.x, cy: center.y }
  })
  await expect(tip).toBeHidden()
  await page.mouse.move(x, y)
  await expect(tip).toHaveText(text)
  const bounds = await tip.boundingBox()
  const gap = Math.hypot(Math.max(0, bounds.x - cx, cx - bounds.x - bounds.width),
    Math.max(0, bounds.y - cy, cy - bounds.y - bounds.height))
  assert.ok(gap > 0 && gap < radius + 24, "Tooltip sits beside the route anchor")
}
