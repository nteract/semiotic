// Each fixed-plot mount draws in the box it is given. Its radii and strokes follow the
// plot's short side by one table, nothing it draws is negative or inverted
// however small the plot, and `mode: "sparkline"` makes a chart the size of a
// word that sits in a line of text.
//
//   node scripts/check-chart-sizes.mjs <chart-feeds tarball> <static-host tarball> <scatter-host tarball>
//
// It wraps the Canvas drawing methods of the page, and runs in Chromium.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { writeFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { join } from "node:path"
import { chartFeedRequest, furnishedCharts, recordCharts } from "./chart-feed-requests.mjs"
import { auditMountedChart, withPackedBrowser } from "./packed-browser-consumer.mjs"

const [feeds, staticHost, scatterHost] = process.argv.slice(2)
assert.ok(feeds && staticHost && scatterHost, "Pass the chart-feeds, static-host and scatter-host tarballs")
const specifiers = {
  feeds: "@semiotic-experiment/chart-feeds",
  static: "@semiotic-experiment/static-host",
  scatter: "@semiotic-experiment/scatter-host"
}

const title = "Sized chart"
const points = [[0, 1], [1, 4], [2, 2], [3, 5], [4, 3]]
// The rect family's sizes come from its own owner, which reports none to the handle.
const rects = ["histogram", "heatmap", "waterfall"]
const charts = [
  ...furnishedCharts.map(([kind, mount]) => {
    const { plot: _, ...request } = chartFeedRequest(kind)[0]
    // The rect family animates a change of look. This check reads what it settles on.
    const animated = [...rects, "treemap"].includes(kind)
    return { kind, from: "feeds", mount, family: rects.includes(kind) ? "rect" : "feeds",
      request: { ...request, title, ...(animated && { animation: false }) } }
  }),
  { kind: "line", from: "static", mount: "mountLine", family: "line",
    request: { labels: { title }, animation: false, data: points.map(([x, y]) => ({ x, y })) } },
  { kind: "bar", from: "static", mount: "attachStaticChart", family: "line",
    request: { version: 3, chart: "bar", labels: { title }, data: ["North", "South", "East", "West"].map((category, i) =>
      ({ id: category, category, value: [40, 12, 25, 31][i] })) } },
  { kind: "connected-scatterplot", from: "static", mount: "mountConnectedScatterplot", family: "line",
    request: { labels: { title }, animation: false, data: points.map(([x, y], i) => ({ id: "p" + i, x, y })) } },
  { kind: "scatterplot", from: "scatter", mount: "mountScatterplot", family: "scatter",
    request: { labels: { title }, animation: false, data: points.map(([x, y], i) => ({ id: "p" + i, x, y })) } }
]
assert.equal(charts.length, 49)
assert.equal(recordCharts.length, 5)

// The plots each mount is drawn in, from its usual size to one pixel.
const ladder = [[240, 160], [120, 24], [60, 12], [24, 6], [8, 8], [120, 3], [3, 3], [1, 1]]
// A swarm places every point without overlap and a word cloud every word. Past a size neither
// fits, and each says so rather than drawing what it could not place.
const refused = {
  swarm: ["3×3", "1×1"],
  "word-cloud": ["60×12", "24×6", "8×8", "120×3", "3×3", "1×1"]
}

// The size table, written out again so that the check does not read it from the module it checks.
const roles = { point: [16, 1.5], mark: [6, 2], stroke: [20, 1], emphasis: [12, 1] }
const sizeRoles = {
  feeds: { point: "point", mark: "mark", symbol: "mark", stroke: "stroke", edge: "stroke", cursor: "emphasis", outline: "emphasis", selection: "emphasis" },
  line: { point: "point", stroke: "stroke" },
  scatter: { point: "point", selection: "emphasis" },
  rect: {}
}
function fit(role, short, ceiling) {
  const [per, floor] = roles[role], least = Math.min(floor, ceiling)
  const size = Math.min(Math.min(Math.max(short / per, least), ceiling), short / 4)
  return { size, crowded: size < least }
}
/** What a plot of this size is drawn with, given the sizes drawn at the usual size. */
function expected(family, [width, height], usual) {
  const short = Math.min(width, height), used = {}, crowded = []
  for (const [name, role] of Object.entries(sizeRoles[family])) {
    const fitted = fit(role, short, usual[name])
    used[name] = fitted.size
    if (fitted.crowded) crowded.push(name)
  }
  if (family === "feeds") {
    // A pie's outer radius is half the short side; the ring keeps two pixels while it can, and the hole has the rest.
    const outer = short / 2, thickness = Math.min(Math.max(outer / 2, Math.min(2, outer)), outer)
    used.innerRatio = outer > 0 ? Math.max(0, outer - thickness) / outer : 0
    if (outer < 2) crowded.push("ring")
  }
  return { used, crowded }
}
const leftOut = { feeds: ["axes", "legend", "summary", "table", "reading"], rect: ["axes", "legend", "summary", "table", "reading"],
  line: ["axes", "legend", "title", "table", "reading"], scatter: ["axes", "legend", "title", "table", "reading"] }

