import assert from "node:assert/strict"
import { assertBesideTooltip } from "./packed-browser-consumer.mjs"

export async function checkCustomCharts(page) {
  for (const renderer of ["canvas", "svg"]) {
    await exercise(page, renderer)
    await clippedStroke(page, renderer)
    await scaledRoute(page, renderer)
  }
}

async function scaledRoute(page, renderer) {
  await page.evaluate(async renderer => {
    const { mountNetwork } = await import("@semiotic-experiment/chart-feeds")
    const root = document.createElement("section")
    root.style.width = "200px"
    document.body.prepend(root)
    const graph = await mountNetwork(root, { title: "Scaled route", layout: "positioned",
      plot: { width: 400, height: 200 }, edgeWidth: 20,
      nodes: [{ id: "a", x: 60, y: 100 }, { id: "b", x: 300, y: 100 }],
      edges: [{ id: "order", source: "a", target: "b" }] }, { renderer })
    window.scaledRoute = { root, graph }
    root.scrollIntoView()
  }, renderer)
  const group = page.getByRole("group", { name: "Scaled route" })
  const graphic = group.locator(":scope > " + renderer)
  const tip = group.locator('[role="tooltip"]')
  for (const zoom of [0, 1]) {
    if (zoom) await page.evaluate(() => window.scaledRoute.graph.zoomBy(1))
    // A 20-pixel stroke occupies 10 CSS pixels at half width, even after zoom.
    assert.deepEqual(await graphic.evaluate(surface => {
      const box = surface.getBoundingClientRect()
      return [3, 7].map(dy => {
        if (surface.localName === "svg") return document.elementsFromPoint(box.x + 100, box.y + 50 + dy)
          .includes(surface.querySelector('[data-source-id="link:order"] path'))
        return surface.getContext("2d").getImageData(surface.width / 2, surface.height * (50 + dy) / 100, 1, 1).data[3] > 0
      })
    }), [true, false])
    await graphic.hover({ position: { x: 100, y: 53 } })
    assert.match(await tip.innerText(), /a → b · 1/)
    await graphic.hover({ position: { x: 100, y: 57 } })
    assert.equal(await tip.isVisible(), false)
  }
  await page.evaluate(() => {
    window.scaledRoute.graph.dispose()
    window.scaledRoute.root.remove()
    delete window.scaledRoute
  })
}

async function clippedStroke(page, renderer) {
  await page.evaluate(async renderer => {
    const { mountNetwork } = await import("@semiotic-experiment/chart-feeds")
    let draws = 0
    const root = document.createElement("section")
    document.body.prepend(root)
    const chart = await mountNetwork(root, { title: "Outline", plot: { width: 280, height: 160 },
      layout: "positioned", nodes: [{ id: "rim", x: -5, y: 60 }], radius: 4,
      nodeMark(_, { base }) { draws++; return base }
    }, { renderer })
    window.outline = { chart, root, draws: () => draws }
    root.scrollIntoView()
  }, renderer)
  const group = page.getByRole("group", { name: "Outline" })
  const graphic = group.locator(":scope > " + renderer + ":not([data-furniture])").first()
  const tip = group.locator('[role="tooltip"]')
  const visible = () => page.evaluate(() => window.outline.chart.semanticScene().evidence.markCount)
  assert.equal(await visible(), 0)
  await page.evaluate(() => window.outline.chart.setTheme(undefined, [{ when: true, style: { stroke: "#ab12ef", strokeWidth: 20 } }]))
  assert.equal(await visible(), 1)
  await graphic.hover({ position: { x: 4, y: 60 } })
  assert.match(await tip.innerText(), /rim · 0 links/)
  await page.evaluate(() => window.outline.chart.pan(-4, 0))
  assert.equal(await visible(), 1)
  await graphic.hover({ position: { x: 2, y: 60 } })
  assert.match(await tip.innerText(), /rim · 0 links/)
  await page.evaluate(() => window.outline.chart.setTheme())
  assert.equal(await visible(), 0)
  assert.equal(await tip.isVisible(), false)
  assert.equal(await page.evaluate(() => {
    const { chart, draws, root } = window.outline
    chart.dispose()
    root.remove()
    delete window.outline
    return draws()
  }), 1)
}

