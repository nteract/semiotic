import assert from "node:assert/strict"
import { once } from "node:events"
import { cp, mkdir, mkdtemp, readFile, realpath, rm } from "node:fs/promises"
import { createServer } from "node:http"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { basename, extname, join, resolve, sep } from "node:path"
import { fileURLToPath } from "node:url"
import { buildFrameworkConsumer } from "./build-framework-consumer.mjs"

const { chromium } = createRequire(import.meta.url)("playwright")
const experiment = fileURLToPath(new URL("../", import.meta.url))
const [tgz, ...flags] = process.argv.slice(2)
if (!tgz || (flags.length && (flags.length !== 2 || flags[0] !== "--out"))) {
  throw new Error("Usage: node scripts/check-frameworks.mjs <host.tgz> [--out <demo-directory>]")
}
const tarball = await realpath(tgz)
const destination = flags[1] && resolve(flags[1])

async function serve(directory) {
  const mime = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript",
    ".wasm": "application/wasm", ".css": "text/css", ".json": "application/json" }
  const server = createServer(async (req, res) => {
    const path = new URL(req.url, "http://localhost").pathname
    const file = resolve(directory, "." + (path.endsWith("/") ? path + "index.html" : path))
    try {
      if (!file.startsWith(directory + sep)) throw Error()
      const bytes = await readFile(file)
      res.writeHead(200, { "Content-Type": mime[extname(file)] ?? "application/octet-stream" }).end(bytes)
    } catch { res.writeHead(404).end() }
  })
  server.listen(0, "127.0.0.1")
  await once(server, "listening")
  return { url: "http://127.0.0.1:" + server.address().port + "/", close: async () => {
    server.closeAllConnections()
    await new Promise(resolve => server.close(resolve))
  } }
}

function deferred() {
  let resolve
  const promise = new Promise(done => { resolve = done })
  return { promise, resolve }
}

