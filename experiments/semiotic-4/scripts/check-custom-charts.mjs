import assert from "node:assert/strict"
import { assertBesideTooltip } from "./packed-browser-consumer.mjs"

export async function checkCustomCharts(page) {
  for (const renderer of ["canvas", "svg"]) {
    await exercise(page, renderer)
    await clippedStroke(page, renderer)
    await narrowingStroke(page, renderer)
    await scaledRoute(page, renderer)
    await exerciseLayers(page, renderer)
  }
}

async function exerciseLayers(page, renderer) {
  const members = await page.evaluate(async renderer => {
    const { mountNetwork, mountPlot } = await import("@semiotic-experiment/chart-feeds")
    const root = document.createElement("section")
    root.id = "drawing-layers"
    root.style.width = "360px"
    document.body.prepend(root)
    const graph = document.createElement("div"), plot = document.createElement("div")
    const activations = []
    root.append(graph, plot)
    const area = { shape: "outline", d: "M0 0h32v32h-32z", x: 40, y: 34 }
    const network = await mountNetwork(graph, {
      title: "Switch", plot: { width: 360, height: 150 }, zoomable: true,
      data: { nodes: [{ id: "a" }, { id: "b" }], edges: [{ id: "line", source: "a", target: "b" }] },
      edgeMembers: () => [17, 18],
      layout: () => ({ marks: [
        { id: "output", node: "a", label: "Socket", mark: { hitArea: area } },
        { id: "mirror", node: "a", parent: "output", label: "Nested", mark: { ...area, x: 240 } },
        { id: "wire", edge: "line", zIndex: -1, mark: {
          drawing: { shape: "outline", d: "M50,50 H250", fill: "none", strokeWidth: 1 },
          hitArea: { shape: "path", points: [[50, 50], [250, 50]], strokeWidth: 18 },
        } },
        { id: "total", members: [17, 19], value: 2, mark: { drawing: { ...area, fill: "#abc" }, hitArea: false } },
      ] }),
    }, { renderer, keyboardScope: "all", onActivate: (mark, input) => activations.push([mark?.id ?? null, input]) })
    const label = document.createElement("button")
    label.textContent = "Details"
    // Leave the bottom 12px of the 32px socket exposed for a real mark
    // hover. Native button minimum heights vary between WebKit platforms.
    label.style.cssText = "position:absolute;left:40px;top:34px;pointer-events:auto;" +
      "appearance:none;box-sizing:border-box;min-height:0;height:20px;padding:0 4px;font:12px/16px sans-serif"
    network.layer().append(label)
    network.layer("background").append("diagram")
    const other = await mountPlot(plot, {
      plot: { width: 360, height: 150 }, data: [{ id: "reading", x: 1, y: 2 }], axes: false,
      mark: (_, { base }) => ({ drawing: base, hitArea: area }),
    }, { renderer, embedded: true, tooltip: false })
    other.layer().append("comparison")
    window.layerTest = { root, network, other, label, activations }
    return network.contributorFrame().marks
  }, renderer)
  assert.deepEqual(members.map(m => m.members), [[17, 18], [17, 18], [17, 18], [17, 19]])
  const root = page.locator("#drawing-layers")
  const group = root.locator('[data-network] > [role="group"]')
  const graphic = group.locator(":scope > " + renderer)
  // Passing control from a host camera at 10% to the wheel must not jump.
  assert.deepEqual(await page.evaluate(() => {
    const { network } = window.layerTest
    network.setView({ x: 12, y: 8, zoom: Math.log2(0.1) })
    network.zoomBy(-1)
    return network.view
  }), { x: 12, y: 8, zoom: Math.log2(0.1) })
  await page.evaluate(() => window.layerTest.network.fit())
  const zoom = await graphic.evaluate(async graphic => {
    const { network } = window.layerTest
    const { left, top } = graphic.getBoundingClientRect()
    const step = () => new Promise(requestAnimationFrame)
    graphic.dispatchEvent(new WheelEvent("wheel", { clientX: left + 100, clientY: top + 80, deltaY: -100, cancelable: true }))
    const start = network.view.zoom
    await step()
    const first = network.view.zoom
    await step()
    const second = network.view.zoom
    graphic.parentElement.dispatchEvent(new KeyboardEvent("keydown", { key: "0", bubbles: true }))
    await step()
    return [start, first, second, network.view.zoom]
  })
  assert.equal(zoom[0], 0)
  assert.ok(zoom[1] > 0 && zoom[1] < zoom[2] && zoom[2] < .2, "a wheel step eases towards 0.2")
  assert.equal(zoom[3], 0, "fit cancels outstanding wheel motion")
  await graphic.hover({ position: { x: 150, y: 57 } })
  assert.equal(await page.evaluate(() => {
    const { network } = window.layerTest
    network.relayout()
    return network.state().hovered?.id
  }), "wire")
  for (const x of [150, 150, 310, 310, 150, 310]) await graphic.click({ position: { x, y: 57 } })
  await page.evaluate(() => window.layerTest.network.select("wire"))
  assert.deepEqual(await page.evaluate(() => window.layerTest.activations),
    ["wire", "wire", null, null, "wire", null].map(id => [id, "pointer"]))
  await graphic.evaluate(element => {
    const { left, top } = element.getBoundingClientRect()
    for (const x of [150, 310, 310]) element.dispatchEvent(new PointerEvent("click",
      { pointerType: "touch", clientX: left + x, clientY: top + 57, bubbles: true }))
  })
  assert.deepEqual(await page.evaluate(() => window.layerTest.activations.slice(-3)),
    [["wire", "touch"], [null, "touch"], [null, "touch"]])
  await group.press("Home")
  const reading = root.locator("[data-network] [data-reading]")
  assert.match(await reading.textContent(), /Socket/)
  // During an animated camera fit, the owner and child can both fall
  // outside the plot. Keep keyboard focus while the host reveals the child.
  await page.evaluate(() => window.layerTest.network.pan(-500, 0))
  await group.press("Home")
  assert.equal(await page.evaluate(() => window.layerTest.network.state().focused?.id), "output")
  await group.press("Enter")
  assert.match(await reading.textContent(), /Nested/)
  assert.equal(await page.evaluate(() => window.layerTest.network.select("mirror")), false)
  await page.evaluate(() => window.layerTest.network.fit())
  assert.equal(await page.evaluate(() => window.layerTest.network.state().focused?.id), "mirror")
  await group.press("Space")
  assert.deepEqual(await page.evaluate(() => window.layerTest.activations.at(-1)), ["mirror", "keyboard"])
  await page.evaluate(() => window.layerTest.network.select("wire"))
  await group.press("Escape")
  assert.match(await reading.textContent(), /Socket/)
  assert.deepEqual(await page.evaluate(() => {
    const { network, label, root } = window.layerTest
    label.focus()
    network.setView({ x: 20, y: -10, zoom: 1 })
    root.style.width = "180px"
    return [document.activeElement === label, network.state().selected?.id, network.layer() === label.parentElement]
  }), [true, "wire", true])
  await page.waitForFunction(() => {
    const { root, label } = window.layerTest
    const box = root.querySelector('[data-network] > [role="group"]').getBoundingClientRect()
    const b = label.getBoundingClientRect()
    return Math.abs(b.x - box.x - 50) < 1 && Math.abs(b.y - box.y - 29) < 1
  })
  // Confirm both hit regions after the camera change and CSS resize.
  const control = root.getByRole("button", { name: "Details" })
  await control.hover()
  assert.equal(await page.evaluate(() => window.layerTest.network.state().hovered), null)
  await graphic.hover({ position: { x: 53, y: 57 } })
  assert.equal(await page.evaluate(() => window.layerTest.network.state().hovered?.id), "output")
  assert.equal(await root.locator("[data-plot] details").count(), 0)
  await root.locator('[data-plot] > [role="group"] > ' + renderer + ':not([data-furniture])')
    .hover({ position: { x: 26, y: 25 } })
  assert.equal(await page.evaluate(() => window.layerTest.other.state().hovered?.id), "reading")
  assert.equal(await root.locator('[data-plot] [role="tooltip"]').count(), 0)
  // The Network button still has focus. Escape also clears the Plot preview.
  await page.keyboard.press("Escape")
  assert.equal(await page.evaluate(() => window.layerTest.other.state().hovered), null)
  assert.equal(await page.evaluate(() => {
    const { root, network, other } = window.layerTest
    other.dispose()
    network.dispose()
    root.remove()
    delete window.layerTest
    return root.querySelectorAll("[data-plot-layer]").length
  }), 0)
}

