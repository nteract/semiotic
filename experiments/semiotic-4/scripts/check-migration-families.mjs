// Run with the released package installed, then again during coexistence.
// Import every package from the consumer, even when CI provides NODE_PATH.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { createRequire } from "node:module"
import { join, resolve } from "node:path"

const [app, version, stage] = process.argv.slice(2)
const released = createRequire(join(resolve(app), "package.json"))
const tools = createRequire(import.meta.url)
assert.equal(released("semiotic/package.json").version, version)
const { renderChartWithEvidence } = released("semiotic/server")
const data = [2, 5, 3, 4, 1, 0].map((value, i) => ({
  id: "r" + i, category: i < 3 ? "A" : "B", team: ["W", "N", "E"][i % 3], value,
  x: value, y: i, time: 6 - i
}))
const families = {
  GroupedBarChart: { groupBy: "team" }, StackedBarChart: { stackBy: "team" },
  Histogram: {}, BoxPlot: {}, ViolinPlot: {}, Heatmap: {}, ConnectedScatterplot: {}
}
const fixtures = Object.entries(families).map(([name, props]) => ({
  name, props, rows: name === "Histogram" ? data.map(({ id, value }) => ({ id, value })) : data
}))
for (const { name, props, rows } of fixtures) {
  const draw = (data, config) => renderChartWithEvidence(name, { ...props, data, ...config }).evidence
  const summary = name.endsWith("Plot")
  const full = draw(rows)
  assert.equal(full.status, "ok")
  assert.equal(full.markCount, summary ? 2 : 6, name)
  assert.equal(full.plot.width, name.endsWith("BarChart") ? 417 : 490)
  assert.equal(full.plot.height, 290)
  assert.equal(draw([]).empty, true)
  assert.equal(draw(rows.slice(1)).markCount, summary ? 2 : 5)
  const gap = draw([...rows, { id: "missing", category: "C", team: "E", x: 6 }])
  assert.equal(gap.markCount, full.markCount)
  const clipped = draw(rows, ["Heatmap", "ConnectedScatterplot"].includes(name)
    ? { yExtent: [1, 3] } : { valueExtent: [1, 3] })
  assert.deepEqual(clipped.yDomain, [1, 3])
  if (name === "Histogram") {
    assert.equal(clipped.markCount, 3)
    const uneven = renderChartWithEvidence(name, { data: [0, 1, 1.3, 1.4, 1.5, 3].map(value => ({ value })), bins: 3 })
    const bars = [...uneven.svg.matchAll(/<rect [^>]*height="([0-9.]+)"[^>]*fill="#1f77b4"/g)]
    assert.deepEqual(bars.map(match => Number(match[1]) / Number(bars[0][1])), [1, 4, 1])
  }
}
if (stage === "convert") {
  const module = execFileSync(process.execPath, ["--input-type=module", "-e",
    'console.log(import.meta.resolve("@semiotic/migrate/v3"))'], { cwd: app, encoding: "utf8" }).trim()
  const { fromV3Chart: convert, V3ProfileError } = await import(module)
  const evidence = request => JSON.parse(execFileSync(process.env.SEMIOTIC4_STATIC_BIN ?? "semiotic4-static", ["evidence"],
    { input: JSON.stringify(request) }))
  const refuse = (component, props, path) => assert.throws(() => convert(component, props),
    e => e instanceof V3ProfileError && e.field === path, component + " " + path)
  for (const { name, props, rows } of fixtures) {
    const make = data => convert(name, { ...props, data })
    const request = make(rows)
    const plot = request.view?.plot ?? request.plot
    assert.deepEqual(plot, { width: name.endsWith("BarChart") ? 417 : 490, height: 290 })
    const chart = evidence(request)
    const readings = chart.semanticScene.table.rows
    assert.ok(chart.evidence.markCount > 0 && readings.length > 0)
    if (name.endsWith("BarChart")) {
      assert.deepEqual(readings.map(r => r.cells[1]), rows.map(r => r.value))
      assert.throws(() => make(rows.slice(1)), /emptyCell/)
      assert.throws(() => make([...rows, { ...rows[0], id: "repeat" }]), /aggregate/)
    } else {
      // Strict browser solvers reject explicit undefined properties. The
      // in-memory request must be the same one a native consumer receives.
      assert.deepEqual(request, JSON.parse(JSON.stringify(request)))
      const changed = rows.map((r, i) => i ? r : { ...r, value: 7, y: name === "Heatmap" ? r.y : 7 })
      assert.notEqual(evidence(make(changed)).svg, chart.svg, name)
      const missing = rows.map((r, i) => i ? r : { ...r, y: undefined, value: undefined })
      assert.throws(() => make(missing), /data\[0\]\.(y|value)/)
      assert.throws(() => make([...rows, rows[1]]), /unique string ID/)
    }
    const field = ["Heatmap", "ConnectedScatterplot"].includes(name) ? "yExtent" : "valueExtent"
    refuse(name, { ...props, data: rows, [field]: [1, 3] }, field)
    if (name === "BoxPlot") assert.deepEqual(readings.filter(r => r.cells[0].endsWith("median")).map(r => r.cells[1]), [3, 1])
    if (name === "ViolinPlot") assert.deepEqual(readings.map(r => r.cells[1]), [3, 3])
    if (name === "Heatmap") {
      assert.deepEqual(readings.map(r => r.cells[1]), [2, 5, 3, 4, 1, 0])
      refuse(name, { data: [...rows, { ...rows[1], id: "extra" }] }, "data[6]")
      refuse(name, { data: rows.map((r, i) => i ? r : { ...r, x: 30 }) }, "xAccessor")
      const decimal = make(rows.map(r => ({ ...r, x: r.x / 10, y: r.y / 10 })))
      assert.deepEqual(evidence(decimal).semanticScene.table.rows.map(r => r.cells[1]), readings.map(r => r.cells[1]))
    }
    if (name === "Histogram") {
      assert.equal(request.source.x.categories.length, 25)
      const uneven = convert(name, { bins: 3, data: [0, 1, 1.3, 1.4, 1.5, 3].map((value, i) => ({ id: "s" + i, value })) })
      assert.deepEqual(evidence(uneven).semanticScene.table.rows.map(row => row.cells),
        [["[0, 1)", 1], ["[1, 2)", 4], ["[2, 3]", 1]])
      refuse(name, { data: [{ id: "hi", value: Number.MAX_VALUE }] }, "bins")
      assert.equal(readings.reduce((sum, row) => sum + row.cells[1], 0), rows.length)
      refuse(name, { data }, "categoryAccessor")
      refuse(name, { data: rows, bins: 0 }, "bins")
    }
    if (name === "ConnectedScatterplot") {
      assert.deepEqual(readings.map(r => r.id), rows.map(r => r.id))
      const reversed = convert(name, { data, orderAccessor: "time" })
      assert.deepEqual(evidence(reversed).semanticScene.table.rows.map(r => r.id), rows.map(r => r.id).reverse())
      refuse(name, { data, orderAccessor: row => row.time }, "orderAccessor")
    }
  }
} else {
  const { outputFiles } = await tools("esbuild").build({
    stdin: { resolveDir: resolve(app), contents: `
      import { createElement as h, createRef } from "react"
      import { createRoot } from "react-dom/client"
      import { flushSync } from "react-dom"
      import { GroupedBarChart, StackedBarChart, BoxPlot, ViolinPlot, Histogram } from "semiotic/ordinal"
      import { Heatmap, ConnectedScatterplot } from "semiotic/xy"
      const charts = { GroupedBarChart, StackedBarChart, BoxPlot, ViolinPlot, Histogram, Heatmap, ConnectedScatterplot }
      const tick = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      window.exercise = async ({ name, rows, props }) => {
        const root = createRoot(document.querySelector("main"))
        const ref = createRef()
        try {
          flushSync(() => root.render(h(charts[name], { ...props, ref, pointIdAccessor: "id", animate: false })))
          await tick()
          const owner = ref.current
          owner.pushMany(rows.slice(0, 5))
          await tick()
          const before = owner.getData().length
          owner.push(rows[5])
          await tick()
          const ids = owner.getData().map(row => row.id)
          const mounted = !!document.querySelector("main canvas")
          owner.clear()
          await tick()
          return { before, ids, mounted, cleared: owner.getData().length }
        } finally { root.unmount() }
      }` },
    bundle: true, minify: true, write: false, define: { "process.env.NODE_ENV": '"production"' }
  })
  const browser = await tools("playwright").chromium.launch()
  try {
    const page = await browser.newPage()
    const errors = []
    page.on("pageerror", error => errors.push(error.message))
    await page.setContent("<main></main>")
    await page.addScriptTag({ content: outputFiles[0].text })
    for (const fixture of fixtures) {
      const actual = await page.evaluate(f => window.exercise(f), fixture)
      assert.deepEqual(actual, { before: 5, ids: data.map(row => row.id), mounted: true, cleared: 0 }, fixture.name)
    }
    assert.deepEqual(errors, [])
    assert.equal(await page.locator("main > *").count(), 0)
  } finally { await browser.close() }
}
console.log("Checked seven migration families against Semiotic", version, stage ?? "refs")
