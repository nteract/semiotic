import assert from "node:assert/strict"
import { cp, mkdir, mkdtemp, realpath, rm } from "node:fs/promises"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { basename, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { buildFrameworkConsumer, packStaticDeclarations } from "./build-framework-consumer.mjs"
import { assertBesideTooltip } from "./packed-browser-consumer.mjs"
import { serve } from "./serve-consumer.mjs"

const { chromium } = createRequire(import.meta.url)("playwright")
const experiment = fileURLToPath(new URL("../", import.meta.url))
const [tgz, ...flags] = process.argv.slice(2)
if (!tgz || (flags.length && (flags.length !== 2 || flags[0] !== "--out"))) {
  throw new Error("Usage: node scripts/check-frameworks.mjs <host.tgz> [--out <demo-directory>]")
}
const tarball = await realpath(tgz)
const destination = flags[1] && resolve(flags[1])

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
    await plot.locator("canvas").waitFor()
    assert.equal(await renderer.inputValue(), "canvas")
    await renderer.selectOption("svg")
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
    await plot.press("Shift+ArrowRight")
    await page.locator('svg circle[data-selected=true][data-source-id="trip-05"]').waitFor()
    await plot.press("End")
    await page.locator('svg circle[data-selected=true][data-source-id="trip-08"]').waitFor()
    await plot.press("Escape")
    await page.waitForFunction(() => !document.querySelector("svg [data-selected=true]"))
    const before = await page.locator("[data-scatter-plot] > svg").getAttribute("data-source-revision")
    await page.setViewportSize({ width: 640, height: 850 })
    await page.waitForFunction(before => Number(document.querySelector("[data-scatter-plot] > svg")?.getAttribute("data-source-revision")) > Number(before), before)
    await mark.hover()
    await assertBesideTooltip(mark, tip)
    await add.click()
    await page.getByRole("cell", { name: /^new-trip-/ }).waitFor()
    assert.equal(await page.locator("tbody tr").count(), 7)
    const retainedRoot = await chartRoot.elementHandle()
    await page.getByRole("button", { name: "Restore trips" }).click()
    await page.getByRole("cell", { name: /^new-trip-/ }).waitFor({ state: "detached" })
    await mark.waitFor()
    // Each example hands the chart a new request object that says the same thing.
    assert.ok(await chartRoot.evaluate((root, before) => root === before, retainedRoot), kind + " reuses its owner on data changes and equal requests")
    await retainedRoot.dispose()

    const restored = await mark.boundingBox()
    await renderer.selectOption("canvas")
    const canvas = page.locator("[data-scatter-plot] canvas")
    await canvas.waitFor()
    await page.mouse.move(restored.x + restored.width / 2, restored.y + restored.height / 2)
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
  const declarationsTarball = await packStaticDeclarations(experiment, work)
  browser = await chromium.launch()
  for (const kind of ["react", "vue", "angular"]) {
    const { app, adapterTarball } = await buildFrameworkConsumer(kind, experiment, work, tarball, { declarationsTarball })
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
