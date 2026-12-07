import assert from "node:assert/strict"
import { createRequire } from "node:module"
const { expect } = createRequire(import.meta.url)("@playwright/test")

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
