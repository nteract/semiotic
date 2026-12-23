import { expect } from "@playwright/test"
import { assertBesideTooltip } from "../../experiments/semiotic-4/scripts/packed-browser-consumer.mjs"

export async function verifyCustomCharts(page) {
  const original = page.viewportSize()
  for (const renderer of ["canvas", "svg"]) {
    await page.goto("/v4/reference/custom-charts?renderer=" + renderer)
    const demo = page.locator(".custom-branches")
    const graph = demo.getByRole("group", { name: "Branch transfers" })
    const plot = demo.getByRole("group", { name: "Books per route" })
    const graphic = group => group.locator(":scope > " + renderer + ":not([data-link-highlights]):not([data-furniture])").first()
    const tip = group => group.locator('[role="tooltip"]')
    const total = demo.locator("output")
    const layout = demo.getByRole("combobox")
    const sending = demo.getByRole("button", { name: "Sending" })
    await expect(graphic(plot)).toBeVisible()
    async function read(group, x, y, label, amount, card = false) {
      const surface = graphic(group)
      await surface.evaluate(el => el.scrollIntoView({ block: "center", behavior: "instant" }))
      const box = await surface.boundingBox()
      const sx = box.width / (group === graph ? 480 : 264)
      const sy = box.height / (group === graph ? 244 : 172)
      const at = { x: box.x + x * sx, y: box.y + y * sy }
      await page.mouse.move(at.x, at.y)
      await expect(tip(group)).toHaveText(label)
      await expect(total).toHaveText(amount)
      if (group === graph) {
        const half = card ? [53 * sx, 32 * sy] : [0, 0]
        await assertBesideTooltip(surface, tip(group), at, {
          x: at.x - half[0], y: at.y - half[1], width: half[0] * 2, height: half[1] * 2,
        })
      }
    }
    const oak = () => read(graph, 68, 63, "Oak · 2 links", "46 books on 2 routes", true)
    const route = y => read(graph, 240, y, "Oak → Union · 34", "34 books on 1 route")
    await oak()
    await route(63)
    await graph.focus()
    await page.keyboard.press("+")
    await page.keyboard.press("Alt+ArrowUp")
    await route(52)
    await page.keyboard.press("Escape")
    await expect(tip(graph)).toBeHidden()
    await demo.getByRole("button", { name: "Reset zoom" }).click()
    await read(plot, 102, 21.5, "OU · 34 · Oak → Union", "34 books on 1 route")
    await sending.click()
    for (const next of ["force", "arc", "radial", "ports", "columns"]) {
      const previous = await graphic(graph).elementHandle()
      await layout.selectOption(next)
      await previous.waitForElementState("hidden")
      await expect(sending).toHaveAttribute("aria-pressed", "true")
      if (next === "ports") {
        await sending.click()
        await expect(sending).toHaveAttribute("aria-pressed", "false")
        await read(graph, 124, 49, "Oak dispatch to Union · 34", "34 books on 1 route")
        await route(49)
        await page.mouse.move(0, 0)
        await expect(tip(graph)).toBeHidden()
        await sending.click()
      }
      await expect(demo.getByRole("alert")).toHaveCount(0)
    }
    await sending.click()
    await page.setViewportSize({ width: 390, height: 850 })
    await oak()
    await route(63)
    await page.mouse.move(0, 0)
    await expect(tip(graph)).toBeHidden()
    expect(await demo.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
    await page.setViewportSize(original)
  }
}
