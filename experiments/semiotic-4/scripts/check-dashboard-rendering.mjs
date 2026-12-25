// Compare the packed browser hosts with the native evidence and its MCP raster.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { createRequire } from "node:module"
import { svgToPngBuffer } from "../../../ai/mcp-raster.ts"
import { withDashboard } from "./dashboard-browser.mjs"

const sharp = createRequire(import.meta.url)("sharp")
const engine = process.env.UPGRADE_BROWSER ?? "chromium"
const difference = (a, b) => Math.max(...a.map((value, i) => Math.abs(value - b[i])))

async function pixels(png, { width, height }) {
  const { data, info } = await sharp(png).flatten({ background: "white" }).removeAlpha().raw().toBuffer({ resolveWithObject: true })
  assert.ok(Math.abs(info.width - width) < 1 && info.height === height, JSON.stringify(info))
  return (x, y) => {
    x = Math.floor(x)
    y = Math.floor(y)
    assert.ok(x >= 0 && x < info.width && y >= 0 && y < info.height)
    const start = (y * info.width + x) * 3
    return [...data.subarray(start, start + 3)]
  }
}

function center(plot, { x, y, width = 0, height = 0 }) {
  return [plot.x + x + width / 2, plot.y + y + height / 2]
}

function checkInk(sample, background, labels, name) {
  assert.ok(difference(sample(3, 3), background) <= 2, name + " background")
  for (const { text, x, y, width, height, annotation } of labels) {
    let ink = 0, paper = 0
    for (let i = Math.ceil(x); i < x + width; i++)
      for (let j = Math.ceil(y); j < y + height; j++) {
        const color = sample(i, j)
        if (annotation) {
          // The lead is dark text on a white label in both themes. Its text
          // color is close to the dark plot background. Count neither bare
          // background nor the underlying bar as evidence for the label.
          if (Math.min(...color) > 235) paper++
          if (difference(color, background) > 8 && Math.max(...color) < 150) ink++
        } else if (difference(color, background) > 48) ink++
      }
    assert.ok(ink >= text.length * 2, name + " missing ink for " + text)
    if (annotation) assert.ok(paper > width * height / 3, name + " missing label behind " + text)
  }
}

await withDashboard(process.argv[2], engine, async (page, reports) => {
  page.setDefaultTimeout(4000)
  for (const report of reports) for (const theme of ["semiotic", "semiotic-dark"]) {
    const background = theme === "semiotic" ? [255, 255, 255] : [18, 29, 40]
    for (const width of [440, 230]) for (const [id, { request, rows }] of Object.entries(report)) {
      const name = [engine, id, theme, width, report.regional.request.annotations[0].label].join(" ")
      const config = { ...request, theme, plot: { ...request.plot, width } }
      const scatter = id === "posted"
      const input = scatter ? { ...config, commands: [{ op: "replace", expectedRevision: 0, rows }] } : { ...config, rows }
      const { semanticScene, svg, evidence } = JSON.parse(execFileSync("target/debug/semiotic4-" +
        (scatter ? "scatter" : "static"), ["evidence"], { input: JSON.stringify(input) }))
      assert.equal(evidence.drawnRowCount, rows.length, name)
      assert.equal(evidence.annotationCount, config.annotations?.length ?? 0, name)
      const expected = semanticScene.table.rows
      const { labels, blankLabel, noLabel } = await page.evaluate(svg => {
        const root = new DOMParser().parseFromString(svg, "image/svg+xml").documentElement
        document.body.prepend(root)
        const labels = [...root.querySelectorAll("text")].map(node => {
          const { x, y, width, height } = node.getBoundingClientRect()
          return { text: node.textContent, x, y, width, height, annotation: node.hasAttribute("data-annotation-text") }
        })
        root.remove()
        const annotation = root.querySelector("[data-annotation-id]")
        if (!annotation) return { labels }
        annotation.querySelector("[data-annotation-text]").remove()
        const blankLabel = new XMLSerializer().serializeToString(root)
        annotation.remove()
        return { labels, blankLabel, noLabel: new XMLSerializer().serializeToString(root) }
      }, svg)
      for (const text of [config.title, config.axes.x.label, config.axes.y.label, ...(config.annotations ?? []).map(a => a.label)])
        assert.ok(labels.some(label => label.text === text), name + " " + text)
      for (const label of labels) {
        const { x, y, width, height } = label
        assert.ok(x >= 0 && y >= 0 && x + width <= evidence.width && y + height <= evidence.height,
          name + " clipped " + JSON.stringify(label))
      }
      const raster = async source => pixels(await svgToPngBuffer(source, 5000, { load: async () => sharp }), evidence)
      const native = await raster(svg)
      checkInk(native, background, labels, name + " PNG")
      if (config.annotations?.length) {
        const lead = labels.filter(label => label.annotation)
        assert.equal(lead.length, 1, name)
        assert.throws(() => checkInk(() => background, background, lead, name), /missing ink/)
        for (const source of [blankLabel, noLabel]) {
          const missing = await raster(source)
          assert.throws(() => checkInk(missing, background, lead, name), /missing (ink|label)/)
        }
      }
      for (const renderer of ["svg", "canvas"]) {
        const path = name + " " + renderer
        const actual = await page.evaluate(async ({ renderer, scatter, config, rows }) => {
          const root = document.querySelector("main")
          // Pin the host default as well as the explicit Canvas option.
          const options = renderer === "canvas" && config.theme === "semiotic"
            ? { animation: false } : { renderer, animation: false }
          window.owner = scatter
            ? await window.scatterHost.mountScatterplot(root, { ...config, data: rows, idField: "id" }, options)
            : window.staticHost.mountChart(root, { ...config, rows }, options)
          await window.owner.ready
          return (await window.owner.semanticScene()).table.rows
        }, { renderer, scatter, config, rows })
        assert.deepEqual(actual, expected, path)
        assert.equal(await page.locator("main canvas").count(), Number(renderer === "canvas"), path)
        const png = await page.screenshot({ scale: "css",
          clip: { x: 0, y: 0, width: Math.ceil(evidence.width), height: evidence.height } })
        const live = await pixels(png, evidence)
        checkInk(live, background, labels, path)
        for (const row of expected) {
          const [x, y] = center(evidence.plot, row.shape)
          const color = native(x, y)
          assert.ok(difference(color, background) > 48 && difference(live(x, y), color) <= 20,
            path + " " + row.id + " " + JSON.stringify({ x, y, color, live: live(x, y) }))
        }
        const target = expected.find(row => ["day-2", "South", "Refund"].includes(row.id))
        const [x, y] = center(evidence.plot, target.shape)
        await page.mouse.move(x, y)
        const tooltip = page.getByRole("tooltip")
        await tooltip.waitFor({ state: "visible" })
        const text = await tooltip.innerText()
        const amount = target.cells[1]
        assert.ok(text.includes(target.id) && text.includes(scatter ? "Amount (USD): " + amount : "USD " + amount.toFixed(2)), path + " " + text)
        const box = await tooltip.boundingBox()
        assert.ok(box.x >= 0 && box.y >= 0 && Math.abs(box.x - x) < box.width + 50 && Math.abs(box.y - y) < box.height + 50, path)
        await page.mouse.move(900, 600)
        await tooltip.waitFor({ state: "hidden" })
        await page.evaluate(() => {
          window.owner.dispose()
          document.querySelector("main").replaceChildren()
        })
      }
    }
  }
  console.log(engine, "matched 48 packed charts to native evidence and PNGs")
})
