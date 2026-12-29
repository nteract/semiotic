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
    if (mode === "Transfers") {
      const canvas = panel.locator("canvas")
      for (const state of ["pending", "projected"]) {
        const label = state === "pending" ? "Pending flows" : "Projected flows"
        await expect(lab.getByRole("combobox", { name: label })).toHaveValue("source")
        for (const direction of ["target", "either", "none", "source"]) {
          await choose(label, direction)
          await expect(lab.locator("pre")).toContainText('"' + state + '": "' + direction + '"')
          await expect(panel).toContainText("1 pending")
          await expect(panel).toContainText("2 projected")
        }
      }
      const estimate = await hoverCanvasReading(panel, /Bind.*Store.*11/, 0, true)
      await page.keyboard.press("Escape")
      await expect(tip).toBeHidden()
      const ink = box => canvas.evaluate((el, box) => {
        const bounds = el.getBoundingClientRect()
        const x = (box.x + box.width / 2) * el.width / bounds.width
        const y = (box.y + box.height / 2) * el.height / bounds.height
        const { data } = el.getContext("2d").getImageData(x - 10, y - 10, 20, 20)
        return Array.from(data).filter((_, i) => i % 4 === 3)
      }, box)
      const projected = await ink(estimate.box)
      expect(Math.max(...projected) - Math.min(...projected)).toBeGreaterThan(50)
      await choose("Projected flows", "none")
      // WebKit dithers the ordinary 45% tint between 114 and 115.
      const plain = await ink(estimate.box)
      expect(plain.every(alpha => alpha === 114 || alpha === 115)).toBe(true)
      await choose("Projected flows", "source")
      expect(await ink(estimate.box)).toEqual(projected)
      await choose("State styles", "custom")
      expect(await ink(estimate.box)).not.toEqual(projected)
      await choose("State styles", "controls")
      const { box } = await hoverCanvasReading(panel, /Press.*Bind.*11/, 0, true)
      await page.keyboard.press("Escape")
      await expect(tip).toBeHidden()
      await lab.getByLabel("Reduce motion").uncheck()
      // Sample the interior of the actual outgoing flow after dismissing
      // hover emphasis. A changing node elsewhere cannot pass this check.
      const opacity = async () => (await ink(box)).reduce((sum, alpha) => sum + alpha, 0) / 400
      const first = await opacity()
      await expect.poll(async () => Math.abs(await opacity() - first)).toBeGreaterThan(10)
      expect(await ink(estimate.box)).toEqual(projected)
      await read(/Press.*Bind.*11/)
      // Complete the change of projection before locating marks by pixel
      // differences. A crossfade changes pixels across the entire drawing.
      await lab.getByLabel("Reduce motion").check()
    }
    if (mode === "Deliveries") {
      await panel.locator("canvas").hover()
      await page.mouse.wheel(0, -52)
      await read(/Press.*pending/)
      await read(route)
    }
    await choose("Projection", "cabinet")
    await page.setViewportSize({ width: 420, height: 860 })
    if (mode === "Transfers") await lab.getByLabel("Reduce motion").uncheck()
    await read(/Store.*projected/)
    if (mode === "Transfers") {
      await read(/Press.*Bind.*11/)
      await read(/Bind.*Store.*11/)
    }
    await read(route)
    if (mode === "Transfers") await lab.getByLabel("Reduce motion").check()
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
