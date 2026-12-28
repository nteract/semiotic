import { checkMountedLayout } from "./check-mounted-layout.mjs"
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { resolve } from "node:path"
import { assertBesideTooltip, auditMountedChart, withPackedBrowser } from "./packed-browser-consumer.mjs"

const [tarball, binary] = process.argv.slice(2).map(arg => resolve(arg))
assert.ok(tarball && binary, "Usage: node scripts/check-static-host.mjs <static-host.tgz> <semiotic4-static>")
const pkg = "@semiotic-experiment/static-host"
const plot = { width: 540, height: 260 }
const line = {
  version: 4, chart: "line", plot, title: "Hourly temperature", axes: { x: { label: "Hour" }, y: { label: "Degrees" } },
  rows: [{ id: "start", x: 0, y: 1 }, { id: "mid", x: 2, y: 4 }, { id: "end", x: 3, y: 8 },
    { id: "gap", x: 4, y: null }, { id: "tail", x: 5, y: 2 }]
}
const bar = {
  version: 4, chart: "bar", plot, title: "Account changes", axes: { x: { label: "Account" }, y: { label: "Change" } },
  rows: [{ id: "one", category: "West & South", value: 7 }, { id: "two", category: "East", value: -2 },
    { id: "zero", category: "North", value: 0 }, { id: "missing", category: "Other" }]
}
const native = (request, mode = "frame") => JSON.parse(execFileSync(binary, [mode], { input: JSON.stringify(request), encoding: "utf8" }))

function presentedScene(request, revision, generation = 0) {
  const scene = native(request, "semantics")
  return { ...scene, sourceRevision: revision, sourceGeneration: generation, evidence: { ...scene.evidence,
    presentation: { geometry: "committed-target", presentedRevision: revision, paused: false } } }
}

async function checkFrame(page, request) {
  const frame = native(request)
  assert.deepEqual(await page.evaluate(request => window.render(request), request), frame, request.chart + " WASM/native frame parity")
  await page.evaluate(request => {
    window.detach?.()
    window.detach = window.api.mountChart(document.querySelector("#first"), request)
  }, request)
  assert.deepEqual(await page.evaluate(() => window.detach.semanticScene()), presentedScene(request, 0))
  await checkMountedLayout(page, "detach", request.chart)
  const result = await page.evaluate(async request => (await window.api.loadStaticEvidenceRenderer())(request), request)
  assert.deepEqual(result, native(request, "evidence"))
  const live = page.locator("#first")
  const svg = live.locator(":scope > div > svg")
  await svg.waitFor()
  assert.deepEqual(await page.evaluate(() => window.detach.semanticFrames()), native(request, "frames"))
  assert.deepEqual(await svg.locator("[data-source-id]").evaluateAll(marks => marks.map(mark => mark.getAttribute("data-source-id"))),
    frame.scene.navigation)
  // Check every native SVG layer, path, tick, style and coordinate. The live
  // root gains an accessible group role so its individual marks can be read.
  // The engine writes every mark focusable; the host keeps one of them as the
  // chart's tab stop, which is asserted on its own below.
  const differences = await svg.evaluate((svg, source) => {
    const expected = new DOMParser().parseFromString(source, "image/svg+xml").documentElement
    const actuals = [svg, ...svg.querySelectorAll("*")]
    const originals = [expected, ...expected.querySelectorAll("*")]
    if (actuals.length !== originals.length) return ["element count"]
    return originals.flatMap((node, i) => {
      const actual = actuals[i]
      if (actual.localName !== node.localName || actual.textContent !== node.textContent) return [node.localName]
      return Array.from(node.attributes).filter(attr => attr.name !== "xmlns" && !(i === 0 && attr.name === "role") &&
        !(attr.name === "tabindex" && node.hasAttribute("data-source-id")) &&
        actual.getAttribute(attr.name) !== attr.value).map(attr => node.localName + "@" + attr.name)
    })
  }, frame.svg)
  assert.deepEqual(differences, [])
  const stops = await svg.locator("[data-source-id]").evaluateAll(marks => marks.map(mark => mark.getAttribute("tabindex")))
  assert.deepEqual(stops, stops.map((_, i) => i === 0 ? "0" : "-1"), "a freshly mounted chart is one tab stop, on its first mark")
  assert.ok((frame.svg.match(/data-source-id="[^"]*"[^>]*tabindex="0"|tabindex="0"[^>]*data-source-id=/g) ?? []).length === stops.length,
    "the engine still writes every mark focusable for a reader without the host")
  const columns = [request.axes.x.label, request.axes.y.label]
  if (request.orientation === "horizontal") columns.reverse()
  if (request.series) {
    columns.unshift("Series")
    assert.deepEqual(await live.locator("table tbody tr td:nth-child(2)").allTextContents(), frame.scene.rows.map(row => row.series))
  }
  assert.deepEqual(await live.locator("table thead th").allTextContents(), ["ID", ...columns, "Status"])
  assert.deepEqual(await live.locator("table tbody tr td:first-child").allTextContents(), frame.scene.rows.map(row => row.id))
  assert.match(await live.locator("tbody").innerText(), /Omitted \(missing/)
  const absent = live.locator('tbody button[aria-disabled="true"]')
  assert.deepEqual(await absent.allTextContents(), frame.scene.omissions.map(row => row.id))
}

async function checkFit(page, request, id, expression) {
  const host = page.locator("#first")
  await host.evaluate(async (el, request) => {
    el.style.cssText = "width:320px;padding:0 12px;box-sizing:content-box"
    await window.detach.update({ ...request, fitWidth: true })
  }, request)
  const initial = await page.evaluate(async id => {
    const chart = window.detach
    chart.select(id)
    const { sourceRevision, sourceGeneration } = await chart.semanticScene()
    return { sourceRevision, sourceGeneration, width: chart.sizes.box[0] }
  }, id)
  assert.ok(initial.width > 100 && initial.width < 320)
  for (const width of [540, 320]) {
    await host.evaluate((el, width) => { el.style.width = width + "px" }, width)
    await page.waitForFunction(({ width, initial }) => width === 320
      ? window.detach.sizes.box[0] === initial.width
      : window.detach.sizes.box[0] > initial.width + 180, { width, initial })
    const after = await page.evaluate(async () => {
      const chart = window.detach
      const { sourceRevision, sourceGeneration } = await chart.semanticScene()
      const { scene } = await chart.push([])
      return { sourceRevision, sourceGeneration, id: chart.state().selected?.id,
        width: scene.viewport.width, height: scene.plot.height }
    })
    assert.deepEqual(after, { sourceRevision: initial.sourceRevision, sourceGeneration: initial.sourceGeneration,
      id, width, height: request.plot.height })
    await checkTooltip(page, id, expression)
  }
  await host.evaluate(el => { el.style.cssText = "" })
}

async function checkPausedFit(page, request, id, expression) {
  const host = page.locator("#first")
  const initial = await host.evaluate(async (el, { request, id }) => {
    el.style.width = "320px"
    const chart = window.detach = window.api.mountChart(el, { ...request, fitWidth: true })
    await chart.ready
    chart.select(id)
    const { sourceRevision, sourceGeneration } = await chart.semanticScene()
    return { sourceRevision, sourceGeneration, width: chart.sizes.box[0] }
  }, { request, id })
  for (const action of ["disable", "resume", "replace"]) {
    const result = await host.evaluate(async (el, action) => {
      const chart = window.detach
      chart.setAnimation(true)
      await chart.animation.ready
      chart.animation.setPaused(true)
      const before = chart.sizes.box[0], geometry = chart.geometryRevision
      el.style.width = action === "resume" ? "320px" : "540px"
      // Let ResizeObserver deliver the change and its scheduled frame while paused.
      await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(done))))
      const held = chart.sizes.box[0]
      if (action === "disable") chart.setAnimation(false)
      else if (action === "replace") chart.setAnimation({ transition: { durationMs: 100 } })
      else {
        await chart.push([])
        chart.animation.setPaused(false)
      }
      const { sourceRevision, sourceGeneration } = await chart.semanticScene()
      return { before, held, after: chart.sizes.box[0], changed: chart.geometryRevision > geometry,
        sourceRevision, sourceGeneration, selected: chart.state().selected?.id }
    }, action)
    assert.equal(result.held, result.before, "the paused chart keeps its displayed width")
    assert.equal(result.changed, true, action + " publishes the deferred resize")
    if (action === "resume") assert.equal(result.after, initial.width)
    else assert.ok(result.after > initial.width + 180)
    assert.equal(result.sourceRevision, initial.sourceRevision)
    assert.equal(result.sourceGeneration, initial.sourceGeneration)
    assert.equal(result.selected, id)
    await checkTooltip(page, id, expression)
  }
  await page.evaluate(() => window.detach())
  await host.evaluate(el => { el.style.cssText = "" })
}

