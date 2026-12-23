import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { createGeoFrame, geoAreas } from "../packages/layout-feed/index.mjs"
import { describeFrameReadings } from "../packages/communication/index.mjs"
import { auditMountedChart, withPackedBrowser } from "./packed-browser-consumer.mjs"

const source = await WebAssembly.compile(readFileSync(new URL("../packages/layout-feed/dist/chart-solvers.wasm", import.meta.url)))
const ring = (west, south, east, north) =>
  [[west, south], [east, south], [east, north], [west, north], [west, south]]
const polygons = [[ring(165, -12, 175, 12), ring(169, 4, 171, 7)], [ring(177, 8, -177, 12)]]
const geojson = { type: "FeatureCollection", features: [
  { type: "Feature", id: "islands", geometry: { type: "MultiPolygon", coordinates: polygons } },
  { type: "Feature", id: 7, geometry: { type: "Polygon", coordinates: [ring(-175, -12, -165, 12)] } }
] }
const areas = geoAreas(geojson, [{ id: "7", value: 0 }])
assert.deepEqual(areas.map(r => r.value), [null, 0])
assert.throws(() => geoAreas(geojson, [{ id: "no-match", value: 4 }]), /Unmatched/)
const points = [
  { id: "W", label: "West pier", lon: 170, lat: 0, value: 4 },
  { id: "E", label: "East pier", position: [-170, 0], value: 16 }
]
const lines = [{ id: "trip", label: "Ferry", source: "W", target: "E", value: 90 }]
const data = { areas, points, lines }
const plot = { width: 640, height: 360 }
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-7, a + " differs from " + b)

for (const projection of ["mercator", "equirectangular"]) {
  const chart = await createGeoFrame({ data, plot, projection }, { source })
  const shot = chart.snapshot()
  assert.equal(shot.marks.filter(m => m.id === "trip").length, 2)
  assert.equal(shot.marks.filter(m => m.id === "islands").length, 3)
  assert.equal(shot.rows.length, 5)
  assert.equal(chart.semanticScene().evidence.frameType, "geo")
  assert.equal(chart.semanticScene().table.statistics[1].count, 0)
  assert.equal(chart.readingMarks().length, 5)
  assert.ok(describeFrameReadings(chart.semanticFrames()).readings.some(r => r.frame === "flows" && r.layers.includes("lines")))
  const [west, east] = shot.marks.filter(m => m.role === "symbol")
  close(east.radius / west.radius, 2)
  assert.ok(west.x < east.x && west.x > 0 && east.x < plot.width)
  for (const lon of [-179, -120, 0, 36, 174]) for (const lat of [-65, 0, 40, 80]) {
    const a = chart.invert(chart.project([lon, lat]))
    close(a[0], lon)
    close(a[1], lat)
  }
  const anchor = [190, 189], before = chart.invert(anchor)
  chart.zoomBy(.75, anchor)
  chart.project(before).forEach((n, i) => close(n, anchor[i]))
  chart.pan(50, -5)
  assert.equal(chart.snapshot().sourceRevision, 0)
  chart.setView({ center: [0, 0], zoom: 6 })
  assert.equal(chart.semanticScene().evidence.drawnRowCount, 0)
  assert.equal(chart.semanticScene().table.totalRows, 5)
  chart.fit()
  assert.deepEqual(chart.snapshot().view, shot.view)
  for (const patch of [{ remove: ["W"] }, { points: [points[1], points[1]] },
    { lines: [{ id: "bad", from: "W", to: [-10, 0] }] },
    { areas: [{ id: "bad", rings: [[[0,0],[1,1]]] }] },
    { points: [{ id: "W", position: [181, 0] }] }]) {
    assert.throws(() => chart.push(patch))
    assert.deepEqual(chart.snapshot(), shot)
  }
  const update = chart.push({ points: [{ ...points[0], lon: 171 }] })
  assert.deepEqual(update.view, shot.view)
  assert.equal(update.sourceRevision, 1)
  assert.notDeepEqual(update.rows.find(r => r.id === "trip").bindings, shot.rows.find(r => r.id === "trip").bindings)
  update.data.points[0].value = 999
  assert.equal(chart.snapshot().data.points[0].value, 4)
  assert.equal(chart.push({ remove: ["W", "trip"] }).rows.length, 3)
  chart.dispose()
  assert.throws(() => chart.snapshot(), /disposed/)
}
// Both lines cross the visible extent. The reading includes the stroke
// perpendicular to the centerline and stops at the viewport edges.
const axes = await createGeoFrame({
  plot: { width: 128, height: 64 }, view: { center: [0, 0], zoom: 3 },
  data: { lines: [
    { id: "equator", from: [-30, 0], to: [30, 0] },
    { id: "meridian", from: [0, -30], to: [0, 30] }
  ] }
}, { source })
const [horizontal, vertical] = axes.semanticScene().table.rows.map(row => row.shape)
const stroke = axes.snapshot().marks[0].stroke
assert.deepEqual(horizontal, { kind: "rect", x: 0, y: 32 - stroke / 2, width: 128, height: stroke })
assert.deepEqual(vertical, { kind: "rect", x: 64 - stroke / 2, y: 0, width: stroke, height: 64 })
axes.dispose()

