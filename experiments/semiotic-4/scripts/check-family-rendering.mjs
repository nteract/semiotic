// Compare installed browser hosts to the same native requests at two plot sizes.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { nativeCharts } from "./native-chart-requests.mjs"
import { withPackedBrowser } from "./packed-browser-consumer.mjs"
import { center, checkRectangles, difference, pixels, rasterPixels } from "./rendering-probes.mjs"

const [staticHost, feeds] = process.argv.slice(2)
const hostPkg = "@semiotic-experiment/static-host"
const feedPkg = "@semiotic-experiment/chart-feeds"

function examples(plot, theme) {
  const rows = [{ id: "first", x: 0, y: 3 }, { id: "second", x: 2, y: 6 }, { id: "last", x: 1, y: 1 }]
  const events = { plot, theme, title: "Events" }
  const bins = { plot, theme, title: "Amounts", x: { start: 0, step: 1, bins: 3 } }
  const amounts = [0, 0.4, 1, 2, 2.2, 2.8].map(x => ({ x }))
  const both = ["canvas", "svg"]
  const cases = [
    { mount: "mountConnectedScatterplot", specifier: hostPkg, renderers: both,
      config: { ...events, data: rows }, input: { ...events, version: 4, chart: "connected-scatterplot", rows },
      cells: rows.map(({ x, y }) => [x, y]), hover: "second · X: 2 · Y: 6" },
    { mount: "mountHistogram", specifier: feedPkg, renderers: both,
      config: { ...bins, data: amounts }, input: {
        source: { chart: "histogram", x: bins.x, data: amounts }, view: { chart: "histogram", ...bins }
      },
      cells: [["[0, 1)", 2], ["[1, 2)", 1], ["[2, 3)", 3]], hover: "X [1, 2), Count 1" }
  ]
  const { source, view } = nativeCharts.Heatmap
  const data = [...source.data, source.data[1], source.data[2], source.data[2]]
  const grid = { ...view, plot, theme, title: "Orders" }
  const { chart, ...settings } = grid
  cases.push({ mount: "mountHeatmap", specifier: feedPkg, renderers: both, config: { ...settings, data },
    input: { source: { ...source, data }, view: grid },
    cells: [["≥ 4 · [0, 2)", 1], ["[0, 2) · [2, 4)", 2], ["[2, 4) · [2, 4)", 3]],
    hover: "X [0, 2), Y [2, 4), Count 2" })
  for (const type of ["Box", "Violin"]) {
    const input = { ...nativeCharts[type + "Plot"], theme, plot, title: "Delivery times" }
    cases.push({ mount: "mount" + type, specifier: feedPkg, renderers: ["canvas"], input,
      config: { plot, theme, title: input.title, data: input.data },
      cells: type === "Box" ? [["A · whisker", "1 to 3"], ["A · quartiles", "1.75 to 2.25"], ["A · lower", 1],
        ["A · upper", 3], ["A · median", 2]] : [["A · density", 4], ["B · density", 4]],
      hover: type === "Box" ? "A · median · 2" : "B · density · 4 · samples, range 1 to 3" })
  }
  // Solver bars have a Canvas mount with an SVG axis layer, and a native SVG export.
  for (const type of ["Grouped", "Stacked"]) for (const orientation of ["horizontal", "vertical"]) {
    const data = { orientation, series: ["West", "East"],
      rows: [{ id: "Mon", values: [4, -2] }, { id: "Tue", values: [3, 6] }] }
    const config = { plot, theme, title: "Sales", data }
    cases.push({ mount: "mount" + type + "Bar", specifier: feedPkg, renderers: ["canvas"], config,
      input: { ...config, chart: type.toLowerCase() + "-bar", version: 1 },
      cells: [["Mon · West", 4], ["Mon · East", -2], ["Tue · West", 3], ["Tue · East", 6]],
      hover: "Mon · East · -2" })
  }
  return cases
}

