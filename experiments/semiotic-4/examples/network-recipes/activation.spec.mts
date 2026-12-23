import { test, expect } from "@playwright/test"
import { fileURLToPath } from "node:url"

const fixture = "/@fs" + fileURLToPath(new URL("./activation.jsx", import.meta.url))

test("a graph replaced during initialization uses matching marks", async ({ page }) => {
  const errors: string[] = []
  page.on("pageerror", error => errors.push(error.message))
  await page.goto("/")
  await page.evaluate(async path => (await import(path)).replaceDuringMount(), fixture)
  const frame = page.locator('[data-recipe="replacement"]')
  await expect(frame.locator("[data-network]")).toBeVisible()
  await frame.locator('[data-network] > [role="group"]').press("Home")
  await expect(frame.locator("[data-reading]")).toContainText("Replacement")
  await expect(frame.locator(".stream-network-tooltip")).toHaveText("Replacement")
  expect(errors).toEqual([])
})

for (const disabled of ["one", "all"]) {
  test("keeps table rows and art when disabling " + (disabled === "all" ? "all edges" : "one edge"), async ({ page }) => {
    const errors: string[] = []
    page.on("pageerror", error => errors.push(error.message))
    await page.goto("/")
    await page.evaluate(async ({ path, disabled }) =>
      (await import(path)).mountTableEdges(disabled), { path: fixture, disabled })
    const frame = page.locator('[data-recipe="layout"]').first()
    await expect(frame).toHaveAttribute("data-recipe-marks", disabled === "all" ? "0" : "1")
    const surface = frame.locator('[data-network] > [role="group"] canvas')
    const line = frame.locator('[data-plot-layer="background"] line')
    expect(await line.evaluate((el: SVGLineElement) => el.getTotalLength())).toBe(180)
    await surface.click({ position: { x: 110, y: 30 } })
    await expect(frame.locator("..")).toHaveAttribute("data-event", "activate pointer empty")
    await expect(frame.locator(".stream-network-tooltip")).toHaveCount(0)
    await surface.hover({ position: { x: 120, y: 80 } })
    await expect(frame.locator(".stream-network-tooltip")).toHaveCount(disabled === "all" ? 0 : 1)
    await frame.getByRole("button", { name: /View data summary .*2 edges/ }).press("Enter")
    await expect(frame.locator(".semiotic-accessible-data-table-edges tbody tr")).toHaveCount(2)
    expect(errors).toEqual([])
  })
}

test("the minimum V3 zoom keeps edge artwork and picking aligned", async ({ page }) => {
  const errors: string[] = []
  page.on("pageerror", error => errors.push(error.message))
  await page.goto("/")
  await page.evaluate(async path => (await import(path)).mountZoomed(), fixture)
  const frame = page.locator('[data-recipe="layout"]').first()
  const surface = frame.locator('[data-network] > [role="group"] canvas')
  const line = frame.locator('[data-plot-layer="background"] line')
  const origin = await surface.boundingBox()
  const [start, end] = await line.evaluate((element: SVGLineElement) =>
    [0, element.getTotalLength()].map(at => {
      const { x, y } = element.getPointAtLength(at).matrixTransform(element.getScreenCTM()!)
      return { x, y }
    }))
  expect(start.x - origin!.x).toBeCloseTo(42)
  expect(start.y - origin!.y).toBeCloseTo(23)
  expect(end.x - start.x).toBeCloseTo(18)
  // Near the start of the line, outside the other wire's 12px hit area.
  await surface.hover({ position: { x: 43, y: 23 } })
  await expect(frame.locator(".stream-network-tooltip")).toContainText("Original At 30,30")
  await surface.hover({ position: { x: 100, y: 30 } })
  await expect(frame.locator(".stream-network-tooltip")).toHaveCount(0)
  const control = page.getByRole("button", { name: "Correct edge" })
  await control.focus()
  await surface.hover({ position: { x: 43, y: 23 } })
  await expect(frame.locator(".stream-network-tooltip")).toContainText("Original")
  await page.keyboard.press("Escape")
  await expect(control).toBeFocused()
  await expect(frame.locator(".stream-network-tooltip")).toHaveCount(0)
  await expect(frame.locator("..")).toHaveAttribute("data-event", "hover pointer empty")
  expect(errors).toEqual([])
})

test("focus and activation use the edge geometry after a pointer reading", async ({ page }) => {
  await page.goto("/")
  await page.evaluate(async path => (await import(path)).mountEdges(), fixture)
  const frame = page.locator('[data-recipe="layout"]').first()
  const host = frame.locator("..")
  const group = frame.locator('[data-network] > [role="group"]')
  const tip = frame.locator(".stream-network-tooltip")
  const surface = group.locator("canvas")
  await group.press("Home")
  await expect(tip).toContainText("At 110,30")
  await surface.hover({ position: { x: 42, y: 30 } })
  await expect(host).toHaveAttribute("data-event", "hover pointer 42,30")
  await expect(tip).toContainText("Original At 42,30")
  // Keep the pointer still across a correction that retains the same ID.
  await page.getByRole("button", { name: "Correct edge" }).evaluate(button => (button as HTMLButtonElement).click())
  await expect(tip).toContainText("Updated At 42,30")
  await expect(frame.locator('[data-plot-layer="background"] line')).toBeAttached()
  await surface.hover({ position: { x: 168, y: 30 } })
  await expect(host).toHaveAttribute("data-event", "hover pointer 168,30")
  await expect(tip).toContainText("Updated At 168,30")
  await group.press("Home")
  await expect(host).toHaveAttribute("data-event", "focus keyboard 110,30")
  await group.press("Enter")
  await expect(host).toHaveAttribute("data-event", "activate keyboard 110,30")
  await group.press("End")
  await expect(tip).toContainText("At 120,100")
  await group.press("Space")
  await expect(host).toHaveAttribute("data-event", "activate keyboard 120,100")
  await surface.click({ position: { x: 245, y: 135 } })
  await expect(host).toHaveAttribute("data-event", "activate pointer empty")
  await surface.click({ position: { x: 245, y: 135 } })
  await expect(host).toHaveAttribute("data-event", "activate pointer empty")
  await expect(host).toHaveAttribute("data-activations", "4")
  await expect(tip).toHaveCount(0)
})
