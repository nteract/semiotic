// A tilted network has to stay the same chart. A reader hovers, selects and
// follows links where they are drawn, at any size and zoom, and the layout,
// the pins and the records never learn that the floor was turned.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { writeFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { join } from "node:path"
import { auditMountedChart, withPackedBrowser } from "./packed-browser-consumer.mjs"

const [tarball] = process.argv.slice(2)
assert.ok(tarball, "Expected the installed chart-feeds tarball")
const pkg = "@semiotic-experiment/chart-feeds"
const near = (a, b, within = 0.75) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) <= within)

/** The views worked out again from their angles: turn the floor, foreshorten it, center it in the plot. */
function expected([turn, tilt], { width, height }, high) {
  const [cos, sin] = [Math.cos(turn * Math.PI / 180), Math.sin(turn * Math.PI / 180)], squash = Math.sin(tilt * Math.PI / 180)
  const up = tilt === 90 ? 1 : Math.cos(tilt * Math.PI / 180), pad = Math.min(12, width / 20, height / 20)
  const flat = (x, y, z) => [x * cos - y * sin, (x * sin + y * cos) * squash - z * up]
  const corners = [[0, 0], [width, 0], [0, height], [width, height]].flatMap(([x, y]) => [flat(x, y, 0), flat(x, y, high)])
  const [xs, ys] = [corners.map(p => p[0]), corners.map(p => p[1])]
  const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
  const k = Math.min((width - 2 * pad) / (right - left), (height - 2 * pad) / (bottom - top))
  return (x, y, z = 0) => {
    const p = flat(x, y, z)
    return [width / 2 + k * (p[0] - (left + right) / 2), height / 2 + k * (p[1] - (top + bottom) / 2)]
  }
}
const isometric = [45, Math.asin(Math.tan(Math.PI / 6)) * 180 / Math.PI]

// The box a curve is hit and clipped by holds the whole curve. A quadratic written
// as a cubic has a leading term of rounding noise, which must not move its box.
{
  const { span } = await import("../packages/host-core/dist/core/author-geometry.js")
  let seed = 7
  const random = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648
  const at = () => [random() * 600, random() * 400]
  for (let n = 0; n < 4000; n++) {
    const [a, b, c] = [at(), at(), at()], toward = (p, q) => [p[0] + 2 / 3 * (q[0] - p[0]), p[1] + 2 / 3 * (q[1] - p[1])]
    const points = n % 2 ? [a, toward(a, b), toward(c, b), c] : [a, b, c, at()]
    for (const axis of [0, 1]) {
      const [low, high] = span(points, axis, "cubic")
      let least = Infinity, most = -Infinity
      for (let i = 0; i <= 200; i++) {
        const t = i / 200, s = 1 - t
        const v = points[0][axis] * s ** 3 + 3 * points[1][axis] * t * s * s + 3 * points[2][axis] * t * t * s + points[3][axis] * t ** 3
        least = Math.min(least, v)
        most = Math.max(most, v)
      }
      assert.ok(low <= least + 1e-9 && high >= most - 1e-9 && least - low < .1 && high - most < .1, JSON.stringify({ points, axis, low, high, least, most }))
    }
  }
}
const plot = { width: 480, height: 300 }

