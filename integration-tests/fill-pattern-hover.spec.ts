import { expect, test, type Locator, type Page } from "@playwright/test"
import { waitForChartReady } from "./helpers"

// A fill pattern changes how a mark is painted, never what it is: hovering a
// patterned mark (including the gaps between its cells) must answer exactly
// like hovering a solid one. The fixtures are the SSR/CSR parity cases.

const tooltipOf = (chart: Locator) =>
  chart.locator(".stream-frame-tooltip, .stream-ordinal-tooltip, .stream-network-tooltip")

async function openCase(page: Page, id: string): Promise<Locator> {
  await page.goto(`/ssr-parity-examples/?case=${encodeURIComponent(id)}`)
  await waitForChartReady(page, `csr-${id}`)
  return page.locator(`[data-testid="csr-${id}"]`)
}

/** Center of an axis tick label, in page coordinates. */
async function tick(chart: Locator, label: string) {
  const box = (await chart.getByText(label, { exact: true }).first().boundingBox())!
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

async function expectInsideChart(chart: Locator) {
  const tooltip = tooltipOf(chart)
  await expect
    .poll(async () => {
      const frame = await chart.locator("canvas").first().boundingBox()
      const tip = await tooltip.boundingBox()
      if (!frame || !tip) return false
      return (
        tip.x >= frame.x - 0.5 &&
        tip.y >= frame.y - 0.5 &&
        tip.x + tip.width <= frame.x + frame.width + 0.5 &&
        tip.y + tip.height <= frame.y + frame.height + 0.5
      )
    }, { message: "Tooltip must stay inside its chart" })
    .toBe(true)
}

test("a patterned bar hovers like a solid bar", async ({ page }) => {
  const errors: string[] = []
  page.on("pageerror", (error) => errors.push(error.message))
  const chart = await openCase(page, "fill-pattern-projected-bars")
  const tooltip = tooltipOf(chart)
  // Category labels sit under their bars; a little above the baseline is inside every bar.
  const hoverBar = async (label: string) => {
    const at = await tick(chart, label)
    await page.mouse.move(at.x, at.y - 30)
  }

  await hoverBar("Jun")
  await expect(tooltip).toBeVisible()
  await expect(tooltip).toContainText("Jun")
  await expect(tooltip).toContainText("63")
  await expectInsideChart(chart)

  // The next patterned bar, then a solid one: same tooltip, new values.
  await hoverBar("Jul")
  await expect(tooltip).toContainText("68")
  await hoverBar("Apr")
  await expect(tooltip).toContainText("Apr")
  await expect(tooltip).toContainText("46")
  await expect(tooltip).toHaveCount(1)

  await page.mouse.move(0, 0)
  await expect(tooltip).toHaveCount(0)
  expect(errors).toEqual([])
})

test("a series split at a threshold hovers as one series", async ({ page }) => {
  const errors: string[] = []
  page.on("pageerror", (error) => errors.push(error.message))
  const chart = await openCase(page, "fill-pattern-stacked-area-split")
  const tooltip = tooltipOf(chart)
  // The lower series (East) is 30 + 1.5 × month: place the pointer on its top
  // edge using the axis ticks, on each side of the threshold at month 8.
  const y40 = (await tick(chart, "40")).y
  const y60 = (await tick(chart, "60")).y
  const hoverEast = async (month: number) => {
    const value = 30 + month * 1.5
    const x = (await tick(chart, String(month))).x
    await page.mouse.move(x, y40 + ((value - 40) / 20) * (y60 - y40))
  }

  // After the threshold: the dotted, dashed part.
  await hoverEast(10)
  await expect(tooltip).toBeVisible()
  await expect(tooltip).toContainText("East")
  await expect(tooltip).toContainText("45")
  await expect(tooltip).toHaveCount(1)
  await expectInsideChart(chart)

  // Before it: the solid part of the same series answers the same way.
  await hoverEast(4)
  await expect(tooltip).toContainText("East")
  await expect(tooltip).toContainText("36")
  await expect(tooltip).toHaveCount(1)

  await page.mouse.move(0, 0)
  await expect(tooltip).toHaveCount(0)
  expect(errors).toEqual([])
})

test("a patterned wedge hovers like a solid wedge", async ({ page }) => {
  const errors: string[] = []
  page.on("pageerror", (error) => errors.push(error.message))
  const chart = await openCase(page, "fill-pattern-donut")
  const tooltip = tooltipOf(chart)
  const frame = (await chart.locator("canvas").first().boundingBox())!
  const center = { x: frame.x + frame.width / 2, y: frame.y + frame.height / 2 }
  // Mid-ring radius: between the 60 px hole and the outer edge.
  const ring = (60 + Math.min(frame.width, frame.height) / 2) / 2
  // Wedges start at 12 o'clock and run clockwise, largest first:
  // Booked 52%, Forecast 25%, Committed 23%.
  const hoverShare = async (share: number) => {
    const angle = share * Math.PI * 2 - Math.PI / 2
    await page.mouse.move(center.x + ring * Math.cos(angle), center.y + ring * Math.sin(angle))
  }

  await hoverShare(0.52 + 0.125)
  await expect(tooltip).toBeVisible()
  await expect(tooltip).toContainText("Forecast")
  await expect(tooltip).toContainText("25")
  await expectInsideChart(chart)

  await hoverShare(0.26)
  await expect(tooltip).toContainText("Booked")

  await page.mouse.move(0, 0)
  await expect(tooltip).toHaveCount(0)
  expect(errors).toEqual([])
})
