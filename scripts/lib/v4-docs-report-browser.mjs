import assert from "node:assert/strict"
import { json } from "node:stream/consumers"
import { expect } from "@playwright/test"

export async function verifyReportCard(page) {
  const original = page.viewportSize()
  await page.goto("/v4/status")
  await page.locator("main").getByRole("link", { name: "Chart report card" }).click()
  const report = page.locator(".cr-report")
  const rows = report.locator("tbody tr")
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    report.getByRole("link", { name: "Download JSON" }).click()
  ])
  const snapshot = await json(await download.createReadStream())
  await expect(rows).toHaveCount(snapshot.charts.length)
  await expect(report.getByRole("heading", { level: 1 })).toHaveText("Chart report card")
  await report.getByRole("link", { name: /Ready requests/ }).click()
  const ready = ["Bar Chart", "Connected Scatterplot", "Line Chart", "Scatterplot", "Table",
    "Chord Diagram", "Sankey Diagram", "Tree Diagram", "Treemap"]
  await expect(rows).toHaveCount(ready.length)
  for (const name of ready) await expect(rows.getByRole("link", { name, exact: true })).toHaveCount(1)
  await expect(report).toContainText("suggestChartViews")
  await report.getByRole("link", { name: "Line Chart", exact: true }).press("Enter")
  await expect(report.getByRole("heading", { level: 1 })).toBeFocused()
  await expect(report).toContainText("Consecutive observations")
  await report.getByLabel("Capability").selectOption("metaphor")
  await report.locator(".cr-study summary").first().click()
  await expect(report).toContainText("Either chart")
  await report.getByRole("link", { name: /Waterfall · carried opening/ }).click()
  await expect(report).toContainText("mountWaterfall")
  await report.getByRole("link", { name: /Back to comparison/ }).click()
  await report.getByRole("button", { name: "Reset filters" }).click()
  await report.getByRole("button", { name: "Rendering" }).click()
  await report.getByRole("combobox", { name: "Check", exact: true }).selectOption("svg")
  await report.getByLabel("Contains rating").selectOption("met")
  await report.getByLabel("Family").selectOption("Record views")
  await expect(rows).toHaveCount(5)
  await report.getByRole("button", { name: "Reset filters" }).click()
  const upload = report.locator('input[type="file"]')
  await upload.setInputFiles({ name: "invalid.json", mimeType: "application/json", buffer: Buffer.from("{}") })
  await expect(report.getByRole("alert")).toContainText("version")
  snapshot.charts.find(c => c.id === "line").outcomes.ready.state = "limited"
  await upload.setInputFiles({ name: "before.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(snapshot)) })
  await expect(rows).toHaveCount(1)
  await rows.getByRole("link", { name: "Line Chart" }).click()
  await expect(report).toContainText("Limited → Met")
  await report.getByRole("button", { name: "Clear snapshot" }).click()
  await expect(report.locator(".cr-group")).toHaveCount(snapshot.groups.length)
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 800 })
    for (const query of ["?chart=line-chart", "?group=access", ""]) {
      await page.goto("/v4/report-card" + query)
      if (query.includes("chart=")) await expect(report).toContainText("mountLine")
      else await expect(rows).toHaveCount(snapshot.charts.length)
      assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth), "Page overflow at " + width + query)
    }
  }
  await page.setViewportSize(original)
}
