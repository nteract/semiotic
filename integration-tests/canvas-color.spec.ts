import { test, expect } from "@playwright/test"
import { build } from "esbuild"

test("CSS Color 4 gradient colors retain their RGB even at zero and low alpha", async ({ page }) => {
  const bundle = await build({
    entryPoints: ["src/components/stream/renderers/colorUtils.ts"],
    bundle: true,
    write: false,
    format: "iife",
    globalName: "colorUtils",
  })
  await page.addScriptTag({ content: bundle.outputFiles[0].text })
  const result = await page.evaluate(() => {
    const { parseCanvasColor } = (window as unknown as {
      colorUtils: typeof import("../src/components/stream/renderers/colorUtils")
    }).colorUtils
    const ctx = document.createElement("canvas").getContext("2d")!
    ctx.fillStyle = "#abcdef"
    const colors = ["", " / 0", " / .001", " / .01", " / .5"].map(
      alpha => parseCanvasColor(ctx, "oklch(65% .15 30" + alpha + ")")
    )
    const dark = parseCanvasColor(ctx, "rgb(1 2 3)")
    return { colors, dark, fill: ctx.fillStyle }
  })
  // Allow browser rounding without accepting the fallback blue or black.
  expect(result.colors[0][0]).toBeGreaterThan(210)
  for (const color of result.colors) expect(color).toEqual(result.colors[0])
  expect(result.dark).toEqual([1, 2, 3])
  expect(result.fill).toBe("#abcdef")
})
