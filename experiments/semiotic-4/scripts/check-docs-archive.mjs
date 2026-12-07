import { hoverCanvasMark } from "./canvas-mark-check.mjs"
import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { createRequire } from "node:module"

const { chromium, firefox, webkit, expect } = createRequire(import.meta.url)("@playwright/test")
const engine = process.env.DOCS_BROWSER ?? "chromium"
const browserType = { chromium, firefox, webkit }[engine]
if (!browserType) throw new Error("Unknown docs browser: " + engine)
const origin = process.argv[2] ?? process.env.DOCS_ORIGIN
if (!origin) throw new Error("Pass the origin of the built Semiotic 4 docs")
const browser = await browserType.launch({ headless: true })
const page = await browser.newPage({ baseURL: origin, viewport: { width: 1360, height: 1000 } })
page.setDefaultTimeout(30000)
const failures = []
page.on("pageerror", error => failures.push(error.message))
await page.route("https://fonts.googleapis.com/**", route => route.fulfill({ contentType: "text/css", body: "" }))

async function assertInside(element, parent) {
  const inner = await element.boundingBox()
  const outer = await parent.boundingBox()
  assert.ok(inner && outer, "tooltip and chart must both have visible bounds")
  assert.ok(inner.x >= outer.x - 1 && inner.y >= outer.y - 1, "tooltip must start inside the chart")
  assert.ok(inner.x + inner.width <= outer.x + outer.width + 1 && inner.y + inner.height <= outer.y + outer.height + 1,
    "tooltip must end inside the chart")
}

async function checkQuickstart() {
  await page.goto("/v4/quickstart")
  // Exercise exactly the HTML readers can copy, loading the actual built host and WASM.
  const html = await page.getByRole("region", { name: "Standalone scatterplot HTML" }).locator("code").textContent()
  const standalone = await browser.newPage()
  standalone.on("pageerror", error => failures.push(error.message))
  try {
    await standalone.route("http://chart.test/first-chart.html", route =>
      route.fulfill({contentType:"text/html", body:html}))
    await standalone.route(/^http:\/\/chart\.test\/packages\/browser\/dist\/(?:core\/)?[\w-]+\.(?:js|wasm)$/, async route => {
      const name = new URL(route.request().url()).pathname.slice("/packages/browser/dist/".length)
      const bytes = await readFile(new URL("../packages/browser/dist/" + name, import.meta.url))
      await route.fulfill({ contentType:name.endsWith(".wasm") ? "application/wasm" : "text/javascript", body:bytes })
    })
    await standalone.goto("http://chart.test/first-chart.html")
    await hoverCanvasMark(standalone.locator("[data-scatter-plot] > canvas"), "08:20")
    await standalone.getByRole("button", { name: "Add the 08:50 reading" }).click()
    await expect(standalone.getByRole("cell", { name: "08:50" })).toBeVisible()
  } finally {
    await standalone.close()
  }
  const demo = page.locator(".v4-quickstart-example")
  const plot = demo.locator("[data-scatter-plot]")
  const table = demo.getByRole("table", { name: "Morning cycle counts data" })
  const tooltip = plot.getByRole("tooltip")
  await expect(table.locator("tbody tr")).toHaveCount(5)
  await expect(page.getByRole("main")).toHaveCount(1)
  const canvas = plot.locator("canvas")
  for (const width of [1360, 390]) {
    await page.setViewportSize({ width, height: 1000 })
    await hoverCanvasMark(canvas, "08:20")
    await expect(tooltip).toContainText("08:20")
    await expect(tooltip).toContainText("Riders per 10 minutes: 15")
    await assertInside(tooltip, plot)
    await demo.getByRole("button", { name: "Push next reading" }).hover()
    await expect(tooltip).toBeHidden()
  }
  await plot.focus()
  await plot.press("ArrowRight")
  await expect(tooltip).toBeVisible()
  await plot.press("Escape")
  await expect(tooltip).toBeHidden()
  const push = demo.getByRole("button", { name: "Push next reading" })
  await push.click()
  await expect(table.getByRole("cell", { name: "08:50" })).toBeVisible()
  await push.click()
  await expect(table.locator("tbody tr")).toHaveCount(6)
  await expect(table.getByRole("cell", { name: "08:00" })).toHaveCount(0)
  await demo.getByRole("button", { name: "Reset readings" }).click()
  await expect(table.locator("tbody tr")).toHaveCount(5)
  await expect(table.getByRole("cell", { name: "08:00" })).toBeVisible()
}

async function assertEdgeHover(frame) {
  const tooltip = frame.getByRole("tooltip")
  const edge = frame.locator('[data-testid="zoom-connections"] path').first()
  const point = await edge.evaluate(path => {
    const middle = path.getPointAtLength(path.getTotalLength() / 2)
    const at = new DOMPoint(middle.x, middle.y).matrixTransform(path.getScreenCTM())
    return { x: at.x, y: at.y }
  })
  await page.mouse.move(point.x, point.y)
  await expect(tooltip).toContainText("Orders: Source → Validate")
  await expect(tooltip).toContainText("24,816 rows sent")
  await assertInside(tooltip, frame)
  await page.mouse.move(0, 0)
  await expect(tooltip).toBeHidden()
}

