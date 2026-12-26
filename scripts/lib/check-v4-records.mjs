import assert from "node:assert/strict"
import { expect } from "@playwright/test"

export async function verifyRecords(page) {
  const original = page.viewportSize()
  await page.goto("/v4/reference/record-views")
  const demo = page.getByRole("region", { name: "Open studio" })
  const chart = kind => demo.locator('[data-record-view="' + kind + '"]')
  const marks = kind => chart(kind).locator("[data-record-mark]")
  const goal = demo.locator("select")
  const matrix = "weighted-matrix"
  const network = "weighted-network"
  const pin = demo.locator(".rv-controls strong")

  // Use the actual ink of the link or polyline. Its bounding-box center
  // may belong to another student or even fall in an empty part of the plot.
  async function hover(kind, selector, pattern, fraction = .5) {
    const target = chart(kind).locator(selector).first()
    await target.evaluate(el => el.scrollIntoView({ block: "center", inline: "center", behavior: "instant" }))
    await target.evaluate(el => new Promise(resolve => el.ownerDocument.defaultView.requestAnimationFrame(() =>
      el.ownerDocument.defaultView.requestAnimationFrame(() => resolve()))))
    const spot = await target.evaluate((el, t) => {
      if (el.tagName === "rect") {
        const r = el.getBoundingClientRect()
        return { x: r.left + r.width / 2, y: r.top + r.height / 2, rect: r.toJSON() }
      }
      const p = el.getPointAtLength(el.getTotalLength() * t).matrixTransform(el.getScreenCTM())
      return { x: p.x, y: p.y }
    }, fraction)
    await page.mouse.move(1, 1)
    await page.mouse.move(spot.x, spot.y)
    const tip = chart(kind).getByRole("tooltip")
    await expect(tip).toHaveText(pattern)
    const b = await tip.boundingBox()
    const a = spot.rect ?? { left: spot.x, right: spot.x, top: spot.y, bottom: spot.y }
    assert.ok(b.x >= a.right - 1 || b.x+b.width <= a.left+1 || b.y >= a.bottom-1 || b.y+b.height <= a.top+1,
      kind + " tooltip covers its target")
    assert.ok(b.x >= -1 && b.x+b.width <= page.viewportSize().width+1 && b.y >= -1 &&
      b.y+b.height <= page.viewportSize().height+1, kind + " tooltip leaves the viewport")
    await page.keyboard.press("Escape")
    await expect(tip).toBeHidden()
    return spot
  }

  try {
    await expect(demo.locator(".rv-trace").first()).toContainText("Print + Photo contains exactly")
    await expect(marks(matrix)).toHaveCount(3)
    await expect(pin).toContainText("Ada, Eli")
    await hover(matrix, "rect[data-cell]", /Clay \+ Print · weight 4.*Ada.*Gus/)
    const groups = chart("intersections").locator('table[data-semiotic-table="data"]')
    await expect(groups.locator("tbody tr").first().locator("circle")).toHaveCount(3)
    await expect(groups.locator("tbody tr").first().locator("line")).toHaveCount(1)
    await hover("intersections", "rect[data-bar]", /Only Clay \+ Print \+ Photo.*Ada.*Eli/)
    await demo.getByRole("button", { name: "Update the roster" }).click()
    await expect(demo.locator(".rv-totals b")).toHaveText(["4","3","2","1"])
    await expect(pin).toContainText("Ada, Eli")
    await expect(demo.locator(".rv-trace").last()).toContainText("Mixed with others — Ada")
    await expect(marks(matrix).last()).toHaveAttribute("data-match", "mixed")
    await demo.getByRole("button", { name: "Restore first roster" }).click()
    await goal.selectOption("isolated")
    const link = '[data-record-mark="0"] line[stroke="currentColor"]'
    const edge = /Clay \+ Print · weight 4.*Ada.*Gus/
    await hover(network, link, edge)
    await page.setViewportSize({ width: 430, height: 850 })
    const spot = await hover(network, link, edge)
    await page.mouse.click(spot.x, spot.y)
    await expect(pin).toContainText("Ada, Eli, Flo, Gus")
    await expect(marks(matrix).first()).toHaveAttribute("aria-pressed", "true")
    await hover(matrix, "rect[data-cell]", edge)
    await marks(matrix).first().focus()
    await page.keyboard.press("ArrowRight")
    await expect(marks(matrix).nth(1)).toBeFocused()
    await page.keyboard.press("Enter")
    await expect(marks(network).nth(1)).toHaveAttribute("data-match", "exact")
    await page.setViewportSize(original)
    await goal.selectOption("measures")
    await hover("parallel-coordinates", '[data-record-mark="0"] polyline[stroke="currentColor"]', /Hours 3.*Pieces 7.*Visits 4.*Ada/, .12)
    const firstProfile = marks("parallel-coordinates").first()
    await firstProfile.focus()
    await expect(firstProfile).toHaveCSS("opacity", "0.18")
    await expect(chart("parallel-coordinates").locator('polyline[stroke-width="4"]')).toHaveCount(1)
    await page.keyboard.press("Escape")
    await expect(chart("parallel-coordinates").locator('polyline[stroke-width="4"]')).toHaveCount(0)
    await demo.getByRole("button", { name: "Clear pin" }).click()
    await expect(firstProfile).toHaveCSS("opacity", "1")
    await goal.selectOption("paths")
    await hover("trajectories", '[data-record-mark="0"] polyline[stroke="currentColor"]', /Spring Visit.*Fall Teach.*Ada.*Eli/, .78)
    await demo.getByLabel("I can read these views on my own").check()
    await expect(chart(matrix)).toHaveCount(0)
    await demo.getByLabel("I still need the pair counts").check()
    await expect(marks(matrix)).toHaveCount(3)
    await goal.selectOption("pairs")
    await expect(demo.locator(".rv-plan")).toContainText("Keep the matrix.")
    await expect(demo.locator("[data-record-view]")).toHaveCount(1)
    await expect(demo.getByRole("alert")).toHaveCount(0)
  } finally {
    await page.setViewportSize(original)
  }
}
