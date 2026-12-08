import assert from "node:assert/strict"
import { createRequire } from "node:module"
const { expect } = createRequire(import.meta.url)("playwright/test")

// Find disks in the rendered bitmap so the browser tests exercise real marks on
// both sides of a resize, including in generated apps that expose no chart handle.
export async function paintedDisks(canvas, colors = [0x2468ac]) {
  return canvas.evaluate((canvas, colors) => {
    const { width, height } = canvas
    const { data } = canvas.getContext("2d").getImageData(0, 0, width, height)
    const palette = colors.map(rgb => [rgb >> 16, (rgb >> 8) & 255, rgb & 255])
    const ink = new Uint8Array(width * height)
    for (let i = 0; i < ink.length; i++) {
      const j = i * 4
      // Antialiasing a small disk beside a change glyph can round its unpremultiplied color.
      if (data[j + 3] >= 100 && palette.some(rgb => rgb.every((c, k) => Math.abs(c - data[j + k]) <= 2))) ink[i] = 1
    }
    const boxes = []
    for (let i = 0; i < ink.length; i++) {
      if (!ink[i]) continue
      let left = width, right = 0, top = height, bottom = 0
      const remaining = [i]
      ink[i] = 0
      while (remaining.length) {
        const index = remaining.pop(), x = index % width, y = Math.floor(index / width)
        left = Math.min(left, x)
        right = Math.max(right, x)
        top = Math.min(top, y)
        bottom = Math.max(bottom, y)
        for (const next of [x > 0 ? index - 1 : -1, x + 1 < width ? index + 1 : -1, index - width, index + width]) {
          if (ink[next]) { ink[next] = 0; remaining.push(next) }
        }
      }
      boxes.push({ left, right, top, bottom })
    }
    const rect = canvas.getBoundingClientRect()
    return boxes.map(({ left, right, top, bottom }) => ({
      x: rect.left + (left + right + 1) / 2 * rect.width / width,
      y: rect.top + (top + bottom + 1) / 2 * rect.height / height
    }))
  }, colors)
}

// Read a source through the plot cursor, locate its painted selection outline,
// dismiss it, and independently recover the source by hovering the real bitmap.
export async function hoverCanvasReading(scope, matches, index = 0, geometry = false) {
  const page = scope.page(), canvas = scope.locator("canvas").first()
  const plot = canvas.locator('xpath=ancestor::*[@tabindex="0"][1]')
  const tip = scope.getByRole("tooltip")
  await canvas.scrollIntoViewIfNeeded()
  await page.mouse.move(0, 0)
  await plot.focus()
  await plot.press("Home")
  let text
  const count = await scope.locator("tbody tr").count()
  for (let i = 0; i < count; i++) {
    text = await tip.isVisible() ? await tip.textContent() : null
    if (text && i >= index && (!matches || matches.test(text))) break
    if (i === count - 1) assert.fail("No drawn source matches " + matches)
    await plot.press("ArrowRight")
  }
  assert.ok(text, "the chart cursor reads a source")
  const box = await canvas.evaluate(c => {
      const plot = c.closest('[tabindex="0"]')
      const selected = c.getContext("2d").getImageData(0, 0, c.width, c.height)
      plot.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
      const w = c.width, h = c.height, bounds = c.getBoundingClientRect()
      const before = new Uint32Array(selected.data.buffer)
      const after = new Uint32Array(c.getContext("2d").getImageData(0, 0, w, h).data.buffer)
      let minX = w, maxX = -1, minY = h, maxY = -1
      for (let i = 0; i < before.length; i++) if (before[i] !== after[i]) {
        const x = i % w, y = Math.floor(i / w)
        minX = Math.min(minX, x); maxX = Math.max(maxX, x)
        minY = Math.min(minY, y); maxY = Math.max(maxY, y)
      }
      if (maxX < minX) return null
      return { x: bounds.left + minX * bounds.width / w, y: bounds.top + minY * bounds.height / h,
        width: (maxX - minX + 1) * bounds.width / w, height: (maxY - minY + 1) * bounds.height / h }
    })
  await tip.waitFor({ state: "hidden" })
  {
    assert.ok(box, "the selected source has visible ink")
    const x = box.x + box.width / 2, y = box.y + box.height / 2
    await page.mouse.move(x, y)
    await expect(tip).toHaveText(text)
    const bounds = await tip.boundingBox()
    const gap = Math.hypot(Math.max(0, box.x - bounds.x - bounds.width, bounds.x - box.x - box.width),
      Math.max(0, box.y - bounds.y - bounds.height, bounds.y - box.y - box.height))
    assert.ok(gap < 12, "the tooltip faces the hovered source")
    const surface = await canvas.boundingBox()
    return geometry ? { text, point:{x,y}, box: { x:box.x-surface.x, y:box.y-surface.y, width:box.width, height:box.height } } : text
  }
}

export async function hoverCanvasMark(canvas, id, colors) {
  const page = canvas.page()
  const tooltip = canvas.locator("..").locator('[role="tooltip"]')
  let found
  await expect(async () => {
    await canvas.scrollIntoViewIfNeeded()
    const inspected = []
    for (const point of await paintedDisks(canvas, colors)) {
      await page.mouse.move(point.x, point.y)
      const name = await tooltip.isVisible() ? (await tooltip.innerText()).split("\n")[0] : null
      inspected.push(name)
      if (name === String(id)) {
        found = point
        return
      }
    }
    assert.fail("No painted disk showed a tooltip for " + id + ". Inspected " + JSON.stringify(inspected))
  }).toPass({ timeout: 5000 })
  const bounds = await tooltip.boundingBox()
  const distance = Math.hypot(Math.max(0, bounds.x - found.x, found.x - bounds.x - bounds.width),
    Math.max(0, bounds.y - found.y, found.y - bounds.y - bounds.height))
  assert.ok(distance < 30, "Tooltip stays beside the painted disk")
  return found
}