const empty = await createGeoFrame({}, { source })
const manual = { center: [25, 60], zoom: 8 }
empty.setView(manual)
assert.throws(() => empty.setView({ ...manual, zoom: NaN }))
assert.deepEqual(empty.push(data).view, manual)
empty.reset({})
assert.deepEqual(empty.push({ points }).view, manual)
empty.dispose()

const stream = await createGeoFrame({}, { source })
stream.resize(plot)
assert.ok(stream.push(data).rows.every(r => r.shape))
const focus = stream.pan(20, 11).view
stream.reset({})
assert.deepEqual(stream.push(data).view, focus)
stream.dispose()

const cart = await createGeoFrame({ origin: [180, 0], data: { points, lines } }, { source })
assert.throws(() => cart.pan(10, 0))
const sites = cart.snapshot().marks.filter(m => m.role === "place")
close((sites[1].x - 320) / (320 - sites[0].x), 4)
// Opposing ports have no unique great-circle link. A cost map draws the
// link directly in its own coordinates, so no waypoint is needed.
cart.reset({ points: [{ ...points[0], lon: 90 }, { ...points[1], position: [-90, 0] }], lines })
assert.equal(cart.snapshot().marks.filter(m => m.id === "trip").length, 1)
cart.dispose()
const grid = await createGeoFrame({ view: { center: [180, 0], zoom: 2 }, tiles: true, data }, { source })
const tile = grid.snapshot().tiles.find(t => t.key.join("/") === "2/0/2/1")
close(tile.x, grid.project([180, 0])[0])
close(tile.y, grid.project([180, 0])[1])
grid.dispose()

