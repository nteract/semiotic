import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { resolve } from "node:path"
import { compileDashboard } from "./build-framework-consumer.mjs"
import { assertBesideTooltip } from "./packed-browser-consumer.mjs"
import { serve } from "./serve-consumer.mjs"

// Replay both delivered URLs without installing packages or rebuilding the artifact.
const args = process.argv.slice(2)
const legacy = args.at(-1) === "--legacy"
if (legacy) args.pop()
const [mode, directory, ...extra] = args
const artifact = mode === "--artifact"
if (extra.length || (artifact ? !directory || legacy : directory || (mode && mode !== "--plain")))
  throw Error("Expected --artifact <extracted-directory>, --plain, or no arguments")
if (!artifact) {
  // Only the disposable app may receive build configuration.
  assert.equal(JSON.parse(await readFile("package.json", "utf8")).name, "regional-upgrade",
    "Run check-v3-upgrade.mjs with the three packed packages")
}
const plain = mode === "--plain"
const app = artifact ? resolve(directory) : plain ? resolve("plain") : await compileDashboard(process.cwd())
const engine = process.env.UPGRADE_BROWSER ?? "chromium"
assert.ok(["chromium", "firefox", "webkit"].includes(engine), "Unknown UPGRADE_BROWSER")
const browser = await createRequire(import.meta.url)("playwright")[engine].launch()
let reports
try {
  const site = await serve(app)
  try {
    // The plain server embeds both native snapshots. Use those same bytes
    // for both clients, including a React page with scripts disabled.
    if (artifact) {
      const source = await browser.newPage({ javaScriptEnabled: false })
      await source.goto(site.url + "plain/")
      reports = JSON.parse(await source.locator("#reports").textContent())
      await source.close()
    } else reports = JSON.parse(await readFile("reports.json", "utf8"))
    await checkClient(site.url, plain)
    if (artifact) await checkClient(site.url + "plain/", true)
  } finally { await site.close() }
} finally { await browser.close() }

async function checkClient(url, plain) {
  const deviceScaleFactor = artifact ? 2 : 1
  const disabled = await browser.newPage({ deviceScaleFactor, javaScriptEnabled: false, viewport: { width: 360, height: 820 } })
  disabled.setDefaultTimeout(8000)
  await disabled.goto(url)
  await checkReport(disabled, "fallback", false)
  assert.ok(await disabled.getByRole("button", { name: "Correct refund" }).isDisabled())
  await checkDownload(disabled, false)
  await disabled.close()

  const page = await browser.newPage({ deviceScaleFactor, viewport: { width: 960, height: 960 } })
  page.setDefaultTimeout(8000)
  const errors = []
  const engines = new Set()
  page.on("response", response => {
    const file = new URL(response.url()).pathname.split("/").at(-1)
    if (file.endsWith(".wasm") && response.ok()) engines.add(file)
  })
  page.on("pageerror", error => errors.push(error.message))
  page.on("console", msg => { if (msg.type() === "error") errors.push(msg.text()) })
  await page.goto(url)
  if (legacy) {
    await page.getByRole("alert").filter({ hasText: "Update the dashboard packages together and reload." }).waitFor()
    await checkReport(page, "fallback", false)
    await checkDownload(page, false)
    assert.ok(await page.getByRole("button", { name: "Correct refund" }).isDisabled())
    assert.equal(await page.locator("[data-static-live] svg, [data-link-highlights]").count(), 0)
    assert.deepEqual(errors, [])
    console.log(engine, plain ? "JavaScript" : "React", "identified the missing linked reading and kept the complete fallback")
    await page.close()
    return
  }
  const wide = await checkReport(page, "live", false)
  assert.ok(engines.has("semiotic_static_wasm.wasm") && engines.has("semiotic_scatter_wasm.wasm"),
    "Both packed engines must load")
  await page.setViewportSize({ width: 360, height: 820 })
  const narrow = await checkReport(page, "live", false)
  assert.ok(narrow.every((width, i) => width < wide[i]))
  // Firefox includes the selection stroke in the bounding box. Compare the plotted center.
  const refundX = () => page.locator('#posted circle[data-source-id="Refund"]').evaluate(point => {
    const { x, width } = point.getBoundingClientRect()
    return x + width / 2
  })
  const before = await refundX()
  const refund = page.locator("#posted tbody button").filter({ hasText: "Refund" })
  const secondDay = page.locator('#daily circle[data-source-id="day-2"]')
  await secondDay.press("Enter")
  await page.locator('#daily tbody button[aria-pressed=true]').filter({ hasText: "day-2" }).waitFor()
  await refund.focus()
  await refund.press("Enter")
  await page.locator('#posted tbody button[aria-pressed=true]').filter({ hasText: "Refund" }).waitFor()
  const south = page.locator('#regional rect[data-source-id="South"]')
  await south.focus()
  await south.press("Enter")
  await page.getByText("Selected region — South").waitFor()
  const correct = page.getByRole("button", { name: "Correct refund" })
  const undo = page.getByRole("button", { name: "Undo correction" })
  await correct.press("Enter")
  await undo.and(page.locator(":enabled:focus")).waitFor()
  await checkReport(page, "live", true)
  assert.ok(await refundX() > before, "The refund moves from March 2 to March 3")
  await checkDownload(page, true)
  await undo.press("Enter")
  await correct.and(page.locator(":enabled:focus")).waitFor()
  await checkReport(page, "live", false, true)
  await checkDownload(page, false)
  assert.ok(Math.abs(await refundX() - before) < 1, "Undo restores the original point")
  assert.deepEqual(errors, [])
  await page.close()
  await checkRecovery(url, "static")
  await checkRecovery(url, "scatter")
  console.log(engine, plain ? "JavaScript" : "React", "dashboard passed server fallback, linked charts, resize, keyboard selection, refund, SVG download, undo and recovery")
}

