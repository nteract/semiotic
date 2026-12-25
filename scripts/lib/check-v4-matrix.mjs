import assert from "node:assert/strict"
import { expect } from "@playwright/test"
import { paintedDisks } from "../../experiments/semiotic-4/scripts/canvas-mark-check.mjs"

const panel = (x, y) => "[data-panel='" + JSON.stringify([x, y]) + "']"

// The linked scatterplot matrix on the interaction page: hover a painted
// point, brush a histogram with the pointer, narrow it with a second brush,
// move an end from the keyboard and clear.
export async function verifyMatrix(page) {
  const original = page.viewportSize()
  await page.goto("/v4/reference/interaction")
  const demo = page.getByRole("region", { name: "Which clinics keep people waiting?" })
  const status = demo.locator(":scope > p[role=status]")
  const clear = demo.getByRole("button", { name: "Clear the brushes" })
  const veiled = () => demo.locator("[data-panel]").evaluateAll(nodes => Object.fromEntries(nodes.map(node =>
    [node.dataset.panel, Number(node.querySelector("[data-link-veiled]")?.dataset.linkVeiled ?? 0)])))
  await expect(demo.locator("[data-panel]")).toHaveCount(16)
  await expect(status).toHaveText("Nothing is brushed. All 60 clinics are shown.")
  await expect(clear).toBeDisabled()
  await expect(demo.getByRole("alert")).toHaveCount(0)
  // One legend, in the colors the points are painted in.
  const keys = demo.locator("[role=toolbar] button")
  await expect(keys).toHaveText(["North", "South"])
  const colors = await keys.evaluateAll(buttons => buttons.map(button => {
    const [r, g, b] = getComputedStyle(button.firstElementChild).backgroundColor.match(/\d+/g).map(Number)
    return r << 16 | g << 8 | b
  }))
  assert.equal(new Set(colors).size, 2)

  // Hover a painted point. Its panel words it, and the same clinic is marked in the one table.
  const plot = demo.locator(panel("Visits", "Staff"))
  await plot.scrollIntoViewIfNeeded()
  const disks = await paintedDisks(plot.locator("canvas").first(), colors)
  assert.ok(disks.length >= 20, "the panel paints its clinics: " + disks.length)
  await page.mouse.move(disks[0].x, disks[0].y)
  const tip = demo.locator("[role=tooltip]:visible")
  await expect(tip).toHaveText(/^Clinic \d+ · Visits \d+, Staff \d+ · (North|South)$/)
  const clinic = (await tip.textContent()).split(" · ")[0]
  await expect(demo.locator("tbody [data-link-relation=shared]")).toHaveCount(1)
  assert.equal(await demo.locator("tbody [data-link-relation=shared]").evaluate(node => node.closest("tr").dataset.sourceId), clinic)
  await page.mouse.move(2, 2)
  await expect(tip).toHaveCount(0)

  // Drag across the long waits in the histogram of waits. The other panels wash out the rest.
  const waits = demo.locator(panel("Wait", "Wait"))
  const box = await waits.locator("[data-chart-brush]").boundingBox()
  await page.mouse.move(box.x + box.width * 0.48, box.y + box.height * 0.6)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width - 2, box.y + box.height * 0.7, { steps: 6 })
  await page.mouse.up()
  await expect(status).toHaveText("24 of 60 clinics are in the brush: 23 in the South and 1 in the North.")
  await expect(clear).toBeEnabled()
  await expect(demo.locator("tbody [data-link-relation=brushed]")).toHaveCount(24)
  const first = await veiled()
  // A crossfilter leaves the brushed panel whole, and every plot washes out the 36 clinics outside it.
  assert.equal(first[JSON.stringify(["Wait", "Wait"])], 0)
  assert.equal(first[JSON.stringify(["Visits", "Staff"])], 36)
  assert.equal(first[JSON.stringify(["Rating", "Wait"])], 36)
  // A veiled point still answers a hover.
  await plot.scrollIntoViewIfNeeded()
  await page.mouse.move(disks[0].x, disks[0].y)
  await expect(tip).toHaveText(new RegExp("^" + clinic + " · "))
  await page.mouse.move(2, 2)

  // An end of the brush is a slider. Home takes the start back to the shortest wait, which is no brush at all.
  const start = waits.locator("[data-brush-part=x-start]")
  await start.focus()
  await page.keyboard.press("ArrowLeft")
  const wider = await status.textContent()
  assert.match(wider, /^(\d+) of 60 clinics are in the brush/)
  assert.ok(Number(wider.match(/^\d+/)[0]) > 24, "an arrow widens the brush by a bin: " + wider)
  await page.keyboard.press("Home")
  await expect(status).toHaveText("Nothing is brushed. All 60 clinics are shown.")
  await expect(clear).toBeDisabled()

  // The button clears every brush through the handle.
  await page.mouse.move(box.x + box.width * 0.48, box.y + box.height * 0.6)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width - 2, box.y + box.height * 0.7, { steps: 6 })
  await page.mouse.up()
  await expect(status).toHaveText(/^24 of 60/)
  await clear.click()
  await expect(status).toHaveText("Nothing is brushed. All 60 clinics are shown.")
  assert.deepEqual(Object.values(await veiled()).reduce((sum, count) => sum + count, 0), 0)

  // On a phone the matrix keeps its plot and scrolls its panels inside their own box. The page does not scroll sideways.
  for (const width of [390, 320]) {
    await page.setViewportSize({ ...original, width })
    const layout = await demo.locator("[data-panels]").evaluate(panels => ({ document: document.body.scrollWidth,
      panels: [panels.scrollWidth, panels.clientWidth], panel: panels.querySelector("[data-panel]").getBoundingClientRect().width }))
    assert.ok(layout.document <= width + 1 && layout.panels[0] > layout.panels[1] && layout.panel > 100,
      "the matrix scrolls in its box at " + width + ": " + JSON.stringify(layout))
  }
  await page.setViewportSize(original)
}
