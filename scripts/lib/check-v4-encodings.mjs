import { expect } from "@playwright/test"
import { hoverCanvasReading } from "../../experiments/semiotic-4/scripts/canvas-mark-check.mjs"

export async function verifyEncodings(page) {
  const initial = page.viewportSize()
  await page.goto("/v4/reference/theming")
  const lab = page.locator(".encoding-lab")
  const panel = lab.locator(".encoding-paper")
  const button = name => lab.getByRole("button", { name, exact: true })
  const choose = (name, value) => lab.getByRole("combobox", { name }).selectOption(value)
  const tip = panel.getByRole("tooltip")
  async function read(label) {
    await hoverCanvasReading(panel, label)
    await page.keyboard.press("Escape")
    await expect(tip).toBeHidden()
  }
  await expect(panel.locator("[data-state-key]")).toHaveCount(2)
  await lab.getByLabel("Reduce motion").check()
  const pending = /Orders.*Jun.*52.*pending/
  const { point } = await hoverCanvasReading(panel, pending, 0, true)
  // The dot crosses the outline. The patterned strip starts at May, even
  // where the nearest sample by horizontal distance would still be May.
  for (const [dx, dy] of [[0, -1.5], [-35, 26]]) {
    await page.keyboard.press("Escape")
    await page.mouse.move(point.x + dx, point.y + dy)
    await expect(tip).toHaveText(pending)
  }
  await page.keyboard.press("Escape")
  await expect(tip).toBeHidden()
  await choose("Counted through", "7")
  await expect(panel).toContainText("4 projected")
  await lab.locator(".encoding-editor summary").click()
  const editor = lab.getByRole("textbox", { name: "State theme JSON" })
  const design = await editor.inputValue()
  await button("Apply theme").click()
  await expect(lab.locator(".encoding-editor")).toContainText("My theme is active")
  await expect(panel.locator('[data-state-key="pending"] pattern path').first()).toHaveAttribute("fill", "#9f431d")
  await editor.fill(design.replace('"pitch": 10', '"pitch": -1'))
  await button("Apply theme").click()
  await expect(lab.getByRole("alert")).toContainText("Kept the previous design")
  await expect(panel.locator('[data-state-key="pending"] pattern path').first()).toHaveAttribute("fill", "#9f431d")
  await button("Restore defaults").click()
  await expect(lab.getByRole("alert")).toHaveCount(0)
  await editor.fill(design)
  await lab.locator(".encoding-editor summary").click()
  await choose("State styles", "controls")
  await choose("Pending", "diamond")
  await choose("Projected", "135")
  await read(/Orders.*Aug.*68.*pending/)
  await panel.locator("summary").click()
  await expect(panel.locator("table")).toContainText("Data state")
  await panel.locator("summary").click()
  for (const [state, message] of [["Loading", /Loading/], ["Empty", /No orders/], ["Failed", /did not respond/]]) {
    await choose("Source", state)
    await expect(panel).toContainText(message)
    await expect(panel.locator("canvas")).toHaveCount(0)
    await expect(lab.locator("pre")).toContainText("chartPlaceholder(host")
    if (state !== "Loading") await expect(lab.locator("pre")).toContainText(message)
  }
  await choose("Source", "Ready")
  await expect(panel.locator("canvas")).toBeVisible()
  for (const mode of ["Deliveries", "Transfers"]) {
    await button(mode).click()
    await expect(panel).toContainText("2 projected")
    await choose("Projection", "flat")
    await read(/Press.*pending/)
    const route = mode === "Deliveries" ? /Port.*Mill.*6/ : /Port.*Mill.*12/
    await read(route)
    if (mode === "Deliveries") {
      await panel.locator("canvas").hover()
      await page.mouse.wheel(0, -52)
      await read(/Press.*pending/)
      await read(route)
    }
    await choose("Projection", "cabinet")
    await page.setViewportSize({ width: 420, height: 860 })
    await read(/Store.*projected/)
    await read(route)
    expect(await lab.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
    await page.setViewportSize(initial)
  }
  await button("Stock").click()
  await expect(panel).toContainText("6 changes")
  await button("Receive lot").click()
  await expect(panel).toContainText("7 changes")
  await button("Pause").click()
  await expect(button("Receive lot")).toBeDisabled()
  await button("Resume").click()
  await expect(lab.locator("output")).toHaveText("stale", { timeout: 8500 })
  await button("Receive lot").click()
  await expect(lab.locator("output")).toHaveText("fresh")
  // Switching directly from Stock must never send a projection to the old chart.
  await button("Transfers").click()
  await choose("Projection", "isometric")
  await read(/Port.*Mill.*12/)
  await expect(lab.getByRole("alert")).toHaveCount(0)
}
