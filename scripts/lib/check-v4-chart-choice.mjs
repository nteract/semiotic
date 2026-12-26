import assert from "node:assert/strict"
import { expect } from "@playwright/test"

export async function verifyChartChoice(page) {
  const original = page.viewportSize()
  await page.goto("/")
  await page.locator(".hb-rail").getByRole("link", { name: "All examples" }).click()
  await page.getByLabel("Filter by name").fill("comparative advantage")
  await expect(page.locator(".hb-results-count")).toHaveText("1 entry")
  await page.locator("main").getByRole("link", { name: /What’s a question worth/ }).click()
  await page.waitForURL("**/v4/examples/chart-choice")
  const stage = page.getByRole("region", { name: "Choose a bike-share chart" })
  const network = stage.getByRole("group", { name: "How four charts serve four goals" })
  const status = stage.locator(".choice-dialogue [role=status]")
  const question = stage.locator(".choice-prompt")
  const button = name => stage.getByRole("button", { name })
  const mark = id => stage.locator('[data-mark="' + id + '"]')
  const plot = stage.locator(".choice-preview")
  const dot = plot.locator('circle[data-source-id="Day 10"]')
  const bar = plot.locator('rect[data-source-id="bin:3"]')
  const center = el => el.evaluate(async node => {
    node.scrollIntoView({ block: "center", behavior: "instant" })
    // Let scroll dismissal and responsive layout finish before the new hover.
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  })

  async function read(target, expected, network = false) {
    const tip = network ? page.locator(".choice-tip") : plot.getByRole("tooltip")
    await center(target)
    // A straight horizontal SVG path has zero geometric height. Hit its
    // actual stroke through the current viewport transform.
    const isPath = await target.evaluate(el => el.tagName === "path")
    if (isPath) {
      const [x, y] = await target.evaluate(el => {
        const point = el.getPointAtLength(el.getTotalLength() / 2).matrixTransform(el.getScreenCTM())
        return [point.x, point.y]
      })
      await page.mouse.move(x, y)
    } else await target.hover()
    await expect(tip).toHaveText(expected)
    // Chromium pads the protocol bounds for paths by the miter limit.
    // Measure the horizontal stroke itself, including its painted thickness.
    const a = isPath ? await target.evaluate(el => {
      const { x, y, width } = el.getBoundingClientRect()
      const height = parseFloat(getComputedStyle(el).strokeWidth) * el.getScreenCTM().d
      return { x, y: y - height / 2, width, height }
    }) : await target.boundingBox()
    const b = await tip.boundingBox()
    const { width, height } = page.viewportSize()
    assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.width <= width + 1 && b.y + b.height <= height + 1)
    assert.ok(b.y >= a.y + a.height - 1 || b.y + b.height <= a.y + 1 ||
      b.x >= a.x + a.width - 1 || b.x + b.width <= a.x + 1, "Tooltip covers " + expected)
    await page.mouse.move(1, 1)
    await expect(tip).toBeHidden()
  }
  async function links() {
    await read(mark("trend").locator("rect").first(), /rising over time.*Line chart leads with 4/, true)
    await read(mark("line").locator("rect"), /Line chart.*Up to 5 points/, true)
    await read(mark("correlation/connected-scatterplot").locator("circle"), /Relationship → Connected scatterplot.*5 of 5/, true)
    // Hover the painted middle of a link, independently of its numbered port.
    await read(mark("outlier-detection/scatter").locator("path").nth(1), /Unusual days → Scatterplot.*5 of 5/, true)
  }

  await expect(network.getByRole("img")).toHaveCount(18)
  await expect(status).toContainText("up to 4 points")
  await expect(status).toContainText("After two answers · at most 0 points")
  await links()
  await mark("correlation/line").focus()
  await expect(page.locator(".choice-tip")).toContainText("3 points behind the leader")
  await page.keyboard.press("Escape")
  await expect(page.locator(".choice-tip")).toBeHidden()
  const reading = /Day 10[\s\S]*Temperature \(°C\): 24[\s\S]*Trips: 92/
  await read(dot, reading)
  await button("Show plotted values").click()
  await expect(plot.getByRole("table").getByRole("row")).toHaveCount(15)
  await button("Hide plotted values").click()
  await button(/^Yes/).focus()
  await page.keyboard.press("Enter")
  await expect(status).toContainText("Connected scatterplot")
  await expect(status).toContainText("Your priorities · Time or temperature")
  await expect.poll(async () => (await stage.boundingBox()).y).toBeGreaterThan(65)
  await mark("line").hover()
  await expect(mark("line")).toHaveAttribute("data-preview", "true")
  await expect(mark("trend/line")).toHaveAttribute("opacity", "1")
  await expect(stage.locator(".choice-report h2")).toHaveText("Line chart")
  await expect(stage.locator(".choice-report")).toContainText("Semiotic suggests Connected scatterplot")
  await page.keyboard.press("Escape")
  await expect(stage.locator(".choice-report h2")).toHaveText("Connected scatterplot")
  await expect(status).toContainText("Time or temperature")
  await expect(status).toContainText("up to 1 point")
  await expect(mark("distribution").locator("text")).toHaveAttribute("text-decoration", "line-through")
  await read(dot, reading)
  await button(/^Yes/).click()
  await expect(status).toContainText("Line chart")
  await read(dot, /Day 10.*Day: 10.*Trips: 92/)
  await button("Back").click()
  await button(/^No/).click()
  await expect(status).toContainText("Do warmer days bring more trips?")
  await expect(status).toContainText("up to 0 points")
  await button("Restart").click()
  await button(/^No/).click()
  await expect(status).toContainText("up to 2 points")
  await button(/^Yes/).click()
  await expect(status).toContainText("Which days stand out?")
  await button("Back").click()
  await button(/^No/).click()
  await expect(status).toContainText("Histogram")
  await read(bar, /rides.*200.*250.*Count 5/)
  await page.setViewportSize({ width: 760, height: 850 })
  await read(bar, /rides.*200.*250.*Count 5/)
  await button("1").click()
  await expect(question).toContainText("follow trips over time")
  await expect(status).toContainText("After one answer · at most 2 points")
  await button(/^Yes/).click()
  await expect(status).toContainText("Line chart")
  await button("Back").click()
  await button(/^No/).click()
  await expect(status).toContainText("up to 2 points")
  await button("0").click()
  await expect(question).toHaveCount(0)
  await expect(status).toContainText("Scatterplot")
  await expect(stage.locator(".choice-end")).toContainText("No questions left")
  await stage.locator("summary").last().click()
  await expect(stage.locator(".choice-tables td")).toHaveCount(16 + 28)
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 820 })
    await expect.poll(() => page.evaluate(() => document.body.scrollWidth)).toBeLessThanOrEqual(width + 1)
    await links()
    await read(dot, reading)
  }
  // Reflow the open table across the phone breakpoint. Some engines
  // retained the width of headings that changed their writing direction.
  for (const width of [390, 612]) {
    await page.setViewportSize({ width, height: 820 })
    await expect.poll(() => stage.locator(".choice-tables").evaluate(table =>
      Math.max(...Array.from(table.querySelectorAll("th"), th => th.getBoundingClientRect().right))
    )).toBeLessThanOrEqual(width)
  }
  await page.getByLabel("Reader’s question").selectOption("distribution")
  await expect(page.locator(".choice-chapter pre").first()).toContainText('"distribution"')
  const swap = page.getByRole("button", { name: "Swap assignments" })
  const total = page.locator(".choice-assignment [role=status]")
  await expect(total).toContainText("5 points")
  await swap.click()
  await expect(total).toContainText("7 points")
  const pair = page.getByLabel("Charts available after the question")
  await expect(pair.locator("option")).toHaveCount(6)
  const gaps = []
  for (let i = 0; i < 6; i++) {
    await pair.selectOption(String(i))
    const visible = await page.locator(".choice-loss strong").allTextContents()
    const worst = Math.max(...visible.map(v => parseInt(v, 10)))
    await expect(page.locator(".choice-pairs p")).toContainText("Largest loss · " + worst)
    gaps.push(worst)
  }
  assert.deepEqual(gaps.sort(), [2, 2, 2, 3, 4, 5])
  await expect(page.locator(".choice-ties > div")).toHaveCount(3)
  await page.setViewportSize(original)
  await page.goto("/v4/reference/intent")
  await page.locator("article").getByRole("link", { name: "What’s a question worth?" }).click()
  await expect(status).toContainText("4 possible goals")
}
