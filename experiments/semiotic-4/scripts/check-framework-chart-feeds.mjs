import { readingButton } from "./table-reading.mjs"
// Build isolated consumers from packed adapters and exercise each public handle.
import { hoverCanvasReading } from "./canvas-mark-check.mjs"
import assert from "node:assert/strict"
import { cp, mkdtemp, readFile, rm } from "node:fs/promises"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { buildFrameworkConsumer, packPackage } from "./build-framework-consumer.mjs"
import { serve } from "./serve-consumer.mjs"
import { checkShipments, writeShipments, upgradeShipments, buildDomShipments } from "./shipment-review.mjs"
import { checkGallery, writeGallery } from "./consumer-gallery.mjs"

const { chromium, expect } = createRequire(import.meta.url)("@playwright/test")
const experiment = fileURLToPath(new URL("../", import.meta.url))
const work = await mkdtemp(join(tmpdir(), "semiotic-chart-adapters-"))
// The six charts that take a pushed reading. The bump chart beside them is checked on its own.
const counted = '[data-semiotic-chart]:not([data-semiotic-chart="bump"])'

/**
 * Replace every chart's data while each request arrives as a new object that
 * says the same thing. A chart that can take new data keeps its element, so
 * the reader's table, focus and tooltip survive the re-render.
 */
async function replaceReadings(page) {
  const inPlace = ["histogram", "heatmap", "line", "connected-scatterplot", "scatterplot", "waterfall"]
  const tables = kinds => page.evaluate(kinds => kinds.map(kind => {
    const table = document.querySelector('[data-semiotic-chart="' + kind + '"] table')
    if (!table) return kind + ": no table"
    if (table.keptByCheck) return kind + ": kept"
    table.keptByCheck = true
    return kind + ": new"
  }), kinds)
  assert.deepEqual(await tables(inPlace), inPlace.map(kind => kind + ": new"))
  await page.getByRole("button", { name: "Replace readings" }).click()
  const named = (chart, id) => chart.locator("tbody tr").filter({ has: readingButton(page, id) })
  for (const family of ["line", "connected-scatterplot", "scatterplot"]) {
    const chart = page.locator('[data-semiotic-chart="' + family + '"]')
    await expect(chart.locator("tbody tr")).toHaveCount(3)
    await expect(named(chart, "C")).toHaveCount(0)
    const row = named(chart, "D")
    await expect(row.getByRole("cell", { name: "40", exact: true })).toBeVisible()
    await expect(row.getByRole("cell", { name: "5", exact: true })).toBeVisible()
  }
  const waterfall = page.locator('[data-semiotic-chart="waterfall"]')
  await expect(waterfall.locator("tbody tr")).toHaveCount(3)
  await expect(waterfall.locator('tbody tr[data-source-id="D"]')).toHaveCount(1)
  await expect(waterfall.locator('tbody tr[data-source-id="C"]')).toHaveCount(0)
  await expect(page.locator('[data-semiotic-chart="histogram"] tbody tr').filter({ hasText: "[4, 5)" })).toHaveCount(1)
  await expect(page.locator('[data-semiotic-chart="histogram"] tbody tr').filter({ hasText: "[3, 4)" })).toHaveCount(0)
  assert.deepEqual(await tables(inPlace), inPlace.map(kind => kind + ": kept"), "replaced data reaches the mounted chart")
  await expect(page.locator(counted + " table")).toHaveCount(6)
  await expect(page.getByText("Mounted 6", { exact: true })).toBeVisible()
}

/**
 * A chart the registry adds, with a tooltip function written inline and a
 * listener that re-renders the page with what the reader chose. The chart
 * words its tooltip with that function and stays mounted when it is told.
 */