/** Functions the page keeps for the whole check. */
const helpers = () => {
  window.bad = []
  const note = text => { if (window.bad.length < 40) window.bad.push(window.current + ": " + text) }
  const finite = (...values) => values.every(Number.isFinite)
  for (const [proto, name] of [[CanvasRenderingContext2D.prototype, "context"], [Path2D.prototype, "path"]]) {
    const { arc, ellipse } = proto
    proto.arc = function (x, y, r, ...rest) {
      if (!finite(x, y, r) || r < 0) note(name + " arc " + [x, y, r].join(","))
      return arc.call(this, x, y, r, ...rest)
    }
    proto.ellipse = function (x, y, rx, ry, ...rest) {
      if (!finite(x, y, rx, ry) || rx < 0 || ry < 0) note(name + " ellipse " + [x, y, rx, ry].join(","))
      return ellipse.call(this, x, y, rx, ry, ...rest)
    }
  }
  const width = Object.getOwnPropertyDescriptor(CanvasRenderingContext2D.prototype, "lineWidth")
  Object.defineProperty(CanvasRenderingContext2D.prototype, "lineWidth", { configurable: true, get() { return width.get.call(this) },
    set(value) { if (!(value > 0) || !Number.isFinite(value)) note("lineWidth " + value); width.set.call(this, value) } })
  window.frames = () => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 20))))
  /** Drawn SVG lengths that are not finite or are negative. */
  window.svgFaults = root => {
    const faults = []
    for (const node of root.querySelectorAll("circle, rect, ellipse, [stroke-width]")) {
      for (const attribute of ["r", "rx", "ry", "width", "height", "stroke-width"]) {
        const raw = node.getAttribute(attribute)
        if (raw === null || raw.endsWith("%")) continue
        if (!(Number(raw) >= 0)) faults.push(node.tagName + " " + attribute + "=" + raw)
      }
    }
    return faults
  }
  window.mountChart = async ({ specifier, mount, request, options }) => {
    const host = document.querySelector("main")
    let owner
    try {
      owner = window.owner = await (await import(specifier))[mount](host, request, options)
      await owner.ready
      await window.frames()
      return { owner }
    } catch (error) {
      try { owner?.dispose() } catch { /* Preserve the mount failure for the report. */ }
      for (const node of [...host.children]) if (node.id !== "keep") node.remove()
      return { error: { name: error.name, message: String(error.message ?? error) } }
    }
  }
  /** Where the drawn readings are in the page, the plot's middle first. */
  window.locate = async (owner, host) => {
    const order = (places, [cx, cy]) => places.filter(place => [place.x, place.y].every(Number.isFinite))
      .sort((a, b) => Math.hypot(a.x - cx, a.y - cy) - Math.hypot(b.x - cx, b.y - cy)).slice(0, 12)
    const marks = [...host.querySelectorAll("[data-source-id]")].map(node => [node.getAttribute("data-source-id"), node.getBoundingClientRect()])
      .filter(([, box]) => box.width > 0 && box.height > 0)
    const canvas = [...host.querySelectorAll("canvas, svg")].map(node => node.getBoundingClientRect()).find(box => box.width > 0)
    const middle = [canvas.left + canvas.width / 2, canvas.top + canvas.height / 2]
    if (marks.length) return order(marks.map(([id, box]) => ({ id, x: box.left + box.width / 2, y: box.top + box.height / 2 })), middle)
    const shown = owner.snapshot?.()
    if (shown?.presentation?.plotRect) {
      // A scatterplot's bitmap is its whole viewport.
      const { plotRect, viewport } = shown.presentation
      return order(shown.marks.map(([id, x, y]) => ({ id: String(id), x: canvas.left + (plotRect.x + x) * canvas.width / viewport.width,
        y: canvas.top + (plotRect.y + y) * canvas.height / viewport.height })), middle)
    }
    const rows = (await owner.semanticScene(0, 500)).table.rows.filter(row => row.shape)
    const scale = canvas.width / owner.sizes.box[0]
    return order(rows.map(({ id, shape }) => {
      const [x, y] = shape.kind === "point" ? [shape.x, shape.y] : [shape.x + shape.width / 2, shape.y + shape.height / 2]
      return { id: JSON.stringify(id), x: canvas.left + x * scale, y: canvas.top + y * scale }
    }), middle)
  }
  window.leave = () => {
    try { window.owner?.dispose() } catch { /* Continue clearing the test surface even if disposal fails. */ }
    window.owner = undefined
    const host = document.querySelector("main")
    host.style.width = ""
    for (const node of [...host.children]) if (node.id !== "keep") node.remove()
  }
}

