// Re-render the React adapter and assert that mounted charts survive.
//
// A framework re-renders with new objects that say the same thing. The
// adapters must then keep the mounted chart: the plot, the data table, the
// focused mark and the tooltip. This check compiles the adapter's sources,
// loads the built host packages through an import map, and drives real
// re-renders under React's strict mode in a browser.
//
// Build first: packages/browser, packages/static-host, packages/layout-feed.
// Needs react, react-dom, esbuild and playwright on the module path.
import assert from "node:assert/strict"
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { delimiter, join } from "node:path"
import { fileURLToPath } from "node:url"
import { corpus, plot } from "../graduation/chart-solvers/corpus.mjs"
import { serve } from "./serve-consumer.mjs"

const experiment = fileURLToPath(new URL("../", import.meta.url)).replace(/\/$/, "")
const require = createRequire(import.meta.url)
const esbuild = require("esbuild")
const browserEngine = process.env.SCATTER_BROWSER ?? "chromium"
const engine = require("playwright")[browserEngine]
assert.ok(engine, "Unknown browser " + browserEngine)
const out = join(experiment, "target/adapter-rerender")
rmSync(out, { recursive: true, force: true })
mkdirSync(join(out, "adapter"), { recursive: true })

writeFileSync(join(out, "vendor-entry.js"), `import React from "react"
import { createRoot } from "react-dom/client"
export const { createElement, useEffect, useMemo, useRef, useState, memo, StrictMode } = React
export { createRoot }
`)
await esbuild.build({ entryPoints: [join(out, "vendor-entry.js")], outfile: join(out, "vendor.js"), bundle: true, format: "esm",
  nodePaths: (process.env.NODE_PATH ?? "").split(delimiter).filter(Boolean), define: { "process.env.NODE_ENV": '"development"' }, logLevel: "warning" })
const converter = readFileSync(join(experiment, "packages/dashboard/migrate/v3-profile.ts"), "utf8")
writeFileSync(join(out, "convert.js"), (await esbuild.transform(converter, { loader: "ts", format: "esm" })).code)
const source = join(experiment, "packages/react/src")
for (const file of readdirSync(source)) {
  if (file.endsWith(".d.mts")) continue
  const code = readFileSync(join(source, file), "utf8")
  const result = file.endsWith(".ts") ? (await esbuild.transform(code, { loader: "ts", format: "esm" })).code : code
  writeFileSync(join(out, "adapter", file.replace(/\.ts$/, ".js")), result)
}
writeFileSync(join(out, "index.html"), `<!doctype html><meta charset="utf-8"><title>React adapter</title>
<script type="importmap">${JSON.stringify({ imports: {
  "react": "/target/adapter-rerender/vendor.js", "react-dom/client": "/target/adapter-rerender/vendor.js",
  "@semiotic-experiment/static-host": "/packages/static-host/dist/index.js",
  "@semiotic-experiment/scatter-host": "/packages/browser/dist/index.js",
  "@semiotic-experiment/scatter-host/framework": "/packages/browser/dist/framework.js",
  "@semiotic-experiment/chart-feeds/framework": "/packages/layout-feed/framework.mjs",
  "@semiotic-experiment/host-core/": "/packages/host-core/dist/"
} })}</script>
<button id="outside">Outside</button><div id="root"></div>
<script type="module" src="/target/adapter-rerender/app.js"></script>`)
writeFileSync(join(out, "app.js"), `import { createElement as h, useState, StrictMode, createRoot } from "react"
import { StaticChart } from "./adapter/static.js"
import { fromV3Chart } from "./convert.js"
import { Line } from "./adapter/line.js"
import { Histogram, Waterfall, BumpChart, AreaChart, SankeyDiagram, Treemap, IntersectionChart } from "./adapter/charts.js"
import { createRecordFrame } from "/packages/layout-feed/record-frame.mjs"
const frames = [0, 1].map(() => createRecordFrame({ sets: ["Studio"], data: [{ id: "a", sets: ["Studio"] }] }))
import { Scatterplot as Points } from "./adapter/scatterplot.js"
import { Scatterplot } from "./adapter/index.js"
const components = { static: StaticChart, line: Line, histogram: Histogram, waterfall: Waterfall, points: Points, scatter: Scatterplot,
  records: IntersectionChart, bump: BumpChart, area: AreaChart, sankey: SankeyDiagram, treemap: Treemap }
const harness = window.harness = { log: [], chart: null, states: [], renders: 0 }
function App() {
  const [view, set] = useState(null)
  const [, tick] = useState(0)
  harness.set = set
  harness.rerender = () => tick(n => n + 1)
  if (!view) return null
  // Every render builds new objects, as an inline literal in JSX does. The data array keeps its identity.
  const { data, ...rest } = view.props
  const fresh = structuredClone(rest)
  if (view.kind === "static") fresh.renderer = "svg"
  const events = {
    onChartChange: chart => { harness.chart = chart; harness.log.push(["change", Boolean(chart)]) },
    onChartError: error => harness.log.push(["error", error?.code ?? error?.name, error?.message])
  }
  if (view.kind === "records") {
    const { owner, title } = fresh
    return h(IntersectionChart, { request: { frame: frames[owner], title }, ...events,
      onChartState: state => { if (state.focused) tick(n => n + 1) } })
  }
  const render = ++harness.renders
  if (view.worded) {
    // Functions written inline are new ones on every render.
    if (view.kind === "area") fresh.format = { y: value => "Currency " + render + " = " + value }
    if (view.kind === "treemap") fresh.nodeLabel = node => "Edition " + render + " " + node.id
    fresh.tooltip = reading => "Render " + render + " · " + reading.text
    events.onChartState = state => harness.states.push([render, state.hovered?.id ?? null, state.selected?.id ?? null, state.generation, state.focused?.id ?? null])
  }
  if (view.kind === "v3line") return h(StaticChart, {
    request: fromV3Chart("LineChart", { ...fresh, data }, { plot: { width: 420, height: 200 } }),
    renderer: "svg", onChartError: events.onChartError
  })
  return h(components[view.kind], { ...fresh, ...(data === undefined ? {} : { data }), ...events })
}
createRoot(document.getElementById("root")).render(h(StrictMode, null, h(App)))
harness.ready = true
`)

