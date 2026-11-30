import { expect, test } from "@playwright/test"

test("public XY and realtime chart axes agree with static exports before and after resize", async ({ page }) => {
  await page.goto("/chart-features-examples/?explicit-ticks")
  const charts = page.locator("[data-chart]")
  await expect(charts).toHaveCount(21)
  const expected = ["Nov 29 18:00", "Nov 30", "06:00", "12:00", "18:00"]
  for (const wide of [true, false]) {
    if (!wide) await page.getByLabel("Chart width").selectOption("230")
    for (const chart of await charts.all()) {
      const name = (await chart.getAttribute("data-chart"))!
      const axis = ".semiotic-axis-bottom > g > text"
      const live = chart.locator('[data-renderer="live"]').locator(axis)
      const exported = chart.locator('[data-renderer="static"]')
      const labels = await exported.locator(axis).allTextContents()
      expect(Number(await exported.getAttribute("data-marks")), name).toBeGreaterThan(0)
      if (wide) expect(labels, name).toEqual(expected)
      else {
        expect(labels.length, name).toBeGreaterThan(0)
        expect(labels.length, name).toBeLessThan(expected.length)
      }
      await expect(live, name).toHaveText(labels)
      for (const ticks of [live, exported.locator(axis)]) {
        const overlaps = await ticks.evaluateAll(nodes => {
          const boxes = nodes.map(node => node.getBoundingClientRect()).sort((a, b) => a.x - b.x)
          return boxes.some((box, i) => i > 0 && box.left < boxes[i - 1].right)
        })
        expect(overlaps, name).toBe(false)
      }
    }
  }
  // At 80.5px between ticks, the dated first label fits beside the midnight
  // date. Reserving its full width at every tick would discard the interior.
  await page.getByLabel("Chart width").selectOption("382")
  const line = page.locator('[data-chart="LineChart"]')
  for (const renderer of ["live", "static"]) {
    await expect(line.locator(`[data-renderer="${renderer}"] .semiotic-axis-bottom > g > text`)).toHaveText(expected)
  }
})
