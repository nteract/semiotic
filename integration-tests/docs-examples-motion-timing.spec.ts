import { test, expect, type Locator } from "@playwright/test"

async function axisCoordinate(chart: Locator, side: "bottom" | "left", value: number) {
  return chart.locator(`[data-orient="${side}"] .semiotic-axis-tick`).evaluateAll((labels, { side, value }) => {
    const ticks = labels.map(label => {
      const tick = (label.parentElement as unknown as SVGGraphicsElement).getScreenCTM()!
      return { value: Number(label.textContent), position: side === "bottom" ? tick.e : tick.f }
    })
    const first = ticks[0]
    const last = ticks[ticks.length - 1]
    return first.position + (last.position - first.position) * (value - first.value) / (last.value - first.value)
  }, { side, value })
}

test("the motion timing cursor and tooltip follow the same weekly values across a resize", async ({ page }) => {
  const errors: string[] = []
  page.on("pageerror", error => errors.push(error.message))
  await page.goto("/features/motion-timing#hover")
  const chart = page.locator(".motion-timing-hover .stream-xy-frame")
  const tooltip = chart.locator(".stream-frame-tooltip")
  const cursor = chart.locator("[data-semiotic-hover-cursor]")
  const hoverWeek = async (week: number, team: number, solo: number) => {
    await chart.scrollIntoViewIfNeeded()
    await expect(chart.locator('[data-orient="bottom"] .semiotic-axis-tick').first()).toHaveText("0")
    const x = await axisCoordinate(chart, "bottom", week)
    const y = await axisCoordinate(chart, "left", team)
    await page.mouse.move(x, y)
    await expect(tooltip).toHaveText(new RegExp(`^${week}Team${team}Solo${solo}$`))
    await expect(cursor.locator("[data-semiotic-cursor-pip]")).toHaveCount(2)
    const pip = cursor.locator('[data-semiotic-cursor-pip="Team"]')
    await expect.poll(async () => {
      const dot = await pip.boundingBox()
      return dot && Math.hypot(dot.x + dot.width / 2 - x, dot.y + dot.height / 2 - y)
    }).toBeLessThan(1)
    await expect.poll(async () => {
      const plot = await cursor.boundingBox()
      const tip = await tooltip.boundingBox()
      return plot && tip && tip.x >= plot.x - 1 && tip.y >= plot.y - 1 &&
        tip.x + tip.width <= plot.x + plot.width + 1 && tip.y + tip.height <= plot.y + plot.height + 1
    }).toBe(true)
  }

  await hoverWeek(6, 52, 27)
  await expect(cursor).toHaveAttribute("data-semiotic-hover-run", "first")
  await hoverWeek(8, 55, 31)
  await expect(tooltip).toHaveAttribute("data-semiotic-hover-run", "continuing")
  const width = (await cursor.boundingBox())!.width
  await page.mouse.move(0, 0)
  await expect(cursor).toHaveCount(0)
  await expect(tooltip).toBeHidden()

  await page.setViewportSize({ width: 980, height: 800 })
  await expect.poll(async () =>
    (await axisCoordinate(chart, "bottom", 12)) - (await axisCoordinate(chart, "bottom", 0))
  ).toBeLessThan(width - 1)
  await hoverWeek(4, 48, 22)
  await page.mouse.move(0, 0)
  await expect(cursor).toHaveCount(0)
  await expect(tooltip).toBeHidden()
  expect(errors).toEqual([])
})

test("data changes finish and the tab swap mounts the selected chart", async ({ page }) => {
  await page.goto("/features/motion-timing")
  const nudge = page.getByRole("button", { name: "A small change" })
  await nudge.scrollIntoViewIfNeeded()
  await nudge.click()
  await expect(page.getByText(/Last transition: done, about \d+ ms/)).toBeVisible()

  const swap = page.locator(".semiotic-chart-swap")
  await expect(swap.locator(".stream-ordinal-frame canvas[aria-label]")).toHaveAttribute("aria-label", /8 bars/)
  await page.getByRole("tab", { name: "Signups" }).click()
  await expect(swap.locator(".stream-xy-frame canvas[aria-label]")).toHaveAttribute("aria-label", /2 lines/)
  await expect(swap.locator(".stream-ordinal-frame")).toHaveCount(0)
  await expect(swap).toHaveAttribute("data-semiotic-content-swap", "settled")
  await page.getByRole("tab", { name: "Orders" }).click()
  await expect(swap.locator(".stream-ordinal-frame canvas[aria-label]")).toHaveAttribute("aria-label", /8 bars/)
  await expect(swap.locator(".stream-xy-frame")).toHaveCount(0)
})
