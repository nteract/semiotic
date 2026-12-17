import { test, expect } from "@playwright/test"

test("routed links and nodes keep their tooltip targets after resizing", async ({
  page
}) => {
  await page.goto("/charts/force-directed-graph#edge-ports")
  const frame = page.getByTestId("edge-ports").locator(".stream-network-frame")
  const links = frame.locator('path[d*=" C"]')
  await expect(links).toHaveCount(5)
  const tip = frame.locator(".semiotic-tooltip")
  for (const width of [1280, 840]) {
    await page.setViewportSize({ width, height: 850 })
    await frame.scrollIntoViewIfNeeded()
    const hover = async (selector: string, index: number, expected: string) => {
      const point = await frame
        .locator(selector)
        .nth(index)
        .evaluate((element) => {
          const mark = element as SVGGeometryElement
          const local =
            mark instanceof SVGCircleElement
              ? new DOMPoint(mark.cx.baseVal.value, mark.cy.baseVal.value)
              : mark.getPointAtLength(mark.getTotalLength() / 2)
          const { x, y } = local.matrixTransform(mark.getScreenCTM()!)
          return { x, y }
        })
      await page.mouse.move(point.x, point.y)
      await expect(tip).toContainText(expected)
      const bounds = (await frame.boundingBox())!
      const box = (await tip.boundingBox())!
      expect(box.x).toBeGreaterThanOrEqual(bounds.x - 1)
      expect(box.y).toBeGreaterThanOrEqual(bounds.y - 1)
      expect(box.x + box.width).toBeLessThanOrEqual(bounds.x + bounds.width + 1)
      expect(box.y + box.height).toBeLessThanOrEqual(
        bounds.y + bounds.height + 1
      )
      await page.mouse.move(0, 0)
      await expect(tip).toBeHidden()
    }
    await hover("circle", 0, "Queue")
    await hover('path[d*=" C"]', 1, "Queue → Search")
    await hover('path[d*=" C"]', 2, "Search → Queue")
    await hover('path[d*=" C"]', 4, "Queue → Queue")
  }
})