// The members and the report as a TypeScript host sees them.
const consumerSource = `
  import { mountHistogram, mountTree, mountDonut } from "${specifiers.feeds}"
  import { attachStaticChart, mountLine } from "${specifiers.static}"
  import { mountScatterplot } from "${specifiers.scatter}"
  declare const host: HTMLElement
  const tree = await mountTree(host, { mode: "sparkline", plot: { width: 160, height: 32 }, nodes: [{ id: "root" }] })
  const point: number = tree.sizes.used.point, ratio: number = tree.sizes.used.innerRatio
  const parts: ("axes" | "legend" | "summary" | "table" | "reading")[] = tree.sizes.leftOut
  const donut = await mountDonut(host, { mode: "sparkline", inline: false, data: { rows: [] } })
  const crowded: string[] = donut.sizes.crowded
  const counts = await mountHistogram(host, { mode: "sparkline", x: { start: 0, step: 1, bins: 2 }, data: [] })
  const box: [number, number] = counts.sizes.box
  // @ts-expect-error A rect chart names no radius.
  const radius = counts.sizes.used.point.toFixed(1)
  const line = mountLine(host, { mode: "sparkline", axes: { y: true }, data: [{ x: 0, y: 1 }] })
  const stroke: number = line.sizes.used.stroke
  const bar = attachStaticChart(host, { version: 3, chart: "bar", mode: "sparkline", legend: false, data: [{ id: "a", category: "a", value: 1 }] })
  const title: ("axes" | "legend" | "title" | "table" | "reading")[] = bar.sizes.leftOut
  const scatter = await mountScatterplot(host, { mode: "sparkline", inline: true, data: [{ x: 1, y: 2 }] })
  const ring: number = scatter.sizes.used.selection
  // @ts-expect-error A mode is a sparkline's or none.
  await mountTree(host, { mode: "compact" })
  // @ts-expect-error inline is a boolean.
  mountLine(host, { inline: "yes" })
  export { point, ratio, parts, crowded, box, radius, stroke, title, ring }
`