async function scaledRoute(page, renderer) {
  await page.evaluate(async renderer => {
    const { mountNetwork } = await import("@semiotic-experiment/chart-feeds")
    const root = document.createElement("section")
    root.style.width = "200px"
    document.body.prepend(root)
    const graph = await mountNetwork(root, { title: "Scaled route", layout: "positioned",
      plot: { width: 400, height: 200 }, edgeWidth: 20,
      data: { nodes: [{ id: "a", x: 60, y: 100 }, { id: "b", x: 300, y: 100 }],
        edges: [{ id: "order", source: "a", target: "b" }] } }, { renderer })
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

async function narrowingStroke(page, renderer) {
  for (const kind of ["network", "plot"]) {
    await page.evaluate(async ({ kind, renderer }) => {
      const { mountNetwork, mountPlot } = await import("@semiotic-experiment/chart-feeds")
      const root = document.createElement("section")
      root.id = "narrowing-stroke"
      document.body.prepend(root)
      const style = { stroke: "#ab12ef", strokeWidth: 20 }
      const request = { title: "Station", plot: { width: 240, height: 140 }, radius: 4 }
      const chart = kind === "network"
        ? await mountNetwork(root, { ...request, layout: "positioned", data: { nodes: [{ id: "stop", x: 60, y: 60 }] },
          styleRules: [{ when: true, style }] }, { renderer })
        : await mountPlot(root, { ...request, axes: false, data: [{ id: "stop", x: 1, y: 10 }],
          mark: (_, { base }) => ({ ...base, x: 60, y: 60 }),
          styleRules: [{ when: { axis: "y", gte: 7 }, style }] }, { renderer })
      window.station = { root, chart }
    }, { kind, renderer })
    const group = page.locator('#narrowing-stroke [role="group"]')
    const graphic = group.locator(":scope > " + renderer + ":not([data-furniture])")
    const tip = group.locator('[role="tooltip"]')
    await graphic.hover({ position: { x: 71, y: 60 } })
    assert.match(await tip.innerText(), /stop/)
    // Keep this reading and its center, but remove the wide outline under the pointer.
    await page.evaluate(async kind => {
      const { chart } = window.station
      if (kind === "network") await chart.update({ styleRules: undefined })
      else chart.reset([{ id: "stop", x: 1, y: 2 }])
    }, kind)
    assert.equal(await tip.isVisible(), false, kind + " kept a stale stroke tooltip")
    assert.equal(await page.evaluate(() => window.station.chart.state().hovered), null)
    await graphic.hover({ position: { x: 60, y: 60 } })
    assert.match(await tip.innerText(), /stop/)
    await page.evaluate(() => {
      const { chart, root } = window.station
      chart.dispose()
      root.remove()
      delete window.station
    })
  }
}

async function clippedStroke(page, renderer) {
  await page.evaluate(async renderer => {
    const { mountNetwork } = await import("@semiotic-experiment/chart-feeds")
    let draws = 0
    const root = document.createElement("section")
    document.body.prepend(root)
    const chart = await mountNetwork(root, { title: "Outline", plot: { width: 280, height: 160 },
      layout: "positioned", data: { nodes: [{ id: "rim", x: -5, y: 60 }] }, radius: 4,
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
  await page.evaluate(() => window.outline.chart.update({ styleRules: [{ when: true, style: { stroke: "#ab12ef", strokeWidth: 20 } }] }))
  assert.equal(await visible(), 1)
  await graphic.hover({ position: { x: 4, y: 60 } })
  assert.match(await tip.innerText(), /rim · 0 links/)
  await page.evaluate(() => window.outline.chart.pan(-4, 0))
  assert.equal(await visible(), 1)
  await graphic.hover({ position: { x: 2, y: 60 } })
  assert.match(await tip.innerText(), /rim · 0 links/)
  await page.evaluate(() => window.outline.chart.update({ styleRules: undefined }))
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
      id: "code", label: d => d.data.title, colorBy: "team", legend: { interaction: "highlight" },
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
      axes: { y: { extent: [0, 10] } }, plot: request.plot, title: "Fulfilled",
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
  const matches = await page.evaluate(() => window.custom.linked.state().highlight?.matches)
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
    const matches = linked.state().highlight?.matches.map(row => row.id).sort()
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
    const locked = linked.state().highlight.matches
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
    return window.custom.linked.state().highlight.matches
  })
  assert.ok(pinned.some(r => r.id === "link:third" && r.relation === "shared"))
  assert.ok(pinned.some(r => r.id === "node:1" && r.relation === "part-of"))
  assert.deepEqual(await page.evaluate(async () => {
    const { network, linked } = window.custom
    network.push({ nodes: [{ code: "third", team: "West", data: { title: "Isolated" } }] })
    await linked.refresh()
    const mark = network.contributorFrame().marks.find(row => row.id === "node:third")
    const matches = linked.state().highlight.matches
    return [mark.members, matches.some(m => m.id === mark.id), matches.some(m => m.id === "link:third")]
  }), [[], false, true])
  await page.evaluate(async () => {
    const { network, chart, linked, root, mountNetwork } = window.custom
    linked.dispose()
    network.dispose()
    chart.dispose()
    if (root.children.length) throw Error("Leaked drawing")
    for (const layout of ["force", "radial", "arc", "positioned"]) {
      const view = await mountNetwork(root, { layout, radius: 9, data: {
        nodes: [{ id: "a", x: 80, y: 90 }, { id: "b", x: 200, y: 90 }],
        edges: [{ id: "x", source: "a", target: "b" }]
      } })
      if (!view.select("link:x") || !view.select("node:a")) throw Error(layout)
      view.dispose()
    }
    delete window.custom
    root.remove()
  })
}