async function checkReport(page, mode, corrected, selected = corrected) {
  const chart = name => page.locator("#" + name + " [data-static-" + mode + "]")
  const daily = chart("daily"), regional = chart("regional"), posted = chart("posted")
  const rows = root => root.locator("tbody tr").evaluateAll(rows =>
    rows.map(row => Array.from(row.cells, cell => cell.textContent).slice(0, 3)))
  const amounts = corrected ? [41, 63, 53, 145] : [41, 58, 60, 145]
  const totals = corrected ? [["North", 155], ["South", 147]] : [["South", 154], ["North", 150]]
  await page.getByText("Excluded until posted — Pending", { exact: true }).waitFor()
  await page.getByText(corrected ? "Refund of USD 7.00 in South on March 3" : "Refund of USD 5.00 in North on March 2").waitFor()
  await daily.getByText("USD " + amounts[1] + ".00", { exact: true }).first().waitFor()
  await regional.getByText("USD " + totals[0][1] + ".00", { exact: true }).first().waitFor()
  await posted.locator("tbody tr").filter({ hasText: "Refund" }).getByText(corrected ? "-7" : "-5", { exact: true }).waitFor()
  const orders = await rows(posted)
  const server = reports[Number(corrected)]
  assert.deepEqual(orders, server.posted.fallback.rows.map(row => row.map(String)))
  assert.deepEqual(amounts, server.daily.fallback.scene.rows.map(row => row.y))
  assert.deepEqual(totals, server.regional.fallback.scene.rows.map(row => [row.category, row.value]))
  assert.equal(orders.length, 11)
  assert.deepEqual(orders.find(row => row[0] === "Refund"), ["Refund", corrected ? "3" : "2", corrected ? "-7" : "-5"])
  assert.ok(!orders.some(row => row[0] === "Pending") && orders.some(row => row[0] === "Gift" && row[2] === "0"))
  assert.deepEqual(await rows(daily), amounts.map((value, i) => ["day-" + (i + 1), "2026-03-0" + (i + 1), "USD " + value + ".00"]))
  assert.deepEqual(await rows(regional), totals.map(([id, value]) => [id, id, "USD " + value + ".00"]))
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "Report fits the viewport")
  const note = server.daily.fallback.scene.annotations[0]
  assert.equal(note.pointId, corrected ? "day-3" : "day-2")
  assert.ok(["n", "s", "w", "e", "nw", "ne", "sw", "se"].includes(note.side))
  if (mode === "fallback") {
    const image = await daily.locator("img").getAttribute("src")
    assert.ok(decodeURIComponent(image).includes('data-annotation-id="refund-day"'))
    for (const root of [daily, regional, posted]) {
      assert.ok(await root.locator("img").evaluate(img => img.complete && img.naturalWidth > 0))
    }
    return
  }
  const callout = daily.locator('[data-annotation-id="refund-day"]')
  await callout.locator("[data-annotation-subject]").waitFor()
  assert.equal(await callout.count(), 1)
  assert.equal(await callout.locator("[data-annotation-text]").textContent(), "Refund day")
  const alignment = await daily.evaluate(async (root, id) => {
    await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))
    const point = root.querySelector('circle[data-source-id="' + id + '"]').getBoundingClientRect()
    const ring = root.querySelector('[data-annotation-id="refund-day"] circle').getBoundingClientRect()
    return [point.x + point.width / 2, point.y + point.height / 2, ring.x + ring.width / 2, ring.y + ring.height / 2]
  }, note.pointId)
  const [px, py, x, y] = alignment
  assert.ok(Math.hypot(px - x, py - y) < 1, "Refund callout after hydration, resize and correction " + alignment)
  assert.equal(await posted.locator("circle[data-source-id]").count(), 11)
  if (selected) {
    assert.deepEqual(await daily.locator("tbody button[aria-pressed=true]").allTextContents(), ["day-2"],
      "The selected day stays put when the selected order moves")
    assert.deepEqual(await posted.locator("tbody button[aria-pressed=true]").allTextContents(), ["Refund"],
      "Selection must follow the refund across the correction")
    assert.equal(await page.getByText("Selected region — South", { exact: true }).count(), 1)
    assert.deepEqual(await regional.locator("tbody button[aria-pressed=true]").allTextContents(), ["South"],
      "Selection must follow South to the second row")
  }
  const widths = []
  for (const [root, id, expected] of [
    [daily, "day-2", "Date: 2026-03-02.*Net: USD " + amounts[1]],
    [regional, totals[0][0], "Region: " + totals[0][0] + ".*Total: USD " + totals[0][1]]
  ]) {
    const mark = root.locator('[data-source-id="' + id + '"]')
    await mark.hover()
    const tip = root.getByRole("tooltip")
    await tip.waitFor()
    assert.match(await tip.textContent(), new RegExp(expected + "\\.00"))
    await assertBesideTooltip(mark, tip)
    await page.keyboard.press("Escape")
    await tip.waitFor({ state: "hidden" })
    widths.push((await root.locator("svg").first().boundingBox()).width)
  }
  const point = posted.locator('circle[data-source-id="Refund"]')
  await point.hover()
  const tip = posted.getByRole("tooltip")
  await tip.waitFor()
  const content = await tip.innerText()
  for (const word of ["Refund", "March day", "Amount (USD)", corrected ? "-7" : "-5"]) assert.ok(content.includes(word), content)
  assert.match(content, corrected ? /March day[^0-9]*3\b/ : /March day[^0-9]*2\b/)
  await assertBesideTooltip(point, tip)
  for (const [view, id] of [[daily, corrected ? "day-3" : "day-2"], [regional, corrected ? "South" : "North"]]) {
    const match = view.locator('tbody button[data-link-relation="part-of"]')
    await match.waitFor()
    assert.deepEqual(await match.allTextContents(), [id])
    assert.match(await match.getAttribute("aria-description"), /1 of \d+ records/)
  }
  await page.keyboard.press("Escape")
  await tip.waitFor({ state: "hidden" })
  widths.push((await posted.locator("svg").first().boundingBox()).width)
  return widths
}

