import assert from "node:assert/strict"
import { chromium } from "playwright"
import { expect } from "@playwright/test"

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

async function hoverShipmentMark(page, plot, type, id) {
  const mark = plot.locator(`[data-type="${type}"][data-id="${id}"]`)
  await mark.scrollIntoViewIfNeeded()
  // A chord arc's bounding box can contain several other marks.
  const hit = await mark.evaluate((group) => {
    const box = group.getBoundingClientRect()
    for (let y = box.top + 0.5; y < box.bottom; y += 1.5) {
      for (let x = box.left + 0.5; x < box.right; x += 1.5) {
        if (group.contains(document.elementFromPoint(x, y))) return { x, y }
      }
    }
  })
  assert.ok(hit, `No painted point found on ${id}`)
  await page.mouse.move(hit.x, hit.y)
  return plot.getByRole("tooltip")
}

async function verifyShipmentComparison(page) {
  const summary = page.getByText("Compare the same shipments in two charts", {
    exact: true
  })
  const demo = page.getByRole("region", { name: "Shipment comparison" })
  await expect(demo).toHaveCount(0)
  await summary.click()
  const sankey = demo.getByRole("figure", { name: "Circular Sankey" })
  const chord = demo.getByRole("figure", { name: "Chord diagram" })
  const totals = demo.getByRole("status", { name: "Location totals" })
  await expect(totals).toHaveText("Depot received 2 crates and sent 13.")
  for (const plot of [sankey, chord]) {
    const tip = await hoverShipmentMark(page, plot, "node", "north")
    await expect(tip).toContainText(/North shop.*Incoming · 8.*Outgoing · 2/s)
    await expect(totals).toHaveText("North shop received 8 crates and sent 2.")
    for (const view of [sankey, chord]) {
      await expect(
        view.locator('[data-type="node"][data-id="north"]')
      ).toHaveAttribute("aria-pressed", "true")
    }
    const edge = await hoverShipmentMark(page, plot, "edge", "deliver-north")
    await expect(edge).toContainText(/Depot → North shop.*Value · 8/s)
    await page.keyboard.press("Escape")
    await expect(edge).toHaveCount(0)
  }
  await page.setViewportSize({ width: 320, height: 780 })
  await verifyPhoneWidths(page)
  for (const plot of [sankey, chord]) {
    const bounds = await plot
      .locator(".node-label")
      .evaluateAll((labels) =>
        labels.map((label) => label.getBoundingClientRect().toJSON())
      )
    assert.ok(
      bounds.every((a, i) =>
        bounds
          .slice(i + 1)
          .every(
            (b) =>
              a.right <= b.left ||
              b.right <= a.left ||
              a.bottom <= b.top ||
              b.bottom <= a.top
          )
      ),
      "Location labels should stay distinct on a phone"
    )
  }
  const phoneTip = await hoverShipmentMark(page, chord, "node", "returns")
  await expect(phoneTip).toContainText("Returns desk")
  const tipBox = await phoneTip.boundingBox()
  const box = await chord.locator(".hb-shipment-plot").boundingBox()
  assert.ok(
    tipBox.x >= box.x &&
      tipBox.y >= box.y &&
      tipBox.x + tipBox.width <= box.x + box.width + 1 &&
      tipBox.y + tipBox.height <= box.y + box.height + 1
  )
  await page.setViewportSize({ width: 1320, height: 900 })
  await expect(phoneTip).toHaveCount(0)
  const depot = sankey.getByRole("button", { name: /^Depot\./ })
  await depot.focus()
  await page.keyboard.press("Enter")
  await expect(totals).toHaveText("Depot received 2 crates and sent 13.")
  await expect(sankey.getByRole("tooltip")).toContainText("Depot")
  await demo.getByRole("combobox", { name: "Location" }).selectOption("south")
  await expect(totals).toHaveText("South shop received 5 crates and sent 1.")
  await expect(depot).toHaveAttribute("aria-pressed", "false")
  await summary.click()
  await expect(demo).toHaveCount(0)
}

