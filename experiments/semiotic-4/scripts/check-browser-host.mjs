import { hoverCanvasMark } from "./canvas-mark-check.mjs"
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { readFile } from "node:fs/promises"
import { dirname, resolve } from "node:path"
import { assertBesideTooltip, auditMountedChart, withPackedBrowser } from "./packed-browser-consumer.mjs"

const [tarball, cli] = process.argv.slice(2).map(arg => resolve(arg))
assert.ok(tarball && cli, "Usage: node scripts/check-browser-host.mjs <package.tgz> <native-cli>")
const pkg = "@semiotic-experiment/scatter-host"
const example = JSON.parse(await readFile(new URL("../examples/live-scatter.json", import.meta.url), "utf8"))

function native(mode, request) {
  return execFileSync(cli, [mode], { input: JSON.stringify(request), encoding: "utf8" }).trim()
}

async function assertDisplayed(page, request, chart = "first") {
  const scene = JSON.parse(native("scene", request))
  assert.deepEqual(await page.evaluate(chart => window.hosts[chart].semanticScene(), chart), JSON.parse(native("semantics", request)))
  const actual = await page.evaluate(chart => {
    const host = window.hosts[chart]
    return { committed: host.committedRevision, presented: host.presentedRevision, snapshot: host.snapshot() }
  }, chart)
  assert.deepEqual(actual, { committed: scene.sourceRevision, presented: scene.sceneRevision, snapshot: scene })
  // Compare the native chart node by node. The host can add DOM accessibility attributes.
  const mismatch = await page.locator(`#${chart} [data-scatter-plot] svg`).first().evaluate((svg, source) => {
    const expected = new DOMParser().parseFromString(source, "image/svg+xml").documentElement
    function difference(el, target) {
      if (!el || el.localName !== target.localName || el.namespaceURI !== target.namespaceURI) return target.localName
      for (const attr of target.attributes) {
        if (el.getAttribute(attr.name) !== attr.value) return target.localName + "@" + attr.name
      }
      if (el.children.length !== target.children.length || el.textContent !== target.textContent) return target.localName
      for (let i = 0; i < target.children.length; i++) {
        const different = difference(el.children[i], target.children[i])
        if (different) return different
      }
      return null
    }
    return difference(svg, expected)
  }, native("svg", request))
  assert.equal(mismatch, null, "Displayed SVG differs from native at " + mismatch)
  const table = page.locator(`#${chart} table`)
  assert.match(await table.locator("caption").innerText(), /Morning bike trips/)
  assert.deepEqual(await table.locator("thead th").allTextContents(),
    scene.presentation.accessibility.table.columns.map(c => c.label))
  const names = new Map(scene.sourceMap)
  assert.deepEqual(await table.locator("tbody tr").evaluateAll(rows => rows.map(row => ({
    id: Number(row.dataset.recordId), cells: Array.from(row.cells, cell => cell.textContent)
  }))), scene.rows.map(row => ({
    id: row.id, cells: [String(names.get(row.id)), String(row.x ?? "Missing"), String(row.y ?? "Missing")]
  })))
}

async function hoverMark(page) {
  const mark = page.locator("#first svg circle[data-source-id='trip-02']")
  await mark.hover()
  const tooltip = page.locator("#first [role=tooltip]")
  await tooltip.waitFor({ state: "visible" })
  const content = await tooltip.innerText()
  for (const text of ["trip-02", "Distance (km)", "Travel time (min)"]) assert.ok(content.includes(text), content)
  assert.match(content, /\b3\b/)
  assert.match(content, /\b17\b/)
  await assertBesideTooltip(mark, tooltip)
  const box = await mark.boundingBox()
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  return { x, y }
}