await withPackedBrowser(tarball, async ({ page, browserEngine, consumer }) => {
  const failures = []
  page.on("pageerror", error => failures.push(error.message))
  if (browserEngine === "chromium") {
    await writeFile(join(consumer, "consumer.mts"), `
      import { mountNetwork, renderNetwork } from "${pkg}"
      declare const host: HTMLElement
      type Depot = { id: string; stock: number; person: boolean }
      const data = { nodes: [{ id: "a", stock: 4, person: true }] }
      const chart = await mountNetwork<Depot>(host, { data, perspective: { type: "pixel", thickness: "stock", elevation: d => d.stock, upright: "person", grid: 30 } })
      chart.setPerspective("isometric")
      chart.setPerspective()
      const [x, y]: [number, number] = chart.locate([4, 5], 10)
      await renderNetwork({ perspective: "cabinet" })
      void [x, y]
      // @ts-expect-error There is no such view.
      chart.setPerspective("fisheye")
    `)
    await writeFile(join(consumer, "tsconfig.json"), JSON.stringify({ compilerOptions: { strict: true, noEmit: true,
      module: "NodeNext", moduleResolution: "NodeNext", target: "ES2022", lib: ["ES2022", "DOM", "DOM.Iterable"], types: [] }, include: ["consumer.mts"] }))
    execFileSync(process.execPath, [createRequire(import.meta.url).resolve("typescript/bin/tsc"), "-p", consumer], { stdio: "inherit" })
  }

  const main = page.locator("main"), tip = main.getByRole("tooltip"), spoken = main.locator("[data-reading]")
  const read = (fn, arg) => page.evaluate(fn, arg)
  const frame = () => read(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))))
  const pointAt = async at => page.mouse.move(...await read(([x, y]) => {
    const surface = document.querySelector('main [role="group"] > :is(canvas, svg):not([data-furniture])').getBoundingClientRect()
    const { plot } = window.chart.snapshot()
    return [surface.left + x * surface.width / plot.width, surface.top + y * surface.height / plot.height]
  }, at))
  const hovered = async at => { await pointAt([1, 1]); await pointAt(at); await frame(); return read(() => window.chart.state().hovered?.id) }
  const state = () => read(() => { const { focused, selected } = window.chart.state(); return [focused?.id, selected?.id] })
  const box = id => read(id => window.chart.snapshot().marks.find(mark => mark.id === id).box, id)
  const mount = (renderer, request = {}) => page.evaluate(async ({ pkg, renderer, request, plot }) => {
    window.chart?.dispose()
    const { mountNetwork, renderNetwork } = await import(pkg)
    window.moves = []
    window.layouts = 0
    window.renderNetwork = renderNetwork
    window.request = {
      title: "Depots", plot, radius: 10, edgeWidth: 4, draggable: true, zoomable: true,
      data: { nodes: [["Mill", 0], ["Shop", 40], ["Port", 0], ["Barn", 0]].map(([id, up]) => ({ id, up })), edges: [
        { id: "bread", source: "Mill", target: "Shop", value: 5 }, { id: "flour", source: "Shop", target: "Port", value: 4 },
        { id: "grain", source: "Port", target: "Mill", value: 9 }] },
      layout({ nodes, plot }) {
        window.layouts++
        return nodes.map(({ id }, i) => ({ id, x: plot.width * [.2, .8, .7, .2][i], y: plot.height * [.3, .2, .8, .9][i] }))
      }, ...request
    }
    window.chart = await mountNetwork(document.querySelector("main"), window.request, { renderer, onMove: node => window.moves.push(node) })
    scrollTo(0, 0)
  }, { pkg, renderer, request, plot })
  const at = { Mill: [.2, .3], Shop: [.8, .2], Port: [.7, .8], Barn: [.2, .9] }
  const spot = (id, size = plot) => [at[id][0] * size.width, at[id][1] * size.height]
  const between = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]

  for (const renderer of ["canvas", "svg"]) {
    // Every named view puts a floor point, and a point above it, where its angles say.
    for (const [view, angles] of [["isometric", isometric], ["pixel", [45, 30]], ["dimetric", [45, 20]], ["military", [45, 90]],
      [{ rotation: -30, tilt: 60 }, [-30, 60]]]) {
      await mount(renderer, { perspective: view })
      const place = expected(angles, plot, 6)
      for (const [point, z] of [[[0, 0], 0], [[480, 300], 0], [[96, 90], 25]])
        assert.ok(near(await read(([p, z]) => window.chart.locate(p, z), [point, z]), place(...point, z), 0.01), JSON.stringify([view, point]))
      assert.equal(await hovered(place(...spot("Port"), 6)), "node:Port", JSON.stringify(view))
      const { left, top, width, height } = await box("node:Port")
      assert.ok(left >= 0 && top >= 0 && left + width <= plot.width && top + height <= plot.height)
    }

    // Hover, select and follow a link through a resize.
    await mount(renderer, { perspective: { elevation: "up", thickness: 8 } })
    let place = expected(isometric, plot, 48)
    const bread = size => between(place(...spot("Mill", size), 0), place(...spot("Shop", size), 40))
    assert.equal(await hovered(bread(plot)), "link:bread")
    assert.match(await tip.innerText(), /^Mill → Shop · 5$/)
    // Nothing answers where the flat drawing had this link.
    assert.notEqual(await hovered(between(spot("Mill"), spot("Shop"))), "link:bread")
    await pointAt(bread(plot))
    await page.mouse.down()
    await page.mouse.up()
    assert.equal((await state())[1], "link:bread")
    await main.getByRole("group", { name: "Depots" }).focus()
    await page.keyboard.press("Home")
    for (const [key, id] of [["n", "node:Shop"], ["l", "link:flour"], ["n", "node:Port"], ["l", "link:grain"]]) {
      await page.keyboard.press(key)
      assert.equal((await state())[0], id, key)
    }
    assert.match(await spoken.innerText(), /^Port → Mill · 9\. Link 2 of 2 at Port$/)
    const small = { width: 360, height: 260 }
    await read(size => { window.chart.resize(size) }, small)
    assert.deepEqual(await state(), ["link:grain", "link:bread"])
    place = expected(isometric, small, 48)
    assert.equal(await hovered(bread(small)), "link:bread")
    // The keyboard goes on from the link under the pointer, to either end.
    await page.keyboard.press("n")
    assert.equal((await state())[0], "node:Shop")
    await page.keyboard.press("l")
    await page.keyboard.press("Shift+L")
    await page.keyboard.press("n")
    assert.equal((await state())[0], "node:Mill")
    const mill = await box("node:Mill"), [cx, cy] = place(...spot("Mill", small), 8)
    assert.ok(near([mill.left + mill.width / 2, mill.top], [cx, cy - mill.width / 2 * Math.sin(isometric[1] * Math.PI / 180)], 1.6), JSON.stringify([mill, cx, cy]))

    // Turning it keeps the reader's place and does not run the layout or count as new data.
    const kept = await read(() => {
      const { chart } = window, before = [window.layouts, chart.snapshot().sourceRevision]
      chart.setPerspective({ type: "pixel", grid: true })
      return [[window.layouts, chart.snapshot().sourceRevision], before]
    })
    assert.deepEqual(kept[0], kept[1])
    assert.deepEqual(await state(), ["node:Mill", "link:bread"])
    place = expected([45, 30], small, 6)
    assert.equal(await hovered(place(...spot("Barn", small), 6)), "node:Barn")

    // Flat is the chart without this option, to the byte.
    const flat = await page.evaluate(async plot => {
      const { chart, renderNetwork } = window, { perspective: _, ...request } = window.request
      chart.resize(plot)
      chart.setPerspective()
      const plain = await renderNetwork(request)
      return { again: JSON.stringify(chart.snapshot().marks) === JSON.stringify(plain.snapshot.marks),
        named: (await renderNetwork({ ...request, perspective: "flat" })).svg === plain.svg }
    }, plot)
    assert.deepEqual(flat, { again: true, named: true })

    // A node follows the pointer along the floor. Its pin is a flat position.
    await mount(renderer, { perspective: { thickness: 10, elevation: "up" } })
    place = expected(isometric, plot, 50)
    async function drag(from, to) {
      await pointAt(from)
      await page.mouse.down()
      await pointAt(between(from, to))
      await pointAt(to)
      await page.mouse.up()
      await frame()
    }
    const top = id => place(...spot(id), id === "Shop" ? 50 : 10)
    await drag(top("Port"), place(200, 200, 10))
    let [pin] = await read(() => window.chart.pins)
    assert.ok(near([pin.x, pin.y], [200, 200], 1.5), JSON.stringify(pin))
    await drag(top("Shop"), place(300, 100, 50))
    pin = await read(() => window.chart.pins.find(({ id }) => id === "Shop"))
    assert.ok(near([pin.x, pin.y], [300, 100], 1.5), JSON.stringify(pin))
    assert.equal(await hovered(between(place(300, 100, 40), place(200, 200, 0))), "link:flour")
    // Off the floor, it stops at the edge.
    await drag(place(200, 200, 10), [plot.width - 4, 6])
    pin = await read(() => window.chart.pins.find(({ id }) => id === "Port"))
    assert.ok(pin.x >= 8 && pin.x <= 472 && pin.y >= 8 && pin.y <= 292 && (pin.x === 472 || pin.y === 8), JSON.stringify(pin))
    assert.equal(await read(() => window.layouts), 1)
    // The same holds under the camera.
    await read(() => { window.chart.unpin(); window.chart.setView({ zoom: 1, x: -240, y: -150 }) })
    const zoomed = p => [2 * p[0] - 240, 2 * p[1] - 150]
    assert.ok(near(await read(() => window.chart.locate([240, 150], 10)), zoomed(place(240, 150, 10)), 0.01))
    assert.equal(await hovered(zoomed(bread(plot))), "link:bread")
    await drag(zoomed(top("Port")), zoomed(place(260, 180, 10)))
    pin = await read(() => window.chart.pins[0])
    assert.ok(near([pin.x, pin.y], [260, 180], 1.5), JSON.stringify(pin))

    // The nearer solid covers the farther one, whatever order the data has. A side belongs to its node.
    await mount(renderer, { layout: "positioned", radius: 20, draggable: false, perspective: { type: "pixel", thickness: "tall" },
      data: { nodes: [{ id: "near", x: 260, y: 190, tall: 90 }, { id: "far", x: 235, y: 165, tall: 10 }], edges: [] } })
    place = expected([45, 30], plot, 90)
    assert.equal(await hovered(place(260, 190, 45)), "node:near")
    assert.equal(await hovered(place(235, 165, 10)), "node:near")
    await read(() => window.chart.setPerspective({ type: "pixel", thickness: "tall", rotation: 225 }))
    assert.equal(await hovered(expected([225, 30], plot, 90)(235, 165, 10)), "node:far")

    // An export is the picture on the screen.
    assert.equal(await page.evaluate(async () => {
      const { chart, request, renderNetwork } = window
      const view = { type: "cabinet", thickness: "tall", grid: 40 }
      chart.setPerspective(view)
      return chart.toSVG() === (await renderNetwork({ ...request, perspective: view })).svg
    }), true)

    // Complete marks tilt too. A port rests on its card, and an upright mark keeps its size.
    await mount(renderer, { draggable: false, perspective: { type: "pixel", thickness: 12, upright: "stands" },
      data: { nodes: [{ id: "a", stands: false }, { id: "b", stands: true }], edges: [{ id: "ab", source: "a", target: "b" }] } })
    await page.evaluate(async pkg => {
      const { mountNetwork } = await import(pkg)
      window.chart.dispose()
      const { title, plot, data, perspective } = window.request
      window.chart = await mountNetwork(document.querySelector("main"), { title, plot, data, perspective, layout: () => ({
        background: [{ shape: "rect", x: 40, y: 40, width: 200, height: 200, fill: "muted", opacity: .2 }],
        marks: [
          { id: "wire", edge: "ab", mark: { shape: "path", points: [[140, 140], [380, 140]], strokeWidth: 4 } },
          { id: "card", node: "a", mark: { shape: "rect", x: 100, y: 100, width: 80, height: 80 } },
          { id: "port", node: "a", parent: "card", mark: { shape: "point", x: 140, y: 140, radius: 14 } },
          { id: "sign", node: "b", mark: { shape: "rect", x: 360, y: 120, width: 40, height: 40 } }
        ] }) })
    }, pkg)
    const sign = await box("sign")
    assert.ok(near([sign.width, sign.height], [40, 40], 0.01), JSON.stringify(sign))
    const [foot, card, port] = await read(() => [window.chart.locate([380, 140]), window.chart.locate([110, 110], 12), window.chart.locate([140, 140], 24)])
    assert.ok(near([sign.left + 20, sign.top + 40], foot, 0.01), JSON.stringify([sign, foot]))
    assert.equal(await hovered(card), "card")
    // Two lines of a label stay a line apart, around the point the layout gave them.
    const lines = await page.evaluate(async () => {
      const { request, renderNetwork } = window, { title, plot, data } = request
      const { svg } = await renderNetwork({ title, plot, data, perspective: "pixel", layout: () => ({ marks: [{ id: "card", node: "a", mark: [
        { shape: "rect", x: 100, y: 100, width: 80, height: 80 },
        { shape: "text", x: 140, y: 130, text: "Upper" }, { shape: "text", x: 140, y: 150, text: "Lower" }] }] }) })
      return [...new DOMParser().parseFromString(svg, "image/svg+xml").querySelectorAll("text")].filter(text => /Upper|Lower/.test(text.textContent))
        .map(text => [Number(text.getAttribute("x")), Number(text.getAttribute("y"))])
    })
    const [mx, my] = expected([45, 30], plot, 6)(140, 140, 6)
    assert.ok(lines.length === 2 && near(lines.flat(), [mx, my - 10, mx, my + 10], 0.01), JSON.stringify([lines, mx, my]))
    assert.equal(await hovered(port), "port")
    assert.equal(await hovered(await read(() => window.chart.locate([270, 140]))), "wire")
  }

  // Outlines are read here rather than by the browser. Both have to see the same curve.
  const strays = await page.evaluate(async () => {
    const { steps, written } = await import("/package/path-geometry.mjs"), strays = []
    const trace = d => {
      const path = document.createElementNS("http://www.w3.org/2000/svg", "path")
      path.setAttribute("d", d)
      const length = path.getTotalLength()
      return [length, ...Array.from({ length: 21 }, (_, i) => { const { x, y } = path.getPointAtLength(length * i / 20); return [x, y] }).flat()]
    }
    for (const d of ["M10 0A10 10 0 1 1-10 0A10 10 0 11 10 0Z", "m5 5a30 12 25 0130 8a30 12 25 1 0-20-9z", "M0 0a4 4 0 0 0 40 0", "M0 0A0 5 0 0 1 9 9",
      "m0 0h10v10h-10zl-5-5", "M20 20q5-5 10 0t10 0T60 30", "M1 1C5 9 9 9 12 1S20-8 24 1s5.5.5 9-2", "M0 0 10 0 10 10L.5.5-3-4e0", "M0 0T10 10M5 5S9 1 20 9"]) {
      const [ours, theirs] = [trace(written(steps(d)).d), trace(d)]
      if (ours.some((v, i) => Math.abs(v - theirs[i]) > 0.05)) strays.push(d)
    }
    return strays
  })
  assert.deepEqual(strays, [])

  await mount("canvas", { perspective: { type: "isometric", grid: true, elevation: "up" } })
  await auditMountedChart(page, "main")
  // Forced colors take the fills away. The sides still have to read as sides.
  if (browserEngine === "chromium") {
    await page.emulateMedia({ forcedColors: "active" })
    await frame()
    assert.ok((await main.getByRole("group", { name: "Depots" }).screenshot()).length > 1000)
    assert.equal(await hovered(expected(isometric, plot, 46)(...spot("Barn"), 6)), "node:Barn")
    await page.emulateMedia({ forcedColors: "none" })
  }

  const refused = await page.evaluate(async pkg => {
    const { mountNetwork, mountPlot } = await import(pkg), root = document.querySelector("aside"), reasons = []
    const data = { nodes: [{ id: "a", tall: -1 }] }
    const bad = ["fisheye", { type: "constructor" }, { type: "military", tilt: 40 }, { tilt: 0 }, { tilt: NaN }, { rotation: Infinity }, { type: "cabinet", rotation: 0 },
      { thickness: -1 }, { thickness: "tall" }, { elevation: () => "high" }, { upright: "tall" }, { grid: 0 }, { grid: "yes" }, { zoom: 2 }, 7, null]
    for (const perspective of bad) {
      try { (await mountNetwork(root, { data, layout: "arc", perspective })).dispose(); reasons.push("accepted " + JSON.stringify(perspective)) }
      catch (error) { reasons.push(error.message) }
    }
    try { (await mountPlot(root, { data: [{ x: 1, y: 1 }], perspective: "isometric" })).dispose(); reasons.push("accepted on a plot") }
    catch (error) { reasons.push(error.message) }
    const { chart } = window, before = chart.toSVG()
    for (const perspective of bad.filter(view => !Object.values(view ?? {}).includes("tall"))) {
      try { chart.setPerspective(perspective); reasons.push("accepted " + JSON.stringify(perspective)) } catch (error) { reasons.push(error.message) }
    }
    return { reasons, kept: before === chart.toSVG(), left: root.children.length }
  }, pkg)
  assert.ok(!refused.reasons.some(reason => reason.startsWith("accepted")), refused.reasons.join(" | "))
  assert.deepEqual([refused.kept, refused.left], [true, 0])

  const cost = await page.evaluate(async pkg => {
    window.chart.dispose()
    delete window.chart
    const { mountNetwork } = await import(pkg), result = {}
    for (const count of [200, 2000]) {
      const nodes = Array.from({ length: count }, (_, i) => ({ id: "n" + i, x: 10 + i % 50 * 11, y: 10 + Math.floor(i / 50) * 9 }))
      const edges = nodes.slice(1).map((node, i) => ({ id: "e" + i, source: node.id, target: nodes[Math.floor(i / 2)].id }))
      const chart = await mountNetwork(document.querySelector("main"), { data: { nodes, edges }, layout: "positioned" })
      const times = { flat: [], isometric: [] }
      for (let i = 0; i < 7; i++) for (const view of ["flat", "isometric"]) {
        const start = performance.now()
        chart.setPerspective(view)
        times[view].push(performance.now() - start)
      }
      result[count] = Object.fromEntries(Object.entries(times).map(([view, list]) => [view, Math.round(list.sort((a, b) => a - b)[3])]))
      chart.dispose()
    }
    return result
  }, pkg)
  assert.deepEqual(failures, [])
  console.log("Perspective verified in " + browserEngine + ". Median redraw in ms by node count: " + JSON.stringify(cost))
}, pkg)