async function checkDownload(page, corrected) {
  const downloaded = page.waitForEvent("download")
  await page.getByRole("link", { name: "Save regional totals with order IDs" }).click()
  const file = await downloaded
  assert.equal(file.suggestedFilename(), "regional-totals.svg")
  const svg = await readFile(await file.path(), "utf8")
  assert.equal(svg, reports[Number(corrected)].regional.fallback.svg, "Download must match the native server SVG")
  const marks = await page.evaluate(text => {
    const doc = new DOMParser().parseFromString(text, "image/svg+xml")
    return Array.from(doc.querySelectorAll("rect[data-source-id]"), rect => ({
      label: rect.getAttribute("aria-label"), trace: JSON.parse(rect.getAttribute("data-bar-trace"))
    }))
  }, svg)
  assert.deepEqual(marks.map(mark => mark.label), corrected
    ? ["North, USD 155.00", "South, USD 147.00"] : ["South, USD 154.00", "North, USD 150.00"])
  assert.match(svg, corrected ? /Lead \$8/ : /Lead \$4/)
  assert.doesNotMatch(svg, corrected ? /Pending|Lead \$4/ : /Pending|Lead \$8/)
  assert.deepEqual(marks.map(({ trace }) => trace.revision), corrected ? [2, 2] : [1, 1])
  assert.deepEqual(marks.map(({ trace }) => trace.inputs.reduce((sum, row) => sum + row.value, 0)),
    corrected ? [155, 147] : [154, 150])
  assert.deepEqual(marks[corrected ? 0 : 1].trace.inputs.find(row => row.sourceId === "Gift"), { sourceId: "Gift", value: 0 })
  assert.deepEqual(marks.map(({ trace }) => trace.inputs.filter(row => row.sourceId === "Refund")),
    [[], [{ sourceId: "Refund", value: corrected ? -7 : -5 }]])
}