async function checkInteraction(page) {
  await page.evaluate(async ({ pkg, example }) => {
    const { loadScatterRuntime, mountScatter } = await import(pkg)
    const runtime = await loadScatterRuntime()
    window.mountChart = (id, request, adapter = runtime) =>
      mountScatter(document.getElementById(id), adapter, request, { renderer: "svg" })
    window.runtime = runtime
    window.hosts = { first: window.mountChart("first", example), second: window.mountChart("second", example) }
  }, { pkg, example })
  if (process.argv.includes("--audit")) await auditMountedChart(page, "#first")
  const request = structuredClone(example)
  await assertDisplayed(page, request)
  await assertDisplayed(page, example, "second")
  const tooltip = page.locator("#first [role=tooltip]")
  const before = await hoverMark(page)
  // Content shown on hover can be dismissed without moving the pointer or
  // focusing the chart, and that changes nothing else.
  assert.equal(await page.evaluate(() => document.querySelector("#first").contains(document.activeElement)), false)
  await page.keyboard.press("Escape")
  await tooltip.waitFor({ state: "hidden" })
  await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))))
  assert.equal(await tooltip.isHidden(), true, "a stationary pointer does not reopen a dismissed tooltip")
  await assertDisplayed(page, request)
  await page.locator("#keep").hover()
  await hoverMark(page)
  await page.locator("#keep").hover()
  await tooltip.waitFor({ state: "hidden" })
  await hoverMark(page)

  const dispatch = cmd => page.evaluate(cmd => window.hosts.first.dispatch(cmd), cmd)
  const resize = { op: "resizeViewport", expectedRevision: 5, plot: { width: 260, height: 130 } }
  assert.deepEqual(await dispatch(resize), { revision: 6 })
  request.commands.push(resize)
  await tooltip.waitFor({ state: "hidden" })
  await assertDisplayed(page, request)
  const after = await hoverMark(page)
  assert.ok(Math.abs(after.x - before.x) > 40 && Math.abs(after.y - before.y) > 50)

  await page.locator("#first circle[data-source-id='trip-02']").click()
  request.commands.push({ op: "select", expectedRevision: 6, id: "trip-02" })
  await assertDisplayed(page, request)
  // With a selection and focus elsewhere, Escape closes the tooltip and keeps the selection.
  await page.evaluate(() => document.activeElement.blur())
  await page.locator("#keep").hover()
  await hoverMark(page)
  await page.keyboard.press("Escape")
  await tooltip.waitFor({ state: "hidden" })
  await assertDisplayed(page, request)
  const plot = page.locator("#first [data-scatter-plot]")
  await plot.focus()
  await plot.press("ArrowRight")
  request.commands.push({ op: "select", expectedRevision: 7, id: "trip-03" })
  await assertDisplayed(page, request)
  await plot.press("Escape")
  request.commands.push({ op: "select", expectedRevision: 8, id: null })
  await tooltip.waitFor({ state: "hidden" })
  await assertDisplayed(page, request)
  assert.deepEqual(await dispatch({ op: "clear", expectedRevision: 5 }), { error: "staleRevision" })
  assert.deepEqual(await dispatch({ op: "remove", expectedRevision: 9, id: "unknown" }),
    { error: "missingId", id: "unknown" })
  await assertDisplayed(page, request)
  await assertDisplayed(page, example, "second")

  const disposed = await page.evaluate(() => {
    const host = window.hosts.first
    host.dispose()
    host.dispose()
    function exception(fn) {
      try { fn() } catch (error) { return error.name }
    }
    return [exception(() => host.snapshot()), exception(() => host.dispatch({ op: "clear", expectedRevision: 9 }))]
  })
  assert.deepEqual(disposed, ["InvalidStateError", "InvalidStateError"])
  assert.equal(await page.locator("#first [data-semiotic-scatter]").count(), 0)
  assert.equal(await page.locator("#keep").innerText(), "Consumer content")
  await assertDisplayed(page, example, "second")
  await page.evaluate(example => { window.hosts.first = window.mountChart("first", example) }, example)
  await assertDisplayed(page, example)
}

async function checkFailedPresentation(page) {
  const result = await page.evaluate(example => {
    window.hosts.first.dispose()
    window.observedDispatches = 0
    let failNextFrame = false
    const host = window.mountChart("first", example, { createOwner(request) {
      const owner = window.runtime.createOwner(request)
      return { dispatch(cmd) {
        window.observedDispatches++
        return owner.dispatch(cmd)
      }, semanticScene: owner.semanticScene, dispose: () => owner.dispose(), frame() {
        if (failNextFrame) {
          failNextFrame = false
          throw new Error("Injected frame failure")
        }
        return owner.frame()
      } }
    } })
    window.hosts.first = host
    failNextFrame = true
    const receipt = host.dispatch({ op: "remove", expectedRevision: 5, id: "trip-02" })
    return { receipt, committed: host.committedRevision, presented: host.presentedRevision,
      error: host.presentationError?.message, displayed: host.snapshot().sourceRevision }
  }, example)
  assert.deepEqual(result, { receipt: { revision: 6 }, committed: 6, presented: 5,
    error: "Injected frame failure", displayed: 5 })
  await page.locator("#first circle[data-source-id='trip-05']").click()
  await page.locator("#first [data-scatter-plot]").press("ArrowRight")
  assert.equal(await page.evaluate(() => window.observedDispatches), 1, "Inputs on a stale scene dispatched a command")
  const correction = { op: "select", expectedRevision: 6, id: "trip-06" }
  assert.deepEqual(await page.evaluate(cmd => window.hosts.first.dispatch(cmd), correction), { revision: 7 })
  await assertDisplayed(page, { ...example, commands: [...example.commands,
    { op: "remove", expectedRevision: 5, id: "trip-02" }, correction] })
  await assertDisplayed(page, example, "second")
  await page.evaluate(() => { window.hosts.first.dispose(); window.hosts.second.dispose() })
}