async function checkTooltip(page, id, expression) {
  const mark = page.locator('#first [data-source-id="' + id + '"]')
  const tooltip = page.locator("#first [role=tooltip]")
  await mark.hover()
  await tooltip.waitFor()
  assert.match(await tooltip.innerText(), expression)
  const box = await mark.boundingBox()
  await assertBesideTooltip(mark, tooltip)
  // Content shown on hover can be dismissed without moving the pointer or focusing the chart.
  assert.equal(await page.evaluate(() => document.querySelector("#first").contains(document.activeElement)), false)
  await page.keyboard.press("Escape")
  await tooltip.waitFor({ state: "hidden" })
  assert.equal(await mark.getAttribute("aria-describedby"), null)
  await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))))
  assert.equal(await tooltip.isHidden(), true, "a stationary pointer does not reopen a dismissed tooltip")
  await page.locator("#keep").hover()
  await mark.hover()
  await tooltip.waitFor()
  await page.locator("#keep").hover()
  await tooltip.waitFor({ state: "hidden" })
  await mark.focus()
  await tooltip.waitFor()
  assert.match(await tooltip.innerText(), expression)
  assert.equal(await mark.getAttribute("aria-describedby"), await tooltip.getAttribute("id"))
  await assertBesideTooltip(mark, tooltip)
  await mark.press("Escape")
  await tooltip.waitFor({ state: "hidden" })
  await mark.blur()
  return box
}