async function checkRecovery(url, module) {
  const page = await browser.newPage({ viewport: { width: 360, height: 820 } })
  page.setDefaultTimeout(8000)
  const errors = []
  page.on("pageerror", error => errors.push(error.message))
  page.on("console", msg => { if (msg.type() === "error") errors.push(msg.text()) })
  const correct = page.getByRole("button", { name: "Correct refund" })
  const undo = page.getByRole("button", { name: "Undo correction" })
  const retry = page.getByRole("button", { name: "Retry interactive report" })

  async function preview(corrected) {
    assert.ok(await (corrected ? undo : correct).isDisabled())
    await checkReport(page, "fallback", corrected)
    assert.equal(await page.locator("[data-static-live]:visible").count(), 0)
    await checkDownload(page, corrected)
  }

  async function recover(corrected, failAgain = false) {
    await page.getByRole("alert").filter({ hasText: "last complete report" }).waitFor()
    await preview(corrected)
    assert.equal(await page.locator("[data-static-live] svg, [data-link-highlights]").count(), 0)
    if (failAgain) {
      await page.route("**/original.json", route => route.fulfill({ json: { daily: [] } }), { times: 1 })
      const refused = page.waitForResponse("**/original.json")
      await retry.click()
      await refused
      await retry.waitFor()
      await preview(false)
    }
    await retry.focus()
    await retry.press("Enter")
    await (corrected ? undo : correct).and(page.locator(":enabled:focus")).waitFor()
    await checkReport(page, "live", corrected, false)
    assert.equal(await page.getByRole("alert").count(), 0)
    assert.equal(await page.locator("tbody button[aria-pressed=true]").count(), 0)
    assert.equal(await page.locator("[data-static-live]:visible").count(), 3)
  }

  // Let the sibling finish mounting while one engine is still in flight.
  const wasm = "**/semiotic_" + module + "_wasm.wasm"
  const blocked = Promise.withResolvers()
  const requested = page.waitForRequest(wasm)
  await page.route(wasm, async route => {
    await blocked.promise
    await route.fulfill({ contentType: "application/wasm", body: "broken" })
  }, { times: 1 })
  await page.goto(url)
  await requested
  const sibling = module === "static" ? "#posted" : "#regional"
  await page.locator(sibling + " [data-static-live] svg").first().waitFor({ state: "attached" })
  await preview(false)
  blocked.resolve()
  await recover(false, module === "static")

  const corrupt = (file, change) => page.route("**/" + file + ".json", async route => {
    const rows = await (await route.fetch()).json()
    change(rows)
    await route.fulfill({ json: rows })
  }, { times: 1 })

  // Refuse a replacement after a sibling could already have changed.
  const selected = page.locator("#posted tbody button").filter({ hasText: "Refund" })
  await selected.press("Enter")
  await selected.and(page.locator('[aria-pressed="true"]')).waitFor()
  await corrupt("corrected", rows => {
    if (module === "scatter") rows.posted[0].id = rows.posted[1].id
    else rows.daily[0].id = rows.daily[1].id
  })
  await correct.focus()
  await correct.press("Enter")
  await retry.and(page.locator(":focus")).waitFor()
  await recover(false)
  const held = Promise.withResolvers()
  await page.route("**/corrected.json", async route => {
    await held.promise
    await route.continue()
  }, { times: 1 })
  const requestedCorrection = page.waitForRequest("**/corrected.json")
  await correct.focus()
  await correct.press("Enter")
  await requestedCorrection
  const download = page.getByRole("link", { name: "Save regional totals with order IDs" })
  await download.focus()
  held.resolve()
  await undo.waitFor()
  assert.ok(await download.evaluate(link => link === document.activeElement), "Keep focus on the download")
  await checkReport(page, "live", true, false)

  // A valid request with the wrong order ID or date still draws plausible
  // charts. Undo must leave the corrected tables and SVG intact.
  await corrupt("original", rows => {
    if (module === "scatter") rows.posted.find(row => row.id === "Refund").x = 4
    else rows.regional[0].barTrace.inputs.find(row => row.sourceId === "Gift").sourceId = "Other"
  })
  await undo.click()
  await recover(true)
  if (module === "scatter") {
    await corrupt("original", rows => { rows.posted.find(row => row.id === "Refund").category = "South" })
    await undo.click()
    await recover(true)
  }
  await undo.click()
  await checkReport(page, "live", false)
  assert.deepEqual(errors, [])
  await page.close()
}
