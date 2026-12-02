import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { resolve } from "node:path"
import { withPackedBrowser } from "./packed-browser-consumer.mjs"

const [tarball, binary] = process.argv.slice(2).map(arg => resolve(arg))
assert.ok(tarball && binary, "Usage: node scripts/check-static-host.mjs <static-host.tgz> <semiotic4-static>")
const pkg = "@semiotic-experiment/static-host"
const plot = { width: 540, height: 260 }
const line = {
  version: 3, chart: "line", plot, labels: { title: "Hourly temperature", xLabel: "Hour", yLabel: "Degrees" },
  rows: [{ id: "start", x: 0, y: 1 }, { id: "mid", x: 2, y: 4 }, { id: "end", x: 3, y: 8 },
    { id: "gap", x: 4, y: null }, { id: "tail", x: 5, y: 2 }]
}
const bar = {
  version: 3, chart: "bar", plot, labels: { title: "Account changes", xLabel: "Account", yLabel: "Change" },
  rows: [{ id: "one", category: "West & South", value: 7 }, { id: "two", category: "East", value: -2 },
    { id: "zero", category: "North", value: 0 }, { id: "missing", category: "Other" }]
}
const native = (request, mode = "frame") => JSON.parse(execFileSync(binary, [mode], { input: JSON.stringify(request), encoding: "utf8" }))