async function checkNetworkExample() {
  await page.setViewportSize({ width: 1360, height: 1000 })
  await page.goto("/examples/pipeline-explorer")
  const frame = page.locator(".stream-network-frame")
  await expect(page.locator(".examples-top-bar")).toHaveCount(0)
  await expect(page.getByRole("main")).toHaveCount(1)
  await expect(page.getByTestId("zoom-phase")).toHaveText("Detail ready")
  await frame.scrollIntoViewIfNeeded()
  await assertEdgeHover(frame)
  await page.getByRole("button", { name: "Zoom out", exact: true }).click()
  await expect(page.getByLabel("Zoom level")).toHaveText("50%")
  await expect(page.getByTestId("zoom-phase")).toHaveText("Detail ready")
  await frame.scrollIntoViewIfNeeded()
  await assertEdgeHover(frame)
  await page.getByLabel("Inspect a step").selectOption("step-0")
  await page.getByRole("button", { name: "Focus step", exact: true }).click()
  await expect(page.getByLabel("Zoom level")).toHaveText("100%")
  await expect(page.getByTestId("zoom-phase")).toHaveText("Detail ready")
  await frame.scrollIntoViewIfNeeded()
  await assertEdgeHover(frame)
  await page.setViewportSize({ width: 910, height: 900 })
  await page.getByRole("button", { name: "Reset", exact: true }).click()
  await expect(page.getByTestId("zoom-phase")).toHaveText("Detail ready")
  await frame.scrollIntoViewIfNeeded()
  await assertEdgeHover(frame)
}

async function checkArchiveNavigation() {
  await page.goto("/charts/scatterplot#hover-radius")
  const section = page.getByRole("heading", { name: "Custom Hover Radius", exact: true })
  await expect(page).toHaveURL(new URL("/v3/charts/scatterplot#hover-radius", origin).href)
  await expect(section).toBeInViewport()
  await expect(page.getByRole("heading", { name: "Scatterplot", exact: true }).first()).toBeVisible()
  await expect(page.locator(".page-content")).toContainText("hoverRadius")
  await expect(page.getByRole("main")).toHaveCount(1)
  await page.goto("/api/xyframe")
  await expect(page).toHaveURL(/\/frames\/xy-frame\/?$/)
  await expect(page.locator(".page-content")).toBeVisible()
  await page.goBack()
  await expect(page).toHaveURL(new URL("/v3/charts/scatterplot#hover-radius", origin).href)
  await expect(section).toBeInViewport()

  for (const [slug, id, title] of [
    ["line-chart", "multi-line", "Multiple Lines"],
    ["histogram", "fewer-bins", "Fewer Bins"],
    ["heatmap", "color-schemes", "Color Schemes"],
    ["waterfall-chart", "quick-start", "Quick Start"],
    ["realtime-histogram", "streaming-brush", "Streaming Brush with Bin Snapping"],
  ]) {
    const bookmark = "/charts/" + slug + "?edition=reference#" + id
    await page.goto(bookmark)
    await expect(page).toHaveURL(new URL("/v3" + bookmark, origin).href)
    await expect(page.getByRole("heading", { name: title, exact: true })).toBeInViewport()
  }

  await page.goto("/blog/minards-march")
  await expect(page.locator(".blog-article")).toBeVisible()
  await expect(page.locator(".blog-article h1").first()).toBeVisible()
  await expect(page.getByRole("main")).toHaveCount(1)
  await page.goto("/api/typedoc")
  await expect(page.locator(".page-content")).toBeVisible()
  for (const asset of ["/api/api.json", "/api/component-descriptions.json"]) {
    const response = await page.request.get(asset)
    assert.equal(response.status(), 200, asset)
    assert.ok(Object.keys(await response.json()).length, asset)
  }
}

try {
  // Keep the reader's installed v3 theme independent from the handbook.
  await page.addInitScript(() => localStorage.setItem("semiotic-theme", "dark"))
  await checkQuickstart()
  await checkNetworkExample()
  await checkArchiveNavigation()
  await page.goto("/accessibility/navigation")
  await expect(page.locator(".page-content")).toBeVisible()
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light")
  await page.getByRole("button", { name: "Switch to dark theme" }).click()
  await expect(page.locator("html")).toHaveAttribute("data-theme","dark")
  await page.reload()
  await page.getByRole("button", { name: "Switch to light theme" }).click()
  await expect(page.locator("html")).toHaveAttribute("data-theme","light")
  assert.equal(await page.evaluate(() => localStorage.getItem("semiotic-theme")), "dark")
  assert.deepEqual(failures, [], "uncaught browser errors")
  console.log(`Verified v4 native pushes, mark and edge tooltips, resize, keyboard navigation, v3 routes, anchors, blog and API assets in ${engine}.`)
} finally {
  await browser.close()
}
