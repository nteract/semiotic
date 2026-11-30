import { expect, test } from "@playwright/test"

test("beside keeps node and edge tooltips readable at the window edge after resize and zoom", async ({ page }) => {
  await page.goto("/network-custom-layout-examples/?beside")
  const frame = page.locator(".stream-network-frame")
  const tip = frame.locator(".stream-network-tooltip")
  await expect(page.getByLabel("Draft", { exact: true })).toBeVisible()
  const hover = async (x: number, y: number, expected: string) => {
    const bounds = (await frame.boundingBox())!
    const pointerX = bounds.x + x
    await page.mouse.move(pointerX, bounds.y + y)
    await expect(tip).toHaveText(expected)
    await expect(tip).toHaveAttribute("data-placement", "placed")
    const box = (await tip.boundingBox())!
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width)
    expect(box.x > pointerX || box.x + box.width < pointerX).toBe(true)
    return { bounds, box }
  }
  await hover(190, 140, "a")
  await page.getByRole("button", { name: "Narrow chart" }).click()
  const { box, bounds } = await hover(190, 140, "a")
  expect(box.x + box.width).toBeGreaterThan(bounds.x + bounds.width)
  await page.evaluate(() => window.networkZoomHandle!.zoomTo({ x: -50, y: 15, k: 1.5 }, 0))
  await hover(220, 240, "a")
  await hover(295, 335, "edge")
  await page.keyboard.press("Escape")
  await expect(tip).toHaveCount(0)
  await hover(220, 240, "a")
  await page.mouse.move(0, 0)
  await expect(tip).toHaveCount(0)
})

for (const raw of [false, true]) {
  for (const mode of raw ? ["owned", "rendered", "plain"] : ["owned", "rendered", "plain", "declarative"]) {
    test(`${raw ? "frame" : "chart"} ${mode} renderer keeps one surface through zoom, pan and resize`, async ({
      page
    }) => {
      const errors: string[] = []
      page.on("pageerror", (error) => errors.push(error.message))
      await page.goto(
        `/network-custom-layout-examples/?zoom-test&tooltip=${mode}${raw ? "&raw-tooltip" : ""}`
      )
      const frame = page.locator(".stream-network-frame")
      const tooltip = frame.locator(".stream-network-tooltip")
      await expect(page.getByLabel("Draft", { exact: true })).toBeVisible()

      const checkHover = async (x: number, y: number, label: string) => {
        const bounds = (await frame.boundingBox())!
        await page.mouse.move(bounds.x + x, bounds.y + y)
        await expect(page.getByTestId("zoom-hover")).toHaveText(label)
        await expect(tooltip).toHaveText(label)
        await expect(tooltip).toHaveAttribute("data-placement", "placed")
        // A rendered root that declares its chrome replaces Semiotic's surface.
        await expect(frame.locator(".semiotic-tooltip")).toHaveCount(
          mode === "rendered" ? 0 : 1
        )
        const surface = mode === "declarative"
          ? frame.getByTestId("declarative-surface")
          : mode === "rendered"
            ? frame.getByTestId("rendered-surface")
            : frame.locator(".semiotic-tooltip")
        await expect(surface).not.toHaveCSS(
          "background-color",
          "rgba(0, 0, 0, 0)"
        )
        if (mode !== "plain") {
          await expect(tooltip).toHaveCSS(
            "background-color",
            "rgba(0, 0, 0, 0)"
          )
          await expect(surface).toHaveCSS("background-color", "rgb(0, 0, 128)")
          if (mode === "declarative") {
            await expect(frame.locator(".semiotic-tooltip")).toHaveCSS("padding", "0px")
          }
        }
        const tip = (await tooltip.boundingBox())!
        expect(tip.x).toBeGreaterThanOrEqual(bounds.x)
        expect(tip.y).toBeGreaterThanOrEqual(bounds.y)
        expect(tip.x + tip.width).toBeLessThanOrEqual(bounds.x + bounds.width)
        expect(tip.y + tip.height).toBeLessThanOrEqual(bounds.y + bounds.height)
      }

      await checkHover(190, 140, "a")
      await checkHover(250, 220, "edge")
      await page.evaluate(() =>
        window.networkZoomHandle!.zoomTo({ x: -50, y: 15, k: 1.5 }, 0)
      )
      await checkHover(220, 240, "a")
      await checkHover(310, 335, "edge")
      await page.getByRole("button", { name: "Narrow chart" }).click()
      await checkHover(220, 240, "a")
      await checkHover(295, 335, "edge")
      if (mode === "declarative") {
        await expect(frame).toHaveScreenshot("declarative-tooltip-zoomed-edge.png", {
          animations: "disabled"
        })
      }
      await page.mouse.move(0, 0)
      await expect(tooltip).toHaveCount(0)
      expect(errors).toEqual([])
    })
  }

  for (const mode of [
    "null",
    "undefined",
    "boolean",
    "true",
    "text",
    "whitespace",
    "array",
    "fragment",
    "zero",
    "rendered-empty"
  ]) {
    test(`${raw ? "frame" : "chart"} callback result ${mode} follows the content contract`, async ({
      page
    }) => {
      await page.goto(
        `/network-custom-layout-examples/?zoom-test&tooltip=${mode}${raw ? "&raw-tooltip" : ""}`
      )
      const frame = page.locator(".stream-network-frame")
      await expect(page.getByLabel("Draft", { exact: true })).toBeVisible()
      const bounds = (await frame.boundingBox())!
      await page.mouse.move(bounds.x + 190, bounds.y + 140)
      await expect(page.getByTestId("zoom-hover")).toHaveText("a")
      const tooltip = frame.locator(".stream-network-tooltip")
      if (mode === "zero") {
        await expect(tooltip).toHaveText("0")
        await expect(frame.locator(".semiotic-tooltip")).toHaveCount(1)
      } else if (mode === "rendered-empty") {
        // A wrapper that renders nothing is not empty to the pre-render check,
        // so the slot stays mounted, but it paints no box.
        await expect(tooltip).toHaveText("")
        await expect(frame.locator(".semiotic-tooltip")).toHaveCount(0)
        await expect(tooltip).toHaveCSS("background-color", "rgba(0, 0, 0, 0)")
        await expect(tooltip).toHaveCSS("padding", "0px")
      } else {
        await expect(tooltip).toHaveCount(0)
      }
    })
  }
}