async function checkFrameLineage(page) {
  const select = { op: "select", expectedRevision: 5, id: "trip-02" }
  const append = { op: "append", expectedRevision: 6, row: { id: "nested", x: 3, y: 12 } }
  const replies = await page.evaluate(({ example, select, append }) => {
    let fullFrames = 0
    const host = window.mountChart("first", example, { createOwner(request) {
      const owner = window.runtime.createOwner(request)
      return {
        dispatch: cmd => owner.dispatch(cmd), dispose: () => owner.dispose(),
        frame() { fullFrames++; return owner.frame() },
        delta(base) { return { ...owner.delta(base), baseRevision: base + 10 } }
      }
    } })
    window.hosts.first = host
    const selected = host.dispatch(select)
    const recovered = [selected, host.snapshot().sceneRevision, fullFrames, host.presentationError]
    host.dispose()

    const nestedHost = window.mountChart("first", example)
    window.hosts.first = nestedHost
    // The first read serializes the command. Its post-commit metadata read
    // dispatches a newer command before the outer call returns to the view.
    let reads = 0
    let inner
    const outer = nestedHost.dispatch({ ...select, get op() {
      if (++reads === 2) inner = nestedHost.dispatch(append)
      return select.op
    } })
    return [recovered, outer, inner, nestedHost.committedRevision, nestedHost.presentedRevision, nestedHost.presentationError]
  }, { example, select, append })
  assert.deepEqual(replies, [[{ revision: 6 }, 6, 2, null], { revision: 6 }, { revision: 7 }, 7, 7, null])
  await assertDisplayed(page, { ...example, commands: [...example.commands, select, append] })
  await page.evaluate(() => window.hosts.first.dispose())
}

async function checkFrameworkCleanup(page) {
  const cases = await page.evaluate(async ({ pkg, example }) => {
    const { attachScatterplot } = await import(pkg + "/framework")
    return [false, true].map(throwOnDispose => {
      const mount = document.querySelector("#second")
      const notices = []
      let disposals = 0
      const runtime = { createOwner(request) {
        const owner = window.runtime.createOwner(request)
        return { frame: () => owner.frame(), dispose() {
          disposals++
          owner.dispose()
          if (throwOnDispose) throw new Error("Injected owner cleanup failure")
        } }
      } }
      const detach = attachScatterplot(mount, { request: example, runtime }, owner => {
        notices.push(owner ? "mounted" : "cleared")
        if (!owner && notices.length === 2) detach()
      }, error => { throw error })
      let failure = null
      try { detach() } catch (error) { failure = error.message }
      detach()
      return { notices, disposals, failure, children: mount.childElementCount }
    })
  }, { pkg, example })
  for (const [index, result] of cases.entries()) {
    assert.deepEqual(result, { notices: ["mounted", "cleared"], disposals: 1,
      failure: index === 0 ? null : "Injected owner cleanup failure", children: 0 })
  }
}