const server = await serve(experiment)
const browser = await engine.launch()
const page = await browser.newPage()
const faults = []
page.on("pageerror", error => faults.push(error.message))
page.on("console", message => { if (message.type() === "error") faults.push(message.text()) })
page.setDefaultTimeout(8000)
const settle = () => page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 30)))))
const show = async (kind, props, worded = false) => { await page.evaluate(view => window.harness.set(view), { kind, props, worded }); await settle() }
const rerender = async (times = 3) => { for (let i = 0; i < times; i++) { await page.evaluate(() => window.harness.rerender()); await settle() } }
/** Remember elements and count every node added or removed under the root from now on. */
const watch = selectors => page.evaluate(selectors => {
  window.kept = Object.fromEntries(Object.entries(selectors).map(([name, selector]) => [name, document.querySelector(selector)]))
  window.churn = 0
  window.observer?.disconnect()
  window.observer = new MutationObserver(records => { for (const r of records) window.churn += r.addedNodes.length + r.removedNodes.length })
  window.observer.observe(document.getElementById("root"), { childList: true, subtree: true })
  window.harness.log.length = 0
}, selectors)
const report = selectors => page.evaluate(selectors => ({
  same: Object.fromEntries(Object.entries(selectors).map(([name, selector]) => [name, document.querySelector(selector) === window.kept[name]])),
  churn: window.churn, log: window.harness.log.slice(),
  focus: document.activeElement?.getAttribute("data-source-id") ?? document.activeElement?.id ?? document.activeElement?.tagName,
  loading: Array.from(document.querySelectorAll("#root [role=status]")).filter(el => /Loading/.test(el.textContent)).length
}), selectors)