await withPackedBrowser(feeds, async ({ page, wasmRequests, consumer }) => {
  await writeFile(join(consumer, "consumer.mts"), consumerSource)
  const tsc = createRequire(import.meta.url).resolve("typescript/bin/tsc")
  execFileSync(process.execPath, [tsc, "--strict", "--noEmit", "--target", "es2022", "--module", "nodenext", "consumer.mts"],
    { cwd: consumer, stdio: "inherit" })
  await page.evaluate(helpers)
  for (const [kind, mount] of recordCharts) {
    const sizes = await page.evaluate(async ({ name, mount, request }) => {
      const host = document.createElement("section")
      document.body.appendChild(host)
      const chart = await (await import(name))[mount](host, request)
      try {
        return [690, 380, 160].map(width => {
          host.style.width = width + "px"
          const svg = host.querySelector("svg")
          const { evidence, table } = chart.semanticScene()
          return { width: svg.clientWidth, measured: evidence.width, overflow: host.scrollWidth > width,
            height: svg.clientHeight, measuredHeight: evidence.height, count: table.totalRows }
        })
      } finally { chart.dispose(); host.remove() }
    }, { name: specifiers.feeds, mount, request: chartFeedRequest(kind)[0] })
    assert.ok(sizes[0].width > sizes[1].width && sizes[2].width > 160, kind + " scales until labels need scrolling")
    for (const s of sizes) {
      assert.ok(!s.overflow && s.count > 0 && s.height > 0, kind)
      assert.ok(Math.abs(s.width - s.measured) < 1 && Math.abs(s.height - s.measuredHeight) < 1, kind)
    }
  }
  const failures = []
  const modules = () => [...new Set(wasmRequests.map(request => request.file.split("/").pop()))].sort()
  /** Run one chart's questions. A failure is kept, and the next chart starts from an empty page. */
  async function ask(kind, questions) {
    try { await questions() }
    catch (error) { failures.push(kind + ": " + (error.message ?? String(error)).split("\n")[0]) }
    await page.evaluate(() => window.leave())
  }
  const open = (chart, request, options) => page.evaluate(async ({ specifier, mount, request, options, wording }) => {
    if (wording) options = { ...options, tooltip: reading => "Sized " + reading.id }
    const opened = await window.mountChart({ specifier, mount, request, options })
    if (opened.error) return opened
    const owner = opened.owner, host = document.querySelector("main")
    const page = await owner.semanticScene(0, 500)
    const shown = owner.snapshot?.()
    return {
      sizes: owner.sizes,
      shapes: page.table.rows.filter(row => row.shape).map(row => row.shape),
      sectors: (shown?.marks ?? []).filter(mark => mark.shape === "sector").map(mark => [mark.inner, mark.outer]),
      svg: window.svgFaults(host)
    }
  }, { specifier: specifiers[chart.from], mount: chart.mount, request, options: options?.plain, wording: options?.wording })

  // ---- At the usual size, a chart with nothing around its marks loads no drawing module.
  const usual = {}
  const bare = chart => open(chart, { ...chart.request, plot: { width: 240, height: 160 }, axes: false, legend: false })
  for (const chart of charts.filter(chart => chart.family !== "rect")) await ask(chart.kind, async () => {
    await page.evaluate(label => { window.current = label }, chart.kind + " usual")
    const drawn = await bare(chart)
    assert.ok(!drawn.error, "draws at its usual size: " + JSON.stringify(drawn.error))
    usual[chart.kind] = drawn.sizes.used
  })
  assert.ok(!modules().includes("rect-view.wasm"), "marks alone at the usual size need no drawing module: " + modules())
  for (const chart of charts) await ask(chart.kind, async () => {
    if (chart.family === "rect") {
      const drawn = await bare(chart)
      assert.ok(!drawn.error, "draws at its usual size: " + JSON.stringify(drawn.error))
      usual[chart.kind] = drawn.sizes.used
      assert.deepEqual(drawn.sizes.used, {}, "a rect chart reports no radius or stroke")
    }
    // The drawing module, loaded for the furniture, reports the sizes the page knows without it.
    const furnished = await open(chart, { ...chart.request, plot: { width: 240, height: 160 } })
    assert.ok(!furnished.error, JSON.stringify(furnished.error))
    assert.deepEqual(furnished.sizes.used, usual[chart.kind], "draws a furnished chart with the sizes of a bare one")
  })
  assert.equal(Object.keys(usual).length, charts.length, "every chart draws at its usual size")

  // ---- Down the ladder: nothing drawn is negative or inverted, and the sizes are the table's.
  for (const chart of charts) await ask(chart.kind, async () => {
    for (const [width, height] of ladder) {
      const label = width + "×" + height
      await page.evaluate(label => { window.current = label }, chart.kind + " " + label)
      const drawn = await open(chart, { ...chart.request, plot: { width, height }, axes: false, legend: false })
      if (refused[chart.kind]?.includes(label)) {
        assert.ok(drawn.error, chart.kind + " says it cannot fit in " + label)
        continue
      }
      assert.ok(!drawn.error, "draws in " + label + ": " + JSON.stringify(drawn.error))
      const { sizes } = drawn
      assert.deepEqual(sizes.box, [width, height], "reports its box at " + label)
      const want = expected(chart.family, [width, height], usual[chart.kind])
      assert.deepEqual(sizes.used, want.used, "draws with the table's sizes at " + label)
      assert.deepEqual(sizes.crowded, want.crowded, "names what " + label + " was too small for")
      for (const [name, size] of Object.entries(sizes.used)) {
        if (name === "innerRatio") assert.ok(size >= 0 && size < 1, "keeps a hole inside its ring at " + label)
        else assert.ok(size > 0 && size <= Math.min(width, height) / 4, "fits " + name + " in a quarter of " + label + ": " + size)
      }
      for (const [inner, outer] of drawn.sectors) {
        assert.ok(inner >= 0 && inner <= outer && (outer === 0 || inner < outer), "keeps each sector's hole inside it at " + label + ": " + inner + ", " + outer)
      }
      for (const shape of drawn.shapes) {
        const [x0, y0, x1, y1] = shape.kind === "point" ? [shape.x - shape.radius, shape.y - shape.radius, shape.x + shape.radius, shape.y + shape.radius]
          : [shape.x, shape.y, shape.x + shape.width, shape.y + shape.height]
        assert.ok([x0, y0, x1, y1].every(Number.isFinite) && x1 >= x0 && y1 >= y0, "reads finite shapes at " + label + ": " + JSON.stringify(shape))
        assert.ok(x1 >= -1 && x0 <= width + 1 && y1 >= -1 && y0 <= height + 1, "reads shapes that meet the plot at " + label + ": " + JSON.stringify(shape))
      }
      assert.deepEqual(drawn.svg, [], "writes no negative length at " + label)
      await page.evaluate(() => window.leave())
    }
  })
  assert.deepEqual(await page.evaluate(() => window.bad), [], "no arc, ellipse or stroke is drawn negative or unfinite")

  // ---- A sparkline.
  const tip = page.locator('main [role="tooltip"]')
  for (const chart of charts) await ask(chart.kind, async () => {
    const { plot: _, ...request } = chart.request
    await page.evaluate(label => { window.current = label }, chart.kind + " sparkline")
    const line = await open(chart, { ...request, mode: "sparkline" })
    assert.ok(!line.error, "draws as a sparkline: " + JSON.stringify(line.error))
    assert.deepEqual(line.sizes.box, [120, 24], "a sparkline is 120 by 24")
    assert.deepEqual(line.sizes.leftOut, leftOut[chart.family], "a sparkline leaves out what it says")
    const shown = await page.evaluate(() => {
      const host = document.querySelector("main"), image = host.querySelector('[role="img"][aria-label]')
      const box = image?.getBoundingClientRect()
      return {
        tables: host.querySelectorAll("table, details, summary").length,
        furniture: host.querySelectorAll('svg[data-furniture], [data-layer="legend"], [data-layer="axis-title"]').length,
        focusable: host.querySelectorAll('[tabindex]:not([tabindex="-1"]), a[href], button:not([hidden]), input, select, textarea').length,
        name: image?.getAttribute("aria-label") ?? null, box: box && [box.width, box.height], center: box && [box.left + box.width / 2, box.top + box.height / 2]
      }
    })
    assert.deepEqual([shown.tables, shown.furniture, shown.focusable], [0, 0, 0], "a sparkline has no table, furniture or tab stop: " + JSON.stringify(shown))
    assert.ok(shown.name?.startsWith(title + ".") && shown.name.length > title.length + 4, "a sparkline is one image named by its title and summary: " + shown.name)
    assert.ok(shown.box[0] >= 100 && shown.box[0] <= 132 && shown.box[1] >= 20 && shown.box[1] <= 36, "a sparkline is word-sized: " + shown.box)
    await page.mouse.move(...shown.center)
    await page.evaluate(() => window.frames())
    assert.equal(await page.locator('main [role="tooltip"]:visible').count(), 0, "a sparkline shows no tooltip")
    await auditMountedChart(page, "main")
    await page.evaluate(() => window.leave())

    // A member the request states wins over the mode's.
    const stated = await open(chart, { ...request, mode: "sparkline", axes: true, plot: { width: 200, height: 50 } })
    assert.ok(!stated.error, JSON.stringify(stated.error))
    assert.deepEqual(stated.sizes.box, [200, 50], "a stated plot wins over a sparkline's")
    assert.deepEqual(stated.sizes.leftOut, leftOut[chart.family].filter(part => part !== "axes"), "stated axes win over a sparkline's")
    await page.evaluate(() => window.leave())

    // A host that words a tooltip makes the sparkline readable again.
    const read = await open(chart, { ...request, mode: "sparkline" }, { wording: true })
    assert.ok(!read.error, JSON.stringify(read.error))
    assert.deepEqual(read.sizes.leftOut, leftOut[chart.family].filter(part => part !== "reading"), "a worded tooltip turns reading on")
    assert.equal(await page.locator('main [tabindex="0"]').count(), 1, "a readable sparkline is one tab stop")
    /** Hover each drawn reading, the plot's middle first, until one shows its tooltip. */
    const hover = async wanted => {
      const places = await page.evaluate(() => window.locate(window.owner, document.querySelector("main")))
      for (const at of wanted ? places.filter(place => place.id === wanted) : places) {
        await page.mouse.move(at.x - 0.5, at.y)
        await page.mouse.move(at.x, at.y)
        const shown = await tip.waitFor({ state: "visible", timeout: 400 }).then(() => true, () => false)
        if (shown) return { at, box: await tip.boundingBox(), text: await tip.innerText() }
      }
      throw new Error("no drawn reading shows a tooltip under the pointer: " + JSON.stringify(places.slice(0, 4)))
    }
    const before = await hover()
    assert.match(before.text, /^Sized \S/, "a readable sparkline words its tooltip with the host's function")
    await page.evaluate(() => { document.querySelector("main").style.width = "80px" })
    await page.evaluate(() => window.frames())
    const after = await hover(before.at.id)
    const gap = (box, at) => Math.max(box.x - at.x, at.x - (box.x + box.width), box.y - at.y, at.y - (box.y + box.height), 0)
    assert.ok(after.at.x < before.at.x || after.at.y !== before.at.y || chart.kind === "scatterplot", "the mark moved with the narrower chart")
    assert.ok(gap(after.box, after.at) <= 48, "the tooltip follows its mark after a resize: " + JSON.stringify(after))
    const viewport = page.viewportSize()
    assert.ok(after.box.x >= 0 && after.box.y >= 0 && after.box.x + after.box.width <= viewport.width, "the tooltip stays in the page")
    await page.keyboard.press("Escape")
    await page.evaluate(() => window.frames())
    assert.equal(await tip.isVisible(), false, "Escape dismisses the tooltip")
    await page.evaluate(() => window.leave())

    // A mode or an inline setting the mount does not know is refused, and leaves nothing behind.
    for (const wrong of [{ mode: "compact" }, { inline: "yes" }]) {
      const refusal = await open(chart, { ...request, plot: { width: 240, height: 160 }, ...wrong })
      assert.equal(refusal.error?.name, "TypeError", "refuses " + JSON.stringify(wrong) + ": " + JSON.stringify(refusal.error))
      assert.equal(await page.locator("main > :not(#keep)").count(), 0, "leaves nothing behind a refused mode")
    }
    if (chart.from === "static") {
      const kept = await open(chart, { ...request, mode: "sparkline" })
      assert.ok(!kept.error)
      const change = await page.evaluate(async request => {
        try { await window.owner.setRequest(request); return null } catch (error) { return error.name }
      }, { ...request, mode: "sparkline", inline: false })
      assert.equal(change, "TypeError", "a mounted chart keeps its inline setting")
    }
  })
  assert.deepEqual(await page.evaluate(() => window.bad), [], "no arc, ellipse or stroke is drawn negative or unfinite")
  assert.ok(modules().includes("rect-view.wasm"))
  assert.deepEqual(failures, [])
}, specifiers.feeds, [
  { name: specifiers.static, specifier: specifiers.static, tarball: staticHost },
  { name: specifiers.scatter, specifier: specifiers.scatter, tarball: scatterHost }
])
console.log("Verified the sizes, refusals, sparkline, inline name, tooltip and overrides of all 49 fixed-plot mounts and the five responsive record views separately. Checked fixed plots at " + ladder.length + " plot sizes.")
