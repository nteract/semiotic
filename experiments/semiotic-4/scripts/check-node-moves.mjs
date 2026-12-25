// A reader can put a node somewhere else. The node has to land where it was
// dropped at any zoom and size, its links have to follow, and the layout has
// to stay out of it until the reader gives the node back.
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

await withPackedBrowser(tarball, async ({ page, browserEngine, consumer }) => {
  const failures = []
  page.on("pageerror", error => failures.push(error.message))
  if (browserEngine === "chromium") {
    await writeFile(join(consumer, "consumer.mts"), `
      import { mountNetwork, renderNetwork } from "${pkg}"
      declare const host: HTMLElement
      const chart = await mountNetwork(host, { data: { nodes: [{ id: "a" }] }, draggable: true, pins: [{ id: "a", x: 4, y: 5 }] },
        { onMove(node, input) { const at: number = node.x; const how: "keyboard" | "pointer" | "touch" = input; void [at, how, node.pinned] } })
      chart.pin(chart.pins)
      chart.unpin(["a"])
      chart.unpin()
      await renderNetwork({ pins: chart.pins })
      // @ts-expect-error A pin names both coordinates.
      chart.pin([{ id: "a", x: 1 }])
    `)
    await writeFile(join(consumer, "tsconfig.json"), JSON.stringify({ compilerOptions: { strict: true, noEmit: true,
      module: "NodeNext", moduleResolution: "NodeNext", target: "ES2022", lib: ["ES2022", "DOM", "DOM.Iterable"], types: [] }, include: ["consumer.mts"] }))
    const tsc = createRequire(import.meta.url).resolve("typescript/bin/tsc")
    execFileSync(process.execPath, [tsc, "-p", consumer], { stdio: "inherit" })
  }

  const main = page.locator("main")
  const group = page.getByRole("group", { name: "Depots" })
  const tip = main.getByRole("tooltip"), spoken = main.locator("[data-reading]")
  const read = fn => page.evaluate(fn)
  /** The middle of a node in logical plot pixels, as drawn. */
  const middle = id => page.evaluate(id => {
    const { box } = window.chart.snapshot().marks.find(mark => mark.id === "node:" + id)
    return [box.left + box.width / 2, box.top + box.height / 2]
  }, id)
  const client = at => page.evaluate(([x, y]) => {
    const surface = document.querySelector('main [role="group"] > :is(canvas, svg):not([data-furniture])').getBoundingClientRect()
    const { plot } = window.chart.snapshot()
    return [surface.left + x * surface.width / plot.width, surface.top + y * surface.height / plot.height]
  }, at)
  const pointAt = async at => page.mouse.move(...await client(at))
  const frame = () => read(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))))
  async function drag(from, to, finish = true) {
    await pointAt(from)
    await page.mouse.down()
    await pointAt([(from[0] + to[0]) / 2, (from[1] + to[1]) / 2])
    await pointAt(to)
    if (finish) await page.mouse.up()
    else await frame()
  }
  const mount = (renderer, request = {}) => page.evaluate(async ({ pkg, renderer, request }) => {
    window.chart?.dispose()
    const { mountNetwork, renderNetwork } = await import(pkg)
    const moves = window.moves = [], actions = window.actions = []
    window.layouts = 0
    const shared = {
      title: "Depots", plot: { width: 400, height: 240 }, radius: 10, draggable: true, edgeWidth: 3,
      data: { nodes: [{ id: "a" }, { id: "b" }, { id: "c" }],
        edges: [{ id: "ab", source: "a", target: "b" }, { id: "bc", source: "b", target: "c" }] },
      layout({ nodes, plot }) {
        window.layouts++
        return nodes.map(({ id }, i) => ({ id, x: plot.width * (i + 1) / 4, y: plot.height / 2 }))
      }, ...request
    }
    if (request.layout === null) delete shared.layout
    window.request = shared
    window.renderNetwork = renderNetwork
    window.chart = await mountNetwork(document.querySelector("main"), shared, { renderer,
      onMove: (node, input) => moves.push([node, input]), onActivate: (mark, input) => actions.push([mark?.id ?? null, input]) })
    scrollTo(0, 0)
  }, { pkg, renderer, request })

  for (const renderer of ["canvas", "svg"]) {
    await mount(renderer)
    const home = await read(() => JSON.stringify(window.chart.snapshot()))
    // A press selects. It does not move the node or report a move.
    await pointAt([100, 120])
    assert.match(await tip.innerText(), /^a · 1 link/)
    await page.mouse.down()
    await page.mouse.up()
    assert.deepEqual(await read(() => [window.actions.splice(0), window.chart.pins, window.moves]), [[["node:a", "pointer"]], [], []])
    await read(() => window.chart.select(null))
    // Grab b off center. It keeps that offset instead of jumping to the pointer.
    await drag([204, 123], [264, 63], false)
    assert.equal(await tip.isVisible(), false, "the reading closes while its node moves")
    assert.ok(near(await middle("b"), [260, 60]))
    await page.mouse.up()
    const moved = await read(() => ({ moves: window.moves.splice(0), actions: window.actions, pins: window.chart.pins, layouts: window.layouts,
      revision: window.chart.snapshot().sourceRevision, svg: window.chart.toSVG() }))
    assert.equal(moved.moves.length, 1)
    assert.ok(near([moved.moves[0][0].x, moved.moves[0][0].y], [260, 60]))
    assert.deepEqual([moved.moves[0][0].id, moved.moves[0][0].pinned, moved.moves[0][1]], ["b", true, "pointer"])
    assert.deepEqual([moved.actions, moved.layouts, moved.revision], [[], 1, 0], "a drop is not a press, a new layout or new data")
    // Both links end at the new place, on the screen and in the export.
    await pointAt([180, 90])
    assert.match(await tip.innerText(), /a → b/)
    await pointAt([280, 90])
    assert.match(await tip.innerText(), /b → c/)
    await pointAt([150, 120])
    assert.equal(await tip.isVisible(), false, "nothing is left on the old route")
    await pointAt([260, 60])
    assert.match(await tip.innerText(), /^b · 2 links/)
    assert.equal(moved.svg, await read(async () => (await window.renderNetwork({ ...window.request, pins: window.chart.pins })).svg))
    // Escape puts a held node back, and the release after it does nothing.
    await drag([260, 60], [120, 200], false)
    await group.focus()
    await page.keyboard.press("Escape")
    assert.ok(near(await middle("b"), [260, 60]))
    await page.mouse.up()
    assert.deepEqual(await read(() => [window.moves, window.actions]), [[], []])
    // A node dropped outside the plot stays where it can be picked up again.
    await drag([260, 60], [900, -300])
    assert.deepEqual(await read(() => window.chart.pins), [{ id: "b", x: 392, y: 8 }])
    await drag([388, 10], [260, 60])
    // The page background is not a node.
    await read(() => { window.moves.length = 0 })
    await drag([40, 40], [140, 90])
    assert.deepEqual(await read(() => window.moves), [])
    // Moved nodes keep their share of a new size and survive new data.
    await read(() => window.chart.resize({ width: 200, height: 240 }))
    const half = await middle("b")
    await read(() => window.chart.resize({ width: 400, height: 240 }))
    assert.ok(near([half[0] * 2, half[1]], await middle("b"), 1e-9))
    const place = await middle("b")
    await read(() => window.chart.push({ nodes: [{ id: "d" }], edges: [{ id: "cd", source: "c", target: "d" }] }))
    assert.deepEqual(await middle("b"), place)
    await read(() => window.chart.reset({ nodes: [{ id: "a" }] }))
    await read(() => window.chart.reset(JSON.parse(JSON.stringify(window.request.data))))
    assert.deepEqual(await middle("b"), place, "a node that comes back returns to where it was put")
    await read(() => window.chart.unpin())
    const back = await read(() => window.chart.snapshot())
    assert.deepEqual(back.marks, JSON.parse(home).marks, "the layout's own drawing returns exactly")

    // With a camera, a node follows the pointer and the background still pans.
    await mount(renderer, { zoomable: true, pins: [{ id: "a", x: 60, y: 60 }] })
    assert.deepEqual(await middle("a"), [60, 60])
    await read(() => { window.chart.zoomBy(1, [0, 0]); window.chart.pan(-60, -40) })
    for (const width of ["", "200px"]) {
      await page.evaluate(width => { document.querySelector("main").style.width = width }, width)
      await frame()
      const start = await middle("a")
      await drag(start, [200, 150])
      assert.ok(near(await middle("a"), [200, 150], 1.5), "zoomed at " + (width || "full width") + ": " + await middle("a"))
      const { pins, view } = await read(() => ({ pins: window.chart.pins, view: window.chart.view }))
      assert.ok(near([pins[0].x, pins[0].y], [130, 95], 1), "a pin is in plot pixels, whatever the zoom")
      await drag([320, 60], [300, 80])
      const after = await read(() => ({ pins: window.chart.pins, view: window.chart.view }))
      assert.deepEqual(after.pins, pins)
      assert.ok(near([after.view.x - view.x, after.view.y - view.y], [-20, 20], 2), "the background pans")
      const now = await middle("a")
      await pointAt([now[0], now[1]])
      assert.match(await tip.innerText(), /^a · /)
      await read(() => window.chart.setView({ zoom: 1, x: -60, y: -40 }))
      assert.equal(await tip.isVisible(), false, "a camera move closes the reading under a still pointer")
      await pointAt(await middle("a"))
      assert.match(await tip.innerText(), /^a · /)
      await page.keyboard.press("Escape")
      assert.equal(await tip.isVisible(), false)
      await read(() => window.chart.pin([{ id: "a", x: 60, y: 60 }]))
    }
    await page.evaluate(() => { document.querySelector("main").style.width = "" })

    // The keyboard picks a node up, and every other chart key waits.
    await mount(renderer, { zoomable: true })
    await page.mouse.move(0, 0)
    await group.focus()
    await page.keyboard.press("Home")
    await page.keyboard.press("m")
    assert.deepEqual(await read(() => [window.chart.state().focused.id, window.chart.pins]), ["link:ab", []], "a link does not move")
    await page.keyboard.press("End")
    await page.keyboard.press("m")
    assert.match(await spoken.innerText(), /^Moving c\. Use the arrow keys/)
    for (const key of ["ArrowUp", "ArrowUp", "ArrowLeft", "Shift+ArrowLeft", "Home", "+"]) await page.keyboard.press(key)
    assert.equal(await spoken.innerText(), "c at 289, 100")
    assert.ok(near(await middle("c"), [289, 100]))
    assert.match(await tip.innerText(), /^c · 1 link/, "the reading stays with its node")
    assert.deepEqual(await read(() => [window.moves.length, window.chart.view.zoom]), [0, 0])
    await page.keyboard.press("Enter")
    assert.equal(await spoken.innerText(), "c at 289, 100, placed")
    assert.deepEqual(await read(() => window.moves.splice(0)), [[{ id: "c", x: 289, y: 100, pinned: true }, "keyboard"]])
    await page.keyboard.press("m")
    await page.keyboard.press("ArrowDown")
    await page.keyboard.press("Escape")
    assert.equal(await spoken.innerText(), "c at 289, 100, put back")
    assert.deepEqual(await read(() => [window.moves, window.chart.state().focused.id]), [[], "node:c"])
    await page.keyboard.press("m")
    await page.keyboard.press("Delete")
    await page.keyboard.press("Enter")
    assert.deepEqual(await read(() => [window.moves.splice(0), window.chart.pins]), [[[{ id: "c", x: 300, y: 120, pinned: false }, "keyboard"]], []])
    // Leaving the chart places the node, and the arrows then read again.
    await page.keyboard.press("m")
    await page.keyboard.press("ArrowUp")
    await read(() => document.activeElement.blur())
    assert.deepEqual(await read(() => window.moves.splice(0).map(([node]) => node.y)), [110])
    await group.focus()
    await page.keyboard.press("End")
    await page.keyboard.press("ArrowLeft")
    assert.equal(await read(() => window.chart.state().focused.id), "node:b")
    await page.keyboard.press("Escape")
    assert.match(await group.getAttribute("aria-description"), /Press M on a node to move it\./)

    // A native layout keeps every other node still, and an arc keeps its shape.
    for (const layout of ["force", "radial", "arc"]) {
      await mount(renderer, { layout })
      const [a, b, c] = [await middle("a"), await middle("b"), await middle("c")]
      const to = [Math.min(380, b[0] + 30), Math.max(20, b[1] - 40)]
      await drag(b, to)
      assert.ok(near(await middle("b"), to), layout)
      assert.deepEqual([await middle("a"), await middle("c")], [a, c], layout)
    }
    // Removing the chart or the node during a drag leaves nothing behind.
    await mount(renderer)
    await drag([200, 120], [240, 80], false)
    await read(() => window.chart.reset({ nodes: [{ id: "a" }] }))
    await pointAt([250, 90])
    await frame()
    await page.mouse.up()
    assert.deepEqual(await read(() => window.moves), [])
    await mount(renderer)
    await pointAt([200, 120])
    await page.mouse.down()
    await pointAt([240, 80])
    await read(() => { window.chart.dispose(); delete window.chart })
    await page.mouse.up()
    await frame()
    assert.equal(await read(() => document.querySelector("main").children.length), 1)
  }
  await mount("canvas")
  await auditMountedChart(page, "main")

  if (browserEngine === "chromium") {
    // A finger that starts on a node moves it. One that starts elsewhere scrolls the page.
    for (const renderer of ["canvas", "svg"]) {
      await mount(renderer)
      const session = await page.context().newCDPSession(page)
      await session.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 })
      await read(() => { document.body.style.minHeight = "4000px" })
      async function swipe(from, to) {
        const [[x0, y0], [x1, y1]] = [await client(from), await client(to)]
        await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: x0, y: y0 }] })
        for (let i = 1; i <= 8; i++) {
          await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x0 + (x1 - x0) * i / 8, y: y0 + (y1 - y0) * i / 8 }] })
          await frame()
        }
        await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] })
        await frame()
      }
      // Start beside the node, within a fingertip of it.
      await swipe([216, 120], [256, 40])
      assert.ok(near(await middle("b"), [240, 40], 1.5), renderer + " touch: " + await middle("b"))
      assert.deepEqual(await read(() => [window.moves.splice(0).map(([, input]) => input), scrollY]), [["touch"], 0])
      await swipe([60, 200], [60, 60])
      assert.deepEqual(await read(() => window.moves), [])
      assert.ok(await read(() => scrollY) > 50, "the page scrolls from the background")
      await read(() => { scrollTo(0, 0); document.body.style.minHeight = "" })
      await session.send("Emulation.setTouchEmulationEnabled", { enabled: false })
      await session.detach()
    }
  }

  const refused = await page.evaluate(async pkg => {
    const { mountNetwork } = await import(pkg), root = document.querySelector("aside"), reasons = []
    const data = { nodes: [{ id: "a" }] }
    const complete = () => ({ marks: [{ id: "x", node: "a", mark: { shape: "point", x: 5, y: 5, radius: 3 } }] })
    for (const [request, options] of [
      [{ data, draggable: "yes" }], [{ data, layout: complete, draggable: true }], [{ data, layout: complete, pins: [{ id: "a", x: 1, y: 1 }] }],
      [{ data, pins: [{ id: "a", x: NaN, y: 1 }] }], [{ data, pins: [{ id: "a", x: 1, y: 1 }, { id: "a", x: 2, y: 2 }] }],
      [{ data, pins: { a: [1, 2] } }], [{ data }, { onMove: true }]
    ]) {
      try { (await mountNetwork(root, request, options)).dispose(); reasons.push("accepted") }
      catch (error) { reasons.push(error.message) }
    }
    const { chart } = window, before = JSON.stringify(chart.snapshot())
    for (const pins of [[{ id: "a", x: Infinity, y: 0 }], [{ id: "a" }], "a"]) {
      try { chart.pin(pins); reasons.push("accepted") } catch (error) { reasons.push(error.message) }
    }
    return { reasons, kept: before === JSON.stringify(chart.snapshot()), left: root.children.length }
  }, pkg)
  assert.ok(!refused.reasons.includes("accepted"), refused.reasons.join(" | "))
  assert.deepEqual([refused.kept, refused.left], [true, 0])

  // One move redraws the whole graph. Say what that costs on a large one.
  const cost = await page.evaluate(async pkg => {
    window.chart.dispose()
    delete window.chart
    const { mountNetwork } = await import(pkg), result = {}
    for (const count of [200, 2000]) {
      const nodes = Array.from({ length: count }, (_, i) => ({ id: "n" + i, x: 10 + i % 50 * 11, y: 10 + Math.floor(i / 50) * 9 }))
      const edges = nodes.slice(1).map((node, i) => ({ id: "e" + i, source: node.id, target: nodes[Math.floor(i / 2)].id }))
      const chart = await mountNetwork(document.querySelector("main"), { data: { nodes, edges }, layout: "positioned", draggable: true })
      const times = []
      for (let i = 0; i < 12; i++) {
        const start = performance.now()
        chart.pin([{ id: "n7", x: 100 + i, y: 100 }])
        times.push(performance.now() - start)
      }
      result[count] = Math.round(times.sort((a, b) => a - b)[6])
      chart.dispose()
    }
    return result
  }, pkg)
  assert.deepEqual(failures, [])
  console.log("Node moves verified in " + browserEngine + ". Median redraw in ms by node count: " + JSON.stringify(cost))
}, pkg)
