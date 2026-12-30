import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { mkdir, writeFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { serve } from "./serve-consumer.mjs"

const root = fileURLToPath(new URL("../", import.meta.url)).replace(/\/$/, "")
const binary = join(root, "target/release/semiotic4-static")
const engine = process.env.AXIS_BROWSER ?? "chromium"
const playwright = createRequire(import.meta.url)("playwright")
const file = process.argv[2]
const server = file ? null : await serve(root)
let browser
try {
  browser = await playwright[engine].launch()
  const page = await browser.newPage({ viewport: { width: 1250, height: 960 } })
  const errors = []
  page.on("pageerror", err => errors.push(err.message))
  if (file) await page.route(/^https?:/, r => r.abort())
  const reference = new URL(file ?? server.url + "examples/axis-labels/")
  reference.searchParams.set("renderer", "svg")
  await page.goto(reference.href)
  const chart = page.locator("#chart")
  const evidence = async () => JSON.parse(await page.locator("#evidence").textContent())
  await page.waitForFunction(() => document.querySelector("#chart")?.dataset.version, { timeout: 15000 })

  const act = async (change) => {
    const old = await chart.getAttribute("data-version")
    await change()
    await page.waitForFunction(version => Number(document.getElementById("chart").dataset.version) > Number(version), old)
  }
  const select = (id, value) => act(() => page.locator("#" + id).selectOption(value))
  const slide = (id, value) => act(() => page.locator("#" + id).fill(String(value)))
  async function verifyDecision() {
    const { request, result, orientation } = await evidence()
    assert.ok(result)
    const native = JSON.parse(execFileSync(binary, ["axis-labels"], { input: JSON.stringify(request), encoding: "utf8" }))
    assert.deepEqual(result, native, "WASM and native solve the exact browser measurements identically")
    const plan = request.plans[result.plan]
    const displayed = await chart.locator("[data-labels] text").count()
    assert.equal(displayed, result.selected.length)
    assert.equal(displayed, result.count)
    const spans = result.selected.map(i => plan.labels[i]).sort((a, b) => a.start - b.start || a.end - b.end)
    for (let i = 1; i < spans.length; i++) assert.ok(spans[i - 1].end + request.gap <= spans[i].start)
    const b = await chart.boundingBox()
    const boxes = await chart.evaluate(el => Array.from(el.querySelectorAll("[data-labels] text"), n => {
      const { left, right, top, bottom } = n.getBoundingClientRect()
      return { left, right, top, bottom }
    }))
    for (const box of boxes) {
      assert.ok(box.left >= b.x - 1 && box.top >= b.y - 1 && box.right <= b.x + b.width + 1 && box.bottom <= b.y + b.height + 1,
        JSON.stringify({ box, b, orientation }))
    }
    return { request, result }
  }

  // Rasterize the actual visible SVG in the installed browser. Keep label
  // pixels and the white chart background, hiding tick marks and data ink.
  async function checkInk() {
    const { request, result, orientation } = await evidence()
    const horizontal = ["top", "bottom"].includes(orientation)
    await page.addStyleTag({ content: "#chart.ink [data-drawing] > :not([data-labels]) {visibility:hidden}" })
    await chart.evaluate(el => el.classList.add("ink"))
    const shot = await chart.screenshot({ scale: "css" })
    await chart.evaluate(el => el.classList.remove("ink"))
    const ranges = result.selected.map(j => request.plans[result.plan].labels[j])
    const actual = await chart.evaluate(async (el, { png, ranges, horizontal }) => {
      const image = new Image()
      await new Promise((res, rej) => { image.onload = res; image.onerror = rej; image.src = "data:image/png;base64," + png })
      const canvas = document.createElement("canvas")
      canvas.width = image.width
      canvas.height = image.height
      const ctx = canvas.getContext("2d")
      ctx.drawImage(image, 0, 0)
      const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data
      const view = el.viewBox.baseVal
      const matrix = el.querySelector("[data-drawing]").transform.baseVal.consolidate().matrix
      const scale = horizontal ? view.width / image.width : view.height / image.height
      const origin = horizontal ? matrix.e : matrix.f
      const ink = ranges.map(() => 0)
      let outside = 0
      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i + 3] < 128 || Math.min(pixels[i], pixels[i + 1], pixels[i + 2]) > 175) continue
        const p = i / 4
        const axis = ((horizontal ? p % image.width : Math.floor(p / image.width)) + .5) * scale - origin
        // Pixel centers and screenshot clips round to device pixels.
        const j = ranges.findIndex(r => r.start / 64 - 1.25 <= axis && axis <= r.end / 64 + 1.25)
        if (j < 0) outside++
        else ink[j]++
      }
      return { ink, outside }
    }, { png: shot.toString("base64"), ranges, horizontal })
    assert.ok(actual.ink.every(count => count > 0), "Every selected interval should contain painted glyphs")
    assert.equal(actual.outside, 0, "All painted label pixels should be enclosed by the intervals")
  }
  async function checkTooltip() {
    const mark = chart.locator("[data-mark='3']")
    // Scroll dismisses the tooltip. Complete the scroll before sending
    // pointer input, especially after the zoom changes the available width.
    await mark.evaluate(node => node.scrollIntoView({ block: "center", inline: "nearest" }))
    await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))))
    await mark.hover()
    const tip = page.locator("#tip")
    await tip.waitFor()
    assert.equal(await tip.textContent(), await mark.getAttribute("aria-label"))
    assert.equal(await mark.getAttribute("aria-describedby"), "tip")
    const b = await mark.boundingBox(), t = await tip.boundingBox()
    assert.ok(Math.abs(b.y - (t.y + t.height)) < 25, JSON.stringify({ b, t, viewport: await page.viewportSize() }))
    await page.mouse.move(1, 1)
    await tip.waitFor({ state: "hidden" })
    await mark.focus()
    await tip.waitFor()
    await mark.press("Escape")
    await tip.waitFor({ state: "hidden" })
    await mark.blur()
  }

  const first = await verifyDecision()
  await checkInk()
  await checkTooltip()
  if (process.env.AXIS_PROOF_CASE_DIR) {
    const dir = process.env.AXIS_PROOF_CASE_DIR
    await mkdir(dir, { recursive: true })
    for (const [field, data] of Object.entries(first)) {
      await writeFile(join(dir, field + ".json"), JSON.stringify(data) + "\n")
    }
  }
  await act(() => page.locator("#authored").click())
  assert.equal(await chart.locator("[data-labels] text").count(), 9)
  await act(() => page.locator("#chosen").click())
  await select("context", "fixed")
  await slide("width", 360)
  await slide("gap", 10)
  await select("anchor", "middle")
  await act(() => page.locator("#rotate").uncheck())
  await verifyDecision()
  const narrower = await evidence()
  assert.ok(narrower.result.count < 9)
  await checkInk()
  await slide("width", 280)
  await slide("gap", 28)
  await select("anchor", "edges")
  await act(() => page.locator("#minimum").check())
  await act(() => page.locator("#maximum").check())
  assert.equal((await evidence()).result, null)
  assert.match(await page.locator("#status").textContent(), /required labels cannot fit/i)
  await act(() => page.locator("#minimum").uncheck())
  await verifyDecision()
  await act(() => page.locator("#maximum").uncheck())
  await slide("width", 360)
  await slide("gap", 10)
  await select("example", "threshold")
  await slide("bonus", 8)
  await verifyDecision()
  assert.ok((await chart.locator("[data-labels] text").allTextContents()).includes("A long threshold label"))
  await select("example", "revenue")
  await select("format", "short")
  await act(() => page.locator("#minimum").check())
  await act(() => page.locator("#maximum").check())
  await verifyDecision()
  const endpoints = await chart.locator("[data-labels] text").allTextContents()
  assert.ok(endpoints.includes("$0") && endpoints.includes("$120k"))
  await act(() => page.locator("#minimum").uncheck())
  await act(() => page.locator("#maximum").uncheck())
  await slide("width", 650)
  await select("example", "date")
  await select("format", "context")
  await act(() => page.locator("#rotate").check())
  await slide("bonus", 6)
  await verifyDecision()
  const contextual = await chart.locator("[data-labels] text").evaluateAll(nodes => nodes.map(n => ({ text: n.textContent, i: Number(n.dataset.index) })))
  for (const [i, item] of contextual.entries()) {
    const dateAt = j => new Date(Date.UTC(2026, 10, 26 + j))
    const date = dateAt(item.i)
    if (i === 0 || date.getUTCMonth() !== dateAt(contextual[i - 1].i).getUTCMonth()) assert.match(item.text, /2026/)
    else assert.equal(item.text, String(date.getUTCDate()))
  }
  assert.equal((await evidence()).scope, "regular-subsets")
  await checkInk()
  await select("example", "dense")
  assert.ok(await page.locator("#rotate").isDisabled())
  await select("orientation", "right")
  await select("anchor", "edges")
  await verifyDecision()
  await checkInk()
  await select("orientation", "left")
  await verifyDecision()
  await checkInk()
  await page.setViewportSize({ width: 390, height: 800 })
  await page.waitForFunction(() => Number(document.querySelector("#chart").getAttribute("width")) < 390)
  await verifyDecision()
  await checkTooltip()
  await page.evaluate(() => { document.body.style.zoom = "1.15" })
  await page.waitForFunction(() => Number(document.querySelector("#chart").getAttribute("width")) ===
    Math.floor(Math.min(Number(document.querySelector("#width").value), document.querySelector("#chart-box").clientWidth - 2)))
  await verifyDecision()
  await checkTooltip()
  assert.deepEqual(errors, [])
  console.log(engine + ": measured projections contain painted text, native/WASM agree, controls, reflow and mark inspections pass")
} finally {
  await browser?.close()
  await server?.close()
}