try {
  await page.goto(server.url + "target/adapter-rerender/index.html")
  await page.waitForFunction(() => window.harness?.ready)

  // A state callback re-renders the parent with a fresh request wrapper.
  // Keep focus on the same element until the actual owner or title changes.
  const recordParts = { mark: '[data-record-mark="0"]', table: "[data-record-view] table" }
  await show("records", { owner: 0, title: "Studio" })
  await page.locator(recordParts.mark).waitFor()
  await watch(recordParts)
  await page.locator(recordParts.mark).focus()
  await rerender()
  const stable = await report(recordParts)
  assert.deepEqual(stable.same, { mark: true, table: true }, "an inline request keeps its record frame")
  assert.deepEqual(stable.log, [])
  assert.equal(await page.evaluate(() => document.activeElement === window.kept.mark), true)
  await show("records", { owner: 1, title: "Studio" })
  assert.equal((await report(recordParts)).same.mark, false, "a different frame replaces the chart")
  await show("records", { owner: 1, title: "New studio" })
  assert.equal(await page.locator("[data-record-view] svg").getAttribute("aria-label"), "New studio")

  // ---- StaticChart: an equal request in a new object changes nothing.
  const line = { version: 4, chart: "line", plot: { width: 420, height: 200 }, title: "Hourly temperature", axes: { x: { label: "Hour" }, y: { label: "Degrees" } },
    rows: [{ id: "start", x: 0, y: 1 }, { id: "mid", x: 2, y: 4 }, { id: "end", x: 3, y: 8 }] }
  const staticParts = { live: "[data-static-live]", plot: "[data-static-live] > div", svg: "[data-static-live] svg", table: "[data-static-live] table" }
  await show("static", { request: line })
  await page.locator('[data-static-live] [data-source-id="mid"]').waitFor()
  assert.equal(await page.locator("[data-static-live] > div > svg").count(), 1, "strict mode's second mount leaves one chart")
  await page.locator('[data-static-live] [data-source-id="mid"]').focus()
  await watch(staticParts)
  await rerender()
  assert.deepEqual(await report(staticParts), { same: { live: true, plot: true, svg: true, table: true }, churn: 0, log: [], focus: "mid", loading: 0 },
    "StaticChart re-rendered with an equal request")
  // A changed request is shown in the mounted chart.
  await show("static", { request: { ...line, rows: [...line.rows, { id: "added", x: 5, y: 3 }] } })
  await page.locator('[data-static-live] [data-source-id="added"]').waitFor()
  const changed = await report(staticParts)
  assert.deepEqual({ ...changed, churn: 0 }, { same: { live: true, plot: true, svg: false, table: true }, churn: 0, log: [], focus: "mid", loading: 0 },
    "StaticChart given a changed request")
  assert.equal(await page.locator("[data-static-live] tbody tr").count(), 4)
  // A refused request is reported and leaves the chart showing the last good one.
  const { title, ...untitled } = line
  await show("static", { request: { ...untitled, plot: { width: -5, height: 10 } } })
  await page.waitForFunction(() => window.harness.log.some(entry => entry[0] === "error"))
  await rerender(2)
  const refused = await report(staticParts)
  assert.equal(refused.log.filter(entry => entry[0] === "error").length, 1, "a refused request is reported once, not on every render")
  assert.equal(refused.same.table && refused.same.plot, true)
  assert.equal(await page.locator("[data-static-live] tbody tr").count(), 4)
  const caption = page.locator("[data-static-live] caption")
  assert.ok((await caption.textContent()).includes(title))
  await show("static", { request: untitled })
  await page.waitForFunction(() => document.querySelectorAll("[data-static-live] tbody tr").length === 3)
  assert.ok(!(await caption.textContent()).includes(title), "a successful replacement clears a title omitted by the refused request")

  // ---- StaticChart: a chart that cannot be mounted reports once and retries only for a different request.
  await show("static", { request: line, source: "./missing-engine.wasm" })
  await page.waitForFunction(() => window.harness.log.some(entry => entry[1] === "wasmLoadFailed"))
  await page.evaluate(() => { window.harness.log.length = 0 })
  await rerender(3)
  assert.deepEqual((await report({})).log, [], "an unchanged request is not retried")
  await show("static", { request: { ...line, title: "Retry" }, source: "./missing-engine.wasm" })
  await page.waitForFunction(() => window.harness.log.filter(entry => entry[1] === "wasmLoadFailed").length === 1)
  assert.match((await report({})).log.find(entry => entry[0] === "error")[2], /HTTP 404/)

  // ---- The Semiotic 3 profile builds a new request on every render.
  const v3 = { xAccessor: "hour", yAccessor: "degrees", title: "Profile line" }
  const points = [{ id: "p1", hour: 1, degrees: 3 }, { id: "p2", hour: 2, degrees: 5 }, { id: "p3", hour: 3, degrees: 4 }]
  await show("v3line", { ...v3, data: points })
  await page.locator("[data-static-live] [data-source-id]").first().waitFor()
  await page.locator("[data-static-live] [data-source-id]").nth(1).focus()
  const focusedId = await page.evaluate(() => document.activeElement.getAttribute("data-source-id"))
  await watch(staticParts)
  await rerender()
  assert.deepEqual(await report(staticParts), { same: { live: true, plot: true, svg: true, table: true }, churn: 0, log: [], focus: focusedId, loading: 0 },
    "v3 LineChart re-rendered with equal props")

  // ---- Ordinary charts: an equal request keeps the chart, and changed data is replaced in place.
  const surface = kind => ({ surface: `[data-semiotic-chart="${kind}"] > div`, table: `[data-semiotic-chart="${kind}"] table` })
  const readings = [{ id: "A", minute: 10, load: 6 }, { id: "B", minute: 20, load: 9 }, { id: "C", minute: 30, load: 4 }]
  const more = [...readings, { id: "D", minute: 40, load: 7 }]
  for (const [kind, request, first, second, rowsOf] of [
    ["line", { xField: "minute", yField: "load" }, readings, more, n => n],
    ["points", { xField: "minute", yField: "load" }, readings, more, n => n],
    ["histogram", { x: { start: 0, step: 10, bins: 5 } }, readings.map(r => ({ ...r, x: r.minute })), more.map(r => ({ ...r, x: r.minute })), () => null],
    // A waterfall's reset opens a new owner and resolves later; the drawing and its table stay.
    ["waterfall", {}, readings.map(r => ({ id: r.id, value: r.load })), more.map(r => ({ id: r.id, value: r.load })), n => n]
  ]) {
    const parts = surface(kind === "points" ? "scatterplot" : kind)
    await show(kind, { request, data: first })
    await page.locator(parts.table).waitFor({ state: "attached" })
    await settle()
    const before = await page.locator(parts.table + " tbody tr").count()
    await watch(parts)
    await rerender()
    const equal = await report(parts)
    assert.deepEqual({ same: equal.same, churn: equal.churn, log: equal.log }, { same: { surface: true, table: true }, churn: 0, log: [] },
      kind + " re-rendered with an equal request and the same data")
    await show(kind, { request, data: second })
    await page.waitForFunction(({ selector, before, expected }) => {
      const count = document.querySelectorAll(selector).length
      return expected === null ? true : count === expected && count !== before
    }, { selector: parts.table + " tbody tr", before, expected: rowsOf(second.length) })
    await settle()
    const replaced = await report(parts)
    assert.deepEqual({ same: replaced.same, log: replaced.log }, { same: { surface: true, table: true }, log: [] },
      kind + " given new data keeps its mounted chart")
    if (kind === "histogram") {
      // Four readings in the bins of width 10 starting at 0: one each in bins 1 to 4.
      const counts = await page.locator(parts.table + " tbody tr").evaluateAll(rows => rows.map(row => Array.from(row.cells, cell => cell.textContent).join("|")))
      assert.deepEqual(counts, ["[10, 20)|1", "[20, 30)|1", "[30, 40)|1", "[40, 50)|1"], "the histogram holds the replaced data")
    }
  }

  // ---- The charts the registry adds. A tooltip or a state listener written inline is a new function on
  // every render: the chart is kept, and it calls the function the latest render gave.
  const [, areaData] = corpus.find(([id]) => id === "area")
  const [, bumpData] = corpus.find(([id]) => id === "bump")
  const flows = JSON.parse(readFileSync(join(experiment, "fixtures/frames/port-layout.json"), "utf8"))
  const depot = { nodes: [...flows.nodes, { id: "depot", label: "Depot", layer: 2 }],
    edges: [...flows.edges, { id: "to-depot", source: "north", target: "depot", value: 4 }] }
  const leaves = [{ id: "root", label: "All" }, { id: "A", parent: "root", label: "A", value: 1 }, { id: "B", parent: "root", label: "B", value: 3 }]
  for (const [kind, request, first, second, keyboard] of [
    ["area", { plot, title: "Registry chart" }, areaData(false), areaData(true), true],
    ["bump", { plot, title: "Registry chart" }, bumpData(false), bumpData(true), true],
    ["sankey", { title: "Registry chart" }, { nodes: flows.nodes, edges: flows.edges }, depot, true],
    ["treemap", { title: "Registry chart" }, leaves, [...leaves, { id: "C", parent: "root", label: "C", value: 2 }], false]
  ]) {
    const parts = surface(kind)
    await page.evaluate(() => { window.harness.states.length = 0 })
    await show(kind, { request, data: first }, true)
    await page.locator(parts.table + " tbody tr").first().waitFor({ state: "attached" })
    await settle()
    const mountedAt = await page.evaluate(() => window.harness.renders)
    await watch(parts)
    await rerender()
    const equal = await report(parts)
    assert.deepEqual({ same: equal.same, churn: equal.churn, log: equal.log }, { same: { surface: true, table: true }, churn: 0, log: [] },
      kind + " re-rendered with new tooltip and state functions")
    const chart = page.locator('[data-semiotic-chart="' + kind + '"]')
    if (keyboard) {
      await chart.getByRole("group", { name: "Registry chart" }).focus()
      await page.keyboard.press("Home")
      const words = await chart.locator('[role="tooltip"]').innerText()
      const worded = /^Render (\d+) · \S/.exec(words)
      assert.ok(worded && Number(worded[1]) > mountedAt, kind + " words its tooltip with the latest function: " + words)
      if (kind === "area") {
        assert.ok(words.includes("Currency " + worded[1] + " = "), "the retained area tooltip uses the latest formatter: " + words)
        const cell = await page.evaluate(() => window.harness.chart.state().focused.cells[1])
        assert.ok(cell.startsWith("Currency " + worded[1] + " = "))
      }
      await page.keyboard.press("Escape")
      assert.equal(await chart.locator('[role="tooltip"]').isVisible(), false, kind + " tooltip dismissal")
    }
    // The state listener of the latest render hears a selection made through the handle.
    const id = await page.locator(parts.table + " tbody tr[data-source-id]").first().getAttribute("data-source-id")
    assert.equal(await page.evaluate(id => window.harness.chart.select(id), id), true, kind + " selects a drawn mark")
    const heard = await page.evaluate(() => window.harness.states.slice())
    const selection = heard.find(entry => entry[2] === id)
    assert.ok(selection && selection[0] > mountedAt, kind + " tells the latest state listener: " + JSON.stringify(heard))
    assert.equal(await page.evaluate(() => window.harness.chart.state().selected?.id), id)
    // New data is replaced in the mounted chart, which says so through its generation.
    await show(kind, { request, data: second }, true)
    await page.waitForFunction(() => window.harness.chart?.state().generation > 0)
    await settle()
    const replaced = await report(parts)
    if (kind === "treemap") {
      const latest = await page.evaluate(() => window.harness.renders)
      assert.ok((await chart.locator("table").textContent()).includes("Edition " + latest + " C"),
        "Replacement names use the current callback")
    }
    assert.deepEqual({ same: replaced.same, log: replaced.log }, { same: { surface: true, table: true }, log: [] },
      kind + " given new data keeps its mounted chart")
    assert.ok((await page.evaluate(() => window.harness.states.slice())).some(entry => entry[3] > 0), kind + " reports the replaced data")
  }
  // `tooltip: false` in place of a function is a different chart: it is mounted again, without a tooltip.
  await show("bump", { request: { plot, title: "Registry chart" }, data: bumpData(false), tooltip: false })
  await page.waitForFunction(() => window.harness.log.some(entry => entry[0] === "change" && entry[1]))
  await settle()
  const quiet = page.locator('[data-semiotic-chart="bump"]')
  await quiet.getByRole("group", { name: "Registry chart" }).focus()
  await page.keyboard.press("Home")
  assert.equal(await quiet.locator('[role="tooltip"]').isVisible(), false, "a chart told to show no tooltip shows none")

  // ---- The line, scatterplot and static components take the same inline functions.
  for (const [kind, props, root] of [
    ["line", { request: { xField: "minute", yField: "load" }, data: readings }, '[data-semiotic-chart="line"]'],
    ["points", { request: { xField: "minute", yField: "load" }, data: readings }, '[data-semiotic-chart="scatterplot"]'],
    ["static", { request: line }, "[data-static-live]"],
    ["scatter", { request: { version: 3, idType: "string", capacity: 100, plot: { width: 420, height: 200 },
      title: "Trips", axes: { x: { label: "Distance" }, y: { label: "Time" } }, seriesLabel: "Trips" }, data: [{ id: "a", x: 1, y: 2 }, { id: "b", x: 2, y: 5 }] }, "[data-semiotic-scatter]"]
  ]) {
    await page.evaluate(() => { window.harness.states.length = 0; window.harness.log.length = 0 })
    await show(kind, props, true)
    await page.waitForFunction(() => window.harness.log.some(entry => entry[0] === "change" && entry[1]))
    await page.locator(root + " table").waitFor({ state: "attached" })
    await settle()
    const mountedAt = await page.evaluate(() => window.harness.renders)
    const parts = { table: root + " table" }
    await watch(parts)
    await rerender()
    const equal = await report(parts)
    assert.deepEqual({ same: equal.same, churn: equal.churn, log: equal.log }, { same: { table: true }, churn: 0, log: [] },
      kind + " re-rendered with new tooltip and state functions")
    await page.locator(root + ' [tabindex="0"]').first().focus()
    await page.keyboard.press("Home")
    const tooltip = page.locator(root + ' [role="tooltip"]')
    await tooltip.waitFor()
    const worded = /^Render (\d+) · \S/.exec(await tooltip.innerText())
    assert.ok(worded && Number(worded[1]) > mountedAt, kind + " words its tooltip with the latest function")
    const cursor = await page.evaluate(() => window.harness.chart.state().focused?.id)
    const heard = await page.evaluate(() => window.harness.states.slice())
    assert.ok(cursor !== undefined && heard.some(entry => entry[4] === cursor && entry[0] > mountedAt),
      kind + " tells the latest state listener where its cursor is: " + JSON.stringify(heard))
    await page.keyboard.press("Escape")
  }

  // ---- The scatterplot adapter with configuration in the request.
  const scatter = { version: 3, idType: "string", capacity: 100, plot: { width: 420, height: 200 },
    title: "Trips", axes: { x: { label: "Distance" }, y: { label: "Time" } }, seriesLabel: "Trips" }
  const trips = [{ id: "a", x: 1, y: 2 }, { id: "b", x: 2, y: 5 }]
  await show("scatter", { request: scatter, data: trips })
  await page.locator("[data-semiotic-scatter] table").waitFor()
  const scatterParts = { root: "[data-semiotic-scatter]", table: "[data-semiotic-scatter] table" }
  await watch(scatterParts)
  await rerender()
  const kept = await report(scatterParts)
  assert.deepEqual({ same: kept.same, churn: kept.churn, log: kept.log }, { same: { root: true, table: true }, churn: 0, log: [] },
    "Scatterplot re-rendered with an equal request")
  assert.deepEqual(faults.filter(text => !/404|Failed to load resource/.test(text)), [])
  console.log("React adapter in " + browserEngine + ": equal requests keep the chart, changed requests and data are applied in place, inline tooltip and state functions stay live, failures are reported once.")
} finally {
  await browser.close()
  await server.close()
}