async function checkBrowser(browser, kind, url) {
  const context = await browser.newContext({ viewport: { width: 920, height: 900 } })
  const page = await context.newPage()
  page.setDefaultTimeout(10000)
  const faults = []
  page.on("pageerror", e => faults.push(e.message))
  page.on("console", e => { if (/hydration|NG05\d{2}/i.test(e.text()) && ["warning","error"].includes(e.type())) faults.push(e.text()) })
  const scripts = deferred()
  try {
    await page.route("**/*.js", async route => { await scripts.promise; await route.continue().catch(() => {}) })
    await page.goto(url, { waitUntil: "commit" })
    const shell = page.locator("#chart div").first()
    await shell.waitFor({ state: "attached" })
    assert.equal(await shell.locator("svg,canvas,table").count(), 0, kind + " server-rendered placeholder")
    await shell.evaluate(el => { window.ssrChartContainer = el })
    scripts.resolve()
    const mount = page.getByRole("button", { name: "Mount chart", exact: true })
    const unmount = page.getByRole("button", { name: "Unmount chart" })
    const add = page.getByRole("button", { name: "Add trip" })
    const plot = page.locator("[data-scatter-plot]")
    const renderer = page.getByLabel("Renderer")
    const execution = page.getByLabel("Execution")
    const tip = page.getByRole("tooltip")
    const mark = page.locator('svg circle[data-source-id="trip-02"]')
    const chartRoot = page.locator("[data-semiotic-scatter]")
    await mark.waitFor()
    assert.ok(await chartRoot.evaluate(el => el.parentElement === window.ssrChartContainer), kind + " hydrated container")
    assert.deepEqual(await page.locator("tbody tr").allTextContents().then(rows => [rows.length,rows.some(r => r.includes("Missing"))]), [7,true])
    await mark.hover()
    await tip.waitFor()
    assert.match(await tip.innerText(), /trip-02[\s\S]*17/)
    await page.getByRole("heading").hover()
    await tip.waitFor({ state: "hidden" })
    await mark.click()
    await page.locator('svg circle[data-selected=true][data-source-id="trip-02"]').waitFor()
    await plot.press("End")
    await page.locator('svg circle[data-selected=true][data-source-id="trip-08"]').waitFor()
    await plot.press("Escape")
    await page.waitForFunction(() => !document.querySelector("svg [data-selected=true]"))
    const before = await page.locator("[data-scatter-plot] > svg").getAttribute("data-source-revision")
    await page.setViewportSize({ width: 640, height: 850 })
    await page.waitForFunction(before => Number(document.querySelector("[data-scatter-plot] > svg")?.getAttribute("data-source-revision")) > Number(before), before)
    await mark.hover()
    const m = await mark.boundingBox()
    const t = await tip.boundingBox()
    const cx = m.x + m.width/2, cy = m.y + m.height/2
    assert.ok(t && Math.hypot(Math.max(0,t.x-cx,cx-t.x-t.width), Math.max(0,t.y-cy,cy-t.y-t.height)) < 30,
      kind + " tooltip anchored after resize")
    await add.click()
    await page.getByRole("cell", { name: /^new-trip-/ }).waitFor()
    assert.equal(await page.locator("tbody tr").count(), 7)

    await renderer.selectOption("canvas")
    const canvas = page.locator("[data-scatter-plot] canvas")
    await canvas.waitFor()
    await page.mouse.move(cx, cy)
    await tip.waitFor()
    assert.match(await tip.innerText(), /trip-02/)
    const worker = page.waitForEvent("worker")
    await execution.selectOption("worker")
    await worker
    await canvas.waitFor()
    await add.click()
    await page.getByRole("cell", { name: /^new-trip-/ }).waitFor()
    await plot.press("Home")
    await tip.waitFor()
    await renderer.selectOption("svg")
    await mark.waitFor()
    await mark.hover()
    await tip.waitFor()
    assert.match(await tip.innerText(), /trip-02/)
    await unmount.click()
    await chartRoot.waitFor({ state: "detached" })
    assert.equal(await page.locator("#chart table").count(), 0)
    await page.getByRole("button", { name: "Add trip", disabled: true }).waitFor()

    // Revoke an owner while the worker is still acquiring its WASM binary.
    const downloading = deferred(), release = deferred()
    await context.route("**/*.wasm", async route => {
      downloading.resolve()
      await release.promise
      await route.continue().catch(() => {})
    })
    await mount.click()
    let timer
    try {
      await Promise.race([downloading.promise, new Promise((_, reject) => { timer = setTimeout(() => reject(Error("WASM request timed out")), 10000) })])
      await unmount.click()
    } finally { clearTimeout(timer); release.resolve() }
    await mount.click()
    await mark.waitFor()
    assert.equal(await page.locator("#chart [data-semiotic-scatter]").count(), 1)
    await add.click()
    await page.getByRole("cell", { name: /^new-trip-/ }).waitFor()
    await unmount.click()
    await chartRoot.waitFor({ state: "detached" })
    assert.deepEqual(faults, [], kind + " hydration and runtime errors")
  } finally {
    scripts.resolve()
    await context.close()
  }
}

const work = await realpath(await mkdtemp(join(tmpdir(), "semiotic4-frameworks-")))
let browser
try {
  browser = await chromium.launch()
  for (const kind of ["react", "vue", "angular"]) {
    const { app, adapterTarball } = await buildFrameworkConsumer(kind, experiment, work, tarball)
    const site = await serve(app)
    try { await checkBrowser(browser, kind, site.url) } finally { await site.close() }
    if (destination) {
      await mkdir(join(destination, "packages"), { recursive: true })
      await cp(app, join(destination, kind), { recursive: true })
      await cp(adapterTarball, join(destination, "packages", basename(adapterTarball)))
    }
    console.log(kind + " packed consumer passed SSR, hydration, SVG/Canvas, input, worker and disposal")
  }
  if (destination) await cp(tarball, join(destination, "packages", basename(tarball)))
} finally {
  await browser?.close()
  await rm(work, { recursive: true, force: true })
}
