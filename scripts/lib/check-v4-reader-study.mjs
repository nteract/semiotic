import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { expect } from "@playwright/test"
import { hoverCanvasReading } from "../../experiments/semiotic-4/scripts/canvas-mark-check.mjs"
import { scoreSession } from "../../experiments/semiotic-4/scripts/score-reader-study.mjs"

export async function verifyReaderStudy(page) {
  const base = "/v4/reference/insights?study="
  const region = page.getByRole("region", { name: "Reading session" })
  const button = name => region.getByRole("button", { name, exact: true })
  const click = name => button(name).click()
  const panels = region.locator(".study-panels")
  const size = page.viewportSize()
  async function start(params) {
    await page.goto(base + params)
    await expect(region.locator("canvas")).toHaveCount(0)
    await region.locator("select").first().selectOption({ index: 1 })
    await region.locator("select").last().selectOption({ index: 2 })
    await region.locator("input").check()
    await click("Begin session")
    await expect(region.locator("h2")).toBeVisible({ timeout: 12000 })
  }
  async function respond(answer) {
    await click(answer)
    await region.getByRole("radio", { name: "4" }).check()
    await click("Continue")
  }
  await page.goto(base + "findings")
  await expect(page.getByRole("alert")).toContainText("invitation")
  await start("findings&slot=1")
  await expect(panels).toContainText("projected")
  await hoverCanvasReading(panels, /Count/)
  await page.setViewportSize({ width: 720, height: 780 })
  await hoverCanvasReading(panels, /Count/)
  await page.setViewportSize(size)
  for (const answer of ["3–4", "6", "7", "Cannot tell from this evidence"]) await respond(answer)
  const file = page.waitForEvent("download")
  await click("Save responses")
  const result = scoreSession(JSON.parse(await readFile(await (await file).path(), "utf8")))
  assert.equal(result.scores.length, 4)
  assert(result.scores.every(s => s.correct && s.confidence === 4))
  await click("Stop and clear")
  await expect(button("Save responses")).toHaveCount(0)
  await start("findings&slot=1&visit=return")
  await expect(panels).not.toContainText("projected")
  await expect(region).toContainText("Days 1–6")
  await start("teaching&slot=2")
  await expect(panels.locator("canvas")).toHaveCount(2)
  await hoverCanvasReading(panels.locator(":scope > div").last(), /Cedar.*East/)
  await start("teaching&slot=0&visit=return")
  await expect(panels.locator("canvas")).toHaveCount(1)
  await respond("Hill")
  await expect(region.getByRole("table")).toContainText("Sand")
  await respond("Lake")
  await respond("Hill")
  await click("Skip extra question")
  await expect(button("Save responses")).toBeVisible()
  await page.emulateMedia({ reducedMotion: "reduce" })
  try {
    await start("motion&slot=1")
    for (const answer of ["10–19", "Unchanged stock", "40–59"]) {
      await click("Play")
      await expect(panels.locator("tbody tr").first()).toBeAttached()
      await click("Pause")
      await expect(button("Play")).toBeVisible()
      await respond(answer)
    }
    await expect(panels.locator("tbody tr")).toHaveCount(7)
    await expect(button("Play")).toHaveCount(0)
    await hoverCanvasReading(panels, /pulse/)
    await respond("0–9")
    await expect(panels.locator("tbody tr")).toHaveCount(16)
    await hoverCanvasReading(panels, /Bronze/)
    await respond("Loss")
    await expect(panels.locator("tbody tr")).toHaveCount(8)
    await hoverCanvasReading(panels, /lot/)
  } finally {
    await page.emulateMedia({ reducedMotion: "no-preference" })
  }
}
