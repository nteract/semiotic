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
  const guide = report.locator("details.cr-migrations")
  const notes = report.getByRole("region", { name: "Moving from v3" })
  await expect(guide.locator("summary")).toContainText("52 of 65 tools map to 45 browser views")
  await guide.locator("summary").press("Enter")
  await expect(guide.locator("dd a")).toHaveCount(snapshot.migration.tools)
  for (const [name, expected] of [
    ["ForceDirectedGraph", "mountNetwork"], ["TemporalHistogram", "mountHistogram"], ["ProcessSankey", "mountProcess"],
    ["UnitPileChart", "settledView"], ["CalendarHeatmapRecipe", "calendarView"], ["BigNumber", "valueView"], ["MinimapChart", "rangeView"], ["RidgelinePlot", "mountViolin"],
    ["FlowCircuitChart", "Keep this workflow in v3."]
  ]) {
    await guide.getByRole("link", { name, exact: true }).press("Enter")
    await expect(notes).toContainText(expected)
    await expect(notes).toContainText(name)
    await report.getByRole("link", { name: /Back to comparison/ }).click()
    await guide.locator("summary").press("Enter")
  }
  await report.getByRole("link", { name: "Compare runtimes" }).click()
  await report.getByLabel("Consumer check").selectOption("match")
  await report.getByRole("combobox", { name: "Runtime", exact: true }).selectOption("consumer-match-python")
  await report.getByLabel("Contains rating").selectOption("met")
  await expect(rows).toHaveCount(54)
  await report.getByLabel("Find a chart").fill("RealtimeLineChart")
  await expect(rows).toHaveCount(1)
  await rows.getByRole("link", { name: "Line Chart", exact: true }).click()
  await expect(notes).toContainText("fromV3Chart")
  await expect(notes).toContainText("RealtimeLineChart")
  await expect(notes).toContainText("@semiotic/static-host")
  await expect(notes).toContainText("@semiotic/migrate/v3")
  await expect(notes).not.toContainText("@semiotic/react/v3")
  await report.getByText("Try the native snapshot", { exact: true }).click()
  const example = snapshot.charts.find(c => c.id === "line")
  for (const source of [example.nativeSource, example.styledSource]) {
    if (source === example.styledSource) {
      await report.getByRole("checkbox", { name: /Use a dark theme/ }).check()
      assert.equal(source.theme, "dark")
    }
    await expect(report.locator(".cr-study").filter({ hasText: "Try the native snapshot" }).locator("pre"))
      .toHaveText(JSON.stringify(source, null, 2))
    for (const [name, expected] of [
      ["Download native JSON", source],
      ["Download MCP arguments", { component: example.component, nativeSource: source }]
    ]) {
      const [request] = await Promise.all([page.waitForEvent("download"), report.getByRole("link", { name }).click()])
      assert.deepEqual(await json(await request.createReadStream()), expected)
    }
  }
  const consumers = report.getByRole("region", { name: "Consumer checks by runtime" })
  await expect(consumers.locator("tbody tr")).toHaveCount(10)
  await expect(consumers.getByRole("link", { name: /Web Components · Chart and readings/ })).toHaveAttribute("href", /check-v4-runtime.mjs$/)
  await expect(consumers.getByRole("link", { name: /Python · Native agreement/ })).toHaveAttribute("href", /check-distribution.sh$/)
  await expect(consumers.getByRole("link", { name: /Rust · Native agreement/ })).toHaveAttribute("href", /check-native-consumers.mts$/)
  await report.getByRole("link", { name: /Back to comparison/ }).click()
  await expect(rows).toHaveCount(1)
  await report.getByRole("button", { name: "Reset filters" }).click()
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
  await report.locator(".cr-group .cr-study summary").first().click()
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
    for (const query of ["?chart=line-chart", "?group=access", "?group=consumers", ""]) {
      await page.goto("/v4/report-card" + query)
      if (query.includes("chart=")) {
        await expect(report).toContainText("mountLine")
        await report.getByText("Try the native snapshot", { exact: true }).click()
        await expect(report.getByRole("link", { name: "Download native JSON" })).toBeVisible()
      } else {
        await expect(rows).toHaveCount(snapshot.charts.length)
        if (!query) await guide.locator("summary").click()
      }
      assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth), "Page overflow at " + width + query)
    }
  }
  await page.setViewportSize(original)
}
