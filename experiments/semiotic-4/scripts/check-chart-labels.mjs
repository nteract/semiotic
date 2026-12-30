import assert from "node:assert/strict"
import { assertBesideTooltip, withPackedBrowser } from "./packed-browser-consumer.mjs"

const [tarball] = process.argv.slice(2)
const pkg = "@semiotic-experiment/chart-feeds"
await withPackedBrowser(tarball, async ({ page, browserEngine }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.evaluate(async pkg => {
    window.api = await import(pkg)
    window.host = document.querySelector("main")
  }, pkg)
  const fit = async () => {
    const labels = await page.evaluate(async () => {
      // Allow delivery of the resize and the paint scheduled by its observer.
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve))))
      const svg = window.host.querySelector("svg")
      const outer = svg.getBoundingClientRect()
      return Array.from(svg.querySelectorAll("text"), text => {
        const { x, y, right, bottom } = text.getBoundingClientRect()
        return { name: text.textContent, dx: text.getAttribute("dx"), dy: text.getAttribute("dy"), x, y, right, bottom,
          fits: x >= outer.x - 1 && right <= outer.right + 1 && y >= outer.y - 1 && bottom <= outer.bottom + 1 }
      })
    })
    for (const [i, a] of labels.entries()) {
      assert.ok(a.fits, JSON.stringify(a))
      for (const b of labels.slice(i + 1)) assert.ok(a.right <= b.x || b.right <= a.x || a.bottom <= b.y || b.bottom <= a.y,
        "Labels collide " + JSON.stringify([a, b]))
    }
    return labels.map(label => label.name)
  }
  for (const renderer of ["canvas", "svg"]) {
    for (const kind of ["Histogram", "Heatmap", "Waterfall", "Timed"]) {
      const result = await page.evaluate(async ({ kind, renderer }) => {
        const { api, host } = window
        const step = 86400000
        const x = { start: 0, step, bins: 6 }
        const data = Array.from({ length: 6 }, (_, i) => ({ id: "s" + i, step: "Phase " + i,
          x: step * i, time: step * i, y: i % 2 ? "East" : "West", value: i + 1 }))
        const y = { categories: ["East", "West"] }
        const units = { x: { time: "utc" } }
        const request = kind === "Histogram" ? { x, units } : kind === "Heatmap" ? { x, y, units }
          : kind === "Timed" ? { x: "time", units } : { units: { value: { currency: "USD" } } }
        Object.assign(request, { data, plot: { width: 540, height: 196 }, animation: false })
        const mount = api["mount" + (kind === "Timed" ? "Waterfall" : kind)]
        const original = await mount(host, request, { renderer })
        const read = chart => chart.semanticScene().table.rows.map(({ id, cells, shape }) => ({ id, cells, shape }))
        const rows = read(original)
        const table = host.querySelector("table").textContent
        original.dispose()
        const seen = { x: [], y: [] }
        const format = {
          x(value) { seen.x.push(value); return "<Extended week> " + value },
          y(value) { seen.y.push(value); return "Balance " + value }
        }
        const chart = window.chart = await mount(host, request, { renderer, format })
        return { rows, seen, after: read(chart), table, current: host.querySelector("table").textContent }
      }, { kind, renderer })
      assert.deepEqual(result.rows, result.after)
      assert.equal(result.table, result.current)
      assert.ok(result.seen.x.includes(kind === "Waterfall" ? "Phase 1" : 86400000))
      assert.ok(result.seen.y.includes(kind === "Heatmap" ? "East" : 0), JSON.stringify(result.seen))
      const names = await fit()
      const dates = names.filter(text => text.startsWith("<Extended week>"))
      assert.ok(dates.length > 0 && dates.length < result.seen.x.length, names.join(", "))
      assert.ok(names.some(text => text.startsWith("Balance ")))
      await page.evaluate(() => { window.host.style.width = "254px" })
      assert.deepEqual(await fit(), names)
      if (renderer === "svg" && kind === "Histogram") {
        const mark = page.locator('main rect[data-source-id="bin:0"]')
        await mark.hover()
        const tip = page.getByRole("tooltip")
        await tip.waitFor({ state: "visible" })
        assert.match(await tip.textContent(), /1970-01-01/)
        await assertBesideTooltip(mark, tip)
        await page.keyboard.press("Escape")
        await tip.waitFor({ state: "hidden" })
      }
      await page.evaluate(async kind => {
        const { host, chart } = window
        host.style.width = "680px"
        await chart.update({ theme: "light" })
        if (kind === "Waterfall") chart.push({ step: "Bonus", value: 1 })
        else if (kind === "Timed") chart.push({ time: 6 * 86400000, value: 1 })
        else chart.push({ x: 0, y: "East", value: 3 })
      }, kind)
      assert.ok((await fit()).some(text => text.startsWith("<Extended week>")))
      await page.evaluate(() => window.chart.dispose())
    }
  }
  // A larger fallback font can bring the x and y tick boxes together even
  // after fitting each axis separately. Keep every name on both surfaces.
  for (const renderer of ["svg", "canvas"]) {
    await page.evaluate(async renderer => {
      const { api, host } = window
      window.chart = await api.mountHistogram(host, {
        x: { start: 0, step: 1, bins: 4 }, data: [{ x: 0 }], animation: false
      }, { renderer, format: { x: n => "X" + n, y: n => "Y" + n } })
    }, renderer)
    const names = await fit()
    assert.ok(names.includes("X0") && names.includes("Y0"))
    for (const [width, size] of [[254, 18], [253, 20]]) {
      await page.evaluate(({ width, size }) => {
        for (const text of window.host.querySelectorAll("svg text")) text.style.fontSize = size + "px"
        window.host.style.width = width + "px"
      }, { width, size })
      assert.deepEqual(await fit(), names)
    }
    await page.evaluate(() => {
      for (const text of window.host.querySelectorAll("svg text")) text.style.removeProperty("font-size")
      window.host.style.width = "680px"
    })
    assert.deepEqual(await fit(), names)
    assert.equal(await page.locator("main svg text[dy], main svg text[dx]").count(), 0)
    await page.evaluate(() => window.chart.dispose())
  }
  await page.evaluate(async () => {
    const { api, host } = window
    const chart = await api.mountWaterfall(host, { animation: false, data: [{ step: "Open", value: 8 }] }, {
      format: { x: step => {
        if (step === "Unknown") throw Error("Unmapped step")
        return "Named " + step
      } }
    })
    chart.push({ step: "Unknown", value: -2 })
    if (chart.presentationError?.message !== "Unmapped step" || !host.querySelector("svg").textContent.includes("Unknown")
      || chart.semanticScene().table.rows.length !== 2) throw Error("A formatting error stranded a committed change")
    await chart.reset([{ step: "Close", value: 6 }])
    if (chart.presentationError || !host.querySelector("svg").textContent.includes("Named Close"))
      throw Error("A fresh axis must recover the formatter")
    chart.dispose()
  })
  for (const kind of ["Chord", "Tree", "Cluster", "Orbit", "CirclePack", "Treemap"]) {
    const result = await page.evaluate(async kind => {
      const { api, host } = window
      const mount = api["mount" + (kind === "Cluster" ? "Tree" : kind)]
      const graph = kind === "Chord"
      const nodes = ["a", "b", "c"].map(id => ({ id, value: 4, ...(!graph && { parent: "root" }) }))
      if (!graph) nodes.unshift({ id: "root" })
      const edges = ["ab", "bc", "ca"].map(id => ({ id, source: id[0], target: id[1], value: 2 }))
      const long = "Worldwide distribution centre in Wellington, New Zealand ".repeat(2)
      let calls = 0
      const nodeLabel = node => {
        calls++
        return node.id === "a" ? long : node.id === "bad" ? "" : "Hub " + node.id
      }
      const drawn = new Map()
      const proto = CanvasRenderingContext2D.prototype, paint = proto.fillText
      proto.fillText = function (text, x, y, ...args) {
        const half = this.measureText(text).width / 2
        drawn.set(text, { text, left: x - half, right: x + half, y })
        return paint.call(this, text, x, y, ...args)
      }
      let chart
      try {
        chart = window.chart = await mount(host, { nodes, ...(graph && { edges }),
          ...(kind === "Cluster" && { layout: "cluster" }), animation: false }, { nodeLabel })
      } finally { proto.fillText = paint }
      const rows = () => chart.semanticScene().table.rows
      const original = rows()
      if (calls !== nodes.length || nodes.some(node => "label" in node)) throw Error("Changed author input or named a node twice")
      let refused = false
      try { chart.push({ id: "bad", ...(!graph && { parent: "root" }) }) } catch (e) { refused = /nodeLabel/.test(e.message) }
      if (!refused || JSON.stringify(original) !== JSON.stringify(rows())) throw Error("Partial label update")
      const next = { id: "d", value: 2, ...(!graph && { parent: "root" }) }
      chart.push(graph ? { nodes: [next], edges: [] } : next)
      if (!rows().some(r => r.cells[0] === "Hub d")) throw Error("Missing new name")
      await chart.reset(graph ? { nodes, edges } : nodes)
      const index = rows().findIndex(r => r.id === "a" && r.cells[0] === long)
      return { index, long, names: [...drawn.values()], table: host.querySelector("table").textContent }
    }, kind)
    assert.ok(result.index >= 0 && result.table.includes(result.long), kind)
    assert.ok(result.names.some(row => row.text.startsWith("Hub ")), kind)
    for (const [i, a] of result.names.entries()) {
      assert.ok(a.text !== result.long && a.left >= 0 && a.right <= 600, kind)
      for (const b of result.names.slice(i + 1)) assert.ok(a.right <= b.left || b.right <= a.left || Math.abs(a.y - b.y) >= 12, kind)
    }
    await page.mouse.move(1, 1)
    await page.locator('main [tabindex="0"]').first().focus()
    await page.keyboard.press("Home")
    for (let i = 0; i < result.index; i++) await page.keyboard.press("ArrowRight")
    const tip = page.getByRole("tooltip")
    await tip.waitFor({ state: "visible", timeout: 3000 })
    assert.ok((await tip.textContent()).includes(result.long), kind)
    await page.keyboard.press("Escape")
    await tip.waitFor({ state: "hidden", timeout: 3000 })
    await page.evaluate(() => window.chart.dispose())
  }
  console.log(browserEngine + " checked custom axis and node labels, fit, raw readings, keyboard, push and reset.")
}, pkg)
