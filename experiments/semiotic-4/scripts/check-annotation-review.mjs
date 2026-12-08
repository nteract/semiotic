import { hoverCanvasReading } from "./canvas-mark-check.mjs"
import assert from "node:assert/strict"
import { createRequire } from "node:module"
const engine = process.env.ANNOTATION_BROWSER ?? "chromium"
const browser = await createRequire(import.meta.url)("playwright")[
  engine
].launch()
try {
  const page = await browser.newPage({ viewport: { width: 1080, height: 900 } })
  const errors = []
  page.on("pageerror", (e) => errors.push(e.message))
  await page.route(/^https?:/, (r) => r.abort())
  await page.goto(
    new URL("../target/annotations/index.html", import.meta.url).href
  )
  const group = page.locator('[data-annotation-id="valve"]')
  const label = group.locator("[data-annotation-label]")
  await label.waitFor()
  const busy = page.locator("#busy"),
    quiet = page.locator("#quiet")
  const status = page.locator("#message")
  const side = () => group.getAttribute("data-annotation-side")
  assert.match(
    await group.getAttribute("aria-label"),
    /Valve inspected.*Station 50/
  )
  const initial = await side()
  await quiet.click()
  await page.waitForFunction(() =>
    document.querySelector("#message").textContent.includes("stayed")
  )
  assert.equal(await side(), initial)
  await busy.click()
  await page.waitForFunction(() =>
    document.querySelector("#message").textContent.includes("moved")
  )
  assert.notEqual(await side(), initial)
  assert.match(
    await status.innerText(),
    /old box covers [1-3] new reading centers\. The current box covers 0\./
  )
  const ghost = await page.locator("[data-previous-label]").boundingBox()
  const moved = await label.boundingBox()
  const inside = (box, p) =>
    p.x > box.x &&
    p.x < box.x + box.width &&
    p.y > box.y &&
    p.y < box.y + box.height
  const points = []
  for (const id of ["sweep-3","sweep-4","sweep-5"]) {
    const { point } = await hoverCanvasReading(page.locator("#chart"), new RegExp(id), 0, true)
    points.push(point)
  }
  assert.ok(points.some((p) => inside(ghost, p)))
  assert.ok(!points.some((p) => inside(moved, p)))
  const stable = await side()
  await quiet.click()
  await page.waitForFunction(() =>
    document.querySelector("#message").textContent.includes("stayed")
  )
  assert.equal(await side(), stable)
  for (const width of [1080, 420]) {
    await page.setViewportSize({ width, height: 900 })
    const plot = page.locator('#chart [tabindex="0"]').first()
    const tip = page.locator("#chart [role=tooltip]")
    const { point } = await hoverCanvasReading(page.locator("#chart"), /station-50/, 0, true)
    await tip.waitFor()
    assert.match(await tip.innerText(), /station-50.*Station: 50.*Pressure: 50/)
    const b = await tip.boundingBox()
    assert.ok(Math.abs(point.y - (b.y + b.height / 2)) < 70)
    await page.locator("#reset").hover()
    await tip.waitFor({ state: "hidden" })
    await plot.focus()
    await plot.press("Home")
    await tip.waitFor()
    await plot.press("Escape")
    await tip.waitFor({ state: "hidden" })
    await plot.blur()
  }
  await page.locator("#reset").click()
  await page.waitForFunction(() => !document.querySelector("#busy").disabled)
  assert.equal(await page.locator("[data-previous-label]").count(), 0)
  await page.setViewportSize({ width: 1080, height: 900 })
  await page.locator("#allowance").selectOption("600")
  await page.waitForFunction(() =>
    document.querySelector("#message").textContent.includes("Its anchor")
  )
  await busy.click()
  await page.waitForFunction(() => document.querySelector("#busy").disabled)
  assert.match(
    await status.innerText(),
    /stayed.*old box covers [1-3] new reading centers\. The current box covers [1-3]\./
  )
  assert.deepEqual(errors, [])
  console.log(
    engine +
      " verified streaming relocation, stable side, actual painted coverage, resize and mark tooltips"
  )
} finally {
  await browser.close()
}