async function exercise(page, renderer) {
  const original = await page.evaluate(async renderer => {
    const { mountNetwork, mountPlot, renderNetwork, renderPlot } = await import("@semiotic-experiment/chart-feeds")
    const { linkCharts } = await import("@semiotic-experiment/static-host")
    const root = document.createElement("section")
    document.body.prepend(root)
    root.id = "custom-charts"
    const nodes = [{ code: 0, data: { title: "Mill" }, team: "East" }, { code: 1, data: { title: "Shop" }, team: "West" }]
    const edges = [{ order: "first", from: 0, to: 1, units: 5 }, { order: "second", from: 0, to: 1, units: 8 }]
    let layouts = 0
    const request = {
      plot: { width: 400, height: 220 }, title: "Orders", zoomable: true,
      id: "code", label: d => d.data.title, colorBy: "team", legendInteraction: "highlight",
      source: "from", target: d => d.to, edgeId: "order", value: "units", edgeWidth: 8,
      data: { nodes, edges },
      layout({ nodes, plot }) {
        layouts++
        return nodes.map(({ id }, i) => ({ id, x: plot.width * (i ? .75 : .25), y: 110 })).reverse()
      },
      nodeMark(d, { x, y, label, base }) {
        if (d.data.invalid) return { ...base, radius: NaN }
        return [{ shape: "rect", x: x - 24, y: y - 14, width: 48, height: 28 },
          { ...base, x: x + 32, radius: 5 }, { shape: "text", x, y, text: label, fill: "surface" }]
      },
      edgeMark(d, { base, source, target }) {
        return { ...base, curve: "quadratic",
          points: [[source.x, source.y], [(source.x + target.x) / 2, d.units === 5 ? 14 : 206], [target.x, target.y]] }
      }
    }
    const other = {
      data: edges, id: "order", x: d => d.units === 5 ? "First" : "Second", y: "units",
      yExtent: [0, 10], plot: request.plot, title: "Fulfilled",
      styleRules: [{ when: { axis: "y", gte: 7 }, style: { fill: "#ab12ef" } }],
      mark: (row, { x, y, scales }) => ({ shape: "rect", x: x - 12, width: 24, y, height: scales.y(0) - y })
    }
    const network = await mountNetwork(root, request, { renderer })
    const chart = await mountPlot(root, other, { renderer })
    const plotSurface = root.querySelector('[data-plot] [role="group"] > ' + renderer + ':not([data-furniture])')
    if (renderer === "canvas") {
      const ctx = plotSurface.getContext("2d")
      const pixel = x => Array.from(ctx.getImageData(x * plotSurface.width / 400, plotSurface.height * .75, 1, 1).data).join()
      if (pixel(300) !== "171,18,239,255" || pixel(100) === pixel(300)) throw Error("Plot axis rule")
    } else if (plotSurface.querySelector('[data-source-id="second"] path').getAttribute("fill") !== "#ab12ef") {
      throw Error("SVG axis rule")
    }
    const published = await renderNetwork(request)
    const plot = await renderPlot(other)
    if (network.toSVG() !== published.svg || chart.toSVG() !== plot.svg) throw Error("Standalone paths changed")
    const linked = await linkCharts("orders", { orders: { chart }, suppliers: { chart: network } })
    window.custom = { root, network, chart, linked, count: () => layouts, request, mountNetwork }
    nodes[0].data.title = "mutated"
    root.scrollIntoView()
    return [network.contributorFrame().marks, network.semanticScene().table.rows.map(r => r.id),
      published.svg.includes("Q200,14"), published.svg.includes("Mill"), layouts]
  }, renderer)
  assert.deepEqual(original, [[{ id: "link:first", members: ["first"] }, { id: "link:second", members: ["second"] },
    { id: "node:0", members: ["first", "second"] }, { id: "node:1", members: ["first", "second"] }],
    ["link:first", "link:second", "node:0", "node:1"], true, true, 2])
  const root = page.locator("#custom-charts")
  const group = root.getByRole("group", { name: "Orders" })
  const canvas = group.locator(":scope > " + renderer + ":not([data-link-highlights]):not([data-furniture])").first()
  if (renderer === "svg") {
    assert.equal(await canvas.locator('g[data-source-id="node:0"] path').count(), 2)
    assert.equal(await canvas.locator('g[data-source-id="node:0"] text').textContent(), "Mill")
  }
  const tip = group.locator('[role="tooltip"]')
  async function hover(x, y, label, width = 400, isEdge = true) {
    const box = await canvas.boundingBox()
    const left = box.x + x * box.width / width, top = box.y + y * box.height / 220
    await page.mouse.move(left, top)
    if (!label) return assert.equal(await tip.isVisible(), false)
    assert.match(await tip.innerText(), label)
    if (isEdge) await assertBesideTooltip(canvas, tip, undefined, { x: left, y: top, width: 0, height: 0 })
  }
  await hover(200, 110, null)
  await hover(200, 62, /Mill → Shop · 5/)
  const matches = await page.evaluate(() => window.custom.linked.state()?.matches)
  assert.ok(matches.some(r => r.view === "orders" && r.id === "first" && r.relation === "shared"))
  await hover(200, 158, /Shop · 8/)
  await hover(132, 110, /Mill · 2 links/, 400, false)
  await canvas.click({ position: { x: 100, y: 110 } })
  assert.equal(await page.evaluate(() => window.custom.network.state().selected.id), "node:0")
  await page.mouse.move(0, 0)
  assert.deepEqual(await page.evaluate(async () => {
    const { network, linked } = window.custom
    network.pan(500, 0)
    await linked.refresh()
    const matches = linked.state()?.matches.map(row => row.id).sort()
    const hidden = linked.checkpoint().pin?.source.id
    network.fit()
    await linked.refresh()
    const back = linked.checkpoint().pin?.source.id
    network.pan(500, 0)
    await linked.refresh()
    network.select(null)
    network.fit()
    await linked.refresh()
    const cleared = linked.checkpoint().pin === null && network.state().selected === null
    network.select("node:0")
    return [hidden, matches, back, cleared]
  }), ["node:0", ["first", "second"], "node:0", true])
  await group.focus()
  await page.keyboard.press("+")
  await hover(200, 14, /Shop · 5/)
  await page.keyboard.press("Alt+ArrowLeft")
  await hover(248, 14, /Shop · 5/)
  await page.keyboard.press("0")
  await page.keyboard.press("Home")
  assert.match(await tip.innerText(), /Shop · 5/)
  await page.keyboard.press("Escape")
  assert.equal(await tip.isVisible(), false)
  const east = root.getByRole("button", { name: "East" })
  await east.click()
  assert.equal(await east.getAttribute("aria-pressed"), "true")
  assert.equal(await page.evaluate(() => window.custom.count()), 2)
  assert.deepEqual(await page.evaluate(() => {
    const { network, count } = window.custom
    network.pan(500, 0)
    const before = network.snapshot()
    if (network.semanticScene().evidence.markCount !== 0 || network.select("node:1")) throw Error("Offscreen target")
    const after = network.relayout()
    const camera = network.view.x
    network.fit()
    return [before.sourceRevision, after.sourceRevision, camera, network.state().selected.id, count()]
  }), [0, 0, 500, "node:0", 3])
  await page.evaluate(() => window.custom.network.resize({ width: 320, height: 220 }))
  await hover(160, 62, /Shop · 5/, 320)
  const rejection = await page.evaluate(async () => {
    const { network, chart, linked } = window.custom
    const before = network.snapshot()
    let rejected = 0
    for (const data of [
      { ...before.data, nodes: [{ code: 0, data: { title: "A" } }] },
      { ...before.data, nodes: before.data.nodes.concat(before.data.nodes[0]) },
      { ...before.data, edges: before.data.edges.concat(before.data.edges[0]) },
      { ...before.data, nodes: [{ ...before.data.nodes[0], data: { invalid: true, title: "A" } }, before.data.nodes[1]] },
      { ...before.data, edges: [{ ...before.data.edges[0], to: 999 }] }
    ]) {
      try { network.reset(data) } catch { rejected++ }
    }
    const same = JSON.stringify(before) === JSON.stringify(network.snapshot())
    const selected = network.state().selected.id
    network.push({ edges: [{ order: "third", from: 1, to: 0, units: 2 }] })
    chart.push([{ order: "third", units: 2 }])
    await linked.refresh()
    const locked = linked.state().matches
    const count = network.semanticScene().table.totalRows
    const snapshot = network.snapshot()
    snapshot.data.nodes.reverse()
    network.reset(snapshot.data)
    await linked.refresh()
    return { same, rejected, selected, count, locked, id: network.state().selected.id }
  })
  assert.equal(rejection.same, true)
  assert.equal(rejection.rejected, 5)
  assert.equal(rejection.count, 5)
  assert.equal(rejection.id, rejection.selected)
  assert.ok(rejection.locked.some(r => r.view === "orders" && r.id === "third" && r.relation === "part-of"))
  assert.equal(await east.getAttribute("aria-pressed"), "true")
  await east.click()
  await page.mouse.move(0, 0)
  await group.focus()
  const pinned = await page.evaluate(() => {
    window.custom.linked.pin({ view: "orders", id: "third" })
    return window.custom.linked.state().matches
  })
  assert.ok(pinned.some(r => r.id === "link:third" && r.relation === "shared"))
  assert.ok(pinned.some(r => r.id === "node:1" && r.relation === "part-of"))
  assert.deepEqual(await page.evaluate(async () => {
    const { network, linked } = window.custom
    network.push({ nodes: [{ code: "third", team: "West", data: { title: "Isolated" } }] })
    await linked.refresh()
    const mark = network.contributorFrame().marks.find(row => row.id === "node:third")
    const matches = linked.state().matches
    return [mark.members, matches.some(m => m.id === mark.id), matches.some(m => m.id === "link:third")]
  }), [[], false, true])
  await page.evaluate(async () => {
    const { network, chart, linked, root, mountNetwork } = window.custom
    linked.dispose()
    network.dispose()
    chart.dispose()
    if (root.children.length) throw Error("Leaked drawing")
    for (const layout of ["force", "radial", "arc", "positioned"]) {
      const view = await mountNetwork(root, { layout,
        nodes: [{ id: "a", x: 80, y: 90 }, { id: "b", x: 200, y: 90 }],
        edges: [{ id: "x", source: "a", target: "b" }], radius: 9 })
      if (!view.select("link:x") || !view.select("node:a")) throw Error(layout)
      view.dispose()
    }
    delete window.custom
    root.remove()
  })
}
