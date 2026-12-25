import { readingButton } from "./table-reading.mjs"
import { hoverCanvasMark, hoverCanvasReading } from "./canvas-mark-check.mjs"
import assert from "node:assert/strict"
import { execFileSync, spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { cp, lstat, mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { basename, dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { gzipSync } from "node:zlib"
import { buildDeliveryApplication, packPackage } from "./build-framework-consumer.mjs"
import { dependencySpecs } from "./packed-dependencies.mjs"
import { serve } from "./serve-consumer.mjs"

const { chromium } = createRequire(import.meta.url)("playwright")
const experiment = fileURLToPath(new URL("../", import.meta.url))
const [snapshot, scatter, statics, ...flags] = process.argv.slice(2)
if (!statics || (flags.length && (flags[0] !== "--out" || flags.length !== 2))) {
  throw Error(
    "Usage: node scripts/check-delivery-consumers.mjs <snapshot.tgz> <scatter-host.tgz> <static-host.tgz> [--out <new-directory>]"
  )
}
const packages = {
  snapshot: await realpath(snapshot),
  "scatter-host": await realpath(scatter),
  "static-host": await realpath(statics)
}
const scope = "@semiotic-experiment/"
const destination = flags[1] && resolve(flags[1])
if (destination)
  await lstat(destination).then(
    () => {
      throw Error("Output directory already exists: " + destination)
    },
    (error) => {
      if (error.code !== "ENOENT") throw error
    }
  )
const work = await realpath(await mkdtemp(join(tmpdir(), "semiotic4-delivery-")))
const demo = join(work, "demos")
const emitter = join(work, "node_modules/.bin/semiotic4-emit")
const chartKinds = ["line", "bar", "scatter"]
const nativeFlags = [
  "--static-bin",
  process.env.SEMIOTIC4_STATIC_BIN ?? "semiotic4-static",
  "--scatter-bin",
  process.env.SEMIOTIC4_SCATTER_BIN ?? "semiotic4-scatter"
]
const get = async (path) => JSON.parse(await readFile(path, "utf8"))
const put = (path, value) => writeFile(path, JSON.stringify(value, null, 2))
const measurements = []

// Capture responses on first navigation. The later replacement, hover and
// teardown probes may fetch additional files that are outside startup cost.
function observeNavigation(page) {
  const responses = []
  const record = (response) => {
    if (response.url().startsWith("http:")) responses.push(response)
  }
  page.on("response", record)
  return async function finish(name) {
    await page.waitForLoadState("networkidle")
    page.off("response", record)
    const files = []
    for (const response of responses) {
      assert.ok(response.ok(), "Startup request failed: " + response.url())
      const body = await response.body()
      files.push([
        new URL(response.url()).pathname,
        response.request().resourceType(),
        body.length,
        gzipSync(body, { level: 9 }).length
      ])
    }
    files.sort(([a], [b]) => a.localeCompare(b))
    measurements.push({
      page: name,
      rawBytes: files.reduce((sum, file) => sum + file[2], 0),
      gzip9Bytes: files.reduce((sum, file) => sum + file[3], 0),
      responses: files
    })
  }
}
const fixture = (name) => join(experiment, "examples", name + ".json")
const inputFor = (profile, chart) =>
  profile === "snapshot" ? fixture("snapshot-compile") : fixture(chart === "scatter" ? "live-scatter" : chart)
const run = (cwd, command, args) => execFileSync(command, args, { cwd, stdio: "inherit" })
function emit(kind, profile, input, output) {
  run(work, emitter, [kind, input, "--profile", profile, "--out", output, ...nativeFlags])
}

async function sourceFiles(app, kind, profile) {
  const charts = profile === "snapshot" ? ["scatter"] : chartKinds
  for (const chart of charts) {
    const dir = join(app, chart)
    emit(kind, profile, inputFor(profile, chart), dir)
    const manifest = await get(join(dir, "integration.json"))
    assert.equal(manifest.framework, kind)
    assert.equal(manifest.profile, profile)
    assert.equal(manifest.chart, chart)
    assert.equal(manifest.inputs.includes("renderer"), profile !== "static")
    assert.deepEqual(manifest.files.sort(), (await readdir(dir)).sort())
    if (profile !== "dynamic") {
      assert.equal(Object.hasOwn(manifest.dependencies, scope + "scatter-host"), false)
      assert.equal(Object.hasOwn(manifest.dependencies, scope + "static-host"), false)
      assert.equal(Object.hasOwn(manifest.dependencies, scope + "snapshot"), profile === "snapshot")
    }
    if (destination) await cp(dir, join(demo, "sources", kind, profile, chart), { recursive: true })
  }
  if (profile !== "snapshot") return []
  // Reuse ID 1 with different values and introduce a new ID and an omission.
  const second = await get(inputFor(profile, "scatter"))
  second.source.sourceRevision++
  second.source.rows = [
    { id: 1, x: 0, y: 10 },
    { id: 8, x: 2, y: null },
    { id: 11, x: 4, y: 17 },
    { id: 12, x: 6, y: 24 }
  ]
  const input = join(app, "second-input.json"),
    revised = join(app, "second")
  await put(input, second)
  emit(kind, profile, input, revised)
  const first = await get(join(app, "scatter/delivery.json")),
    next = await get(join(revised, "delivery.json"))
  assert.notEqual(first.snapshotId, next.snapshotId)
  await put(join(app, "revised.json"), next)
  return [join(app, "scatter", first.asset), join(revised, next.asset)]
}

const appFiles = { react: ["App.tsx", "tsx"], vue: ["App.vue", "vue"], angular: ["app.ts", "ts"] }
async function frameworkApplication(kind, profile, app) {
  const dependencies = profile === "snapshot" ? { [scope + "snapshot"]: "file:" + packages.snapshot } : {}
  let assets
  const built = await buildDeliveryApplication(kind, experiment, app, dependencies, async (dir) => {
    assets = await sourceFiles(dir, kind, profile)
    const [filename, ext] = appFiles[kind]
    await cp(join(experiment, "examples/delivery", kind, profile + "." + ext), join(dir, filename))
  })
  for (const asset of assets) await cp(asset, join(built, basename(asset)))
  return built
}

async function vanillaApplication(profile, app) {
  await mkdir(app)
  const assets = await sourceFiles(app, "vanilla", profile)
  const kinds = profile === "snapshot" ? ["scatter"] : chartKinds
  const dependencies = Object.fromEntries(
    (profile === "dynamic"
      ? ["scatter-host", "static-host"]
      : profile === "snapshot"
        ? ["snapshot"]
        : []
    ).map((pkg) => [scope + pkg, "file:" + packages[pkg]])
  )
  // A host depends on the package the hosts share. Its tarball sits beside the host's.
  if (profile === "dynamic") Object.assign(dependencies, dependencySpecs(packages["scatter-host"], packages["static-host"]))
  await put(join(app, "package.json"), {
    name: "vanilla-" + profile,
    private: true,
    type: "module",
    dependencies: { ...dependencies, vite: "8.3.3" }
  })
  run(app, "npm", ["install", "--ignore-scripts", "--no-audit", "--no-fund", "--package-lock=false"])
  const markup = await Promise.all(
    kinds.map(async (chart) => {
      const html = await readFile(join(app, chart, "index.html"), "utf8")
      return (
        '<section id="' +
        (profile === "snapshot" ? profile : chart) +
        '">' +
        html.match(/<main id="chart">([\s\S]*)<\/main>/)[1] +
        "</section>"
      )
    })
  )
  let script
  let controls = ""
  if (profile === "static") {
    script =
      kinds.map((chart) => "import {mount as " + chart + '} from "./' + chart + '/chart.js"').join("\n") +
      "\n" +
      kinds.map((chart) => chart + '(document.getElementById("' + chart + '"))').join("\n")
  } else {
    script = await readFile(join(experiment, "examples/delivery/vanilla", profile + ".js"), "utf8")
    controls =
      profile === "snapshot"
        ? '<button id="toggle">Unmount</button><button id="change">Change artifact</button><button id="missing">Try missing artifact</button><button id="renderer">Switch renderer</button><output aria-label="Selected record">None</output>'
        : '<button id="change">Update data</button><button id="dispose">Dispose charts</button>'
  }
  const imports =
    profile === "dynamic"
      ? {
          [scope + "scatter-host/framework"]: "./engine/framework.js",
          [scope + "host-core/"]: "./host-core/",
          [scope + "static-host"]: "./static-engine/index.js"
        }
      : {}
  await writeFile(
    join(app, "index.html"),
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Vanilla chart delivery</title>' +
      (profile === "dynamic" ? '<script type="importmap">' + JSON.stringify({ imports }) + "</script>" : "") +
      "</head><body><main><h1>Vanilla " +
      profile +
      " charts</h1>" +
      controls +
      markup.join("") +
      '</main><script type="module" src="./client.js"></script></body></html>'
  )
  await cp(join(experiment, "examples/frameworks/shared/demo.css"), join(app, "demo.css"))
  await writeFile(join(app, "client.js"), 'import "./demo.css"\n' + script)
  await writeFile(
    join(app, "vite.config.mjs"),
    'export default { base:"./", build:{rolldownOptions:{external:' +
      JSON.stringify(Object.keys(imports)) +
      "}}}"
  )
  run(app, join(app, "node_modules/.bin/vite"), ["build"])
  const built = join(app, "dist")
  for (const asset of assets) await cp(asset, join(built, basename(asset)))
  if (profile === "dynamic") {
    await cp(join(app, "node_modules", scope + "scatter-host/dist"), join(built, "engine"), {
      recursive: true
    })
    await cp(join(app, "node_modules", scope + "static-host/dist"), join(built, "static-engine"), {
      recursive: true
    })
    await cp(join(app, "node_modules", scope + "host-core/dist"), join(built, "host-core"), { recursive: true })
  }
  return built
}

async function verifyVanillaEntry(browser, app, profile) {
  for (const chart of profile === "snapshot" ? ["scatter"] : chartKinds) {
    const source = join(app, chart)
    const out = join(app, "standalone-" + chart)
    run(source, process.execPath, ["build.mjs", out])
    const site = await serve(out)
    try {
      const page = await browser.newPage()
      const errors = []
      page.on("pageerror", (error) => errors.push(error.message))
      const finish = observeNavigation(page)
      await page.goto(site.url)
      if (profile === "static") {
        assert.deepEqual(await readdir(out), ["index.html"])
        const frame = await get(join(source, "fallback.json"))
        assert.equal(await page.getByRole("img").getAttribute("alt"), frame.title)
        assert.equal(await page.getByRole("row").count(), frame.rows.length + 1)
      } else {
        await page.locator("[data-live] canvas").first().waitFor()
        assert.equal(await page.locator("[data-fallback]").isHidden(), true)
      }
      await finish("standalone/" + profile + "/" + chart)
      assert.deepEqual(errors, [])
      await page.close()
      if (destination) await cp(out, join(demo, "standalone", profile, chart), { recursive: true })
    } finally {
      await site.close()
    }
  }
}

async function checkInitial(page, profile, app) {
  for (const chart of profile === "snapshot" ? ["scatter"] : chartKinds) {
    const frame = await get(join(app, chart, "fallback.json"))
    const section = page.locator("#" + (profile === "snapshot" ? profile : chart))
    if (profile === "snapshot") {
      const { snapshotId } = await get(join(app, chart, "delivery.json"))
      assert.equal(
        await section.locator("[data-snapshot-source]").getAttribute("data-snapshot-source"),
        snapshotId
      )
    }
    const img = section.getByRole("img")
    assert.equal(await img.getAttribute("alt"), frame.title)
    assert.ok(await img.evaluate((el) => el.complete && el.naturalWidth > 0))
    const table = section.getByRole("table")
    const actual = await table
      .locator("tbody tr")
      .evaluateAll((rows) => rows.map((row) => Array.from(row.cells, (c) => c.textContent)))
    assert.deepEqual(actual, frame.rows)
    assert.ok(actual.some((row) => row.includes("Missing")))
  }
}

async function hoverSnapshot(page, canvas, id) {
  const point = await hoverCanvasMark(canvas, id)
  const tip = page.getByRole("tooltip")
  await tip.waitFor()
  assert.match(await tip.innerText(), /17/)
  await page.locator("h1").hover()
  await tip.waitFor({ state: "hidden" })
  return point
}

async function verify(browser, site, kind, profile, app, built) {
  const cold = await browser.newContext({ javaScriptEnabled: false })
  try {
    const page = await cold.newPage()
    await page.goto(site)
    await checkInitial(page, profile, app)
  } finally {
    await cold.close()
  }
  const context = await browser.newContext({ viewport: { width: 900, height: 768 } })
  try {
    const page = await context.newPage(),
      forbidden = [],
      errors = []
    page.setDefaultTimeout(8000)
    page.on("pageerror", (e) => errors.push(e.message))
    page.on("console", (m) => {
      if (["warning", "error"].includes(m.type()) && /hydrat|NG05\d{2}/i.test(m.text())) errors.push(m.text())
    })
    if (profile !== "dynamic") {
      const installed = await readdir(join(app, "node_modules/@semiotic-experiment")).catch((e) => {
        if (e.code === "ENOENT") return []
        throw e
      })
      assert.deepEqual(installed.sort(), profile === "snapshot" ? ["snapshot"] : [])
      const output = await readdir(built, { recursive: true })
      assert.ok(!output.some((f) => f.endsWith(".wasm")))
      await page.route(/\.wasm(?:$|\?)|\/(?:static-)?engine\//, (route) => {
        forbidden.push(route.request().url())
        return route.abort()
      })
    }
    const finish = observeNavigation(page)
    await page.goto(site)
    if (profile === "snapshot") await page.locator("[data-snapshot-plot]").waitFor()
    if (profile === "dynamic") {
      for (const chart of chartKinds)
        await page
          .locator("#" + chart + " [data-live] " + "canvas")
          .first()
          .waitFor()
    }
    await finish(kind + "/" + profile)
    if (profile === "static") await checkInitial(page, profile, app)
    else if (profile === "dynamic") {
      for (const [id, chart] of [
        ["reading-3", "line"],
        ["mon", "bar"],
        ["trip-02", "scatter"]
      ]) {
        if (chart === "scatter") await hoverCanvasMark(page.locator("#scatter canvas"), id)
        else await hoverCanvasReading(page.locator("#" + chart), new RegExp(id))
        const tip = page.locator("#" + chart).getByRole("tooltip")
        await tip.waitFor()
        assert.ok((await tip.innerText()).includes(id))
        await page.locator("h1").hover()
        await tip.waitFor({ state: "hidden" })
      }
      await page.getByRole("button", { name: "Update data" }).click()
      for (const kind of chartKinds) {
        await readingButton(page.locator("#" + kind + " [data-live]"), "extra-" + kind).waitFor()
      }
      await page.getByRole("button", { name: "Dispose charts" }).click()
      await page.locator("[data-live] :is(svg,canvas)").first().waitFor({ state: "detached" })
      await checkInitial(page, profile, app)
    } else {
      const canvas = page.locator("[data-snapshot-plot] > canvas")
      await hoverSnapshot(page, canvas, 5)
      const switchRenderer = page.getByRole("button", { name: "Switch renderer" })
      await switchRenderer.click()
      const svgMark = page.locator('[data-snapshot-plot] svg circle[data-record-id="5"]')
      await svgMark.hover()
      assert.match(await page.getByRole("tooltip").innerText(), /^5[\s\S]*17/)
      await switchRenderer.click()
      const first = await hoverSnapshot(page, canvas, 5)
      await page.mouse.click(first.x, first.y)
      await page.waitForFunction(() => document.querySelector("output").textContent === "5")
      const plot = page.locator("[data-snapshot-plot]")
      await plot.focus()
      await page.keyboard.press("Home")
      const before = await plot.locator("canvas[data-variant-id]").getAttribute("data-variant-id")
      await page.setViewportSize({ width: 380, height: 760 })
      await page.waitForFunction(
        (id) => document.querySelector("[data-snapshot-plot] canvas")?.getAttribute("data-variant-id") !== id,
        before
      )
      await hoverSnapshot(page, canvas, 5)
      await page.getByRole("button", { name: "Change artifact" }).click()
      const currentTable = page.locator("[data-snapshot-plot]").locator("..").getByRole("table")
      await currentTable.getByRole("cell", { name: "11", exact: true }).first().waitFor()
      const last = await hoverSnapshot(page, canvas, 11)
      await page.mouse.click(last.x, last.y)
      await page.waitForFunction(() => document.querySelector("output").textContent === "11")
      await page.getByRole("button", { name: "Try missing artifact" }).click()
      await page.getByRole("alert").waitFor()
      await hoverSnapshot(page, canvas, 11)
      await page.getByRole("button", { name: "Unmount", exact: true }).click()
      await plot.waitFor({ state: "detached" })
      await page.getByRole("button", { name: "Change artifact" }).click()
      await page.getByRole("button", { name: "Mount", exact: true }).click()
      await hoverSnapshot(page, canvas, 5)
      // Unmount while the replacement HTTP request is still in flight.
      const gate = Promise.withResolvers()
      await page.route("**/snapshot-*.json", async (route) => {
        await gate.promise
        await route.continue()
      })
      const pending = page.waitForRequest((request) => /\/snapshot-[a-f0-9]+\.json$/.test(request.url()))
      await page.getByRole("button", { name: "Change artifact" }).click()
      await pending
      await page.getByRole("button", { name: "Unmount", exact: true }).click()
      await plot.waitFor({ state: "detached" })
      gate.resolve()
      await page.unroute("**/snapshot-*.json")
      await page.getByRole("button", { name: "Mount", exact: true }).click()
      await hoverSnapshot(page, canvas, 11)
    }
    assert.deepEqual(forbidden, [])
    assert.deepEqual(errors, [])
  } finally {
    await context.close()
  }
}

let browser
try {
  const pack = packPackage(join(experiment, "packages/source-emitter"), work)
  await put(join(work, "package.json"), { name: "delivery-emitter-test", private: true })
  run(work, "npm", [
    "install",
    "--offline",
    "--ignore-scripts",
    "--no-audit",
    "--no-fund",
    "--package-lock=false",
    pack
  ])
  const invalid = spawnSync(
    emitter,
    ["react", fixture("bar"), "--profile", "snapshot", "--out", join(work, "rejected"), ...nativeFlags],
    { encoding: "utf8" }
  )
  assert.equal(invalid.status, 1)
  await assert.rejects(lstat(join(work, "rejected")), { code: "ENOENT" })
  browser = await chromium.launch()
  const links = []
  for (const kind of ["react", "vue", "angular", "vanilla"])
    for (const profile of ["static", "snapshot", ...(kind === "vanilla" ? ["dynamic"] : [])]) {
      const app = join(work, kind + "-" + profile)
      const built =
        kind === "vanilla"
          ? await vanillaApplication(profile, app)
          : await frameworkApplication(kind, profile, app)
      if (kind === "vanilla") await verifyVanillaEntry(browser, app, profile)
      const site = await serve(built)
      try {
        await verify(browser, site.url, kind, profile, app, built)
      } finally {
        await site.close()
      }
      if (destination) await cp(built, join(demo, kind, profile), { recursive: true })
      links.push('<li><a href="./' + kind + "/" + profile + '/">' + kind + " " + profile + "</a></li>")
      console.log(kind + " " + profile + " delivery passed its isolated production build and browser checks")
    }
  if (destination) {
    const digests = {}
    for (const [name, path] of Object.entries({ ...packages, emitter: pack })) {
      digests[name] = createHash("sha256")
        .update(await readFile(path))
        .digest("hex")
    }
    await put(join(demo, "transfers.json"), {
      format: "semiotic4-framework-cold-navigation/1",
      method:
        "One fresh Chromium context per production page on loopback HTTP. All completed HTTP response bodies through first rendered chart and network idle, before user input. Raw byte counts exclude headers. Gzip level 9 is calculated independently per body. The local server sent uncompressed responses.",
      fixtures:
        "Static/dynamic framework gallery: three charts (line, bar, scatter). Snapshot gallery: one five-row/two-variant scatter with controls. Standalone: one chart.",
      node: process.version,
      chromium: browser.version(),
      platform: process.platform,
      architecture: process.arch,
      frameworks: { react: "19.3.1", vue: "3.5.46", angular: "22.3.0" },
      packageSha256: digests,
      responseColumns: ["path", "resourceType", "rawBytes", "gzip9Bytes"],
      measurements
    })
    await writeFile(
      join(demo, "index.html"),
      '<!doctype html><html lang="en"><meta charset="utf-8"><title>Compiled chart delivery</title><h1>Compiled chart delivery</h1><ul>' +
        links.join("") +
        "</ul></html>"
    )
    await mkdir(dirname(destination), { recursive: true })
    await mkdir(destination)
    await cp(demo, destination, { recursive: true })
  }
} finally {
  await browser?.close()
  await rm(work, { recursive: true, force: true })
}
