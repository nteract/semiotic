// A reader has to be able to ask a network where a link goes without a mouse,
// and to keep the answer while the layout, the size or the camera changes.
import assert from "node:assert/strict"
import { auditMountedChart, withPackedBrowser } from "./packed-browser-consumer.mjs"

const [tarball] = process.argv.slice(2)
assert.ok(tarball, "Expected the installed chart-feeds tarball")
const pkg = "@semiotic-experiment/chart-feeds"
const nodes = ["Mill", "Shop", "Port", "Barn"].map(id => ({ id }))
const edges = [
  { id: "bread", source: "Mill", target: "Shop", value: 5 },
  { id: "crates", source: "Mill", target: "Shop", value: 2 },
  { id: "grain", source: "Port", target: "Mill", value: 9 },
  { id: "flour", source: "Shop", target: "Port", value: 4 },
  { id: "waste", source: "Mill", target: "Mill", value: 1 },
]

await withPackedBrowser(tarball, async ({ page, browserEngine }) => {
  const main = page.locator("main"), spoken = main.locator("[data-reading]"), tip = main.getByRole("tooltip")
  const group = page.getByRole("group", { name: "Goods" })
  const read = fn => page.evaluate(fn)
  const focused = () => read(() => window.chart.state().focused?.id)
  const mount = (kind, request, options = {}) => page.evaluate(async ({ pkg, kind, request, options }) => {
    window.chart?.dispose()
    const feeds = await import(pkg)
    window.layouts = 0
    const layout = {
      square: ({ nodes, plot }) => {
        window.layouts++
        return nodes.map(({ id }, i) => ({ id, x: plot.width * (i % 2 ? .8 : .2), y: plot.height * (i < 2 ? .3 : .7) }))
      },
      // Each link is drawn as a socket and a wire, so one record has two readings.
      parts: ({ nodes, edges }) => {
        const at = new Map(nodes.map(({ id }, i) => [id, [40 + 90 * i, 60]]))
        return { marks: [
          ...nodes.map(({ id }) => ({ id: "card " + id, node: id, mark: { shape: "point", x: at.get(id)[0], y: 60, radius: 9 } })),
          ...edges.filter(edge => edge.source !== edge.target).flatMap(({ id, source, target }, i) => [
            { id: "socket " + id, parent: "card " + source, edge: id, mark: { shape: "point", x: at.get(source)[0], y: 90 + 14 * i, radius: 5 } },
            { id: "wire " + id, edge: id, mark: { shape: "path", points: [[at.get(source)[0], 90 + 14 * i], [at.get(target)[0], 90 + 14 * i]], strokeWidth: 2 } }
          ])
        ] }
      }
    }[request.layout]
    window.chart = await feeds[kind](document.querySelector("main"),
      { title: "Goods", ...request, ...(layout && { layout }) },
      // The application's own words for a node.
      options.loud ? { tooltip: ({ id, cells }) => id.toUpperCase() + ": " + cells[1] } : options)
    document.querySelector('main [role="group"]').focus()
  }, { pkg, kind, request, options })
  async function press(keys, id, text) {
    for (const key of keys.split(" ")) await page.keyboard.press(key)
    assert.equal(await focused(), id, keys)
    if (text !== undefined) assert.equal(await spoken.innerText(), text)
  }

  for (const renderer of ["canvas", "svg"]) {
    const data = { nodes, edges }
    await mount("mountNetwork", { layout: "square", plot: { width: 400, height: 260 }, radius: 9, draggable: true, data }, { renderer })
    assert.match(await group.getAttribute("aria-description"), /Press L to step through the links of a node/)
    await press("l", undefined)
    const mill = 5
    await press("Home" + " ArrowRight".repeat(mill), "node:Mill")
    // L goes round this node's links, both ways and past either end.
    await press("l", "link:bread", "Mill → Shop · 5. Link 1 of 4 at Mill")
    await press("l", "link:crates", "Mill → Shop · 2. Link 2 of 4 at Mill")
    await press("l", "link:grain", "Port → Mill · 9. Link 3 of 4 at Mill")
    await press("l l", "link:bread")
    await press("Shift+L", "link:waste", "Mill → Mill · 1. Link 4 of 4 at Mill")
    await press("n", "node:Mill")
    await press("Shift+L Shift+L", "link:crates", "Mill → Shop · 2. Link 2 of 4 at Mill")
    assert.match(await tip.innerText(), /^Mill → Shop · 2$/)
    // Against the arrow and with it, N goes to the far end and Shift+N to the near one.
    await press("l n", "node:Port", "Port · 2 links")
    await press("n", "node:Mill")
    await press("l l l n", "node:Shop")
    await press("l", "link:flour", "Shop → Port · 4. Link 3 of 3 at Shop")
    await press("Shift+N", "node:Shop")
    // A link reached with the arrows is read from its source.
    await press("Home n", "node:Shop")
    await press("Escape Home l", "link:crates", "Mill → Shop · 2. Link 2 of 4 at Mill")
    await press("End", "node:Barn")
    await press("l", "node:Barn", "Barn has no links")
    await press("n", "node:Barn", "Press L to choose a link first")
    // Other shortcuts keep their keys.
    await press("Home Control+l Alt+n", "link:bread")
    await press("l Enter", "link:crates")
    assert.equal(await read(() => window.chart.state().selected.id), "link:crates")

    // The way survives a new layout, more data, a moved node and a new size.
    await press("Escape Home Shift+N", "node:Mill")
    await press("l l", "link:grain")
    const layouts = await read(() => window.layouts)
    await read(() => {
      window.chart.push({ nodes: [{ id: "Dock" }], edges: [{ id: "malt", source: "Dock", target: "Mill", value: 3 }] })
      window.chart.pin([{ id: "Port", x: 200, y: 20 }])
      window.chart.resize({ width: 320, height: 220 })
    })
    assert.equal(await read(() => window.layouts), layouts + 2)
    assert.equal(await focused(), "link:grain")
    await press("l l", "link:malt", "Dock → Mill · 3. Link 5 of 5 at Mill")
    await press("Shift+L Shift+L n", "node:Port")
    // The cursor is painted where the node now is, and the reading stands beside it.
    const place = await read(() => {
      const { left, top, width, height } = window.chart.snapshot().marks.find(mark => mark.id === "node:Port").box
      return [left + width / 2, top + height / 2]
    })
    assert.ok(Math.abs(place[0] - 160) < 1 && Math.abs(place[1] - 20 * 220 / 260) < 1, String(place))
    // Correct the source of the link being read. N follows the corrected record.
    await press("n l Shift+L", "link:grain")
    await read(() => {
      const { data } = window.chart.snapshot()
      window.chart.reset({ nodes: data.nodes, edges: data.edges.map(edge => edge.id === "grain" ? { ...edge, source: "Barn" } : edge) })
    })
    await press("n", "node:Barn")
    // Remove it, and the reader starts again from the node that is left.
    await press("n", "node:Mill")
    await read(() => {
      const { data } = window.chart.snapshot()
      window.chart.reset({ nodes: data.nodes, edges: data.edges.filter(edge => edge.id !== "grain") })
    })
    await press("n", "node:Mill", "Press L to choose a link first")

    // A camera follows the reader to a link or node it had moved out of sight.
    await mount("mountNetwork", { layout: "square", plot: { width: 400, height: 260 }, radius: 9, zoomable: true, data }, { renderer })
    await press("Home Shift+N", "node:Mill")
    await read(() => { window.chart.zoomBy(2, [80, 78]) })
    assert.equal(await focused(), "node:Mill")
    const zoomed = await read(() => window.chart.view)
    await press("l", "link:crates")
    await press("n", "node:Shop")
    const { view, box, plot } = await read(() => ({ view: window.chart.view, plot: window.chart.snapshot().plot,
      box: window.chart.snapshot().marks.find(mark => mark.id === "node:Shop").box }))
    assert.equal(view.zoom, zoomed.zoom)
    assert.ok(box.left >= 23 && box.top >= 23 && box.left + box.width <= plot.width - 23 && box.top + box.height <= plot.height - 23, JSON.stringify(box))
    assert.equal(await tip.isVisible(), true)
    const [inside, surface] = [await tip.boundingBox(), await main.locator('[role="group"]').boundingBox()]
    assert.ok(inside.x >= surface.x - 1 && inside.x + inside.width <= surface.x + surface.width + 1)
    await page.keyboard.press("Escape")
    assert.equal(await tip.isVisible(), false)
    // A chart whose camera the application holds says so and stays put.
    await mount("mountNetwork", { layout: "square", plot: { width: 400, height: 260 }, radius: 9, data }, { renderer })
    await press("Home Shift+N", "node:Mill")
    await read(() => { window.chart.zoomBy(3, [80, 78]) })
    await press("l", "link:crates")
    await press("n", "link:crates", "The node at that end is not shown")
    // Home skips what is out of sight, as it did.
    await press("Home", "link:bread")

    // A record drawn in parts is one link. Either part leads to its other end.
    await mount("mountNetwork", { layout: "parts", plot: { width: 400, height: 200 }, data }, { renderer })
    await press("Home", "card Mill")
    await press("l", "socket bread", "Mill → Shop · 5. Link 1 of 4 at Mill")
    await press("l", "socket crates")
    await press("n", "card Shop")
    // Enter still opens a card, and Escape leaves the part it opened.
    await press("Enter", "socket flour")
    await press("n", "card Port")
    await press("n Enter Escape", "card Shop")
  }

  // The other charts whose links can be read take the same keys.
  await mount("mountSankey", { nodes: nodes.slice(0, 3).map(({ id }, layer) => ({ id, label: id, layer })), edges: [
    { id: "bread", source: "Mill", target: "Shop", value: 5 }, { id: "flour", source: "Shop", target: "Port", value: 4 }] })
  await press("Home n l", "link:flour", "flour · Shop → Port · 4. Link 2 of 2 at Shop")
  await press("n", "node:Port")
  await press("n l n", "node:Mill")
  await auditMountedChart(page, "main")
  await mount("mountProcess", { nodes: nodes.slice(0, 3), edges: [
    { id: "bread", source: "Mill", target: "Shop", value: 5, startTime: 1, endTime: 3 },
    { id: "flour", source: "Shop", target: "Port", value: 4, startTime: 4, endTime: 8 }] })
  await press("Home n", "node:Shop")
  await press("l n", "node:Port")
  await press("Shift+N l", "link:bread")

  // On chords and trees the table lists nodes. The cursor waits on the node
  // while the reader looks at one of its links.
  /** How many plot pixels differ from the same chart without a cursor. */
  const inked = ([left, top, width, height]) => page.evaluate(box => {
    const canvas = document.querySelector("main canvas"), k = canvas.width / 600
    const read = () => canvas.getContext("2d").getImageData(...box.map(n => Math.round(n * k))).data
    const now = read()
    window.bare ??= {}
    return now.filter((v, i) => i % 4 === 0 && v !== window.bare[box.join()][i]).length
  }, [left, top, width, height])
  const bare = boxes => page.evaluate(boxes => {
    const canvas = document.querySelector("main canvas"), k = canvas.width / 600
    window.bare = Object.fromEntries(boxes.map(box => [box.join(), canvas.getContext("2d").getImageData(...box.map(n => Math.round(n * k))).data]))
  }, boxes)
  const beside = async (x, y) => {
    const [box, plot] = [await tip.boundingBox(), await main.locator("canvas").boundingBox()]
    const [left, top] = [plot.x + x * plot.width / 600, plot.y + y * plot.height / 400]
    assert.ok(left >= box.x - 40 && left <= box.x + box.width + 40 && top >= box.y - 40 && top <= box.y + box.height + 40,
      JSON.stringify([left, top, box]))
  }
  const settle = () => page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))))
  const trade = [
    { id: "bread", source: "Mill", target: "Shop", value: 5 }, { id: "money", source: "Shop", target: "Mill", value: 2 },
    { id: "waste", source: "Mill", target: "Mill", value: 1 }, { id: "flour", source: "Port", target: "Shop", value: 3 }]
  await mount("mountChord", { nodes: [{ id: "Mill", label: "The mill" }, ...nodes.slice(1)], edges: trade })
  assert.match(await group.getAttribute("aria-description"), /Press L to step through the links of a node/)
  const before = await read(() => JSON.stringify(window.chart.semanticScene()))
  // One edge of the ribbon between two groups, and of the one a group sends itself.
  const center = [277, 169, 12, 12], loop = [314, 125, 12, 12]
  await bare([center, loop])
  await press("l", undefined)
  await press("Home", "Mill")
  assert.equal(await inked(center), 0)
  assert.equal(await inked(loop), 0)
  const said = []
  for (let i = 0; i < 3; i++) {
    await press("l", "Mill")
    said.push(await spoken.innerText())
  }
  for (const i of said.keys()) assert.ok(said[i].endsWith(". Link " + (i + 1) + " of 3 at The mill"), said[i])
  for (const text of ["bread · The mill → Shop · 5", "money · Shop → The mill · 2", "waste · The mill → The mill · 1"])
    assert.equal(said.filter(line => line.startsWith(text + ". Link ")).length, 1, text)
  // Two directions share a ribbon. The text and the way across tell them apart.
  const to = async name => {
    for (let i = 0; i < 4 && !(await spoken.innerText()).startsWith(name); i++) await page.keyboard.press("l")
    assert.ok((await spoken.innerText()).startsWith(name + " · "), name)
  }
  await to("bread")
  assert.equal(await tip.innerText(), "bread · The mill → Shop · 5")
  assert.ok(await inked(center) > 12, "The ribbon is outlined")
  assert.equal(await inked(loop), 0)
  await beside(282, 224)
  await press("Shift+N", "Mill", "The mill · 6")
  assert.equal(await inked(center), 0)
  await to("money")
  await press("n", "Shop")
  await press("n", "Mill")
  await to("waste")
  assert.ok(await inked(loop) > 12)
  await beside(320, 131)
  await press("n", "Mill", "The mill · 6")
  // A link belongs to the node it was read from. Moving on or selecting does not take it along.
  await to("bread")
  await press("Enter", "Mill")
  assert.equal(await read(() => window.chart.state().selected.id), "Mill")
  await press("ArrowRight", "Shop", "Shop · " + await read(() => window.chart.semanticScene().table.rows[1].cells[1]))
  await press("n", "Shop", "Press L to choose a link first")
  await press("End l", "Barn", "Barn has no links")
  await read(() => window.chart.select(null))
  await press("Home", "Mill")
  await to("bread")
  await page.keyboard.press("Escape")
  assert.equal(await tip.isVisible(), false)
  assert.equal(await inked(center), 0)
  await press("Home", "Mill")
  await to("bread")
  const surface = await main.locator("canvas").boundingBox()
  const shop = await read(() => window.chart.semanticScene().table.rows[1].shape)
  await page.mouse.move(surface.x + shop.x * surface.width / 600, surface.y + shop.y * surface.height / 400)
  assert.match(await tip.innerText(), /^Shop · /)
  assert.equal(await read(() => window.chart.state().hovered.id), "Shop")
  assert.equal(await inked(center), 0, "A pointer puts the link away")
  await page.mouse.move(0, 0)
  assert.equal(await tip.isVisible(), false)
  // New data keeps the link, reads it again, and lets go of one that is gone.
  await press("Home", "Mill")
  await to("bread")
  // The tooltip stays beside the ribbon as the page narrows.
  const wide = await main.locator("canvas").boundingBox()
  await page.setViewportSize({ width: 420, height: 700 })
  await settle()
  assert.ok((await main.locator("canvas").boundingBox()).width < wide.width)
  await beside(282, 224)
  await page.setViewportSize({ width: 900, height: 700 })
  await settle()
  await beside(282, 224)
  await read(() => window.chart.push({ edges: [{ id: "eggs", source: "Barn", target: "Mill", value: 4 }] }))
  assert.equal(await tip.innerText(), "bread · The mill → Shop · 5")
  await page.evaluate(([nodes, trade]) => window.chart.reset({ nodes, edges: trade.map(edge => edge.id === "bread" ? { ...edge, target: "Port", value: 9 } : edge) }), [nodes, trade])
  assert.equal(await tip.innerText(), "bread · Mill → Port · 9")
  await press("n", "Port")
  await press("n", "Mill")
  await to("bread")
  await page.evaluate(([nodes, trade]) => window.chart.reset({ nodes, edges: trade.slice(1) }), [nodes, trade])
  assert.equal(await focused(), "Mill")
  assert.match(await tip.innerText(), /^Mill · /)
  await press("n", "Mill", "Press L to choose a link first")
  await auditMountedChart(page, "main")
  // Nothing was added to the readings.
  await mount("mountChord", { nodes: [{ id: "Mill", label: "The mill" }, ...nodes.slice(1)], edges: trade })
  await press("Home l l", "Mill")
  assert.equal(await read(() => JSON.stringify(window.chart.semanticScene())), before)

  const family = [{ id: "food", label: "Food" }, { id: "fruit", label: "Fruit", parent: "food" }, { id: "roots", label: "Roots", parent: "food" },
    { id: "pear", label: "Pear", parent: "fruit", value: 3 }, { id: "plum", label: "Plum", parent: "fruit", value: 2 }, { id: "beet", label: "Beet", parent: "roots", value: 4 }]
  for (const kind of ["mountTree", "mountOrbit", "mountCirclePack"]) {
    await mount(kind, { nodes: family })
    await press("Home", "food")
    const place = id => page.evaluate(id => window.chart.semanticScene().table.rows.find(row => row.id === id).shape, id)
    const [food, fruit, pear] = [await place("food"), await place("fruit"), await place("pear")]
    // The branch between two nodes, or the rim of the disk at the other end.
    const spot = (a, b) => kind === "mountCirclePack" ? [b.x - 5, b.y - b.radius - 5, 10, 10] : [(a.x + b.x) / 2 - 4, (a.y + b.y) / 2 - 4, 8, 8]
    const way = spot(food, fruit)
    await page.keyboard.press("Escape")
    await bare([way])
    await press("Home l", "food", "Child: Fruit · 5. Link 1 of 2 at Food")
    assert.ok(await inked(way) > 0, kind)
    assert.equal(await tip.innerText(), "Child: Fruit · 5")
    await beside(fruit.x + (fruit.radius ?? 0), fruit.y)
    await press("l", "food", "Child: Roots · 4. Link 2 of 2 at Food")
    assert.equal(await inked(way), 0)
    // L then N leads down, and N then takes the reader back up.
    await press("Shift+L n", "fruit", "Fruit · 5")
    await press("l n", "pear", "Pear · 3")
    await press("n", "fruit")
    await press("l", "fruit", "Child: Plum · 2. Link 3 of 3 at Fruit")
    await press("l", "fruit", "Parent: Food · 9. Link 1 of 3 at Fruit")
    await press("n", "food")
    await press("l l l", "food", "Child: Roots · 4. Link 2 of 2 at Food")
    await press("Shift+N", "food", "Food · 9")
    // A child that joins, a renamed one and a removed one.
    await press("l", "food")
    assert.match(await spoken.innerText(), /^Child: Fruit/)
    await read(() => window.chart.push([{ id: "nuts", label: "Nuts", parent: "food", value: 6 }]))
    assert.equal(await tip.innerText(), "Child: Fruit · 5")
    await press("l l", "food", "Child: Nuts · 6. Link 3 of 3 at Food")
    await page.evaluate(nodes => window.chart.reset(nodes), family)
    assert.equal(await tip.innerText(), "Food · 9")
    await press("n", "food", "Press L to choose a link first")
    await auditMountedChart(page, "main")
    // The cursor on a disk leaves the selection inside it alone.
    if (kind === "mountCirclePack") {
      const plum = await place("plum"), inside = [plum.x - 5, plum.y - 5, 10, 10]
      await read(() => window.chart.select("beet"))
      await press("End", "beet")
      await bare([inside])
      await press("Home", "food")
      assert.equal(await inked(inside), 0)
      await read(() => window.chart.select(null))
    }
    // The application words a node, and its words are used for the one across.
    await mount(kind, { nodes: family }, { loud: true })
    await press("Home l", "food", "Child: FRUIT: 5. Link 1 of 2 at Food")
    await mount(kind, { nodes: [{ id: "alone", value: 1 }] })
    await press("Home l", "alone", "alone has no links")
  }
  // A treemap draws the leaves alone, so there is no parent to go to.
  await mount("mountTreemap", { nodes: family })
  await press("Home", "pear")
  assert.equal(await page.evaluate(() => {
    const event = new KeyboardEvent("keydown", { key: "l", bubbles: true, cancelable: true })
    document.activeElement.dispatchEvent(event)
    return event.defaultPrevented
  }), false)

  // A chart with no links to read keeps the letters free.
  await mount("mountPlot", { data: [{ id: "a", x: 1, y: 2 }, { id: "b", x: 2, y: 3 }] })
  await press("Home l n", "a")
  assert.equal(await group.getAttribute("aria-description"), null)
  await read(() => window.chart.dispose())
  console.log("Link keys verified in " + browserEngine)
}, pkg)