for (const density of [1, 2]) await withPackedBrowser(staticHost, async ({ page, browserEngine }) => {
  page.setDefaultTimeout(4000)
  assert.equal(await page.evaluate(() => devicePixelRatio), density)
  await page.evaluate(() => { document.body.style.margin = "0" })
  let checked = 0
  for (const width of [440, 230]) for (const theme of ["semiotic", "semiotic-dark"]) {
    const background = theme === "semiotic" ? [255, 255, 255] : [18, 29, 40]
    for (const { mount, specifier, renderers, config, input, cells, hover } of examples({ width, height: 168 }, theme)) {
      const label = [browserEngine, mount, config.data.orientation, width, theme].join(" ")
      const { semanticScene, svg, evidence } = JSON.parse(execFileSync("target/release/semiotic4-static",
        ["evidence"], { input: JSON.stringify(input) }))
      if (input.chart === "connected-scatterplot") {
        assert.doesNotMatch(svg, /(?:stroke|fill)="#440154"/, "A themed trajectory must use its own contrast palette")
      }
      const expected = semanticScene.table.rows
      assert.deepEqual(expected.map(row => row.cells), cells, label)
      const native = await rasterPixels(svg, evidence)
      const clip = { x: 0, y: 0, width: evidence.width, height: evidence.height }
      for (const renderer of renderers) {
        const name = label + " " + renderer
        const actual = await page.evaluate(async ({ mount, specifier, config, renderer }) => {
          const main = document.querySelector("main")
          main.replaceChildren()
          const api = await import(specifier)
          window.chart = await api[mount](main, config, { renderer, animation: false })
          await window.chart.ready
          return (await window.chart.semanticScene()).table.rows
        }, { mount, specifier, config, renderer })
        assert.deepEqual(actual, expected, name)
        assert.equal(await page.locator("main canvas").count(), Number(renderer === "canvas"), name)
        const live = await pixels(await page.screenshot({ clip, scale: "css" }), evidence)
        for (const sample of [native, live]) assert.ok(difference(sample(3, 3), background) <= 2, name)
        const distribution = ["box", "violin"].includes(input.chart)
        for (const { id, shape } of expected) {
          const [cx, cy] = center(evidence.plot, shape)
          if (distribution) {
            // A whisker or density has a rectangular hit area but only some
            // of it is ink. Inspect both ends and the center along the value axis.
            for (const offset of [-0.4, 0, 0.4]) {
              const y = cy + offset * shape.height
              for (const draw of [native, live]) {
                assert.ok([-1, 0, 1].some(d => difference(draw(cx + d, y), background) > 48),
                  name + " " + JSON.stringify({ id, cx, y }))
              }
            }
            continue
          }
          const color = native(cx, cy)
          assert.ok(difference(color, background) > 48 && difference(live(cx, cy), color) <= 20,
            name + " " + JSON.stringify({ id, cx, cy, color, live: live(cx, cy) }))
          if (shape.kind === "rect") for (const offset of [-0.4, 0.4]) {
            const x = cx + offset * shape.width, y = cy + offset * shape.height
            assert.ok(difference(native(x, y), color) <= 20 && difference(live(x, y), color) <= 20, name + " " + id)
          }
        }
        if (input.chart === "connected-scatterplot") {
          // The last point turns back. Sorting by x would keep every point
          // while losing the first segment. Check ink between the endpoints.
          for (let i = 1; i < expected.length; i++) {
            const [x0, y0] = center(evidence.plot, expected[i - 1].shape)
            const [x1, y1] = center(evidence.plot, expected[i].shape)
            for (const draw of [native, live]) {
              const x = (x0 + x1) / 2, y = (y0 + y1) / 2
              assert.ok([-1, 0, 1].some(d => difference(draw(x + d, y), background) > 48), name + " segment " + i)
            }
          }
        }
        const [x, y] = center(evidence.plot, expected[1].shape)
        await page.mouse.move(x, y)
        const tip = page.getByRole("tooltip")
        await tip.waitFor({ state: "visible" })
        const text = await tip.innerText()
        assert.equal(text, hover, name)
        const box = await tip.boundingBox()
        assert.ok(box.x >= -1 && box.y >= -1 && box.x + box.width <= clip.width + 1 &&
          box.y + box.height <= clip.height + 1, name + " " + JSON.stringify(box))
        await page.mouse.move(900, 600)
        await tip.waitFor({ state: "hidden" })
        if (!distribution) await checkRectangles(page, evidence, expected, native, live, name)
        await page.evaluate(() => window.chart.dispose())
        checked++
      }
    }
  }
  console.log(browserEngine, density, checked, "packed views matched native readings, marks, themes and tooltips")
}, hostPkg, [{ name: feedPkg, specifier: feedPkg, tarball: feeds }], { deviceScaleFactor: density })
