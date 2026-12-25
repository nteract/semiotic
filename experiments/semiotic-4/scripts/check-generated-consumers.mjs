import { readingButton } from "./table-reading.mjs"
import assert from "node:assert/strict"
import { execFileSync, spawnSync } from "node:child_process"
import { cp, lstat, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { basename, dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { buildFrameworkConsumer, packPackage } from "./build-framework-consumer.mjs"
import { hoverCanvasMark, hoverCanvasReading, paintedDisks } from "./canvas-mark-check.mjs"
import { serve } from "./serve-consumer.mjs"
import { packMigration } from "./dashboard-packages.mjs"
import { withDependencies } from "./packed-dependencies.mjs"
import { checkProfileInstall } from "./check-profile-install.mjs"
import { checkRegionalExport } from "./check-regional-export.mjs"

const { chromium } = createRequire(import.meta.url)("playwright")
const experiment = fileURLToPath(new URL("../", import.meta.url))
const [scatter, statics, ...flags] = process.argv.slice(2)
if (!scatter || !statics || (flags.length && (flags.length !== 2 || flags[0] !== "--out"))) {
  throw Error("Usage: node scripts/check-generated-consumers.mjs <scatter-host.tgz> <static-host.tgz> [--out <new-directory>]")
}
const scatterTarball = await realpath(scatter), staticTarball = await realpath(statics)
const destination = flags[1] && resolve(flags[1])
const nativeFlags = ["--static-bin", process.env.SEMIOTIC4_STATIC_BIN ?? "semiotic4-static",
  "--scatter-bin", process.env.SEMIOTIC4_SCATTER_BIN ?? "semiotic4-scatter"]
const charts = ["line", "bar", "scatter"]
const frameworks = ["react", "vue", "angular"]
const fixture = chart => join(experiment, "examples", chart === "scatter" ? "live-scatter.json" : chart + ".json")
const work = await realpath(await mkdtemp(join(tmpdir(), "semiotic4-generated-")))
const emitter = join(work, "node_modules/.bin/semiotic4-emit")
const demo = join(work, "demos")

function emit(kind, input, output) {
  execFileSync(emitter, [kind, input, "--out", output, ...nativeFlags], { stdio: "inherit" })
}

async function checkCLI() {
  const refused = async (args, diagnostic) => {
    const result = spawnSync(emitter, [...args, ...nativeFlags], { encoding: "utf8" })
    assert.equal(result.status, 1)
    assert.match(result.stderr, diagnostic)
  }
  const input = join(work, "edge-case.json"), out = join(work, "edge-output")
  const sample = JSON.parse(await readFile(fixture("line"), "utf8"))
  const text = '"<& ${label} </script><strong>data</strong>'
  sample.title = text
  await writeFile(input, JSON.stringify({ animation: true, ...sample }))
  await refused(["../react", input, "--out", out], /semiotic4-emit/)
  await refused(["react", input, "--out", out, "--out", out], /semiotic4-emit/)
  await refused(["react", input, "--out", out, "--unknown", "value"], /semiotic4-emit/)
  emit("angular", input, out)
  assert.equal(JSON.parse(await readFile(join(out, "fallback.json"), "utf8")).scene.labels.title, text)
  assert.doesNotMatch(await readFile(join(out, "generated-chart.component.html"), "utf8"), /<strong>|\$\{label\}/)
  assert.equal(JSON.parse(await readFile(join(out, "animation.json"), "utf8")), true)
  assert.deepEqual(JSON.parse(await readFile(join(out, "request.json"), "utf8")), sample)
  await writeFile(join(out, "keep"), "user edits")
  await refused(["react", input, "--out", out], /EEXIST/)
  assert.equal(await readFile(join(out, "keep"), "utf8"), "user edits")
  const labeled = join(work, "labeled")
  const bars = { ...JSON.parse(await readFile(fixture("bar"), "utf8")), orientation: "horizontal",
    title: "Change", axes: { x: { label: "Units" }, y: { label: "Day" } }, units: { value: { currency: "USD" } },
    annotations: [{ type: "label", id: "gain", pointId: "thu", label: "Up & ahead", placement: "fixed", noWrap: true, dx: -100, dy: -12 }] }
  await writeFile(input, JSON.stringify(bars))
  execFileSync(emitter, ["vanilla", input, "--profile", "static", "--out", labeled, ...nativeFlags])
  const frame = JSON.parse(await readFile(join(labeled, "fallback.json"), "utf8"))
  assert.deepEqual(frame.columns, ["ID", "Day", "Units", "Status"])
  assert.deepEqual(frame.rows.at(-1).slice(0, 3), ["thu", "Thu", "USD 9.00"])
  assert.equal(frame.title, "Change")
  assert.equal(frame.alt, "Change. Up & ahead")
  assert.match(await readFile(join(labeled, "index.html"), "utf8"), /alt="Change\. Up &amp; ahead"/)
  const named = join(work, "named")
  await writeFile(input, JSON.stringify({ ...sample, units: { x: { time: "utc" } }, series: ["East"],
    rows: [{ id: "a", series: "East", x: 0, y: 1 }] }))
  execFileSync(emitter, ["vanilla", input, "--profile", "static", "--out", named, ...nativeFlags])
  const namedPage = await readFile(join(named, "index.html"), "utf8")
  assert.match(namedPage, /<th[^>]*>Series<\/th>/)
  assert.match(namedPage, /<td[^>]*>East<\/td>\s*<td[^>]*>1970-01-01<\/td>/)
  const absent = join(work, "refused")
  for (const bad of [JSON.stringify({ ...sample, animation: { mystery: true } }), JSON.stringify(sample).replace("{", '{"animation":false,"animation":true,'), "{", "null", '{"version":1}', JSON.stringify({ ...sample, extra: true }),
    JSON.stringify({ ...sample, rows: [sample.rows[0], sample.rows[0]] })]) {
    await writeFile(input, bad)
    await refused(["vue", input, "--out", absent], /./)
  }
  const scatter = JSON.parse(await readFile(fixture("scatter"), "utf8"))
  scatter.commands[0].expectedRevision += 1
  await writeFile(input, JSON.stringify(scatter))
  await refused(["react", input, "--out", absent], /staleRevision/)
  await assert.rejects(realpath(absent), { code: "ENOENT" })
}

async function checkVanilla(browser) {
  for (const chart of charts) {
    const dir = join(work, "vanilla-" + chart), out = join(work, "vanilla-dist-" + chart)
    const authored = join(work, "vanilla-" + chart + ".json")
    const request = JSON.parse(await readFile(fixture(chart), "utf8"))
    await writeFile(authored, JSON.stringify({ ...request, animation: { transition: false, changes: true } }))
    emit("vanilla", authored, dir)
    await writeFile(join(dir, "client.js"), 'import { mount } from "./chart.js"\nwindow.handle = mount(document.getElementById("chart"), { onChange: owner => window.chart = owner })\n')
    execFileSync(process.execPath, [join(dir, "build.mjs"), out], { cwd: dir })
    const site = await serve(out), page = await browser.newPage()
    try {
      await page.goto(site.url)
      await page.waitForFunction(() => window.chart?.animation)
      await page.evaluate(() => chart.animation.ready)
      await page.evaluate(async kind => {
        const row = kind === "bar" ? { id: "new", category: "New", value: 42 } : { id: "new", x: 1, y: 42 }
        const receipt = await chart.push(row)
        if (receipt && "error" in receipt) throw Error(receipt.error)
        window.handle.setAnimation(false)
        if (chart.animation) throw Error("explicit animation override was ignored")
      }, chart)
      await readingButton(page.locator('[data-live] table'), "new").waitFor()
    } finally { await page.close(); await site.close() }
  }
}

async function prepare(app, kind) {
  await cp(join(experiment, "examples/generated", kind), app, { recursive: true })
  await cp(join(experiment, "examples/generated/updated.ts"), join(app, "updated.ts"))
  for (const chart of charts) {
    const author = JSON.parse(await readFile(fixture(chart), "utf8"))
    if (chart === "bar") {
      Object.assign(author, { title: "Daily net sales", axes: { x: { label: "Day" }, y: { label: "Sales" } } })
      author.units = { value: { currency: "USD" } }
    }
    const authored = join(app, chart + "-author.json")
    await writeFile(authored, JSON.stringify({ ...author, animation: { transition: false, changes: true } }))
    emit(kind, authored, join(app, chart))
  }
  // Compile an empty initial chart with a populated fallback bound by its consumer.
  const emptyRequest = join(app, "empty-request.json")
  const sample = JSON.parse(await readFile(fixture("scatter"), "utf8"))
  await writeFile(emptyRequest, JSON.stringify({ ...sample, commands: [] }))
  emit(kind, emptyRequest, join(app, "empty"))
  if (kind === "angular") {
    const tsconfig = join(app, "tsconfig.app.json")
    const config = JSON.parse(await readFile(tsconfig, "utf8"))
    config.files.push("check-empty.ts")
    await writeFile(tsconfig, JSON.stringify(config, null, 2))
  }
}

async function checkInstalled(app, kind) {
  if (kind !== "react") return
  await cp(join(experiment, "scripts/check-v3-profile.mjs"), join(app, "check-v3-profile.mjs"))
  execFileSync(process.execPath, ["check-v3-profile.mjs"], { cwd: app, stdio: "inherit",
    env: { ...process.env, SEMIOTIC4_STATIC_BIN: nativeFlags[1], SEMIOTIC4_SCATTER_BIN: nativeFlags[3] } })
}

async function checkFallback(page, chart, expected) {
  const section = page.locator("#" + chart)
  const image = section.getByRole("img")
  await image.waitFor()
  assert.equal(await image.getAttribute("alt"), expected.title)
  assert.ok(await image.evaluate(img => img.complete && img.naturalWidth > 0), chart + " native SVG image decoded")
  const table = section.getByRole("table")
  assert.deepEqual(await table.locator("tbody tr").evaluateAll(rows => rows.map(row => row.cells[0].textContent)), expected.ids)
  assert.match(await table.textContent(), /Missing/i)
  if (chart === "bar") assert.match(await table.textContent(), /USD -3\.00/)
}

async function checkBrowser(browser, url, expected) {
  const disabled = await browser.newContext({ javaScriptEnabled: false })
  try {
    const page = await disabled.newPage()
    await page.goto(url)
    for (const chart of charts) await checkFallback(page, chart, expected[chart])
  } finally { await disabled.close() }

  const failed = await browser.newContext()
  try {
    const page = await failed.newPage()
    await page.route("**/*.wasm", route => route.abort())
    await page.goto(url)
    for (const chart of charts) {
      await page.locator("#" + chart).getByRole("alert").waitFor()
      await checkFallback(page, chart, expected[chart])
    }
  } finally { await failed.close() }

  const context = await browser.newContext({ viewport: { width: 920, height: 900 } })
  try {
    const page = await context.newPage(), faults = []
    page.setDefaultTimeout(12000)
    page.on("pageerror", error => faults.push(error.message))
    page.on("console", msg => { if (["warning", "error"].includes(msg.type()) && /hydrat|NG05\d{2}/i.test(msg.text())) faults.push(msg.text()) })
    let resume
    const scripts = new Promise(resolve => { resume = resolve })
    await page.route("**/*.js", async route => { await scripts; await route.continue().catch(() => {}) })
    try {
      await page.goto(url, { waitUntil: "commit" })
      await page.locator("#scatter table").waitFor()
      await page.locator("main").evaluate(main => { window.serverMain = main })
    } finally { resume() }
    for (const chart of charts) {
      await page.locator("#" + chart).locator("canvas").first().waitFor()
      assert.equal(await page.locator("#" + chart + " img:visible").count(), 0)
      await page.locator("#" + chart + " [data-animation-status]").waitFor({ state: "attached" })
    }
    assert.ok(await page.locator("main").evaluate(main => main === window.serverMain), "Hydrated server main")
    await page.getByRole("button", { name: "Push sample" }).click()
    for (const chart of charts) {
      const section = page.locator("#" + chart)
      const id = "pushed-" + chart + "-1"
      await readingButton(section, id).waitFor()
      if (chart === "scatter") {
        await hoverCanvasMark(section.locator("canvas"), id)
        await section.getByRole("heading").hover()
        await section.getByRole("tooltip").waitFor({ state: "hidden" })
        continue
      }
      await hoverCanvasReading(section, new RegExp(id))
      const tip = section.getByRole("tooltip")
      await page.getByRole("heading").first().hover()
      await tip.waitFor({ state: "hidden" })
    }
    await page.getByRole("button", { name: "Update data" }).click()
    for (const chart of charts) await readingButton(page.locator("#" + chart), "extra-" + chart).waitFor()
    const svg = page.locator("#line [data-static-live] svg[role=group]")
    const before = await svg.boundingBox()
    await page.setViewportSize({ width: 350, height: 780 })
    await page.waitForFunction(width => document.querySelector("#line [data-static-live] svg").getBoundingClientRect().width < width, before.width)
    for (const chart of charts) {
      const section = page.locator("#" + chart)
      if (chart === "scatter") {
        await hoverCanvasMark(section.locator("canvas"), "extra-scatter")
        assert.match(await section.getByRole("tooltip").innerText(), /extra-scatter[\s\S]*17/)
        await section.getByRole("heading").hover()
        await section.getByRole("tooltip").waitFor({ state: "hidden" })
        continue
      }
      await hoverCanvasReading(section, new RegExp("extra-" + chart))
      const tip = section.getByRole("tooltip")
      assert.match(await tip.innerText(), chart === "bar" ? /USD 17\.00/ : /17/)
      await section.getByRole("heading").hover()
      await tip.waitFor({ state: "hidden" })
    }
    const canvas = page.locator("#scatter canvas")
    const point = await hoverCanvasMark(canvas, "extra-scatter")
    await page.mouse.click(point.x, point.y)
    const rings = await paintedDisks(canvas, [0x121d28])
    assert.ok(rings.some(r => Math.hypot(r.x - point.x, r.y - point.y) < 5), "Selected scatter disk has an outline")
    await page.getByRole("button", { name: "Unmount charts" }).click()
    await page.getByRole("button", { name: "Mount charts", exact: true }).waitFor()
    assert.equal(await page.locator("main svg,main canvas,main table").count(), 0)
    await page.getByRole("button", { name: "Mount charts" }).click()
    for (const chart of charts) await readingButton(page.locator("#" + chart), "extra-" + chart).waitFor()
    await page.getByRole("button", { name: "Restore data" }).click()
    for (const chart of charts) {
      const section = page.locator("#" + chart)
      await readingButton(section, "extra-" + chart).waitFor({ state: "detached" })
      if (chart === "scatter") await hoverCanvasMark(section.locator("canvas"), "trip-02")
      else await hoverCanvasReading(section, new RegExp(expected[chart].ids[0]))
      const ids = await section.getByRole("table").locator("tbody tr").evaluateAll(rows => rows.map(row => row.cells[0].textContent))
      assert.deepEqual(ids, expected[chart].ids)
    }
    assert.deepEqual(faults, [])
  } finally { await context.close() }
}

let browser
try {
  const emitterTarball = packPackage(join(experiment, "packages/source-emitter"), work)
  await writeFile(join(work, "package.json"), '{"name":"isolated-emitter","private":true}')
  execFileSync("npm", ["install", "--offline", "--ignore-scripts", "--no-audit", "--no-fund", "--package-lock=false", emitterTarball, ...withDependencies([scatterTarball, staticTarball])], { cwd: work })
  const migrationTarball = await packMigration(work, join(work, "node_modules/@semiotic-experiment/static-host/dist"))
  await checkCLI()
  if (destination) {
    await lstat(destination).then(() => { throw Error("Output directory already exists: " + destination) },
      error => { if (error.code !== "ENOENT") throw error })
    await mkdir(join(demo, "packages"), { recursive: true })
    for (const tarball of [emitterTarball, ...withDependencies([scatterTarball, staticTarball])]) await cp(tarball, join(demo, "packages", basename(tarball)))
  }
  browser = await chromium.launch()
  await checkVanilla(browser)
  for (const kind of frameworks) {
    const { app, adapterTarball, rebuild } = await buildFrameworkConsumer(kind, experiment, work, scatterTarball,
      { staticTarball, prepare, checkInstalled, migrationTarball: kind === "react" ? migrationTarball : undefined, title: "Generated Semiotic charts" })
    const source = join(work, kind + "-application")
    const expected = {}
    for (const chart of charts) {
      const frame = JSON.parse(await readFile(join(source, chart, "fallback.json"), "utf8"))
      expected[chart] = chart === "scatter" ? { ids: frame.rows.map(row => row[0]), title: frame.title }
        : { ids: frame.scene.rows.map(row => row.id), title: frame.scene.labels.title }
    }
    const site = await serve(app)
    try { await checkBrowser(browser, site.url, expected) } finally { await site.close() }
    if (destination) {
      await cp(app, join(demo, kind), { recursive: true })
      for (const chart of charts) await cp(join(source, chart), join(demo, "sources", kind, chart), { recursive: true })
      await cp(adapterTarball, join(demo, "packages", basename(adapterTarball)))
    }
    if (kind === "react") {
      await checkProfileInstall(work, migrationTarball, staticTarball, browser)
      await checkRegionalExport(browser, rebuild, nativeFlags[1])
    }
    console.log(kind + " generated line, bar and scatter passed SSR, WASM failure, hydration, update, resize, tooltip and cleanup checks")
  }
  if (destination) {
    await writeFile(join(demo, "index.html"), '<!doctype html><html lang="en"><meta charset="utf-8"><title>Generated Semiotic charts</title><h1>Generated Semiotic charts</h1><ul>' +
    frameworks.map(kind => '<li><a href="./' + kind + '/">' + kind + '</a></li>').join("") + '</ul></html>')
    await mkdir(dirname(destination), { recursive: true })
    await mkdir(destination)
    await cp(demo, destination, { recursive: true })
  }
} finally {
  await browser?.close()
  await rm(work, { recursive: true, force: true })
}
