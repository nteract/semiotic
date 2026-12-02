import assert from "node:assert/strict"
import { chromium } from "playwright"

const origin = process.argv[2] || "http://127.0.0.1:4185"
async function verifyPhoneWidths(page) {
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 800 })
    const layout = await page.evaluate(() => ({
      document: document.body.scrollWidth,
      header: document.querySelector(".hb-bar").scrollWidth,
      viewport: innerWidth
    }))
    assert.ok(
      layout.header <= width && layout.document <= width + 1,
      `Overflow at ${page.url()}: ${JSON.stringify(layout)}`
    )
  }
}

const browser = await chromium.launch()
try {
  const page = await browser.newPage({
    baseURL: origin,
    viewport: { width: 1320, height: 900 }
  })
  const errors = []
  page.on("pageerror", (error) => errors.push(error.message))
  await page.goto("/")
  await page.getByRole("heading", { name: /the chart handbook/i }).waitFor()
  await page.getByRole("link", { name: /Network Relationships, flows/ }).click()
  await page.waitForURL("**/catalog/charts?family=network")
  const filter = page.getByRole("searchbox", { name: "Filter by name" })
  await filter.fill("chord")
  await page
    .getByRole("link", { name: /Chord Diagram.*Partial in v4/i })
    .click()
  await page
    .getByRole("heading", { name: "ChordDiagram", exact: true })
    .first()
    .waitFor()
  assert.match(
    await page
      .getByRole("complementary", { name: "Version support" })
      .innerText(),
    /Partial in v4[\s\S]*Available in v4[\s\S]*Still in v3/
  )
  await page.goBack()
  assert.equal(await filter.inputValue(), "chord")
  await filter.fill("no such chart")
  await page.getByRole("button", { name: "Clear filters" }).click()
  await page.waitForURL("**/catalog/charts")
  await page.getByLabel("Filter by v4 support").selectOption("planned")
  const onlyV3 = page.locator(".hb-directory-list a")
  await onlyV3.first().waitFor()
  await page.waitForURL("**/catalog/charts?status=planned")
  assert.ok((await onlyV3.count()) > 0)
  assert.ok(
    (await onlyV3.allTextContents()).every((text) => text.includes("V3 only"))
  )
  await page.keyboard.press("Control+k")
  const search = page.getByRole("dialog", { name: "Search documentation" })
  await search.getByRole("searchbox").fill("axis tick labels")
  await search.getByRole("searchbox").press("ArrowDown")
  await page.keyboard.press("Enter")
  await page.waitForURL("**/v4/reference/axis-labels")
  await page
    .getByRole("heading", { name: "Axis tick labels", exact: true })
    .waitFor()
  await page.goto("/v4/status")
  assert.match(
    await page.locator(".hb-deck").innerText(),
    /Of 64 chart types documented in Semiotic 3, \d+ have a partial v4 implementation/
  )
  await page.goto("/catalog/examples")
  const image = page.locator(".hb-gallery-grid img").first()
  await image.scrollIntoViewIfNeeded()
  await page.waitForFunction(
    (el) => el.complete && el.naturalWidth > 0,
    await image.elementHandle()
  )
  await page.setViewportSize({ width: 390, height: 800 })
  await page.getByRole("button", { name: "Open navigation" }).click()
  await page
    .getByRole("dialog", { name: "Navigation menu" })
    .getByRole("link", { name: "Quickstart" })
    .click()
  await page.getByRole("heading", { name: "Build your first chart" }).waitFor()
  assert.equal(await page.getByRole("dialog").count(), 0)
  await page.getByText("5 readings in view", { exact: true }).waitFor()
  await verifyPhoneWidths(page)
  await page.goto("/features/axes")
  await page
    .getByRole("heading", { name: "Axes", exact: true })
    .first()
    .waitFor()
  await page.locator(".axis-font-size-example").waitFor({ state: "attached" })
  await verifyPhoneWidths(page)
  await page.goto("/blog/minards-march")
  await page
    .locator(".blog-article .stream-geo-frame")
    .first()
    .waitFor({ state: "attached" })
  await verifyPhoneWidths(page)
  await page.getByRole("button", { name: "Switch to dark theme" }).click()
  await page.reload()
  await page.getByRole("button", { name: "Switch to light theme" }).waitFor()
  await page.getByRole("button", { name: "Search documentation" }).click()
  await page.keyboard.press("Escape")
  assert.equal(await page.getByRole("dialog").count(), 0)
  assert.deepEqual(errors, [])
  console.log(
    "Handbook folders, support filters, history, keyboard search, gallery, phone navigation, responsive archives and theme passed."
  )
} finally {
  await browser.close()
}
