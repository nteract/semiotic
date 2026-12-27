import { archiveOnly } from "../docs/src/v4/archive.js"
import { hoverCanvasReading } from "../experiments/semiotic-4/scripts/canvas-mark-check.mjs"
import assert from "node:assert/strict"
import { once } from "node:events"
import { createReadStream } from "node:fs"
import { stat } from "node:fs/promises"
import { createServer } from "node:http"
import { extname, join, resolve, sep } from "node:path"
import { fileURLToPath } from "node:url"
import { chromium, expect } from "@playwright/test"
import { blogEntriesMeta } from "../docs/src/blog/entries-meta.js"
import {
  chartRedirects,
  pages,
  playgroundRedirects,
  sections
} from "../docs/src/v4/catalog.js"
import { publishedHref } from "../docs/src/v4/pagesPaths.js"

const directory = fileURLToPath(
  new URL("../experiments/semiotic-4/target/pages/", import.meta.url)
)
const types = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".txt": "text/plain",
  ".svg": "image/svg+xml",
  ".json": "application/json",
  ".wasm": "application/wasm",
  ".png": "image/png",
  ".ttf": "font/ttf"
}
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://localhost")
    let file = resolve(directory, "." + decodeURIComponent(url.pathname))
    if (!file.startsWith(resolve(directory) + sep)) throw Error("Outside site")
    if ((await stat(file)).isDirectory()) {
      if (!url.pathname.endsWith("/")) {
        res.writeHead(301, { location: url.pathname + "/" + url.search }).end()
        return
      }
      file = join(file, "index.html")
    }
    const info = await stat(file)
    if (!info.isFile()) throw Error("Not a file")
    res.writeHead(200, {
      "content-type": types[extname(file)] ?? "application/octet-stream"
    })
    if (req.method === "HEAD") res.end()
    else createReadStream(file).pipe(res)
  } catch {
    res.writeHead(404).end()
  }
})
server.listen(0, "127.0.0.1")
await once(server, "listening")
const origin = "http://127.0.0.1:" + server.address().port
let browser
try {
  const routes = new Set([
    "/",
    ...pages.map((p) => p.path),
    ...sections.map((p) => p.path),
    ...Object.keys(chartRedirects),
    ...Object.keys(playgroundRedirects),
    ...blogEntriesMeta.map((p) => "/blog/" + p.slug)
  ])
  for (const path of archiveOnly) {
    assert.equal((await fetch(origin + publishedHref(path))).status, 404, "Unexpected archived route " + path)
  }
  for (const route of routes) {
    const response = await fetch(origin + publishedHref(route))
    assert.equal(response.status, 200, route)
    assert.match(await response.text(), /<noscript><main><h1>.+?<\/h1>/, route)
  }
  assert.equal((await fetch(origin + "/v4/unknown-handbook-page")).status, 404)
  const index = await (await fetch(origin + "/v4/llms.txt")).text()
  assert.match(index, /\[Quickstart\]\(\/v4\/quickstart\)/)
  assert.match(index, /\[Line Chart\]\(\/v4\/charts\/line-chart\)/i)
  assert.match(index, /\[Original Semiotic 3 index\]\(\/llms.txt\)/)
  assert(index.includes("](/v4/chart-report.json)"))
  const full = await (await fetch(origin + "/v4/llms-full.txt")).text()
  assert.ok(full.includes("semanticScene("))
  assert.ok(!full.includes("](/v4/v4/reference/"))
  const linked = new Set(
    [...full.matchAll(/\]\((\/v4\/[^()\s]*)\)/g)].map(
      (match) => match[1].split(/[?#]/)[0]
    )
  )
  for (const path of linked)
    assert.equal(
      (await fetch(origin + path, { method: "HEAD" })).status,
      200,
      path
    )

  browser = await chromium.launch()
  const page = await browser.newPage()
  const failures = []
  page.on("pageerror", (e) => failures.push(e.message))
  page.on("response", (r) => {
    if (r.url().startsWith(origin) && r.status() >= 400)
      failures.push(`${r.status()} ${r.url()}`)
  })
  await page.goto(origin + "/v4/examples/runtime-dashboard/?runtime=svelte")
  await expect(page.locator(".rt-grid")).toHaveAttribute("data-ready", "true")
  await page.locator("[data-runtime=python]").click()
  await expect(page.locator(".rt-grid img")).toHaveCount(3)
  await page.getByRole("link", { name: /Build an adapter/ }).click()
  await expect(page).toHaveURL(/\/v4\/reference\/adapters\/?$/)
  await expect(page.locator(".rt-compare img")).toHaveCount(1)
  await page.evaluate(() => sessionStorage.removeItem("handbook-runtime"))
  await page.goto(origin + "/v4/report-card/?chart=line-chart&group=intent")
  await expect(page.locator(".cr-report")).toContainText("suggestChartViews")
  await expect(page.getByRole("link", { name: "Download JSON" })).toHaveAttribute("href", "/v4/chart-report.json")
  await page.getByRole("link", { name: "Open handbook entry" }).click()
  await expect(page).toHaveURL(/\/v4\/charts\/line-chart\/?$/)
  await page.locator(".hb-notice").getByRole("link", { name: "Chart report card" }).click()
  await expect(page.locator(".cr-report")).toContainText("mountLine")
  await page.goto(origin + "/v4/catalog/examples/")
  await page.locator(".hb-stacks").click()
  await expect(page).toHaveURL(/\/v4\/examples\/what-the-stacks-forgot\/?$/)
  await page.reload()
  await expect(page.locator(".stk-plot rect[data-mark]")).toHaveCount(4)
  await page.locator(".stk a", { hasText: "Explore other chart metaphors" }).click()
  await expect(page.locator(".ma-heat rect[data-source-id]")).toHaveCount(4)
  await page.locator(".ma").getByRole("link", { name: "What the stacks forgot" }).click()
  await expect(page.locator(".stk-plot")).toBeVisible()
  await page.goto(origin + "/v4/catalog/examples/")
  await page.locator(".hb-ferry").click()
  await expect(page).toHaveURL(/\/v4\/examples\/the-ferry-paradox\/?$/)
  await page.reload()
  await expect(page.locator(".fry-plot [data-reading]")).toHaveCount(10)
  await page.locator(".fry-action").click()
  await expect(page.locator(".fry-scale")).toContainText("Gull 77.5%")
  await page.goto(origin + "/v4/catalog/examples/")
  await page.locator(".hb-orchard").click()
  await expect(page).toHaveURL(/\/v4\/examples\/learning-hierarchy\/?$/)
  await page.reload()
  await expect(page.locator(".orch-lesson [data-reading]")).toHaveCount(9)
  await page.goto(origin + "/v4/catalog/examples/")
  await page.locator(".hb-featured-example").filter({ hasText: "What’s a question worth?" }).click()
  await expect(page).toHaveURL(/\/v4\/examples\/chart-choice\/?$/)
  await page.reload()
  await page.locator(".choice-score summary").click()
  await expect(page.locator(".choice-score p").first()).toBeVisible()
  await expect(page.locator(".choice-score")).toContainText("up to 4 points")
  await page.locator(".choice-prompt button").first().click()
  await expect(page.locator(".choice-report h2")).toHaveText("Connected scatterplot")
  await expect(page.locator(".choice-report circle[data-source-id]")).toHaveCount(14)
  await page.goto(origin + "/v4/")
  await page
    .getByRole("navigation", { name: "Handbook navigation" })
    .getByRole("link", { name: "Quickstart", exact: true })
    .first()
    .click()
  await expect(page).toHaveURL(/\/v4\/quickstart\/?$/)
  await page
    .getByRole("link", { name: /keyboard navigation, page statistics/ })
    .click()
  await expect(page).toHaveURL(/\/v4\/reference\/semantic-scene\/?$/)
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    /Accessible tables, keyboard navigation and render evidence/
  )
  await page.reload()
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    /Accessible tables, keyboard navigation and render evidence/
  )
  await page.goBack()
  await expect(page).toHaveURL(/\/v4\/quickstart\/?$/)
  const archived = page
    .getByRole("link", { name: "Semiotic 3 docs", exact: true })
    .first()
  await expect(archived).toHaveAttribute("href", "/")
  await page.goto(origin + "/v4/frame-components/")
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Semiotic 3 frame components"
  )
  await page
    .getByRole("link", { name: "explore the Semiotic 4 frame vocabulary" })
    .click()
  await expect(page).toHaveURL(/\/v4\/frames\/?$/)
  await page.goto(origin + "/v4/charts/connected-scatterplot/")
  const inventory = page.getByRole("region", { name: "Shop inventory example" })
  await hoverCanvasReading(inventory,/Wednesday/)
  await expect(inventory.getByRole("tooltip")).toHaveText("Wednesday · Stock on hand: 30 · Orders filled: 26")
  await inventory.getByRole("button", { name: "Push Thursday" }).click()
  await hoverCanvasReading(inventory,/Thursday/)
  await expect(inventory.locator('tbody tr').filter({hasText:"Monday"})).toHaveCount(0)
  await page.goto(origin + "/v4/reference/chart-communication/")
  const example = page.getByRole("region", { name: "Chart answer example" })
  const answerText = example.getByLabel("Answer text")
  const derived = example.getByRole("group", { name: "Derived answer chart" })
  await expect(answerText).toHaveText("Orders: Opening (12) > Noon (7).")
  await expect(derived.locator("tbody tr")).toHaveCount(2)
  await example.getByRole("button", { name: "Push closing reading" }).click()
  await expect(answerText).toHaveText("Orders: Opening (12) < Closing (19).")
  await expect(example).toContainText("Revision 1 cites Opening (row 1), Closing (row 4)")
  await example.getByLabel("Question").selectOption("extreme")
  await expect(answerText).toHaveText("Maximum Orders among plotted numeric rows: 19 (Closing).")
  await expect(derived.locator("tbody tr")).toHaveCount(1)
  await example.getByRole("button", { name: "Inspect Closing" }).click()
  const citedChart = example.getByRole("group", { name: "Source chart" })
  await expect(citedChart.locator('canvas').locator('xpath=ancestor::*[@tabindex="0"][1]')).toBeFocused()
  await expect(citedChart.getByRole("tooltip")).toContainText("19")
  await page.keyboard.press("Escape")
  await expect(citedChart.getByRole("tooltip")).toBeHidden()
  await page.goto(origin + "/v4/charts/histogram/")
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Histogram")
  await expect(
    page.getByRole("link", { name: /Semiotic 3 histogram reference/i })
  ).toHaveAttribute("href", "/charts/histogram")
  await page
    .getByRole("link", { name: "Try initial data and pushes in v4" })
    .first()
    .click()
  await expect(page).toHaveURL(/\/v4\/examples\/chart-updates\/index.html/)
  await page.getByRole("button", { name: "Push three readings" }).click()
  await expect(page.locator("#status")).toContainText("8 observations supplied")
  assert.deepEqual(failures, [])
  console.log(
    `Verified ${routes.size} handbook routes on a file-only HTTP server, both machine indexes, stable edition links, reload/back navigation and a working push example.`
  )
} finally {
  await browser?.close()
  server.closeAllConnections()
  server.close()
}
