import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { cp, mkdir, readFile, writeFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { join } from "node:path"
import { hoverCanvasReading } from "./canvas-mark-check.mjs"
import routes from "../examples/frameworks/shipments/routes.json" with { type: "json" }
import { packPackage } from "./build-framework-consumer.mjs"
import { dependencySpecs } from "./packed-dependencies.mjs"
import { serve } from "./serve-consumer.mjs"

const { expect } = createRequire(import.meta.url)("@playwright/test")
const source = new URL("../examples/frameworks/shipments/", import.meta.url)

export async function writeShipments(app, kind) {
  await cp(new URL(kind, source), app, { recursive: true })
  for (const file of ["demo.css", "routes.json", "shipments.mts"])
    await cp(new URL(file, source), join(app, file))
  const index = join(app, "index.html")
  await writeFile(index, (await readFile(index, "utf8")).replace("Chart updates", "Branch deliveries"))
}

export async function checkShipments(browser, directory) {
  const server = await serve(directory)
  const page = await browser.newPage()
  const errors = []
  page.on("pageerror", e => errors.push(e.message))
  page.on("console", msg => { if (/hydrat/i.test(msg.text()) && msg.type() !== "log") errors.push(msg.text()) })
  try {
    await page.goto(server.url)
    const flow = page.locator('[data-semiotic-chart="sankey"]')
    const [first, second] = ["DG", "DL"].map(id => routes.find(r => r.id === id).target)
    await expect(page.getByRole("list", { name: "Route key" }).getByRole("listitem"))
      .toHaveText(["Depot", "Mill", first, second])
    const bars = page.locator('[data-semiotic-chart="stacked-bar"]')
    for (const [width, amount, firstTotal, secondTotal] of [[1100, 18, 22, 13], [390, 10, 14, 21], [390, 18, 22, 13]]) {
      await page.setViewportSize({ width, height: 812 })
      const tip = flow.getByRole("tooltip")
      await expect(flow.locator("tbody tr")).toHaveCount(8)
      await expect(flow.locator('tr[data-source-id="node:' + first + '"] td').last()).toHaveText(String(firstTotal))
      await expect(flow.locator('tr[data-source-id="node:' + second + '"] td').last()).toHaveText(String(secondTotal))
      await expect(bars.locator("tbody tr")).toHaveText([
        first + " · Depot" + amount, first + " · Mill4", second + " · Depot" + (24 - amount), second + " · Mill7"
      ])
      await hoverRoute(flow, amount)
      await page.mouse.move(0, 0)
      await expect(tip).toBeHidden()
      await hoverCanvasReading(bars, new RegExp("Grove.*Depot.*" + amount, "s"))
      await page.keyboard.press("Escape")
      await expect(bars.getByRole("tooltip")).toBeHidden()
      if (width === 1100 || amount === 10)
        await page.getByRole("button", { name: amount === 18 ? "Apply correction" : "Undo correction" }).click()
    }
    const button = name => page.getByRole("button", { name, exact: true })
    const detached = await page.locator("canvas").elementHandles()
    await button("Close views").click()
    await expect(page.locator("canvas, table, [role=tooltip]")).toHaveCount(0)
    for (const old of detached) assert.equal(await old.evaluate(node => node.isConnected), false)
    await button("Apply correction").click()
    await button("Open views").click()
    await expect(flow.locator("tbody tr")).toHaveCount(8)
    await expect(bars.locator("tbody tr").first()).toContainText("Depot10")
    await hoverRoute(flow, 10)
    await button("Close views").click()
    await expect(page.locator("canvas, table, [role=tooltip]")).toHaveCount(0)
    // A broken first engine must retire its sibling and allow a fresh mount.
    await page.route("**/*.wasm", route => route.fulfill({ contentType: "application/wasm", body: "bad" }), { times: 1 })
    await page.reload()
    await expect(page.getByRole("alert").filter({ hasText: "Charts unavailable" })).toBeVisible()
    await expect(page.getByRole("alert")).toHaveCount(1)
    await expect(page.locator("canvas, table, [role=tooltip]")).toHaveCount(0)
    await button("Retry views").press("Enter")
    await expect(flow.locator("tbody tr")).toHaveCount(8)
    await expect(bars.locator("tbody tr")).toHaveCount(4)
    await hoverRoute(flow, 18)
    await button("Close views").click()
    await expect(page.locator("canvas, table, [role=tooltip]")).toHaveCount(0)
    assert.deepEqual(errors, [])
  } catch (error) {
    console.error(errors, (await page.locator("main").innerText()).slice(0, 900))
    throw error
  } finally {
    await page.close()
    await server.close()
  }
}

// The two routes cross at the midpoint after correction. Sample the painted
// DG strip near the supplier, then check the tooltip at the link anchor.
async function hoverRoute(flow, amount) {
  const page = flow.page()
  const canvas = flow.locator("canvas")
  const tip = flow.getByRole("tooltip")
  const text = "DG · Depot → Grove · " + amount
  await page.mouse.move(0, 0)
  await canvas.scrollIntoViewIfNeeded()
  await flow.getByRole("group", { name: "Sankey", exact: true }).press("Home")
  await expect(tip).toHaveText(text)
  const { x, y, cx, cy, radius } = await canvas.evaluate(c => {
    const { width, height } = c
    const ctx = c.getContext("2d")
    const pixels = () => new Uint32Array(ctx.getImageData(0, 0, width, height).data.buffer)
    const selected = pixels()
    c.closest('[tabindex="0"]').dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
    const normal = pixels()
    const bounds = c.getBoundingClientRect()
    function column(fraction) {
      const index = Math.floor(width * fraction)
      const ink = []
      for (let i = index; i < normal.length; i += width)
        if (normal[i] !== selected[i]) ink.push(Math.floor(i / width))
      if (!ink.length) throw Error("Expected a painted route")
      return { x: bounds.left + index * bounds.width / width,
        y: bounds.top + (ink[0] + ink.at(-1) + 1) / 2 * bounds.height / height,
        radius: ink.length / 2 * bounds.height / height }
    }
    const center = column(.5)
    return { ...column(.3), cx: center.x, cy: center.y }
  })
  await expect(tip).toBeHidden()
  await page.mouse.move(x, y)
  await expect(tip).toHaveText(text)
  const bounds = await tip.boundingBox()
  const gap = Math.hypot(Math.max(0, bounds.x - cx, cx - bounds.x - bounds.width),
    Math.max(0, bounds.y - cy, cy - bounds.y - bounds.height))
  assert.ok(gap > 0 && gap < radius + 24, "Tooltip sits beside the route anchor")
}

// These four clients start from a v3 server snapshot. Keep the app and lock
// through replacement and verify that npm ci can rebuild without v3 or React.
export async function upgradeShipments(app) {
  const path = join(app, "package.json")
  const next = await readFile(path, "utf8")
  const npm = (...args) => execFileSync("npm", [...args, "--ignore-scripts", "--no-fund", "--no-audit", "--package-lock=true"], { cwd: app })
  await writeFile(path, JSON.stringify({ name: "deliveries", private: true, dependencies: {
    semiotic: "3.15.3", react: "19.3.1", "react-dom": "19.3.1"
  } }))
  npm("install")
  // Keep the old renderer in a separate process so no module survives removal.
  execFileSync(process.execPath, ["--input-type=commonjs", "-e", `
    const { renderChartWithEvidence: render } = require("semiotic/server")
    const assert = require("node:assert/strict")
    const routes = JSON.parse(require("node:fs").readFileSync(0))
    for (const stage of ["before", "after"]) {
      const edges = routes.map(({source, target, ...row}) => ({source, target, value:row[stage]}))
      const nodes = [...new Set(edges.flatMap(e => [e.source,e.target]))].map(id => ({id}))
      const flow = render("SankeyDiagram", { nodes, edges })
      const bars = render("StackedBarChart", { stackBy: "source", categoryAccessor: "target", data: edges })
      assert.equal(flow.evidence.markCount, 8)
      assert.equal(bars.evidence.markCount, 4)
      assert.deepEqual(bars.evidence.categories, ["Grove", "Lake"])
      assert.equal(bars.evidence.yDomain[1], stage === "before" ? 23.1 : 22.05)
    }
  `], { cwd: app, input: JSON.stringify(routes) })
  await writeFile(path, next)
  npm("install")
  npm("ci", "--offline")
  const { packages } = JSON.parse(await readFile(join(app, "package-lock.json"), "utf8"))
  for (const name of ["semiotic", "react", "react-dom"]) {
    assert.equal(packages["node_modules/" + name], undefined)
    // Node's CJS NODE_PATH may include the runner's own React. Resolve
    // as an ES module from the application, as the installed client does.
    execFileSync(process.execPath, ["--input-type=module", "-e",
      'import assert from "node:assert/strict"; assert.throws(() => import.meta.resolve(process.argv[1]), { code: "ERR_MODULE_NOT_FOUND" })', name], { cwd: app })
  }
}

export async function buildDomShipments(browser, experiment, work, feeds) {
  const adapter = join(work, "dom-adapters")
  await mkdir(adapter)
  for (const name of ["package.json", "tsconfig.json", "src", "test"])
    await cp(join(experiment, "packages/dom-adapters", name), join(adapter, name), { recursive: true })
  // Keep the same sibling layout used by the declaration test.
  const siblings = { "layout-feed": feeds, "node_modules/@semiotic-experiment/host-core":
    dependencySpecs(feeds)["@semiotic-experiment/host-core"].slice("file:".length) }
  for (const [sibling, file] of Object.entries(siblings)) {
    const dir = join(work, sibling)
    await mkdir(dir, { recursive: true })
    execFileSync("tar", ["-xzf", file, "--strip-components=1", "-C", dir])
  }
  for (const args of [["-p", "."], ["-p", "test"]]) execFileSync("tsc", args, { cwd: adapter, stdio: "inherit" })
  const packed = packPackage(adapter, work)
  const { build } = createRequire(import.meta.url)("esbuild")
  for (const kind of ["svelte", "web-components"]) {
    const app = join(work, kind)
    await cp(new URL(kind, source), app, { recursive: true })
    for (const file of ["routes.json", "shipments.mts"]) await cp(new URL(file, source), join(app, file))
    const feed = "@semiotic-experiment/chart-feeds"
    const shared = "@semiotic-experiment/host-core"
    const entry = feed + "/framework"
    await writeFile(join(app, "package.json"), JSON.stringify({ name: "deliveries", private: true, type: "module",
      dependencies: { ...dependencySpecs(feeds), [feed]: "file:" + feeds,
        "@semiotic-experiment/dom-adapters": "file:" + packed, ...(kind === "svelte" && { svelte: "5.63.0" }) } }))
    await upgradeShipments(app)
    const dir = join(experiment, "target/shipment-review", kind)
    await mkdir(dir, { recursive: true })
    const imports = { [entry]: "./feed-engine/framework.mjs", [shared + "/"]: "./shared-engine/" }
    await cp(join(app, "node_modules", feed), join(dir, "feed-engine"), { recursive: true })
    await cp(join(app, "node_modules", shared, "dist"), join(dir, "shared-engine"), { recursive: true })
    await cp(new URL("demo.css", source), join(dir, "demo.css"))
    await writeFile(join(dir, "index.html"), `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Branch deliveries · ${kind}</title>
<link rel="stylesheet" href="./demo.css"><script type="importmap">${JSON.stringify({ imports })}</script>
<body><script type="module" src="./client.js"></script></body></html>`)
    const plugins = []
    if (kind === "svelte") {
      const { compile } = createRequire(join(app, "package.json"))("svelte/compiler")
      plugins.push({ name: "deliveries", setup(b) {
        b.onLoad({ filter: /\.svelte$/ }, async ({ path }) => ({
          contents: compile(await readFile(path, "utf8"), { filename: path, generate: "client" }).js.code
        }))
      } })
    }
    await build({ entryPoints: [join(app, "client.js")], bundle: true, format: "esm", conditions: ["browser"],
      external: [entry], plugins, outfile: join(dir, "client.js") })
    await checkShipments(browser, dir)
    console.log(kind, "upgraded from the released server, corrected both views, cleaned up and recovered")
  }
}
