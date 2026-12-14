import { expect } from "@playwright/test"
import { hoverCanvasReading } from "../../experiments/semiotic-4/scripts/canvas-mark-check.mjs"

export async function verifyShifts(page) {
  const original = page.viewportSize()
  await page.goto("/v4/reference/chart-furniture")
  const demo = page.getByRole("region", { name: "Which clinic relies more on the night shift?" })
  const counts = demo.locator("[data-grouped-bar]")
  const shares = demo.locator("[data-stacked-bar]")
  const row = chart => chart.locator("tbody button").filter({ hasText: "South · Night" })
  const night = counts.getByRole("button", { name: "Night", exact: true })
  await expect(demo).toContainText("18 of 40 visits at night (45%)")
  await expect(shares.locator("svg")).toContainText("100%")
  await night.click()
  await expect(night).toHaveAttribute("aria-pressed", "true")
  await counts.locator("summary").click()
  await row(counts).click()
  await expect(row(shares)).toHaveAttribute("aria-pressed", "true")
  await demo.getByRole("button", { name: "Show week 2" }).click()
  await expect(demo).toContainText("19 of 50 visits at night (38%)")
  await expect(night).toHaveAttribute("aria-pressed", "true")
  for (const chart of [counts, shares]) await expect(row(chart)).toHaveAttribute("aria-pressed", "true")
  await shares.locator("summary").click()
  await row(shares).press("Enter")
  await expect(row(counts)).toHaveAttribute("aria-pressed", "false")
  await night.click()
  for (const width of [original.width, 320]) {
    await page.setViewportSize({ ...original, width })
    for (const chart of [counts, shares]) {
      await hoverCanvasReading(chart, /South · Night · 19/)
      await page.keyboard.press("Escape")
      await expect(chart.getByRole("tooltip")).toBeHidden()
    }
    expect(await page.evaluate(() => document.body.scrollWidth)).toBeLessThanOrEqual(width + 1)
  }
  await page.setViewportSize(original)
}