const [tarball] = process.argv.slice(2)
const pkg = "@semiotic-experiment/chart-feeds"
if (tarball) await withPackedBrowser(tarball, async ({ page }) => {
  await page.evaluate(async ({ pkg, plot, data }) => {
    window.lib = await import(pkg)
    window.host = document.querySelector("main")
    window.map = await window.lib.mountGeoFrame(window.host, { title: "Crossings", plot, data, zoomable: true })
  }, { pkg, plot, data })
  assert.equal(await page.evaluate(() => {
    let calls = 0
    const unsubscribe = window.map.subscribeView(view => {
      calls++
      // Camera mirroring must settle when two hosts share the same view.
      if (calls < 3) window.map.setView(view)
    })
    window.map.pan(2, 0)
    window.map.resize({ width: 640, height: 360 })
    unsubscribe()
    window.map.fit()
    return calls
  }), 1)
  const canvas = page.locator("main canvas")
  const tip = page.locator("main [role=tooltip]")
  const text = () => tip.evaluate(el => el.hidden ? "" : el.textContent)
  async function at(position) {
    const [x, y, w, h] = await page.evaluate(p => {
      const { width, height } = window.map.snapshot()
      return [...window.map.project(p), width, height]
    }, position)
    const b = await canvas.boundingBox()
    return [b.x + b.width * x / w, b.y + b.height * y / h]
  }
  async function hover(p, expected) {
    await page.mouse.move(0, 0)
    const point = await at(p)
    await page.mouse.move(...point)
    assert.match(await text(), expected)
    const b = await tip.boundingBox()
    assert.ok(b && b.x >= 0 && b.y >= 0 && b.x + b.width <= page.viewportSize().width + 1)
    assert.ok(point[0] < b.x || point[0] > b.x + b.width || point[1] < b.y || point[1] > b.y + b.height)
    await page.keyboard.press("Escape")
    assert.equal(await text(), "")
  }
  await hover([170, 0], /West pier · 4/)
  await hover([176, 0], /Ferry · 90 · West pier → East pier/)
  await hover([-170, 7], /7 · 0/)
  await page.mouse.move(...await at([170, 5]))
  assert.equal(await text(), "", "An area hole is unpainted")
  await page.evaluate(() => {
    window.choices = []
    window.stopChoices = window.map.highlightSurface().subscribeSelection(id => window.choices.push(id))
  })
  await page.mouse.click(...await at([170, 0]))
  assert.equal(await page.evaluate(() => window.map.state().selected.id), "W")
  const west = page.locator('main tbody tr[data-source-id="W"] button')
  assert.equal(await west.getAttribute("aria-pressed"), "true")
  await page.evaluate(() => window.map.setView({ center: [0, 0], zoom: 7 }))
  assert.equal(await page.evaluate(() => window.map.state().selected), null)
  assert.equal(await west.getAttribute("aria-disabled"), "true")
  assert.equal(await west.getAttribute("aria-pressed"), "false")
  await west.evaluate(button => button.click())
  assert.equal(await page.evaluate(() => window.map.state().selected), null)
  await page.evaluate(() => window.map.fit())
  assert.equal(await page.evaluate(() => window.map.state().selected.id), "W")
  assert.equal(await west.getAttribute("aria-pressed"), "true")
  assert.equal(await west.getAttribute("aria-disabled"), null)
  assert.deepEqual(await page.evaluate(() => {
    window.stopChoices()
    return window.choices
  }), ["W"], "Moving a selected point out of view and back must not clear or recapture a linked pin")
  await page.mouse.move(...await at([178, 2]))
  const startZoom = await page.evaluate(() => window.map.snapshot().view.zoom)
  await page.mouse.wheel(0, -82)
  await page.waitForFunction(z => window.map.snapshot().view.zoom > z, startZoom, { timeout: 4000 })
  await hover([176, 0], /Ferry/)
  const [x, y] = await at([179, -2])
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 18, y + 10, { steps: 4 })
  await page.mouse.up()
  assert.equal(await page.evaluate(() => window.map.state().selected?.id), "W")
  await hover([170, 0], /West pier/)
  await page.setViewportSize({ width: 420, height: 720 })
  await hover([176, 0], /Ferry/)
  await page.evaluate(() => window.map.resize({ width: 380, height: 310 }))
  await hover([176, 0], /Ferry/)
  await page.locator("main [role=group]").focus()
  await page.keyboard.press("0")
  await page.keyboard.press("End")
  assert.match(await text(), /East pier/)
  await page.keyboard.press("Escape")
  await page.evaluate(() => window.map.push({ points: [{ id: "E", label: "East pier", position: [-170, 0], value: 12 }] }))
  await hover([-170, 0], /East pier · 12/)
  await auditMountedChart(page, "main")
  await page.evaluate(() => window.map.dispose())
  await page.setViewportSize({ width: 900, height: 700 })
  // Mixed layers label the units in the semantic table. Format their numeric
  // values for display while keeping the layer labels and original numbers.
  await page.evaluate(async ({ plot, data }) => {
    window.map = await window.lib.mountGeoFrame(window.host, { plot, data },
      { format: { value: n => "USD " + n.toFixed(2) } })
  }, { plot, data })
  const table = page.locator("main table")
  const expected = { "7": "areas · USD 0.00", W: "points · USD 4.00", trip: "lines · USD 90.00" }
  for (const [id, value] of Object.entries(expected)) {
    const row = table.locator('tr[data-source-id="' + id + '"]')
    assert.ok((await row.textContent()).includes(value), id + " table reading includes " + value)
  }
  assert.doesNotMatch(await table.locator('tr[data-source-id="islands"]').textContent(), /USD/)
  await hover([170, 0], /West pier · USD 4\.00/)
  await hover([176, 0], /Ferry · USD 90\.00 · West pier → East pier/)
  await hover([-170, 7], /7 · USD 0\.00/)
  await page.locator("main [role=group]").focus()
  await page.keyboard.press("End")
  assert.equal(await page.evaluate(() => window.map.state().focused.cells[1]), "points · USD 16.00")
  await page.keyboard.press("Escape")
  const raw = await page.evaluate(() => {
    const { table } = window.map.semanticScene()
    return [table.statistics[1].count, table.rows.find(row => row.id === "W").cells[1],
      window.map.snapshot().rows.find(row => row.id === "W").value]
  })
  assert.deepEqual(raw, [0, "points · 4", 4])
  await page.evaluate(() => window.map.dispose())
  // Bespoke geometry has one reading per source even for a stem and dot.
  const custom = await page.evaluate(async points => {
    window.map = await window.lib.mountGeoCustomChart(window.host, {
      data: { points }, layoutConfig: { height: 24 },
      layout({ points, config, scales }) {
        const site = points[0]
        const [x, y] = scales.project(site.position)
        const id = site.value === 9 ? "orphan" : site.id
        site.value = 111
        const top = y - config.height
        const nodes = [
          { id, shape: "path", points: [[x, y], [x, top]], stroke: 4 },
          { id, shape: "point", x, y: top, radius: 6 }
        ]
        return { nodes }
      }
    })
    let error
    try { window.map.push({ points: [{ ...points[0], value: 9 }] }) } catch (e) { error = e.message }
    const { sourceRevision, rows, marks } = window.map.snapshot()
    return { sourceRevision, error, count: rows.length, marks: marks.length, value: rows[0].value, drawn: window.map.readingMarks().length }
  }, points)
  assert.match(custom.error, /Unknown geographic reading/)
  assert.deepEqual([custom.sourceRevision, custom.count, custom.marks, custom.value, custom.drawn], [0, 2, 2, 4, 1])
  assert.deepEqual(await page.evaluate(points => {
    window.map.push({ points: [{ ...points[1], value: 19 }] })
    const { sourceRevision, rows } = window.map.snapshot()
    return [sourceRevision, ...rows.map(row => row.value)]
  }, points), [1, 4, 19])
  for (const offset of [12, 24]) {
    const location = await page.evaluate(offset => {
      const [x, y] = window.map.project([170, 0])
      return window.map.invert([x, y - offset])
    }, offset)
    await hover(location, /West pier · 4/)
    await page.evaluate(() => window.map.pan(5, 4))
  }
  await page.evaluate(() => window.map.dispose())

  // A fixed snapshot binds a leader and dot to the same point. Mutating
  // the input after mount must not move the ink on a later redraw.
  await page.evaluate(async points => {
    const layout = { nodes: [
      { id: "W", shape: "path", points: [[100, 120], [100, 60]], stroke: 4 },
      { id: "W", shape: "point", x: 100, y: 60, radius: 8 }
    ] }
    window.map = await window.lib.mountGeoCustomChart(window.host, { data: { points }, layout, theme: "dark" })
    layout.nodes[1].x = 250
  }, points)
  for (const y of [60, 90]) {
    await hover(await page.evaluate(y => window.map.invert([100, y]), y), /West pier · 4/)
    await page.evaluate(() => {
      window.map.pan(4, 8)
      window.map.resize({ width: 560, height: 300 })
    })
  }
  await page.evaluate(() => window.map.dispose())

  // The built-in ramp must color the map even without an authored theme.
  const fills = await page.evaluate(async areas => {
    const m = await window.lib.mountChoropleth(window.host, {
      geo: {}, data: areas.map((r, i) => ({ ...r, value: i }))
    })
    const c = window.host.querySelector("canvas")
    const { width, height } = m.snapshot()
    const result = [170, -170].map(lon => {
      const [x, y] = m.project([lon, 0])
      return Array.from(c.getContext("2d").getImageData(x * c.width / width, y * c.height / height, 1, 1).data)
    })
    m.dispose()
    return result
  }, areas)
  assert.ok(fills.every(rgba => rgba[3] === 255))
  assert.ok(fills[0][0] > fills[1][0], "Larger values have the darker fill")

  const tiles = []
  await page.route("**/fixtures/tiles/**", route => {
    tiles.push(route.request().url())
    return route.fulfill({ contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#ff00ff"/></svg>' })
  })
  await page.evaluate(async () => {
    window.map = await window.lib.mountTileMap(window.host, { data: { center: [0, 0], zoom: 0 },
      geo: { tileURL: "/fixtures/tiles/{z}/{x}/{y}.svg", tileAttribution: "Fixture tiles" } })
  })
  await page.waitForFunction(() => {
    const canvas = window.host.querySelector("canvas")
    const pixel = canvas.getContext("2d").getImageData(15, canvas.height / 2, 1, 1).data
    return pixel[0] === 255 && pixel[1] === 0 && pixel[2] === 255
  }, undefined, { timeout: 4000 })
  assert.equal(tiles.length, 1, "Wrapped worlds reuse the same image")
  assert.match(tiles[0], /tiles\/0\/0\/0.svg$/)
  assert.equal(await page.getByText("Fixture tiles").count(), 1)
  await page.evaluate(() => { window.map.zoomBy(1); window.map.dispose() })
  assert.equal(await page.getByText("Fixture tiles").count(), 0)

  for (const [mount, primary, context] of [
    ["mountChoropleth", areas, {}], ["mountProportionalSymbolMap", points, { areas }],
    ["mountFlowMap", lines, { points }], ["mountTileMap", { center: [180, 0], zoom: 3 }, { points }],
    ["mountDistanceCartogram", { origin: [180, 0], rows: points }, { lines }]
  ]) {
    const result = await page.evaluate(async ({ mount, primary, context }) => {
      const owner = window.map = await window.lib[mount](window.host, { data: primary, geo: { context } })
      owner.reset(primary)
      return owner.semanticScene().evidence
    }, { mount, primary, context })
    assert.equal(result.frameType, "geo")
    assert.ok(result.drawnRowCount > 0)
    if (mount === "mountFlowMap") await hover([176, 0], /Ferry/)
    await page.evaluate(() => window.map.dispose())
  }
}, pkg, [], { deviceScaleFactor: 2 })
console.log("GeoFrame source identity, date-line splits, projections, costs, tiles and camera checks passed")