async function chooseRank(page, kind) {
  const bump = page.locator('[data-semiotic-chart="bump"]')
  await expect(bump.locator("tbody tr")).toHaveCount(4)
  await expect(page.locator("[data-chosen]")).toHaveText("none")
  await page.evaluate(() => { document.querySelector('[data-semiotic-chart="bump"] table').keptByCheck = true })
  await bump.getByRole("group", { name: "Ranks" }).focus()
  await page.keyboard.press("Home")
  await expect(bump.getByRole("tooltip")).toContainText("Reading: A · morning")
  await page.keyboard.press("Enter")
  await expect(page.locator("[data-chosen]")).toHaveText("A · morning · rank 2")
  assert.equal(await page.evaluate(() => document.querySelector('[data-semiotic-chart="bump"] table')?.keptByCheck), true,
    kind + " keeps the chart it re-rendered with a new tooltip function")
  await page.keyboard.press("Escape")
  await expect(bump.getByRole("tooltip")).toBeHidden()
}

async function check(browser, app, kind) {
  const html = await readFile(join(app, "index.html"), "utf8")
  for (const chart of ["histogram", "heatmap", "line", "connected-scatterplot", "scatterplot", "waterfall", "bump"]) {
    assert(html.includes('data-semiotic-chart="' + chart + '"'), kind + " server placeholder for " + chart)
  }
  const server = await serve(app)
  const page = await browser.newPage()
  const errors = []
  page.on("pageerror", error => errors.push(error.message))
  page.on("console", msg => { if (/hydration|NG05\d{2}/i.test(msg.text()) && ["warning", "error"].includes(msg.type())) errors.push(msg.text()) })
  let resume
  const gate = new Promise(resolve => { resume = resolve })
  // A render loop can starve even page.evaluate(). Close the page from the
  // driver so the failing framework is reported before the CI job times out.
  let timedOut = false
  const deadline = setTimeout(() => {
    timedOut = true
    void page.close().catch(() => {})
  }, 90000)
  try {
    await page.route("**/*.wasm", async route => { await gate; await route.continue().catch(() => {}) })
    const request = page.waitForRequest("**/*.wasm")
    await page.goto(server.url, { waitUntil: "domcontentloaded" })
    await request
    await page.getByRole("button", {name: "Hide charts"}).click()
    await expect(page.locator("[data-semiotic-chart]")).toHaveCount(0)
    await page.getByRole("button", {name: "Show charts"}).click()
    resume()
    await expect(page.locator(counted + " table")).toHaveCount(6)
    await expect(page.getByText("Mounted 6", {exact:true})).toBeVisible()
    const waterfall = page.locator('[data-semiotic-chart="waterfall"]')
    await expect(waterfall.locator("tbody tr")).toHaveCount(2)
    await page.getByRole("button", {name: "Push reading"}).click()
    await expect(page.locator("output")).toHaveText("Updated 6")
    await expect(waterfall.locator("tbody tr")).toHaveCount(3)
    for (const family of ["line", "connected-scatterplot", "scatterplot"]) {
      const chart = page.locator('[data-semiotic-chart="' + family + '"]')
      await expect(chart.locator("tbody tr")).toHaveCount(3)
      const row = chart.locator("tbody tr").filter({ hasText: "C" })
      await expect(row.getByRole("cell", { name: "30", exact: true })).toBeVisible()
      await expect(row.getByRole("cell", { name: "4", exact: true })).toBeVisible()
    }
    const connected = page.locator('[data-semiotic-chart="connected-scatterplot"]')
    await hoverCanvasReading(connected, /C.*4.*30/)
    await page.getByRole("heading").hover()
    await expect(connected.getByRole("tooltip")).toBeHidden()
    await hoverCanvasReading(waterfall, /C.*change 3/)
    await expect(waterfall.getByRole("tooltip")).toContainText(/C.*change 3/)
    await page.getByRole("heading").hover()
    await expect(waterfall.getByRole("tooltip")).toBeHidden()
    await replaceReadings(page)
    await chooseRank(page, kind)
    const line = page.locator('[data-semiotic-chart="line"]')
    await expect(line.locator("canvas")).toBeVisible()
    await line.locator('[role="group"][tabindex="0"]').focus()
    await page.keyboard.press("End")
    await expect(line.getByRole("tooltip")).toContainText("D")
    await page.keyboard.press("Escape")
    const scatter = page.locator('[data-semiotic-chart="scatterplot"]')
    await expect(scatter.locator("[data-scatter-plot] > canvas")).toBeVisible()
    const toggle = page.getByRole("button", { name: "Switch renderer" })
    await toggle.click()
    await expect(scatter.locator('svg circle[data-source-id="D"]')).toBeVisible()
    const path = connected.locator('svg circle[data-source-id]')
    await expect(path).toHaveCount(3)
    const positions = await path.evaluateAll(dots => dots.map(dot => [dot.dataset.sourceId, Number(dot.getAttribute("cx"))]))
    assert.deepEqual(positions.map(([id]) => id), ["A", "B", "D"])
    assert(positions[2][1] < positions[0][1] && positions[0][1] < positions[1][1], "The path doubles back")
    await path.last().hover()
    await expect(connected.getByRole("tooltip")).toContainText("D")
    await page.getByRole("heading").hover()
    await expect(connected.getByRole("tooltip")).toBeHidden()
    await expect(line.locator('svg circle[data-source-id="D"]')).toBeVisible()
    for (const kind of ["histogram", "heatmap", "waterfall"])
      await expect(page.locator('[data-semiotic-chart="' + kind + '"] svg rect[data-source-id]').first()).toBeVisible()
    await toggle.click()
    await expect(scatter.locator("[data-scatter-plot] > canvas")).toBeVisible()
    await expect(line.locator("canvas")).toBeVisible()
    await expect(page.locator(counted + " canvas")).toHaveCount(6)
    await expect(readingButton(scatter, "D")).toBeVisible()
    await page.getByRole("button", { name: "Hide charts" }).click()
    await page.getByRole("button", { name: "Push reading" }).click()
    await expect(page.locator("output")).toHaveText("Updated 0")
    assert.deepEqual(errors, [], kind)
  } catch (failure) {
    if (timedOut) throw Error(kind + " chart consumer was unresponsive for 90 seconds", { cause: failure })
    const alerts = await page.getByRole("alert").evaluateAll(nodes => nodes.map(node => [node.closest("[data-semiotic-chart]")?.getAttribute("data-semiotic-chart"), node.textContent])).catch(() => [])
    console.error(kind, { alerts, errors })
    throw failure
  } finally {
    clearTimeout(deadline)
    resume()
    await page.close()
    await server.close()
  }
}

