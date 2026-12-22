import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { resolve } from "node:path"
import { compileDashboard } from "./build-framework-consumer.mjs"
import { assertBesideTooltip } from "./packed-browser-consumer.mjs"
import { serve } from "./serve-consumer.mjs"

// This helper writes build configuration into the disposable app only.
assert.equal(JSON.parse(await readFile("package.json", "utf8")).name, "regional-upgrade",
  "Run check-v3-upgrade.mjs with the three packed packages")
const plain = process.argv[2] === "--plain"
const app = plain ? resolve("plain") : await compileDashboard(process.cwd())
const { chromium } = createRequire(import.meta.url)("playwright")
const browser = await chromium.launch()
try {
  const site = await serve(app)
  try {
    const disabled = await browser.newPage({ javaScriptEnabled: false, viewport: { width: 360, height: 820 } })
    disabled.setDefaultTimeout(8000)
    await disabled.goto(site.url)
    await checkReport(disabled, "fallback", false)
    await disabled.close()

    const page = await browser.newPage({ viewport: { width: 960, height: 960 } })
    page.setDefaultTimeout(8000)
    const errors = []
    page.on("pageerror", error => errors.push(error.message))
    page.on("console", msg => { if (msg.type() === "error") errors.push(msg.text()) })
    await page.goto(site.url)
    const wide = await checkReport(page, "live", false)
    await page.setViewportSize({ width: 360, height: 820 })
    const narrow = await checkReport(page, "live", false)
    assert.ok(narrow.every((width, i) => width < wide[i]))
    const refundX = () => page.locator('#posted circle[data-source-id="Refund"]').evaluate(point => point.getBoundingClientRect().x)
    const before = await refundX()
    const refund = page.locator("#posted tbody button").filter({ hasText: "Refund" })
    await refund.focus()
    await refund.press("Enter")
    await page.locator('#posted tbody button[aria-pressed=true]').filter({ hasText: "Refund" }).waitFor()
    const south = page.locator('#regional rect[data-source-id="South"]')
    await south.focus()
    await south.press("Enter")
    await page.getByText("Selected region — South").waitFor()
    await page.getByRole("button", { name: "Correct refund" }).click()
    await checkReport(page, "live", true)
    assert.ok(await refundX() > before, "The refund moves from March 2 to March 3")
    await checkDownload(page)
    await page.getByRole("button", { name: "Undo correction" }).click()
    await checkReport(page, "live", false)
    assert.ok(Math.abs(await refundX() - before) < 1, "Undo restores the original point")
    assert.deepEqual(errors, [])
    console.log(plain ? "JavaScript" : "React", "dashboard passed server fallback, live charts, resize, keyboard selection, refund, SVG download and undo")
  } finally { await site.close() }
} finally { await browser.close() }

async function checkReport(page, mode, corrected) {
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
  assert.equal(orders.length, 11)
  assert.deepEqual(orders.find(row => row[0] === "Refund"), ["Refund", corrected ? "3" : "2", corrected ? "-7" : "-5"])
  assert.ok(!orders.some(row => row[0] === "Pending") && orders.some(row => row[0] === "Gift" && row[2] === "0"))
  assert.deepEqual(await rows(daily), amounts.map((value, i) => ["day-" + (i + 1), "2026-03-0" + (i + 1), "USD " + value + ".00"]))
  assert.deepEqual(await rows(regional), totals.map(([id, value]) => [id, id, "USD " + value + ".00"]))
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "Report fits the viewport")
  if (mode === "fallback") {
    for (const root of [daily, regional, posted]) {
      assert.ok(await root.locator("img").evaluate(img => img.complete && img.naturalWidth > 0))
    }
    return
  }
  assert.equal(await posted.locator("circle[data-source-id]").count(), 11)
  if (corrected) {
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
  await page.keyboard.press("Escape")
  await tip.waitFor({ state: "hidden" })
  widths.push((await posted.locator("svg").first().boundingBox()).width)
  return widths
}

async function checkDownload(page) {
  const downloaded = page.waitForEvent("download")
  await page.getByRole("link", { name: "Save regional totals with order IDs" }).click()
  const file = await downloaded
  assert.equal(file.suggestedFilename(), "regional-totals.svg")
  const svg = await readFile(await file.path(), "utf8")
  const marks = await page.evaluate(text => {
    const doc = new DOMParser().parseFromString(text, "image/svg+xml")
    return Array.from(doc.querySelectorAll("rect[data-source-id]"), rect => ({
      label: rect.getAttribute("aria-label"), trace: JSON.parse(rect.getAttribute("data-bar-trace"))
    }))
  }, svg)
  assert.deepEqual(marks.map(mark => mark.label), ["North, USD 155.00", "South, USD 147.00"])
  assert.match(svg, /Lead \$8/)
  assert.doesNotMatch(svg, /Pending|Lead \$4/)
  assert.deepEqual(marks.map(({ trace }) => trace.revision), [2, 2])
  assert.deepEqual(marks.map(({ trace }) => trace.inputs.reduce((sum, row) => sum + row.value, 0)), [155, 147])
  assert.deepEqual(marks[0].trace.inputs.find(row => row.sourceId === "Gift"), { sourceId: "Gift", value: 0 })
  assert.deepEqual(marks.map(({ trace }) => trace.inputs.filter(row => row.sourceId === "Refund")),
    [[], [{ sourceId: "Refund", value: -7 }]])
}