async function verifyFrames(page) {
  await page.getByRole("link", { name: "Explore charts by frame" }).click()
  await page.waitForURL("**/v4/frames")
  await verifyShipmentComparison(page)
  const frames = page.getByRole("group", { name: "Choose frames" })
  const results = page.getByRole("list", { name: "Matching chart examples" })
  const via = (slug) => results.locator('a[href="/charts/' + slug + '"]')
  const flows = frames.getByRole("checkbox", { name: "Flows", exact: true })
  await flows.focus()
  await page.keyboard.press("Space")
  await page.waitForURL("**/v4/frames?frame=flows")
  await expect(flows).toBeChecked()
  await page.getByText("What qualifies a layer?", { exact: true }).click()
  await expect(page.locator(".hb-frame-rules")).toContainText(
    /linked items, link direction, and amount transferred.*also satisfies Connections/is
  )
  await page.getByRole("link", { name: "Trace a weighted transfer" }).click()
  await page.waitForURL(
    "**/v4/frames?frame=connections&frame=flows&scope=layer"
  )
  await via("flow-map").waitFor()
  const sankey = via("process-sankey")
  await expect(sankey).toContainText(/transfers.*Connections.*Flows/is)
  await sankey.click()
  const chartFrames = page.getByRole("navigation", { name: "Chart frames" })
  await chartFrames.getByRole("link", { name: "Flows", exact: true }).waitFor()
  await page.goBack()
  await sankey.waitFor()
  const sameLayer = page.getByRole("radio", { name: "Together on one layer" })
  await expect(sameLayer).toBeChecked()
  await page
    .getByRole("link", { name: "Follow motion into a distribution" })
    .click()
  await via("galton-board-chart").waitFor()
  await expect(via("galton-board-chart")).toContainText(
    /falling beads.*Simulation.*landing bins.*Distributions/is
  )
  await sameLayer.click()
  await page.waitForURL(
    "**/v4/frames?frame=dynamics&frame=distributions&scope=layer"
  )
  await expect(sameLayer).toBeChecked()
  await expect(via("galton-board-chart")).toHaveCount(0)
  await page.reload()
  await expect(sameLayer).toBeChecked()
  await expect(via("galton-board-chart")).toHaveCount(0)
  await page.getByRole("button", { name: "Clear frames" }).click()
  await page.waitForURL("**/v4/frames")
  await expect(results.getByRole("link")).toHaveCount(64)
  await verifyPhoneWidths(page)
  await page.getByText("Semiotic 3 frame components", { exact: true }).click()
  await page
    .getByRole("link", { name: "StreamNetworkFrame", exact: true })
    .click()
  await page.waitForURL("**/frames/network-frame")
  await page
    .getByRole("navigation", { name: "Related v4 frames" })
    .getByRole("link", { name: "Connections" })
    .click()
  await page.waitForURL("**/v4/frames?frame=connections")
  await expect(
    frames.getByRole("checkbox", { name: "Connections", exact: true })
  ).toBeChecked()
  await page
    .getByRole("link", { name: "Read the frame rules and proofs" })
    .click()
  await page
    .getByRole("heading", {
      name: "Frame membership and proof rules",
      exact: true
    })
    .waitFor()
  await page.setViewportSize({ width: 1320, height: 900 })
  await page.goto("/")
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
  await verifyFrames(page)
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
  await page.getByRole("button", { name: "Search docs" }).click()
  await page.keyboard.press("Escape")
  assert.equal(await page.getByRole("dialog").count(), 0)
  await page.goto("/v4/reference/annotations")
  const demoLink = page.getByRole("link", { name: "Try the streaming annotation example" })
  const [review] = await Promise.all([page.waitForEvent("popup"), demoLink.click()])
  await review.locator('[data-annotation-id="valve"] [data-annotation-label]').waitFor()
  await review.getByRole("button", { name: "Push readings through the label" }).click()
  await expect(review.locator("#message")).toContainText("The note moved")
  await review.close()
  assert.deepEqual(errors, [])
  console.log(
    "Handbook folders, frame and layer intersections, support filters, history, keyboard search, gallery, phone navigation, responsive archives and theme passed."
  )
} finally {
  await browser.close()
}