let browser
try {
  // The hosts depend on the package they share. Packed beside them, it is installed with them.
  packPackage(join(experiment, "packages/host-core"), work)
  const scatter = packPackage(join(experiment, "packages/browser"), work)
  const staticTarball = packPackage(join(experiment, "packages/static-host"), work)
  const feedsTarball = packPackage(join(experiment, "packages/layout-feed"), work)
  const fixtures = join(experiment, "examples/frameworks/feeds")
  browser = await chromium.launch()
  for (const kind of ["react", "vue", "angular"]) {
    const { app, rebuild } = await buildFrameworkConsumer(kind, experiment, work, scatter, {
      staticTarball, feedsTarball, title: "Chart updates",
      upgrade: kind === "react" ? undefined : upgradeShipments,
      async prepare(app, framework) {
        await cp(join(fixtures, framework), app, { recursive: true })
        await cp(join(fixtures, "readings.ts"), join(app, "readings.ts"))
      },
    })
    await check(browser, app, kind)
    await checkGallery(browser, await rebuild(writeGallery), kind, experiment)
    if (kind !== "react") {
      const directory = join(experiment, "target/shipment-review", kind)
      await cp(await rebuild(writeShipments), directory, { recursive: true })
      await checkShipments(browser, directory)
    }
    console.log(kind + " hydrated, pushed, replaced in place and disposed histogram, heatmap, line, connected scatterplot, scatterplot and waterfall charts, and kept a bump chart through its inline tooltip and state listener.")
  }
  await buildDomShipments(browser, experiment, work, feedsTarball)
} finally {
  if (browser) await browser.close()
  await rm(work, { recursive: true, force: true })
}