await withPackedBrowser(tarball, async ({ page, wasmRequests }) => {
  page.setDefaultTimeout(8000)
  await page.evaluate(async pkg => {
    const api = await import(pkg)
    // This suite compares the mounted SVG tree with the complete native document.
    const mountSvg = (host, request, options) => api.mountChart(host, request, { ...options, renderer: "svg" })
    window.api = { ...api, mountChart: mountSvg }
    window.render = await window.api.loadStaticRenderer()
    window.interaction = await window.api.loadInteraction()
  }, pkg)
  const interaction = await page.evaluate(() => {
    const before = [{ id: 7, x: 0, y: 0, width: 4, height: 4 }, { id: "7", x: 3, y: 4 }]
    const after = [{ id: 7, x: 4, y: 5, width: 2, height: 2 }, { id: "new", x: 0, y: 0 }]
    let duplicate
    try { window.interaction.stability(before.concat(before[0]), after) } catch (error) { duplicate = error.message }
    return { range: window.interaction.snapBins([-1, 1, 8, 21], 9, 0), stability: window.interaction.stability(before, after), duplicate }
  })
  assert.deepEqual(interaction.range, [-1, 21])
  assert.deepEqual(interaction.stability, { matched: 1, entered: 1, exited: 1, totalDisplacement: 5,
    maxDisplacement: 5, totalAreaChange: 12 })
  assert.match(interaction.duplicate, /duplicateInteractionId/)

  const daily = { ...line, units: { x: { time: "utc" }, y: { currency: "USD" } },
    title: "Receipts", axes: { x: { label: "Date" }, y: { label: "Revenue" } },
    rows: line.rows.map(r => ({ ...r, x: Date.UTC(2026, 2, 6 + r.x) })) }
  await checkFrame(page, daily)
  const readings = await page.evaluate(frame => window.api.staticFallback(frame).rows.map(row => row.cells), native(daily))
  assert.deepEqual(readings[1], ["mid", "2026-03-08", "USD 4.00", "Plotted"])
  assert.deepEqual(await page.locator("#first tbody tr").evaluateAll(rows =>
    rows.map(row => [...row.cells].map(cell => cell.textContent))), readings)
  await checkTooltip(page, "mid", /Date: 2026-03-08.*Revenue: USD 4\.00/)
  await page.setViewportSize({ width: 390, height: 840 })
  await checkTooltip(page, "mid", /Date: 2026-03-08.*Revenue: USD 4\.00/)
  await page.setViewportSize({ width: 1280, height: 720 })

  await checkFit(page, daily, "mid", /Date: 2026-03-08.*Revenue: USD 4\.00/)
  assert.deepEqual(await page.evaluate(async () => {
    const chart = window.detach
    const returned = await chart.push({ id: "sat", x: Date.UTC(2026, 2, 14), y: 15 })
    returned.scene.rows.at(-1).id = "changed"
    chart.contributorFrame().marks.at(-1).members.length = 0
    return chart.contributorFrame().marks.at(-1)
  }), { id: "sat", members: ["sat"] })
  await checkFrame(page, line)
  if (process.argv.includes("--audit")) await auditMountedChart(page, "#first")
  assert.equal(await page.locator("#first [data-layer=line]").count(), 1)
  const before = await checkTooltip(page, "mid", /mid.*Hour: 2.*Degrees: 4/)
  await page.setViewportSize({ width: 390, height: 840 })
  const after = await checkTooltip(page, "mid", /Hour: 2.*Degrees: 4/)
  assert.ok(after.x < before.x - 30)
  await checkFrame(page, { ...line, sort: "x", series: ["West & East", "North"],
    styleRules: [{ when: { field: "id", eq: "mid" }, style: { dataState: "projected" } }], rows: [
    ...line.rows.map(row => ({ ...row, series: "North" })),
    { id: "west", x: 1, y: 6, series: "West & East" }, { id: "east", x: 4, y: 7, series: "West & East" }
  ] })
  const projected = page.locator('#first circle[data-source-id="mid"]')
  assert.equal(await projected.getAttribute("stroke"), "#b3541e")
  assert.equal(await projected.getAttribute("fill"), "#b3541e")
  await checkTooltip(page, "mid", /mid.*North.*Hour: 2.*Degrees: 4/)
  await checkFrame(page, { ...line, curve: "basis", fillArea: true, directLabel: true, legend: true })
  await checkTooltip(page, "mid", /mid.*Hour: 2.*Degrees: 4/)
  const large = { ...line, rows: Array.from({length: 105}, (_, i) => ({ id: "p" + i, x: 105 - i, y: i })) }
  await page.evaluate(async request => {
    window.detach()
    const NativeInstance = WebAssembly.Instance
    window.semanticCalls = 0
    WebAssembly.Instance = class {
      constructor(...args) {
        const actual = new NativeInstance(...args).exports
        this.exports = { ...actual, static_semantics(...page) { window.semanticCalls++; return actual.static_semantics(...page) } }
      }
    }
    try {
      window.detach = window.api.mountChart(document.querySelector("#first"), request)
      await window.detach.ready
      await window.detach.push({ id: "replace-boundary", x: 107, y: 1 })
    } finally { WebAssembly.Instance = NativeInstance }
  }, large)
  assert.equal(await page.evaluate(() => window.semanticCalls), 0, "initial paint and push leave native graph generation lazy")
  assert.equal(await page.locator("#first tbody tr").count(), 100)
  await page.getByRole("button", {name: "Next rows"}).click()
  assert.equal(await page.locator("#first tbody tr").count(), 6)
  assert.match(await page.locator("#first [role=status]").first().textContent(), /101–106/)
  const point = page.locator('#first circle[data-source-id="p46"]')
  await point.focus()
  await point.press("Shift+ArrowRight")
  assert.equal(await page.evaluate(() => document.activeElement.getAttribute("data-source-id")), "p45")
  // One tab stop that follows focus; the same keys as every other chart.
  const focused = () => page.evaluate(() => document.activeElement.getAttribute("data-source-id"))
  const tabStops = () => page.locator('#first [data-source-id][tabindex="0"]').evaluateAll(marks => marks.map(mark => mark.getAttribute("data-source-id")))
  const order = await page.locator("#first [data-source-id]").evaluateAll(marks => marks.map(mark => mark.getAttribute("data-source-id")))
  assert.deepEqual(await tabStops(), ["p45"])
  const at = order.indexOf("p45")
  for (const [key, expected] of [["ArrowRight", order[at + 1]], ["ArrowDown", order[at + 2]], ["ArrowLeft", order[at + 1]], ["ArrowUp", order[at]],
    ["PageDown", order[at + 10]], ["PageUp", order[at]], ["End", order.at(-1)], ["ArrowRight", order.at(-1)], ["PageDown", order.at(-1)],
    ["Home", order[0]], ["ArrowLeft", order[0]], ["PageUp", order[0]]]) {
    await page.keyboard.press(key)
    assert.equal(await focused(), expected, key)
  }
  assert.deepEqual(await tabStops(), [order[0]])
  // A push redraws the marks; the stop and focus stay on the same record.
  await page.keyboard.press("ArrowRight")
  await page.evaluate(() => window.detach.push({ id: "after-keys", x: 108, y: 2 }))
  assert.equal(await focused(), order[1])
  assert.deepEqual(await tabStops(), [order[1]])
  await page.keyboard.press("Tab")
  assert.equal(await page.evaluate(() => document.activeElement.closest("svg")), null, "Tab leaves the marks in one step")
  const changed = await page.evaluate(async () => {
    const pages = window.api.observeSemanticPages(window.detach, {pageSize: 2})
    await pages.next()
    await window.detach.push({id: "new", x: -1, y: 106})
    try { await pages.next(); return false } catch { return true }
  })
  assert.ok(changed, "a consumer cannot join pages across source revisions")
  // A tooltip inspected on the wide plot can still be open when the same mark
  // moves during resize. Its previous left offset must not alter its wrap width.
  const tall = { ...bar, plot: { width: 320, height: 120 },
    title: "Daily net change", axes: { x: { label: "Day" }, y: { label: "Change (units)" } },
    rows: [-3, 0, null, 9, 17].map((value, i) => ({ id: "record-" + i, category: i === 4 ? "Additional" : String(i), value })) }
  await checkFrame(page, tall)
  const container = page.locator("#first"), edge = container.locator('[data-source-id="record-4"]'), edgeTip = container.getByRole("tooltip")
  const originalWidth = await container.evaluate(el => el.style.width)
  await container.evaluate(el => { el.style.width = "900px" })
  await edge.hover()
  await edgeTip.waitFor()
  await assertBesideTooltip(edge, edgeTip)
  const initialWidth = (await edge.boundingBox()).width
  await container.evaluate(el => { el.style.width = "334px" })
  await page.waitForFunction(width => document.querySelector('#first [data-source-id="record-4"]').getBoundingClientRect().width < width, initialWidth)
  await edge.hover()
  await edgeTip.waitFor()
  assert.match(await edgeTip.innerText(), /record-4.*Additional.*17/)
  await assertBesideTooltip(edge, edgeTip)
  await page.locator("#keep").hover()
  await edgeTip.waitFor({ state: "hidden" })
  await container.evaluate((el, width) => { el.style.width = width }, originalWidth)
  // The expanded target of the next SVG mark overlaps this mark's ink.
  for (const kind of ["line", "bar"]) {
    await page.evaluate(chart => {
      window.detach()
      const rows = Array.from({ length: 60 }, (_, i) => chart === "bar"
        ? { id: "d" + i, category: String(i), value: 5 }
        : { id: "d" + i, x: i, y: i === 0 ? 0 : i === 59 ? 10 : 5 })
      window.detach = window.api.mountChart(document.querySelector("#first"), {
        version: 4, chart, plot: { width: 260, height: 156 }, rows
      }, { renderer: "svg" })
      return window.detach.ready
    }, kind)
    const mark = page.locator('#first svg [data-source-id="d20"]')
    await mark.scrollIntoViewIfNeeded()
    // Playwright's bounding box includes the invisible stroke in Chromium.
    const { x, y } = await mark.evaluate(el => {
      const box = el.getBBox()
      const p = new DOMPoint(box.x + box.width / 2, box.y + box.height / 2).matrixTransform(el.getScreenCTM())
      return { x: el.tagName === "rect" ? p.x + 0.8 : p.x, y: p.y }
    })
    await page.mouse.move(x, y)
    const tooltip = page.locator('#first [role="tooltip"]')
    await tooltip.waitFor()
    assert.match(await tooltip.innerText(), /d20/, kind + " hover must prefer visible ink")
    await page.mouse.click(x, y)
    assert.equal(await page.evaluate(() => window.detach.state().selected?.id), "d20", kind)
    await page.keyboard.press("Escape")
    await tooltip.waitFor({ state: "hidden" })
  }
  const ranked = { ...bar, orientation: "horizontal", sort: "value-asc", capacity: 4,
    axes: { x: { label: "Change", extent: [-10, 10] }, y: { label: "Account" } } }
  await checkFrame(page, { ...ranked, units: { value: { currency: "KWD", minimumFractionDigits: 3 } } })
  await checkTooltip(page, "two", /Account: East.*Change: KWD -2\.000/)
  assert.deepEqual((await page.locator("#first tbody td:nth-child(3)").allTextContents()).slice(0, 3),
    ["KWD -2.000", "KWD 0.000", "KWD 7.000"])
  await checkFit(page, { ...ranked, units: { value: { currency: "KWD", minimumFractionDigits: 3 } } },
    "two", /Account: East.*Change: KWD -2\.000/)
  await checkFrame(page, ranked)
  assert.match(await page.locator("#first caption").innerText(), /lowest to highest signed value/)
  assert.match(native(ranked).svg, /lowest to highest signed value/)
  assert.deepEqual(await page.locator("#first tbody tr td:first-child").allTextContents(), ["two", "zero", "one", "missing"])
  await checkTooltip(page, "two", /two.*Account: East.*Change: -2/)
  await checkTooltip(page, "zero", /zero.*Account: North.*Change: 0/)
  const reordered = await page.evaluate(async () => {
    window.detach.select("two")
    await window.detach.push({ id: "new", category: "South", value: -9 })
    return [window.detach.state().selected?.id, (await window.detach.semanticScene()).table.rows.map(r => r.id)]
  })
  assert.deepEqual(reordered, ["two", ["new", "two", "zero", "missing"]])
  await checkTooltip(page, "two", /two.*Account: East.*Change: -2/)
  await checkFrame(page, bar)
  if (process.argv.includes("--audit")) await auditMountedChart(page, "#first")
  await checkTooltip(page, "two", /two.*Account: East.*Change: -2/)
  await checkTooltip(page, "zero", /zero.*Account: North.*Change: 0/)
  assert.equal(wasmRequests.length, 1, "One packaged module is shared by independent chart instances")
  assert.ok(wasmRequests[0].file.endsWith("semiotic_static_wasm.wasm"))
  await page.evaluate(() => window.detach())
  assert.equal(await page.locator("#first svg, #first table").count(), 0)
  assert.equal(await page.locator("#keep").innerText(), "Consumer content")

  const teardown = await page.evaluate(async bar => {
    const mount = document.querySelector("#second")
    const fallback = document.createElement("p")
    mount.append(fallback)
    const notices = []
    const chart = window.api.mountChart(mount, bar, {
      fallbackElement: fallback, onChartChange(owner) {
        notices.push(owner ? "mounted" : "cleared")
        if (!owner && notices.length === 2) chart.dispose()
      }
    })
    await chart.ready
    const disconnect = ResizeObserver.prototype.disconnect
    let disposals = 0, failure = null
    ResizeObserver.prototype.disconnect = function () {
      disposals++
      disconnect.call(this)
      throw new Error("Injected observer cleanup failure")
    }
    try { chart.dispose() } catch (error) { failure = error.message }
    finally { ResizeObserver.prototype.disconnect = disconnect }
    const restored = !fallback.hidden && mount.childElementCount === 1
    const replacement = window.api.mountChart(mount, bar, { fallbackElement: fallback })
    await replacement.ready
    chart.dispose()
    const retained = fallback.hidden && mount.querySelectorAll("table").length === 1
    replacement.dispose()
    fallback.remove()
    return { notices, disposals, failure, restored, retained }
  }, bar)
  assert.deepEqual(teardown, { notices: ["mounted", "cleared"], disposals: 1,
    failure: "Injected observer cleanup failure", restored: true, retained: true })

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
    window.detach = window.api.mountChart(document.querySelector("#first"), bar, {
      source: "./unavailable.wasm", fallbackElement: image
    })
  }, { bar, fallback })
  await page.getByRole("alert").waitFor()
  assert.match(await page.getByRole("alert").innerText(), /Interactive chart unavailable.*404/)
  assert.equal(await page.getByRole("img", { name: bar.title }).isVisible(), true)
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
      window.detach = window.api.mountChart(document.querySelector("#first"), bar, { source: "./delayed.wasm" })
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

  for (const request of [line, bar]) {
    const result = await page.evaluate(async request => {
      const mount = document.querySelector("#first")
      const chart = window.api.mountChart(mount, request)
      await chart.ready
      const button = mount.querySelector("tbody button")
      button.click()
      const id = chart.state().selected?.id
      const pressed = button.getAttribute("aria-pressed")
      const rows = request.rows.map(row => row.id !== id ? row : { ...row, [request.chart === "line" ? "y" : "value"]: null })
      await chart.update({ ...request, rows })
      const kept = chart.state().selected
      const disabled = button.getAttribute("aria-disabled")
      await chart.update({ data: request.rows })
      const restored = (await chart.semanticScene()).table.rows[0].shape !== null
      await chart.update({ rows })
      const omitted = (await chart.semanticScene()).table.rows[0].shape === null
      let refusal
      try { await chart.update({ rows, data: request.rows }) } catch (error) { refusal = error.message }
      chart.dispose()
      return { id, pressed, kept, disabled, restored, omitted, refusal }
    }, request)
    assert.deepEqual(result, { id: request.rows[0].id, pressed: "true", kept: null, disabled: "true",
      restored: true, omitted: true, refusal: "Supply one dataset per chart" })
  }

  // A request can change in place, which is what a framework re-render asks
  // for. An equal request redraws nothing. A changed one keeps the plot, the
  // table, the focused mark and its row. A refused one leaves the chart as it was.
  const inPlace = await page.evaluate(async line => {
    const mount = document.querySelector("#first")
    const errors = []
    const chart = window.api.mountChart(mount, line, { onChartError: error => errors.push(error.message) })
    await chart.ready
    const plot = mount.querySelector(":scope > div"), table = mount.querySelector("table")
    const svg = () => mount.querySelector("svg")
    const ids = () => Array.from(table.tBodies[0].rows, tr => tr.cells[0].textContent)
    const row = id => Array.from(table.tBodies[0].rows).find(tr => tr.cells[0].textContent === id)
    const before = { svg: svg(), row: row("mid") }
    mount.querySelector('[data-source-id="mid"]').focus()
    await chart.update(structuredClone(line))
    const equal = svg() === before.svg
    const next = { ...line, title: "Hourly temperature, revised",
      rows: [...line.rows.slice(0, 3), { id: "added", x: 6, y: 5 }] }
    await chart.update(next)
    const changed = {
      plot: mount.querySelector(":scope > div") === plot, table: mount.querySelector("table") === table,
      redrawn: svg() !== before.svg, row: row("mid") === before.row,
      focus: document.activeElement?.getAttribute("data-source-id"),
      stops: Array.from(mount.querySelectorAll('[data-source-id][tabindex="0"]'), m => m.getAttribute("data-source-id")),
      ids: ids(), caption: table.caption.textContent, label: svg().getAttribute("aria-label"),
      loading: Array.from(mount.querySelectorAll("[role=status]")).filter(el => /Loading/.test(el.textContent)).length,
      scene: await chart.semanticScene()
    }
    const refusals = []
    const answers = []
    for (const bad of [{ ...next, chart: "bar" }, { ...next, plot: { width: -1, height: 10 } }, { ...next, plot: { width: -1, height: 10 } }]) {
      const answer = chart.update(bad)
      answers.push(answer)
      refusals.push(await answer.then(() => "accepted", error => error.name))
    }
    const kept = { ids: ids(), label: svg().getAttribute("aria-label") }
    await chart.update(line)
    const restored = ids()
    chart.dispose()
    const late = await chart.update(next).then(() => "accepted", error => error.name)
    return { equal, changed, refusals, sameRefusal: answers[1] === answers[2], kept, restored, late, errors, next }
  }, line)
  assert.equal(inPlace.equal, true, "an equal request in a new object redraws nothing")
  const revised = native(inPlace.next)
  assert.deepEqual({ ...inPlace.changed, scene: null }, { plot: true, table: true, redrawn: true, row: true, focus: "mid", stops: ["mid"],
    ids: inPlace.next.rows.map(r => r.id), caption: "Hourly temperature, revised data", label: "Hourly temperature, revised",
    loading: 0, scene: null })
  assert.deepEqual(inPlace.changed.scene, presentedScene(inPlace.next, 1, 1), "the engine reopened the chart on the new request")
  assert.equal(revised.scene.labels.title, "Hourly temperature, revised")
  assert.deepEqual(inPlace.refusals, ["TypeError", "HostError", "HostError"])
  assert.equal(inPlace.sameRefusal, true, "equivalent refused requests share one observable result")
  assert.deepEqual(inPlace.kept, { ids: inPlace.next.rows.map(r => r.id), label: "Hourly temperature, revised" })
  assert.deepEqual(inPlace.restored, line.rows.map(r => r.id))
  assert.equal(inPlace.late, "AbortError")
  assert.deepEqual(inPlace.errors, [], "a refused method rejects its own promise")

  for (const request of [line, bar]) for (const renderer of ["svg", "canvas"]) {
    const result = await page.evaluate(async ({ pkg, request, renderer }) => {
      const { mountChart } = await import(pkg)
      const input = structuredClone(request)
      const chart = mountChart(document.querySelector("#first"), input, { renderer })
      input.plot.width = -1
      await chart.ready
      try {
        const bad = chart.update({ plot: { width: -1, height: 10 } })
        const good = chart.update({ title: "Corrected" })
        const outcomes = (await Promise.allSettled([bad, good])).map(result => result.status)
        if (outcomes[1] !== "fulfilled") return { outcomes }
        const corrected = await chart.semanticScene()
        const rows = structuredClone(request.rows.slice(0, 2))
        const replace = chart.update({ rows })
        rows[0].id = "later edit"
        const rename = chart.update({ title: "Revised" })
        await Promise.all([replace, rename])
        const revised = await chart.semanticScene()

        const refused = await chart.update({ plot: { width: -1, height: 10 } }).then(() => false, () => true)
        const theme = { version: 1, colors: { primary: "#1058c8" } }
        const style = chart.update({ theme })
        theme.colors.primary = "invalid"
        await style
        const equal = await chart.update({ ...request, title: "Revised", rows: request.rows.slice(0, 2),
          theme: { version: 1, colors: { primary: "#1058c8" } } }).then(() => true, () => false)
        const generation = chart.state().generation
        const replacement = chart.update({ title: "New batch" })
        const append = chart.push(request.rows[2])
        await Promise.all([replacement, append])
        const ids = (await chart.semanticScene()).table.rows.map(row => row.id)
        return { outcomes, corrected, revised, refused, equal, generation, ids }
      } finally { chart.dispose() }
    }, { pkg, request, renderer })
    assert.deepEqual(result.outcomes, ["rejected", "fulfilled"], "the next patch starts from the last accepted request")
    assert.deepEqual(result.corrected, presentedScene({ ...request, title: "Corrected" }, 1, 1),
      "the mounted plot is independent of later edits to the input")
    assert.deepEqual(result.revised, presentedScene({ ...request, title: "Revised", rows: request.rows.slice(0, 2) }, 3, 3))
    assert.equal(result.refused, true)
    assert.equal(result.equal, true, "a restyle retires the previous rejection")
    assert.equal(result.generation, 3, "an equal request after a restyle keeps the data")
    assert.deepEqual(result.ids, request.rows.slice(0, 3).map(row => row.id), "a push follows a queued replacement")
  }

  const replacement = await page.evaluate(async () => {
    const mount = document.querySelector("#first")
    const data = [{x: 1, y: 2}]
    const owner = window.api.mountLine(mount, {data}, {animation: false})
    await owner.ready
    const ids = () => Array.from(mount.querySelectorAll("tbody tr"), row => row.cells[0].textContent)
    await owner.push({x: 2, y: 3})
    await owner.update({data})
    await owner.push({x: 3, y: 4})
    const streamed = ids()
    const old = await owner.semanticScene()
    await owner.setData(data)
    const reset = ids()
    const stale = await owner.setAnswerAnnotations([{type: "callout", pointId: reset[0], label: "Old answer"}], old.sourceRevision)
    await owner.push({x: 4, y: 5})
    const appended = ids()
    owner.dispose()
    const rows = [{id: "a", x: 1, y: null}]
    const plot = {width: 200, height: 160}
    const chart = window.api.mountChart(mount, {chart: "line", version: 4, plot, rows})
    await chart.ready
    await chart.push({id: "b", x: 2, y: 3})
    const refusal = await chart.update({chart: "line", version: 4, plot, rows: [{...rows[0], y: NaN}]}).then(() => null, error => error.code)
    await chart.update({rows, plot: {height: 160, width: 200}, version: 4, chart: "line"})
    const reordered = ids()
    chart.dispose()
    return {streamed, reset, stale, appended, refusal, reordered}
  })
  const initialID = "@semiotic:line:0", secondID = "@semiotic:line:1"
  assert.deepEqual(replacement, {streamed: [initialID, secondID, "@semiotic:line:2"], reset: [initialID],
    stale: false, appended: [initialID, secondID], refusal: "invalidInput", reordered: ["a", "b"]})

  // A chart that cannot be mounted says so once, to the caller's callback as well as on the page.
  const failure = await page.evaluate(async bar => {
    const errors = []
    const chart = window.api.mountChart(document.querySelector("#first"), bar, { source: "./unavailable.wasm",
      onChartError: error => errors.push([error.name, error.code, error.diagnostic?.status, error.message]) })
    const ready = await chart.ready.then(() => "ready", error => error.code)
    const later = await chart.update({ ...bar, rows: [] }).then(() => "accepted", error => error.code)
    chart.dispose()
    // Disposal during a load is the caller's own doing and is not reported.
    const gone = window.api.mountChart(document.querySelector("#first"), bar, { source: "./unavailable.wasm",
      onChartError: error => errors.push(["after disposal", error.name]) })
    gone.dispose()
    return { errors, ready, later, aborted: await gone.ready.then(() => "ready", error => error.name) }
  }, bar)
  assert.deepEqual(failure, { errors: [["HostError", "wasmLoadFailed", 404, "Could not load static chart WASM (HTTP 404)"]],
    ready: "wasmLoadFailed", later: "wasmLoadFailed", aborted: "AbortError" })
  assert.equal(await page.locator("#first svg, #first table, [role=tooltip], [role=status], [role=alert]").count(), 0)

  // The anchor is checked before its offset. Both labels would land inside
  // the plot, but only the one on the domain boundary has a visible subject.
  for (const [chart, orientation, inside, outside] of [
    ["line", null, { x: 1, y: 0.5, dx: -80 }, { x: 2, y: 0.5, dx: -180 }],
    ["bar", "vertical", { category: "One", value: 1, dy: 20 }, { category: "One", value: 2, dy: 120 }],
    ["bar", "horizontal", { category: "One", value: 0, dx: 20 }, { category: "One", value: -1, dx: 120 }]
  ]) {
    const request = { version: 4, chart, ...(orientation && { orientation }), plot: { width: 100, height: 100 },
      rows: chart === "line" ? [{ id: "a", x: 0, y: 0 }, { id: "b", x: 1, y: 1 }] : [{ id: "a", category: "One", value: 1 }],
      annotations: [inside, outside].map((anchor, i) => ({
        id: i ? "outside" : "edge", label: "Note", type: "label", placement: "fixed", noWrap: true, ...anchor
      })) }
    const exported = native(request)
    const mounted = await page.evaluate(async request => {
      const owner = window.api.mountChart(document.querySelector("#first"), request)
      try {
        await owner.ready
        return { ids: (await owner.annotationScene()).annotations.map(note => note.id), frame: window.render(request) }
      } finally { owner.dispose() }
    }, request)
    assert.deepEqual(mounted.ids, ["edge"])
    assert.deepEqual(mounted.frame, exported)
    assert.deepEqual(exported.scene.annotations.map(note => note.id), mounted.ids)
    assert.match(exported.svg, /data-annotation-id="edge"/)
    assert.doesNotMatch(exported.svg, /data-annotation-id="outside"/)
  }

  const passage = await page.evaluate(async () => {
    const rows = [{ id: "low", x: 0, y: 0 }, { id: "gap1" }, { id: "high", x: 10, y: 10 },
      { id: "gap2" }, { id: "anchor", x: 5, y: 5 }, { id: "gap3" }]
    const mount = document.querySelector("#first")
    const request = { version: 4, chart: "line", rows, plot: { width: 320, height: 160 },
      annotations: [{ id: "crossing", type: "label", pointId: "anchor", label: "Inspect", connector: { type: "curve", end: "arrow" } },
        { id: "interval", type: "band", y0: 3, y1: 4, layer: "under", fill: "#f8c" }] }
    const chart = window.api.mountChart(mount, request)
    await chart.ready
    const note = () => mount.querySelector('[data-annotation-id="crossing"]')
    const first = note().getAttribute("data-annotation-side")
    const curve = note().querySelector("path[data-annotation-leader]").getAttribute("d")
    const arrow = note().querySelector("[data-annotation-arrow]").getAttribute("d")
    const marks = mount.querySelector('[data-layer="marks"]')
    const below = marks.querySelector('[data-layer="annotation-underlay"]')
    const under = below === marks.firstElementChild && below.querySelector('[data-annotation-owner="interval"]').getAttribute("fill") === "#f8c"
    const readableOnce = marks.querySelectorAll('[data-annotation-id="interval"]').length === 1 && below.getAttribute("aria-hidden") === "true"
    const old = note().querySelector("[data-annotation-label]").getBoundingClientRect()
    const sweep = [{ id: "left", x: 1, y: 6 }, { id: "right", x: 9, y: 6 }]
    await chart.push(sweep)
    const moved = note().getAttribute("data-annotation-side")
    const left = mount.querySelector('[data-source-id="left"]').getBoundingClientRect()
    const right = mount.querySelector('[data-source-id="right"]').getBoundingClientRect()
    const y = (left.top + left.bottom) / 2
    const pathOnly = left.right < old.left && old.right < right.left && old.top < y && y < old.bottom
    chart.dispose()
    const tolerant = window.api.mountChart(mount, { ...request, annotations: [{ ...request.annotations[0], allowedDataOverlap: 10000 }] })
    await tolerant.ready
    const toleratedSide = note().getAttribute("data-annotation-side")
    await tolerant.push(sweep)
    const retained = note().getAttribute("data-annotation-side") === toleratedSide
    tolerant.dispose()
    return { first, moved, pathOnly, curve, arrow, under, readableOnce, retained }
  })
  assert.ok(["ne", "nw"].includes(passage.first), "The first label sits above the central point")
  assert.ok(passage.pathOnly, "The incoming segment crosses the prior label while both endpoint disks stay clear")
  assert.notEqual(passage.first, passage.moved)
  assert.match(passage.curve, /^M.*Q/)
  assert.match(passage.arrow, /^M.*L.*L.*Z$/)
  assert.ok(passage.under && passage.readableOnce)
  assert.ok(passage.retained, "A line annotation with enough allowedDataOverlap keeps its side during the same sweep")

  await page.evaluate(async () => {
    window.detach = window.api.mountChart(document.querySelector("#first"), { version: 4, chart: "bar",
      plot: { width: 540, height: 240 }, data: [{ id: "west", category: "West", value: 3 }],
      annotations: [{ id: "caption", type: "frame-text", position: "bottom-right", dx: -7, dy: -9, label: "Source: survey" }] })
    await window.detach.ready
  })
  for (const width of [390, 840]) {
    await page.setViewportSize({ width, height: 840 })
    await page.waitForFunction(() => {
      const plot = document.querySelector('#first [data-layer="marks"]')
      const caption = plot.querySelector('[data-annotation-id="caption"][data-annotation-side="fixed"] [data-annotation-label]')
      if (!caption) return false
      const corner = new DOMPoint(540, 240).matrixTransform(plot.getScreenCTM())
      const box = caption.getBoundingClientRect()
      return Math.abs(corner.x - box.right - 7) <= 1 && Math.abs(corner.y - box.bottom - 9) <= 1
    })
  }
  await page.evaluate(() => window.detach())

  const observations = await page.evaluate(async () => {
    const plot = document.createElementNS("http://www.w3.org/2000/svg", "svg")
    plot.setAttribute("viewBox", "0 0 320 160")
    plot.setAttribute("width", "320")
    plot.setAttribute("height", "160")
    document.body.append(plot)
    const annotation = { id: "note", x: 145, y: 84, text: "Review", lines: ["Review", "sample"] }
    const shape = { id: "zone", x: 0, y: 0, text: "", description: "Monitored interval",
      shapes: [{ kind: "rect", x: 0, y: 0, width: 20, height: 160, fill: "#eef", fillOpacity: 0.5 }] }
    const frame = { width: 320, height: 160, annotations: [annotation, shape], obstacles: [] }
    const layer = await window.api.mountAnnotationLayer(plot, frame)
    const note = () => plot.querySelector('[data-annotation-id="note"]')
    const side = () => note().getAttribute("data-annotation-side")
    const first = side()
    const lines = Array.from(note().querySelectorAll("tspan"), t => t.textContent)
    const { x, y, width, height } = note().querySelector("rect").getBBox()
    const zone = plot.querySelector('[data-annotation-id="zone"]')
    const description = zone.getAttribute("aria-label")
    const labels = zone.querySelectorAll("[data-annotation-label], [data-annotation-leader]").length
    layer.update({ ...frame, obstacles: [{ x, y, width, height }] })
    const moved = side()
    layer.update(frame)
    const stable = side()
    const tolerant = { ...frame, annotations: [{ ...annotation, allowedDataOverlap: 9 }] }
    layer.update(tolerant)
    const before = side()
    const bounds = note().querySelector("rect").getBBox()
    const corner = { x: Math.ceil(bounds.x) + 2, y: Math.ceil(bounds.y) + 2 }
    layer.update({ ...tolerant, obstacles: [{ ...corner, width: 3, height: 3 }] })
    const atAllowance = side()
    layer.update({ ...tolerant, obstacles: [{ ...corner, width: 4, height: 3 }] })
    const aboveAllowance = side()
    const beforePinned = side()
    const target = note().querySelector("rect").getBBox()
    const pinned = { ...annotation, id: "pinned", x: target.x - 0.5, y: target.y - 0.5, fixed: { horizontal: "start", vertical: "top" } }
    layer.update({ ...frame, annotations: [{ ...annotation, priority: 99, allowedDataOverlap: 10000 }, pinned] })
    const avoidsPinned = beforePinned !== side()
    const pinnedSide = plot.querySelector('[data-annotation-id="pinned"]').getAttribute("data-annotation-side")
    const wrap = { ...annotation, lines: ["red blue green"], wrap: 25 }
    layer.update({ ...frame, annotations: [wrap] })
    const wrapped = note().querySelectorAll("tspan").length
    layer.update({ ...frame, annotations: [{ ...wrap, noWrap: true }] })
    const unwrapped = note().querySelectorAll("tspan").length
    let calls = 0
    const widget = { ...annotation, widget: { width: 65, height: 26, render(doc) {
      calls++
      const button = doc.createElement("button")
      button.textContent = "Inspect"
      return button
    } } }
    const widgetFrame = { ...frame, annotations: [widget] }
    layer.update(widgetFrame)
    const button = plot.querySelector("button")
    button.focus()
    layer.update(widgetFrame)
    const retained = button === plot.querySelector("button") && document.activeElement === button
    layer.dispose()
    const removed = plot.childElementCount === 0
    plot.remove()
    return { first, moved, stable, lines, description, labels, retained, calls, removed, wrapped, unwrapped,
      before, atAllowance, aboveAllowance, avoidsPinned, pinnedSide }
  })
  assert.equal(observations.first, "ne")
  assert.notEqual(observations.moved, observations.first)
  assert.equal(observations.stable, observations.moved)
  assert.equal(observations.atAllowance, observations.before)
  assert.notEqual(observations.aboveAllowance, observations.before)
  assert.ok(observations.avoidsPinned, "Pinned text is protected even from a high-priority note with a large data allowance")
  assert.equal(observations.pinnedSide, "fixed")
  assert.deepEqual(observations.lines, ["Review", "sample"])
  assert.equal(observations.description, "Monitored interval")
  assert.equal(observations.labels, 0)
  assert.ok(observations.wrapped > 1)
  assert.equal(observations.unwrapped, 1)
  assert.ok(observations.retained && observations.removed)
  assert.equal(observations.calls, 1)
  assert.equal(wasmRequests.length, 1, "The projected layer shares the cached packaged engine")
  // Only the animation exercises load the separate motion module.
  await checkPausedFit(page, daily, "mid", /Date: 2026-03-08.*Revenue: USD 4\.00/)
  await checkPausedFit(page, ranked, "two", /two.*Account: East.*Change: -2/)
  await page.emulateMedia({ reducedMotion: "no-preference" })
  const clock = await page.locator("#first").evaluate(async (el, { pkg, request }) => {
    const { mountChart } = await import(pkg)
    const chart = mountChart(el, { ...request,
      styleRules: [{ when: { field: "id", eq: "one" }, style: { dataState: "pending" } }]
    }, { renderer: "canvas" })
    try {
      await chart.ready
      await chart.animation.ready
      const before = chart.animation.current.texture
      await chart.update({ theme: { version: 1, dataStates: { pending: { fill: {} } } } })
      const { texture, nextMs } = chart.animation.current
      await chart.update({ theme: undefined })
      return { before, texture, nextMs, restored: chart.animation.current.texture }
    } finally {
      chart.dispose()
    }
  }, { pkg, request: bar })
  assert.ok(clock.before != null && clock.restored != null, "Restoring the shaded grid restarts the pulse")
  assert.equal(clock.texture, null, "A plain pending bar has no pattern to pulse")
  assert.equal(clock.nextMs, null, "A plain bar should let the clock sleep")
  assert.equal(wasmRequests.length, 2)
  assert.ok(wasmRequests[1].file.endsWith("semiotic_motion.wasm"))
}, pkg)
console.log("Packed static line/bar WASM matches native frames and supports pointer, keyboard, resize, fallback and teardown.")
