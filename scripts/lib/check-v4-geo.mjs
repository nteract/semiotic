import assert from "node:assert/strict"
import { expect } from "@playwright/test"

export async function verifyGeo(page) {
  const original = page.viewportSize()
  await page.goto("/v4/reference/geo-frame")
  const story = page.locator(".hb-geo")
  const canvas = story.locator("canvas")
  const status = story.locator("p[role=status]")
  const tip = story.getByRole("tooltip")
  const click = name => story.getByRole("button", { name, exact: true }).click()
  const ready = () => story.locator('.hb-geo-host[aria-busy="false"] canvas').waitFor()
  const mode = async name => {
    await click(name)
    await ready()
  }

  // Locate painted marks independently of the mount's coordinate API.
  const stock = [18.07, 59.33]
  const crossing = [21.4, 59.43]
  async function hover([lon, lat], text, zoom = 5.2) {
    await page.mouse.move(1, 1)
    await canvas.evaluate(el => el.scrollIntoView({ block: "center", behavior: "instant" }))
    const b = await canvas.boundingBox()
    const northing = d => Math.asinh(Math.tan(d * Math.PI / 180))
    const scale = 256 * 2 ** zoom * b.height / 408
    const x = b.x + b.width / 2 + scale * (lon - 21.3) / 360
    const y = b.y + b.height / 2 - scale * (northing(lat) - northing(57.65)) / (2 * Math.PI)
    await page.mouse.move(x, y)
    await expect(tip).toBeVisible()
    await expect(tip).toHaveText(text)
    const box = await tip.boundingBox()
    const { width, height } = page.viewportSize()
    assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= width + 1 && box.y + box.height <= height + 1)
    assert.ok(x < box.x || x > box.x + box.width || y < box.y || y > box.y + box.height)
    await page.keyboard.press("Escape")
    await expect(tip).toBeHidden()
    return [x, y]
  }

  await ready()
  await hover(crossing, /F3 · 210 · Stockholm → Tallinn/)
  await page.mouse.click(...await hover(stock, /Stockholm · 760/))
  await expect(status).toContainText("Selected · Stockholm")
  await click("Add 225 passengers")
  await expect(status).toContainText("points · 985")
  await mode("Symbols")
  await expect(status).toContainText("Selected · Stockholm · 985")
  await hover(stock, /Stockholm · 985/)
  await mode("Travel time")
  await expect(status).toContainText("Selected · Stockholm · 0")
  await mode("Tiles")
  await hover(stock, /Stockholm · 985/)
  await click("Clear selection")
  await mode("Custom")
  // The same geographic observation owns a projected stem and its dot.
  await hover([18.07, 59.7], /Stockholm · 985/)
  await mode("Regions")
  await hover([25.2, 58.6], /Estonia · 73/)
  await mode("Flows")
  await hover(crossing, /F3 · 435 · Stockholm → Tallinn/)
  await click("Zoom out")
  await hover(crossing, /F3 · 435/, 4.2)
  await mode("GeoFrame")
  await page.setViewportSize({ width: 390, height: 840 })
  await expect.poll(() => canvas.evaluate(el => el.width / devicePixelRatio)).toBeLessThan(390)
  await hover(stock, /Stockholm · 985/, 4.2)
  await click("Baltic view")
  await click("Restore counts")
  await hover(crossing, /F3 · 210/)
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await page.setViewportSize(original)
}
