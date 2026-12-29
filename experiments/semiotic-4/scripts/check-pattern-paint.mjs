import { chartFeedRequest } from "./chart-feed-requests.mjs"
import { frameworkCharts } from "../packages/layout-feed/framework-charts.mjs"
import assert from "node:assert/strict"

export async function checkPatternPaint(page, name) {
  const host = page.locator("main")
  await page.emulateMedia({ reducedMotion: "no-preference" })
  const report = await page.evaluate(async name => {
    const api = await import(name)
    const host = document.querySelector("main")
    const series = ["Counted", "Checking", "Future"]
    const data = { series, rows: [{ id: "East", values: [30, 30, 30] }, { id: "West", values: [30, 30, 30] }] }
    const styleRules = [
      { when: true, style: { fill: "#246280" } },
      { when: { field: "category", eq: "Checking" }, style: { dataState: "pending" } },
      { when: { field: "category", eq: "Future" }, style: { dataState: "projected" } }
    ]
    const chart = window.owner = await api.mountStackedBar(host, {
      data, plot: { width: 300, height: 240 }, styleRules,
      animation: { transition: false, texture: { when: "pending", periodMs: 700, amount: .8 } }
    })
    const boxes = chart.semanticScene().table.rows.slice(0, 3).map(row => row.shape)
    const canvas = host.querySelector("canvas")
    const ctx = canvas.getContext("2d")
    window.density = (region = boxes) => region.map(({ x, y, width, height }) => {
      const w = canvas.width / 300, h = canvas.height / 240
      const rgba = ctx.getImageData((x + 5) * w, (y + 5) * h, (width - 10) * w, (height - 10) * h).data
      let sum = 0
      for (let i = 3; i < rgba.length; i += 4) sum += rgba[i]
      return sum * 4 / rgba.length
    })
    return { boxes, density: window.density(), pulse: chart.animation.current.texture,
      states: chart.semanticScene(1, 2).table.rows.map(row => row.details?.dataState) }
  }, name)
  assert.deepEqual(report.states, ["pending", "projected"])
  assert.equal(await host.locator("[data-state-key]").count(), 2)
  assert.ok(report.pulse != null)
  const [solid, checking, projected] = report.density
  assert.equal(solid, 255)
  assert.ok(checking > 0 && checking < solid && projected > 0 && projected < solid)
  await page.waitForFunction(previous => Math.abs(window.density()[1] - previous) > 8, checking)
  const still = await page.evaluate(() => {
    window.owner.animation.setReducedMotion("reduce")
    return window.density()
  })
  const shades = await page.evaluate(boxes => boxes.slice(1).map(box => window.density([
    { ...box, height: box.height / 2 },
    { ...box, y: box.y + box.height / 2, height: box.height / 2 }
  ])), report.boxes)
  for (const [top, bottom] of shades) assert.ok(bottom > top + 15, "The squares gain strength toward the base")
  assert.equal(still[0], solid)
  assert.equal(still[2], projected, "pending motion must leave estimates alone")
  await page.waitForTimeout(110)
  assert.deepEqual(await page.evaluate(() => window.density()), still)
  await host.locator("summary").click()
  assert.match(await host.locator("table").innerText(), /Data state[\s\S]*settled[\s\S]*pending[\s\S]*projected/)
  const tip = host.locator('[role="tooltip"]')
  const { x, y, width, height } = report.boxes[1]
  for (const size of ["", "190px"]) {
    await host.evaluate((el, size) => { el.style.width = size }, size)
    const box = await host.locator("canvas").boundingBox()
    const px = box.x + (x + width / 2) * box.width / 300
    const py = box.y + (y + height / 2) * box.height / 240
    await page.mouse.move(px, py)
    await tip.waitFor()
    assert.match(await tip.innerText(), /East · Checking · 30 · pending/)
    const bounds = await tip.boundingBox()
    assert.ok(bounds.x < px + 140 && bounds.x + bounds.width > px - 140 && bounds.y < py + 130 && bounds.y + bounds.height > py - 130)
    await page.keyboard.press("Escape")
    await tip.waitFor({ state: "hidden" })
  }
  const cleared = await page.evaluate(async () => {
    await window.owner.update({ styleRules: [] })
    window.owner.animation.setReducedMotion("system")
    return [window.density(), window.owner.animation.current.texture, window.owner.animation.current.nextMs]
  })
  assert.deepEqual(cleared, [[255, 255, 255], null, null])
  assert.equal(await host.locator("[data-state-key]").count(), 0)
  assert.doesNotMatch(await host.locator("table").innerText(), /Data state|pending|projected/)
  await page.evaluate(() => window.owner.dispose())
  await host.evaluate(el => { el.style.width = "" })

  const defaults = await page.evaluate(async name => {
    const api = await import(name)
    const host = document.querySelector("main")
    const recipe = { plot: { width: 300, height: 240 },
      data: { series: ["A"], rows: [{ id: "East", values: [30] }] } }
    const styleRules = [{ when: true, style: { dataState: "pending" } }]
    const chart = await api.mountStackedBar(host, { ...recipe, styleRules })
    const pulse = chart.animation.current.texture
    await chart.update({ theme: { version: 1, dataStates: { pending: { fill: {} } } } })
    const plain = chart.animation.current.texture
    const state = chart.semanticScene().table.rows[0].details.dataState
    chart.dispose()
    const settled = await api.mountStackedBar(host, { ...recipe,
      theme: { version: 1, dataStates: { settled: { fill: { fill: "#ab210d" } } } } })
    const canvas = host.querySelector("canvas")
    const ink = [...canvas.getContext("2d").getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data]
    settled.dispose()
    return { pulse, plain, state, ink }
  }, name)
  assert.ok(defaults.pulse != null && defaults.pulse <= .5)
  assert.equal(defaults.plain, null)
  assert.equal(defaults.state, "pending")
  assert.deepEqual(defaults.ink, [171, 33, 13, 255])

  const result = await page.evaluate(async ({ name, records }) => {
    const api = await import(name)
    const host = document.querySelector("main")
    const grid = { type: "grid", cell: "diamond", pitch: 8, density: .5 }
    const styleRules = [{ when: true, style: { pattern: grid, dataState: "pending" } }]
    const plot = { width: 300, height: 190 }
    const data = [{ id: "a", step: "A", value: 10 }, { id: "b", step: "B", value: 20 }]
    const waterfall = await api.mountWaterfall(host, { plot, data, styleRules }, { renderer: "svg" })
    const defs = () => [...host.querySelectorAll("pattern")].length
    const count = defs()
    const rect = host.querySelector('rect[data-source-id]')
    const fill = rect.getAttribute("fill")
    await waterfall.update({ styleRules: [] })
    const removed = defs()
    waterfall.dispose()
    const [tree] = records
    const treemap = await api.mountTreemap(host, { ...tree, plot, styleRules })
    const leaves = treemap.semanticScene().table.rows
    if (!leaves.length || !leaves.every(row => row.details?.dataState === "pending")) throw Error("Missing leaf state")
    await treemap.update({ styleRules: [] })
    if (treemap.semanticScene().table.rows.some(row => row.details?.dataState)) throw Error("Stale leaf state")
    treemap.dispose()
    const network = { plot, title: "Stock", data: { nodes: [{ id: "a" }, { id: "b" }],
      edges: [{ id: "way", source: "a", target: "b", value: 8 }] },
      perspective: "pixel", radius: 16, styleRules }
    const chart = await api.mountNetwork(host, network, { renderer: "svg" })
    const tilted = defs()
    const initial = chart.toSVG()
    const stable = initial === chart.toSVG()
    chart.setPerspective("cabinet")
    const turned = defs()
    chart.dispose()
    return { count, fill, removed, tilted, turned, stable, residue: defs(), state: initial.includes('data-state="pending"') }
  }, { name, records: chartFeedRequest("treemap") })
  assert.equal(result.count, 2)
  assert.match(result.fill, /^url\(#semiotic-texture-/)
  assert.equal(result.removed, 0)
  assert.ok(result.tilted >= 2 && result.turned >= 2)
  assert.ok(result.stable && result.state)
  assert.equal(result.residue, 0)
  for (const kind of ["tree", "circle-pack", "orbit", "chord", "sankey"]) {
    const [, mount] = frameworkCharts.find(([id]) => id === kind)
    const [request] = chartFeedRequest(kind)
    const probe = await page.evaluate(async ({ name, mount, request }) => {
      const host = document.querySelector("main")
      const plot = { width: 420, height: 260 }
      const chart = window.owner = await (await import(name))[mount](host, { ...request, plot,
        perspective: { type: "pixel", thickness: 5, grid: 25 }, nodeLabels: true, animation: false })
      const canvas = host.querySelector("canvas")
      const positions = () => chart.semanticScene().table.rows
      const start = positions()
      const pixel = canvas.toDataURL()
      chart.setPerspective("flat")
      const flat = positions()
      if (pixel === canvas.toDataURL()) throw Error("Projection did not change paint")
      chart.setPerspective("cabinet")
      const next = positions()
      if (JSON.stringify(flat.map(r => r.id)) !== JSON.stringify(start.map(r => r.id))) throw Error("Projection reordered records")
      if (JSON.stringify(next) === JSON.stringify(flat)) throw Error("Anchors did not follow projection")
      let rejected = false
      try { chart.setPerspective({ rotation: 0, type: "cabinet" }) } catch { rejected = true }
      if (!rejected || JSON.stringify(positions()) !== JSON.stringify(next)) throw Error("Invalid camera moved the drawing")
      const row = next.filter(r => r.shape && !r.id.startsWith("link:")).at(-1)
      const { x, y, width = 0, height = 0 } = row.shape
      return { x: (x + width / 2) / plot.width, y: (y + height / 2) / plot.height, label: String(row.cells[0]) }
    }, { name, mount, request })
    const tip = host.locator('[role="tooltip"]')
    for (const size of ["", "240px"]) {
      await host.evaluate((el, size) => { el.style.width = size }, size)
      const box = await host.locator("canvas").boundingBox()
      const x = box.x + probe.x * box.width, y = box.y + probe.y * box.height
      await page.mouse.move(x, y)
      await tip.waitFor({timeout: 1600})
      const label = await tip.innerText()
      assert.ok(label.includes(probe.label), kind + " expected " + probe.label + " in " + label)
      const t = await tip.boundingBox()
      assert.ok(t.y < y + 100 && t.y + t.height > y - 100, kind)
      await page.keyboard.press("Escape")
      await tip.waitFor({ state: "hidden" })
    }
    await page.evaluate(() => window.owner.dispose())
    await host.evaluate(el => { el.style.width = "" })
  }
  await checkSankeyPulse(page, name)
  console.log("Verified texture pixels, state readings, reduced motion and SVG definitions through updates")
}

// In a chain with B and C pending, the middle link touches both pulsing
// nodes. Read the stroke interiors at one instant so timing cannot skew the comparison.
async function checkSankeyPulse(page, name) {
  for (const orientation of ["horizontal", "vertical"]) {
    const sample = await page.evaluate(async ({ name, orientation }) => {
      const { mountSankey } = await import(name)
      const host = document.querySelector("main")
      const nodes = ["A", "B", "C", "D"].map(id => ({ id }))
      const edges = nodes.slice(1).map(({ id }, i) => ({ id: "e" + i, source: nodes[i].id, target: id, value: 8 }))
      const plot = { width: 400, height: 240 }
      const chart = await mountSankey(host, {
        nodes, edges, plot, orientation, edgePulseBy: "source", edgeColorBy: "target", theme: "light",
        styleRules: [
          { when: { field: "id", in: ["node:B", "node:C"] }, style: { dataState: "pending" } },
          { when: { field: "category", eq: "link" }, style: { strokeOpacity: .65 } },
        ],
        animation: { transition: false, texture: { when: "pending", periodMs: 650, amount: .8 } }
      })
      try {
        const canvas = host.querySelector("canvas")
        const ctx = canvas.getContext("2d")
        const rows = chart.semanticScene().table.rows
        const probes = edges.map(edge => rows.find(r => r.id === "link:" + edge.id).shape)
        const read = () => probes.map(({ x, y, width, height }) => ctx.getImageData(
          (x + width / 2) * canvas.width / plot.width, (y + height / 2) * canvas.height / plot.height, 1, 1
        ).data[3])
        const start = performance.now()
        while (!(chart.animation.current?.texture < .28)) {
          if (performance.now() - start > 4000) throw Error("Missing node texture pulse")
          await new Promise(requestAnimationFrame)
        }
        const multiplier = .2 + chart.animation.current.texture
        const source = read()
        chart.animation.setPaused(true)
        const select = which => { chart.setEdgePulseBy(which); return read() }
        const target = select("target")
        const either = select("either")
        const off = select("none")
        let rejected = false
        try { select("node") } catch (error) { rejected = /edgePulseBy/.test(error.message) }
        if (!rejected || String(read()) !== String(off)) throw Error("Invalid pulse option changed the chart")
        select("source")
        await new Promise(requestAnimationFrame)
        const paused = read()
        chart.animation.setReducedMotion("reduce")
        chart.animation.setPaused(false)
        const reduced = read()
        chart.animation.setReducedMotion("system")
        await chart.update({ theme: { version: 1, dataStates: { pending: { fill: {} } } } })
        const plain = read()
        chart.setEdgePulseBy("none")
        chart.setEdgeStyleBy("source")
        const styleRules = [
          { when: { field: "id", eq: "node:B" }, style: { dataState: "pending" } },
          { when: { field: "id", eq: "node:C" }, style: { dataState: "projected" } }
        ]
        await chart.update({ styleRules, theme: { version: 1, dataStates: {
          pending: { fill: { fill: "#095961", fillOpacity: .9 } },
          projected: { fill: { fill: "#b54727", fillOpacity: .7 } }
        } } })
        const styled = { source: read() }
        chart.setEdgeStyleBy({ projected: "target" })
        styled.into = read()
        chart.setEdgeStyleBy({ pending: "either", projected: "either" })
        styled.both = read()
        const statuses = chart.semanticScene().table.rows.filter(row => row.details?.dataState)
          .map(row => [row.id, row.details.dataState]).sort()
        let invalid = false
        try { chart.setEdgeStyleBy({ projected: "sideways" }) }
        catch (error) { invalid = /edgeStyleBy/.test(error.message) }
        if (!invalid || String(read()) !== String(styled.both)) throw Error("Invalid style option changed the chart")
        chart.setEdgeStyleBy("none")
        styled.off = read()
        return { multiplier, source, target, either, off, paused, reduced, plain, styled, statuses,
          pending: rows.filter(row => row.details?.dataState === "pending").map(row => row.id).sort() }
      } finally { chart.dispose() }
    }, { name, orientation })
    assert.deepEqual(sample.pending, ["node:B", "node:C"])
    assert.deepEqual(sample.paused, sample.source)
    assert.deepEqual(sample.reduced, sample.off)
    assert.deepEqual(sample.plain, sample.off)
    assert.deepEqual(sample.statuses, [["node:B", "pending"], ["node:C", "projected"]])
    for (const [mode, alphas] of Object.entries({
      source: [.45, .9, .7], into: [.45, .7, .45], both: [.9, .9, .7], off: [.45, .45, .45]
    })) {
      alphas.forEach((alpha, i) => assert.ok(Math.abs(sample.styled[mode][i] - 255 * alpha) < 2,
        JSON.stringify({ orientation, mode, i, alpha, styled: sample.styled })))
    }
    for (const [mode, follows] of Object.entries({ source: [0, 1, 1], target: [1, 1, 0], either: [1, 1, 1] })) {
      for (const [i, value] of sample[mode].entries()) {
        assert.ok(Math.abs(sample.off[i] - 255 * .65) < 2, "Retain the link's own stroke opacity")
        const expected = sample.off[i] * (follows[i] ? sample.multiplier : 1)
        assert.ok(Math.abs(value - expected) < 2, JSON.stringify({ orientation, mode, i, expected, sample }))
      }
    }
  }
}
