import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { once } from "node:events"
import { mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises"
import { createServer } from "node:http"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { dirname, extname, join, relative, resolve, sep } from "node:path"
import { fileURLToPath } from "node:url"

const { chromium } = createRequire(import.meta.url)("playwright")
const [tarball, cli] = process.argv.slice(2).map(arg => resolve(arg))
assert.ok(tarball && cli, "Usage: node scripts/check-browser-host.mjs <package.tgz> <native-cli>")
const pkg = "@semiotic-experiment/scatter-host"
const example = JSON.parse(await readFile(new URL("../examples/live-scatter.json", import.meta.url), "utf8"))

function native(mode, request) {
  return execFileSync(cli, [mode], { input: JSON.stringify(request), encoding: "utf8" }).trim()
}

async function serveConsumer(consumer, entry) {
  const root = join(consumer, "node_modules", pkg)
  const publicEntry = "/package/" + relative(root, entry).split(sep).join("/")
  assert.ok(entry.startsWith(root + sep), "The bare import must resolve inside the installed tarball")
  const imports = { [pkg]: publicEntry }
  const html = `<!DOCTYPE html><html lang="en"><head><title>External scatter host consumer</title>
    <script type="importmap">${JSON.stringify({ imports })}</script></head><body>
    <main id="first"><p id="keep">Consumer content</p></main><aside id="second"></aside></body></html>`
  const wasmRequests = []
  const server = createServer(async (req, res) => {
    const path = new URL(req.url, "http://localhost").pathname
    if (path === "/") {
      res.writeHead(200, { "Content-Type": "text/html" }).end(html)
      return
    }
    const file = resolve(root, "." + path.slice("/package".length))
    const ext = extname(file)
    if (!path.startsWith("/package/") || !file.startsWith(root + sep) || ![".js", ".mjs", ".wasm"].includes(ext)) {
      res.writeHead(404).end()
      return
    }
    try {
      const bytes = await readFile(file)
      if (ext === ".wasm") wasmRequests.push({ file, bytes: bytes.length })
      res.writeHead(200, { "Content-Type": ext === ".wasm" ? "application/wasm" : "text/javascript" }).end(bytes)
    } catch {
      res.writeHead(404).end()
    }
  })
  server.listen(0, "127.0.0.1")
  await once(server, "listening")
  return { server, url: `http://127.0.0.1:${server.address().port}/`, wasmRequests }
}

async function assertDisplayed(page, request, chart = "first") {
  const scene = JSON.parse(native("scene", request))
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
  const tip = await tooltip.boundingBox()
  const box = await mark.boundingBox()
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  const dx = Math.max(0, tip.x - x, x - tip.x - tip.width)
  const dy = Math.max(0, tip.y - y, y - tip.y - tip.height)
  assert.ok(Math.hypot(dx, dy) < 30, `Tooltip at ${tip.x},${tip.y} misses mark at ${x},${y}`)
  return { x, y }
}

async function checkInteraction(page) {
  await page.evaluate(async ({ pkg, example }) => {
    const { loadScatterRuntime, mountScatter } = await import(pkg)
    const runtime = await loadScatterRuntime()
    window.mountChart = (id, request, adapter = runtime) =>
      mountScatter(document.getElementById(id), adapter, request)
    window.runtime = runtime
    window.hosts = { first: window.mountChart("first", example), second: window.mountChart("second", example) }
  }, { pkg, example })
  const request = structuredClone(example)
  await assertDisplayed(page, request)
  await assertDisplayed(page, example, "second")
  const tooltip = page.locator("#first [role=tooltip]")
  const before = await hoverMark(page)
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
      }, dispose: () => owner.dispose(), frame() {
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

async function main() {
  const consumer = await realpath(await mkdtemp(join(tmpdir(), "semiotic4-browser-consumer-")))
  let server, browser
  try {
    await writeFile(join(consumer, "package.json"), JSON.stringify({ name: "consumer", private: true, type: "module" }))
    execFileSync("npm", ["install", "--offline", "--cache", join(consumer, "npm-cache"), "--ignore-scripts", "--no-audit", "--no-fund",
      "--package-lock=false", tarball], { cwd: consumer })
    const entry = fileURLToPath(execFileSync(process.execPath,
      ["--input-type=module", "-e", `console.log(import.meta.resolve(${JSON.stringify(pkg)}))`],
      { cwd: consumer, encoding: "utf8" }).trim())
    const site = await serveConsumer(consumer, entry)
    server = site.server
    browser = await chromium.launch()
    const page = await browser.newPage({ viewport: { width: 1024, height: 900 } })
    const errors = []
    page.on("pageerror", err => errors.push(err.message))
    await page.goto(site.url)
    await checkInteraction(page)
    await checkFailedPresentation(page)
    assert.deepEqual(errors, [])
    assert.equal(site.wasmRequests.length, 1, "All chart owners should use the runtime's one compiled WASM module")
    const wasm = site.wasmRequests[0]
    assert.equal(dirname(wasm.file), dirname(entry), "The packed loader resolves the adjacent WASM asset")
    assert.ok(wasm.bytes > 8)
    console.log(`Packed vanilla consumer passed in Chromium. Fetched ${wasm.bytes} WASM bytes once. Native scene/SVG, hover after resize, keyboard selection, independent owners, recovery and disposal passed.`)
  } finally {
    await browser?.close()
    if (server) {
      server.closeAllConnections()
      await new Promise(resolve => server.close(resolve))
    }
    await rm(consumer, { recursive: true, force: true })
  }
}

await main()