async function checkKeepSelectedDemo(page, url) {
  const html = await readFile(new URL("../examples/browser-scatter.html", import.meta.url), "utf8")
  await page.route("**/examples/browser-scatter.html", route => route.fulfill({ contentType: "text/html", body: html }))
  await page.route("**/examples/live-scatter.json", route => route.fulfill({ json: example }))
  // Exercise the unchanged example script, resolving its developer import to the installed tarball.
  await page.route("**/packages/browser/dist/index.js", route =>
    route.fulfill({ contentType: "text/javascript", body: 'export * from "/package/dist/index.js"' }))
  await page.goto(url + "examples/browser-scatter.html")
  const plot = page.locator("[data-scatter-plot]")
  await hoverCanvasMark(plot.locator("canvas"), "trip-02")
  await page.getByLabel("Renderer").selectOption("svg")
  const button = page.getByRole("button", { name: "Keep selected trip" })
  const mark = page.locator('circle[data-source-id="trip-02"]')
  for (const mode of ["main", "worker"]) {
    if (mode === "worker") await page.getByLabel("Engine runs on").selectOption(mode)
    await page.waitForFunction(() => document.querySelectorAll("tbody tr").length === 7)
    await plot.press("Escape")
    await page.waitForFunction(() => !document.querySelector('circle[data-selected=true]'))
    await button.click()
    await page.getByText("Select a trip to keep.", { exact: true }).waitFor()
    assert.equal(await page.locator("tbody tr").count(), 7)
    await mark.click()
    await page.locator('circle[data-source-id="trip-02"][data-selected=true]').waitFor()
    await button.click()
    await page.getByText("Kept the selected trip.", { exact: true }).waitFor()
    assert.equal(await page.locator("tbody tr").count(), 1)
    assert.deepEqual(await page.locator("tbody td").allTextContents(), ["trip-02", "3", "17"])
    assert.equal(await page.locator("circle[data-source-id]").count(), 1)
    assert.equal(await mark.getAttribute("data-selected"), "true")
    await mark.hover()
    const tooltip = page.getByRole("tooltip")
    await tooltip.waitFor()
    assert.match(await tooltip.innerText(), /trip-02[\s\S]*Travel time \(min\): 17/)
    await button.hover()
    await tooltip.waitFor({ state: "hidden" })
  }
}

await withPackedBrowser(tarball, async ({ page, browserEngine, wasmRequests, entry, url }) => {
  await checkInteraction(page)
  await checkFailedPresentation(page)
  await checkFrameLineage(page)
  const large = await page.evaluate(() => {
    const source = { version: 2, capacity: 101, plot: { width: 360, height: 200 },
      commands: [{ op: "replace", expectedRevision: 0, rows: Array.from({length: 100}, (_, id) => ({ id, x: id, y: id })) }] }
    window.large = window.mountChart("first", source)
    return window.large.push({id:100, x: 100, y:100})
  })
  assert.ok("revision" in large)
  const table = page.locator("#first table")
  await table.getByRole("button", {name: "Next rows"}).click()
  assert.deepEqual(await table.locator("tbody td").allTextContents(), ["100","100","100"])
  const rowButton = table.locator("tbody button")
  assert.ok(await rowButton.evaluate(button => button === document.activeElement))
  await page.keyboard.press("Enter")
  assert.equal(await page.evaluate(() => window.large.state().selected?.id), "100")
  assert.equal(await rowButton.getAttribute("aria-pressed"), "true")
  await page.evaluate(() => window.large.push({id:101,x:101,y:101}))
  assert.deepEqual(await table.locator("tbody td").allTextContents(), ["101","101","101"])
  assert.equal(await rowButton.getAttribute("aria-pressed"), "false")
  await page.evaluate(() => window.large.setData([{id:4,x:1,y:2}]))
  assert.deepEqual(await table.locator("tbody td").allTextContents(), ["4","1","2"])
  assert.equal(await table.getByRole("button", {name: "Next rows"}).count(), 0)
  const replaced = await page.evaluate(() => window.large.setData([{id:4, x:null, y:2}]))
  assert.ok("revision" in replaced)
  assert.equal(await rowButton.getAttribute("aria-disabled"), "true")
  assert.equal(await page.evaluate(() => window.large.select(4)), false)
  await page.evaluate(() => window.large.dispose())
  await checkFrameworkCleanup(page)
  assert.equal(wasmRequests.length, 1, "All chart owners should use the runtime's one compiled WASM module")
  const wasm = wasmRequests[0]
  assert.equal(dirname(wasm.file), dirname(entry), "The packed loader resolves the adjacent WASM asset")
  assert.ok(wasm.bytes > 8)
  await checkKeepSelectedDemo(page, url)
  console.log(`Packed vanilla consumer passed in ${browserEngine}. Native scene/SVG, hover after resize, keyboard selection, independent owners, recovery, disposal and the main/worker keep-selected demo passed.`)
}, pkg, [{ name: pkg, specifier: pkg + "/framework", tarball }])
