import { expect, test } from "@playwright/test"

for (const vertical of [false, true]) {
  for (const pushed of [false, true]) {
    test(`Sankey ${vertical ? "vertical" : "horizontal"} ${pushed ? "pushed" : "bounded"} canvas exposes real node and circular-flow values`, async ({
      page
    }) => {
      const errors: string[] = []
      page.on("pageerror", (error) => errors.push(error.message))
      await page.goto(
        `/network-examples/?sankey-values${vertical ? "&vertical" : ""}${pushed ? "&push" : ""}`
      )
      const frame = page.locator(".stream-network-frame")
      const tooltip = frame.locator(".stream-network-tooltip")
      const checkHover = async (moved = false) => {
        for (const [key, text] of [
          ["B", "Total: 100"],
          ["C-A", "Value: 25"]
        ]) {
          await expect
            .poll(() => page.evaluate((key) => window.sankeyTargets[key], key))
            .toBeTruthy()
          const target = await page.evaluate(
            (key) => window.sankeyTargets[key],
            key
          )
          await frame.hover({
            position: {
              x: 20 + target.x * (moved ? 0.9 : 1) + (moved ? 5 : 0),
              y: 20 + target.y * (moved ? 0.9 : 1) + (moved ? 5 : 0)
            }
          })
          await expect(tooltip).toContainText(text)
          const bounds = (await frame.boundingBox())!
          const tip = (await tooltip.boundingBox())!
          expect(tip.x).toBeGreaterThanOrEqual(bounds.x)
          expect(tip.y).toBeGreaterThanOrEqual(bounds.y)
          expect(tip.x + tip.width).toBeLessThanOrEqual(bounds.x + bounds.width)
          expect(tip.y + tip.height).toBeLessThanOrEqual(
            bounds.y + bounds.height
          )
          await page.mouse.move(0, 0)
          await expect(tooltip).toHaveCount(0)
        }
      }
      await checkHover()
      await page.getByRole("button", { name: "Resize Sankey" }).click()
      await checkHover()
      await page.getByRole("button", { name: "Zoom and pan Sankey" }).click()
      await checkHover(true)
      const summaryTrigger = frame.getByRole("button", { name: /View data summary/ })
      await summaryTrigger.focus()
      await summaryTrigger.press("Enter")
      const nodeTable = page.getByRole("table", {
        name: /Node data and degree summary/
      })
      await expect(nodeTable).toBeVisible()
      const headers = await nodeTable.getByRole("columnheader").allTextContents()
      const valueColumn = headers.indexOf("value")
      expect(valueColumn).toBeGreaterThanOrEqual(0)
      await expect(
        nodeTable.getByRole("row", { name: "B", exact: true })
          .getByRole("cell").nth(valueColumn)
      ).toHaveText("100")
      expect(errors).toEqual([])
    })
  }
}

test("dense cyclic Sankey paints 132 flows and exposes circular-edge tooltips", async ({
  page
}) => {
  await page.goto("/network-examples/?sankey-values&dense")
  await expect
    .poll(() => page.evaluate(() => Object.keys(window.sankeyTargets).filter(key => !key.endsWith("-in")).length))
    .toBe(144)
  await expect.poll(() => page.evaluate(() =>
    Object.keys(window.sankeyTargets).filter(key => key.endsWith("-in")).length
  )).toBe(62)
  const frame = page.locator(".stream-network-frame")
  const tooltip = frame.locator(".stream-network-tooltip")
  for (const resized of [false, true]) {
    if (resized)
      await page.getByRole("button", { name: "Resize Sankey" }).click()
    for (const key of ["N9-N0", "N9-N0-in"]) {
      const target = await page.evaluate(key => window.sankeyTargets[key], key)
      await frame.hover({ position: { x: target.x + 20, y: target.y + 20 } })
      await expect(tooltip).toContainText("Value: 1")
      await expect(tooltip).toContainText("N9")
      await expect(tooltip).toContainText("N0")
      await page.mouse.move(0, 0)
      await expect(tooltip).toHaveCount(0)
    }
  }
})