async function checkFrame(page, request) {
  const frame = native(request)
  assert.deepEqual(await page.evaluate(request => window.render(request), request), frame, request.chart + " WASM/native frame parity")
  await page.evaluate(request => {
    window.detach?.()
    window.detach = window.api.attachStaticChart(document.querySelector("#first"), request)
  }, request)
  const live = page.locator("#first")
  const svg = live.locator(":scope > div > svg")
  await svg.waitFor()
  assert.deepEqual(await page.evaluate(() => window.detach.semanticFrames()), native(request, "frames"))
  assert.deepEqual(await svg.locator("[data-source-id]").evaluateAll(marks => marks.map(mark => mark.getAttribute("data-source-id"))),
    frame.scene.navigation)
  // Check every native SVG layer, path, tick, style and coordinate. The live
  // root gains an accessible group role so its individual marks can be read.
  const differences = await svg.evaluate((svg, source) => {
    const expected = new DOMParser().parseFromString(source, "image/svg+xml").documentElement
    const actuals = [svg, ...svg.querySelectorAll("*")]
    const originals = [expected, ...expected.querySelectorAll("*")]
    if (actuals.length !== originals.length) return ["element count"]
    return originals.flatMap((node, i) => {
      const actual = actuals[i]
      if (actual.localName !== node.localName || actual.textContent !== node.textContent) return [node.localName]
      return Array.from(node.attributes).filter(attr => attr.name !== "xmlns" && !(i === 0 && attr.name === "role") &&
        actual.getAttribute(attr.name) !== attr.value).map(attr => node.localName + "@" + attr.name)
    })
  }, frame.svg)
  assert.deepEqual(differences, [])
  assert.deepEqual(await live.locator("table thead th").allTextContents(), ["ID", request.labels.xLabel, request.labels.yLabel, "Status"])
  assert.deepEqual(await live.locator("table tbody tr td:first-child").allTextContents(), request.rows.map(row => row.id))
  assert.match(await live.locator("tbody").innerText(), /Omitted \(missing/)
}

async function checkTooltip(page, id, expression) {
  const mark = page.locator('#first [data-source-id="' + id + '"]')
  const tooltip = page.locator("#first [role=tooltip]")
  await mark.hover()
  await tooltip.waitFor()
  assert.match(await tooltip.innerText(), expression)
  const box = await mark.boundingBox(), tip = await tooltip.boundingBox()
  const x = box.x + box.width / 2, y = box.y + box.height / 2
  const distance = Math.hypot(Math.max(0, tip.x - x, x - tip.x - tip.width), Math.max(0, tip.y - y, y - tip.y - tip.height))
  assert.ok(distance < 30, "Tooltip should remain near the hovered mark, got " + distance)
  await page.locator("#keep").hover()
  await tooltip.waitFor({ state: "hidden" })
  await mark.focus()
  await tooltip.waitFor()
  assert.match(await tooltip.innerText(), expression)
  assert.equal(await mark.getAttribute("aria-describedby"), await tooltip.getAttribute("id"))
  await mark.press("Escape")
  await tooltip.waitFor({ state: "hidden" })
  await mark.blur()
  return box
}

await withPackedBrowser(tarball, async ({ page, wasmRequests }) => {
  page.setDefaultTimeout(8000)
  await page.evaluate(async pkg => {
    window.api = await import(pkg)
    window.render = await window.api.loadStaticRenderer()
  }, pkg)
  await checkFrame(page, line)
  assert.equal(await page.locator("#first [data-layer=line]").count(), 1)
  const before = await checkTooltip(page, "mid", /mid.*Hour: 2.*Degrees: 4/)
  await page.setViewportSize({ width: 390, height: 840 })
  const after = await checkTooltip(page, "mid", /Hour: 2.*Degrees: 4/)
  assert.ok(after.x < before.x - 30)
  await checkFrame(page, bar)
  await checkTooltip(page, "two", /two.*Account: East.*Change: -2/)
  await checkTooltip(page, "zero", /zero.*Account: North.*Change: 0/)
  assert.equal(wasmRequests.length, 1, "One packaged module is shared by independent chart instances")
  assert.ok(wasmRequests[0].file.endsWith("semiotic_static_wasm.wasm"))
  await page.evaluate(() => window.detach())
  assert.equal(await page.locator("#first svg, #first table").count(), 0)
  assert.equal(await page.locator("#keep").innerText(), "Consumer content")

  for (const source of [line, bar]) {
    const { rows, ...config } = source
    const frames = await page.evaluate(async ({ rows, config }) => {
      const chart = window.api.mountChart(document.querySelector("#first"), { ...config, capacity: 3 })
      const empty = await chart.semanticFrames()
      const first = await chart.push(rows.slice(0, 2))
      const previous = document.querySelectorAll("#first tbody tr")[1]
      // A rejected whole batch must leave the live DOM and the retained window untouched.
      let rejected = false
      try { await chart.push([rows[1], rows[1]]) } catch { rejected = true }
      const afterRejection = await chart.semanticFrames()
      const unchanged = document.querySelectorAll("#first tbody tr").length === 2
      const second = await chart.push(rows.slice(2, 4))
      const kept = previous === document.querySelector("#first tbody tr")
      const ids = Array.from(document.querySelectorAll("#first tbody tr"), row => row.cells[0].textContent)
      await chart.push(rows.slice(4))
      const afterEviction = await chart.semanticFrames()
      chart.dispose()
      const afterDispose = await chart.semanticFrames().then(() => "accepted", error => error.message)
      return { first, second, ids, kept, rejected, unchanged, empty, afterRejection, afterEviction, afterDispose }
    }, { rows, config })
    assert.deepEqual(frames.first, native({ ...config, rows: rows.slice(0, 2) }))
    assert.deepEqual(frames.second, native({ ...config, rows: rows.slice(1, 4) }))
    assert.deepEqual(frames.ids, rows.slice(1, 4).map(row => row.id))
    assert.ok(frames.kept && frames.rejected && frames.unchanged)
    assert.deepEqual(frames.empty, native({ ...config, rows: [] }, "frames"))
    assert.deepEqual(frames.afterRejection, native({ ...config, rows: rows.slice(0, 2) }, "frames"))
    assert.deepEqual(frames.afterEviction, native({ ...config, rows: rows.slice(-3) }, "frames"))
    assert.equal(frames.afterDispose, "Chart disposed")
  }
  assert.equal(wasmRequests.length, 1, "Frame inspection reuses the mounted chart's engine")

  const fallback = native(bar)
  await page.evaluate(({ bar, fallback }) => {
    const image = document.createElement("img")
    const data = window.api.staticFallback(fallback)
    image.src = data.image
    image.alt = data.title
    document.querySelector("#second").append(image)
    window.detach = window.api.attachStaticChart(document.querySelector("#first"), bar, {
      source: "./unavailable.wasm", fallbackElement: image
    })
  }, { bar, fallback })
  await page.getByRole("alert").waitFor()
  assert.match(await page.getByRole("alert").innerText(), /Interactive chart unavailable.*404/)
  assert.equal(await page.getByRole("img", { name: bar.labels.title }).isVisible(), true)
  await page.evaluate(() => window.detach())
  assert.equal(await page.getByRole("alert").count(), 0)

  // Dispose before a successful response. The previous request must never
  // replace the next owner, or leave a status/tooltip in the caller's element.
  let unblock, started
  const pending = new Promise(resolve => { started = resolve })
  const release = new Promise(resolve => { unblock = resolve })
  await page.route("**/delayed.wasm", async route => {
    started()
    await release
    await route.fulfill({ path: wasmRequests[0].file, contentType: "application/wasm" })
  })
  try {
    await page.evaluate(bar => {
      window.detach = window.api.attachStaticChart(document.querySelector("#first"), bar, { source: "./delayed.wasm" })
    }, bar)
    await pending
    await checkFrame(page, line)
  } finally { unblock() }
  await page.unrouteAll({ behavior: "wait" })
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  assert.deepEqual(await page.locator("#first [data-source-id]").evaluateAll(marks => marks.map(m => m.getAttribute("data-source-id"))),
    native(line).scene.navigation)
  assert.equal(await page.locator("#first table").count(), 1)
  await page.evaluate(() => window.detach())
  assert.equal(await page.locator("#first svg, #first table, [role=tooltip], [role=status]").count(), 0)
}, pkg)
console.log("Packed static line/bar WASM matches native frames and supports pointer, keyboard, resize, fallback and teardown.")
