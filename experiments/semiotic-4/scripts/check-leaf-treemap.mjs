import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { writeFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { join } from "node:path"
import { assertBesideTooltip, withPackedBrowser } from "./packed-browser-consumer.mjs"

const [tarball] = process.argv.slice(2)
assert.ok(tarball, "Expected the installed chart-feeds tarball")
const pkg = "@semiotic-experiment/chart-feeds"
const hierarchy = [
  { id: "root", label: "All" },
  { id: "A", parent: "root", label: "A", value: 1 },
  { id: "B", parent: "root", label: "B", value: 3 }
]
const added = { id: "C", parent: "root", label: "C", value: 2 }

await withPackedBrowser(tarball, async ({ page, browserEngine, consumer }) => {
  if (browserEngine === "chromium") {
    await writeFile(join(consumer, "consumer.mts"), `
      import { mountTreemap, createNetworkChart, type TreemapFamilyRequest } from "@semiotic-experiment/chart-feeds"
      declare const host: HTMLElement
      const family: TreemapFamilyRequest = { kind: "treemap", nodes: [{ id: "root" }],
        tiling: { mode: "adaptive", viewport: { width: 1, height: 1 } } }
      await createNetworkChart(family)
      // @ts-expect-error Only direct family requests take a nested viewport.
      await mountTreemap(host, { tiling: { mode: "adaptive", viewport: { width: 1, height: 1 } } })
      const chart = await mountTreemap(host, {
        nodeLabels: true, colorByDepth: true,
        animation: false,
        tiling: { mode: "adaptive", order: "strips", searchBudget: 0 },
        nodes: [
          { id: "root" },
          { id: "A", parent: "root", label: "A", value: 1 },
          { id: "B", parent: "root", label: "B", value: 3 }
        ]
      })
      // @ts-expect-error The Rust wire rejects unknown node fields.
      chart.push({ id: "D", weight: 2 })
      const snapshot = chart.push({ id: "C", parent: "root", label: "C", value: 2 })
      if (!snapshot || snapshot.kind !== "treemap") throw new Error("push returns a treemap snapshot")
      chart.dispose()
    `)
    const tsc = createRequire(import.meta.url).resolve("typescript/bin/tsc")
    execFileSync(process.execPath, [tsc, "--strict", "--noEmit", "--target", "es2022", "--module", "nodenext",
      "consumer.mts"], { cwd: consumer, stdio: "inherit" })
  }
  await page.emulateMedia({ reducedMotion: "reduce" })
  const result = await page.evaluate(async ({ hierarchy, added }) => {
    const api = await import("@semiotic-experiment/chart-feeds")
    const mountTreemap = (host, request, options) => api.mountTreemap(host, request, { ...options, renderer: "svg" })
    for (const request of [{}, { nodes: [] }]) {
      const empty = await mountTreemap(document.querySelector("aside"), request)
      const reading = empty.semanticScene(7, 1)
      if (reading.table.totalRows !== 0 || reading.table.offset !== 0 || reading.evidence.measure.id !== "leaf-value")
        throw Error("An empty mount must expose its leaf-weight page")
      empty.push({ id: "first", value: 2 })
      if (empty.semanticScene().table.rows[0].id !== "first") throw Error("First leaf missing")
      empty.dispose()
    }
    // The outer edge of the stroke is hoverable, but it is not extra space for a name.
    const host = document.querySelector("aside")
    for (const width of [44, 48]) {
      const request = { nodes: [{ id: "Drama", value: 1 }], animation: false, plot: { width, height: 64 },
        styleRules: [{ when: { field: "id", eq: "Drama" }, style: { stroke: "#ffffff", strokeWidth: 4 } }] }
      const plain = await api.mountTreemap(host, request)
      const blank = host.querySelector("canvas").toDataURL()
      plain.dispose()
      const named = await api.mountTreemap(host, { ...request, nodeLabels: true })
      const visible = host.querySelector("canvas").toDataURL() !== blank
      named.dispose()
      const svg = await mountTreemap(host, { ...request, nodeLabels: true })
      const text = host.querySelector('[data-layer="values"] text')?.textContent
      if (visible !== (width === 48) || visible !== (text === "Drama")) throw Error("Treemap label fit differs at " + width)
      svg.dispose()
    }
    const attrs = ["x", "y", "width", "height"]
    function sceneOf(report) {
      return report?.candidates?.[report.ranking?.selected]?.scene ?? report?.scene ?? null
    }
    function leafNodes(report) {
      const scene = sceneOf(report)
      const nodes = scene?.nodes ?? []
      const parents = new Set(nodes.map(node => node.parent))
      return { scene, leaves: nodes.filter(node => !parents.has(node.id)) }
    }
    function read(root, chart) {
      const report = chart.snapshot()
      const { scene, leaves } = leafNodes(report)
      const page = report ? chart.semanticScene() : null
      const painted = [...root.querySelectorAll("rect[data-source-id]")].map(node => ({
        id: node.dataset.sourceId,
        label: node.getAttribute("aria-label"),
        ...Object.fromEntries(attrs.map(name => [name, Number(node.getAttribute(name))]))
      }))
      const table = [...root.querySelectorAll("tbody tr")].map(row => ({
        id: row.dataset.sourceId,
        cells: [...row.cells].map(cell => cell.textContent)
      }))
      const svg = root.querySelector("svg")
      return {
        painted, table, page,
        leaves: leaves.map(node => ({ id: node.id, label: node.label, value: node.value,
          left: node.left, top: node.top, width: node.width, height: node.height, shape: node.shape })),
        scene: scene && { width: scene.width, height: scene.height, nodes: scene.nodes.length },
        svg: svg && { width: svg.getAttribute("width"), height: svg.getAttribute("height"), viewBox: svg.getAttribute("viewBox") },
        rootPainted: root.querySelector('rect[data-source-id="root"]') !== null
      }
    }
    const main = document.querySelector("main")
    const aside = document.querySelector("aside")
    let unknown
    try { await mountTreemap(main, { capacity: 4, nodes: hierarchy }) }
    catch (error) { unknown = error.message }
    const unknownPainted = main.querySelector("svg") !== null
    const emptyHost = document.createElement("div")
    document.body.append(emptyHost)
    const emptyChart = await mountTreemap(emptyHost, { nodes: [], animation: false })
    const empty = emptyHost.querySelectorAll("rect[data-source-id]").length
    const omitted = await mountTreemap(document.createElement("div"), { animation: false })
    const omittedCount = omitted.snapshot() === null ? 0 : -1
    omitted.dispose()
    emptyChart.dispose()
    emptyHost.remove()

    const chart = await mountTreemap(main, { nodes: hierarchy, title: "Leaves", description: "Two leaves", animation: false })
    window.chart = chart
    const initial = read(main, chart)
    let duplicate
    try { chart.push({ id: hierarchy[0].id }) }
    catch (error) { duplicate = error.message }
    const preserved = JSON.stringify(read(main, chart).painted) === JSON.stringify(initial.painted)
    const revision = chart.semanticScene().sourceRevision
    const idle = chart.push([])
    const idleRevision = chart.semanticScene().sourceRevision
    const pushed = chart.push(added)
    const after = read(main, chart)
    const fresh = await mountTreemap(aside, { nodes: [...hierarchy, added], animation: false })
    const rebuilt = read(aside, fresh)
    fresh.dispose()
    return { unknown, unknownPainted, empty, omittedCount, initial, duplicate, preserved, revision, idleKind: idle?.kind ?? null,
      idleRevision, pushedKind: pushed?.kind ?? null, after, rebuilt }
  }, { hierarchy, added })

  assert.equal(result.unknown, "Unknown treemap option capacity")
  assert.equal(result.unknownPainted, false)
  assert.equal(result.empty, 0)
  assert.equal(result.omittedCount, 0)
  assert.equal(result.duplicate, "invalid or duplicate node identity, label or group")
  assert.equal(result.preserved, true)
  assert.equal(result.revision, 0)
  assert.equal(result.idleKind, "treemap")
  assert.equal(result.idleRevision, 0)
  assert.equal(result.pushedKind, "treemap")
  const { initial, after, rebuilt } = result
  assert.equal(initial.scene.width, 600)
  assert.equal(initial.scene.height, 400)
  assert.equal(initial.scene.nodes, 3)
  assert.equal(initial.rootPainted, false)
  assert.deepEqual(initial.painted.map(mark => mark.id), ["A", "B"])
  const areas = Object.fromEntries(initial.leaves.map(leaf => [leaf.id, leaf.width * leaf.height]))
  assert.equal(areas.A, 51324)
  assert.equal(areas.B, 153972)
  assert.equal(areas.B, areas.A * 3)
  assert.equal(initial.page.evidence.component, "treemap")
  assert.equal(initial.page.evidence.scope, "hierarchy leaves")
  assert.equal(initial.page.sourceRevision, 0)
  assert.deepEqual(initial.page.table.rows.map(row => row.id), ["A", "B"])
  for (const leaf of initial.leaves) {
    assert.equal(leaf.shape, "rect")
    const painted = initial.painted.find(mark => mark.id === leaf.id)
    const row = initial.page.table.rows.find(item => item.id === leaf.id)
    const table = initial.table.find(item => item.id === leaf.id)
    assert.deepEqual([painted.x, painted.y, painted.width, painted.height], [leaf.left, leaf.top, leaf.width, leaf.height])
    assert.deepEqual(row.shape, { kind: "rect", x: leaf.left, y: leaf.top, width: leaf.width, height: leaf.height })
    assert.deepEqual(row.cells, [leaf.label, leaf.value])
    assert.deepEqual(table.cells, [leaf.label, String(leaf.value)])
    assert.equal(painted.label, leaf.label + " · " + leaf.value)
  }
  assert.deepEqual(after.painted.map(({ id, x, y, width, height }) => ({ id, x, y, width, height })),
    rebuilt.painted.map(({ id, x, y, width, height }) => ({ id, x, y, width, height })))
  assert.deepEqual(after.page.table.rows.map(row => [row.id, row.cells, row.shape]),
    rebuilt.page.table.rows.map(row => [row.id, row.cells, row.shape]))
  assert.deepEqual(after.painted.map(mark => mark.id).sort(), ["A", "B", "C"])
  assert.equal(after.page.sourceRevision, 1)
  assert.ok(after.leaves.every(leaf => after.painted.some(mark => mark.id === leaf.id &&
    mark.x === leaf.left && mark.y === leaf.top && mark.width === leaf.width && mark.height === leaf.height)))

  const mark = page.locator('main rect[data-source-id="A"]')
  const tip = page.locator("main").getByRole("tooltip")
  const graphic = page.locator("main svg")
  await mark.hover()
  await tip.waitFor()
  assert.equal(await tip.innerText(), "A · 1")
  const wide = await graphic.boundingBox()
  await page.evaluate(() => { document.querySelector("main").style.width = "40vw" })
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  const narrow = await graphic.boundingBox()
  assert.ok(narrow && wide && narrow.width < wide.width, "40vw shrinks the svg below its intrinsic width")
  const box = await mark.boundingBox()
  await page.mouse.move(Math.round(box.x + Math.min(box.width / 2, 12)), Math.round(box.y + Math.min(box.height / 2, 12)))
  await tip.waitFor()
  assert.equal(await tip.innerText(), "A · 1")
  await assertBesideTooltip(mark, tip)
  await page.mouse.move(0, 0)
  await tip.waitFor({ state: "hidden" })
  await mark.focus()
  await tip.waitFor()
  assert.equal(await tip.innerText(), "A · 1")
  await page.keyboard.press("Escape")
  await tip.waitFor({ state: "hidden" })
  assert.equal(await page.getByRole("tooltip").count(), 0)
  const disposed = await page.evaluate(() => {
    window.chart.dispose()
    let message = ""
    try { window.chart.push({ id: "D", parent: "root", label: "D", value: 1 }) }
    catch (error) { message = error.message }
    return { message, svg: document.querySelector("main svg") !== null, keep: document.querySelector("#keep") !== null }
  })
  assert.match(disposed.message, /disposed/)
  assert.equal(disposed.svg, false)
  assert.equal(disposed.keep, true)
  const adaptiveNodes = [{ id: "root" }, ...[110, 92, 70, 41, 1].map((value, i) =>
    ({ id: ["housing", "transit", "schools", "parks", "arts"][i], value, parent: "root" }))]
  for (const renderer of ["canvas", "svg"]) {
    const result = await page.evaluate(async ({ renderer, nodes }) => {
      const { mountTreemap } = await import("@semiotic-experiment/chart-feeds")
      const main = document.querySelector("main")
      main.style.width = "650px"
      const mount = request => mountTreemap(main, request, { renderer })
      const tiling = { mode: "adaptive", searchBudget: 4 }
      for (const bad of [{ tiling: { ...tiling, viewport: { width: 10, height: 10 } } },
        { tiling: { ...tiling, searchBudget: 33 } }, { tiling: { ...tiling, order: "binary" } },
        { tiling, plot: { width: 4096.1, height: 20 } }]) {
        let rejected = false
        try { (await mount(bad)).dispose() } catch { rejected = true }
        if (!rejected) throw Error("Invalid pending policy was accepted")
      }
      const fractional = await mount({ tiling, nodes, plot: { width: 319.6, height: 639.7 } })
      const report = fractional.snapshot().tilingReport
      const page = fractional.semanticScene()
      fractional.dispose()
      const chart = await mount({ tiling, intent: { priorities: ["parts", "separation"] } })
      window.chart = chart
      if (chart.snapshot() !== null) throw Error("Expected pending data")
      const snapshot = chart.push(nodes)
      const rows = chart.semanticScene().table.rows
      const table = [...main.querySelectorAll("tbody tr")].map(row => row.dataset.sourceId)
      const selected = snapshot.candidates[snapshot.ranking.selected]
      return { report, page, table, rows, selected, decision: snapshot.tilingReport }
    }, { renderer, nodes: adaptiveNodes })
    assert.deepEqual(result.report.plot, { width: 320, height: 640 })
    assert.deepEqual(result.report.displayPlot, { width: 319.6, height: 639.7 })
    assert.equal(result.page.evidence.width, 319.6)
    assert.equal(result.decision.selectedPlan, "Windmill 0/5/1")
    assert.deepEqual(result.table, adaptiveNodes.slice(1).map(n => n.id))
    assert.deepEqual(result.rows.map(row => row.id), result.table)
    for (const row of result.rows) {
      const n = result.selected.scene.nodes.find(node => node.id === row.id)
      assert.deepEqual(row.shape, { kind: "rect", x: n.left, y: n.top, width: n.width, height: n.height })
    }
    const surface = page.locator("main " + renderer).first()
    const leaf = result.rows.find(row => row.id === "arts").shape
    for (const width of [650, 380]) {
      await page.evaluate(width => { document.querySelector("main").style.width = width + "px" }, width)
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
      const bounds = await surface.boundingBox()
      const x = bounds.x + (leaf.x + leaf.width / 2) * bounds.width / 600
      const y = bounds.y + (leaf.y + leaf.height / 2) * bounds.height / 400
      await page.mouse.move(x, y)
      await tip.waitFor({ timeout: 3000 })
      assert.equal(await tip.innerText(), "arts · 1")
      const box = await tip.boundingBox()
      assert.ok(box.x >= bounds.x - 1 && box.y >= bounds.y - 1 &&
        box.x + box.width <= bounds.x + bounds.width + 1 && box.y + box.height <= bounds.y + bounds.height + 1)
      assert.ok(x < box.x || x > box.x + box.width || y < box.y || y > box.y + box.height)
      if (renderer === "svg") await assertBesideTooltip(page.locator('main rect[data-source-id="arts"]'), tip)
      await page.mouse.move(0, 0)
      await tip.waitFor({ state: "hidden" })
    }
    const focus = renderer === "svg" ? page.locator('main rect[data-source-id="transit"]') : page.locator('main [tabindex="0"]').first()
    await focus.focus()
    await tip.waitFor({ timeout: 3000 })
    assert.equal(await tip.innerText(), "transit · 92")
    await page.keyboard.press("ArrowRight")
    assert.equal(await tip.innerText(), "schools · 70")
    await page.evaluate(async nodes => {
      const chart = window.chart
      const snapshot = JSON.stringify(chart.snapshot())
      for (const action of [() => chart.push(nodes[1]), () => chart.reset([nodes[1]])]) {
        let failed = false
        try { await action() } catch { failed = true }
        if (!failed || JSON.stringify(chart.snapshot()) !== snapshot) throw Error("Failed transition was not atomic")
      }
      chart.push({ id: "extra", parent: "root", value: 5 })
    }, adaptiveNodes)
    assert.equal(await tip.innerText(), "schools · 70")
    await page.keyboard.press("Escape")
    await tip.waitFor({ state: "hidden" })
    await page.evaluate(async () => {
      document.querySelector("main").style.width = "650px"
      await window.chart.reset([{ id: "root" }, { id: "west", parent: "root" }, { id: "east", parent: "root" }])
    })
    const bounds = await surface.boundingBox()
    const west = renderer === "svg" ? page.locator('main rect[data-source-id="west"]') : focus
    await west.focus()
    await page.mouse.move(bounds.x + 450, bounds.y + 200)
    await tip.waitFor({ timeout: 3000 })
    assert.equal(await tip.innerText(), "east · 1")
    await page.keyboard.press("Escape")
    await tip.waitFor({ state: "hidden", timeout: 3000 })
    await page.evaluate(() => window.chart.update({ theme: "light" }))
    assert.equal(await tip.isVisible(), false, renderer + " reopened a dismissed hover after redraw")
    assert.equal(await page.evaluate(() => window.chart.state().hovered), null)
    for (const [x, name] of [[299, "west"], [300, "east"], [301, "east"]]) {
      await page.mouse.move(bounds.x + x, bounds.y + 200)
      await tip.waitFor({ timeout: 3000 })
      assert.equal(await tip.innerText(), name + " · 1")
    }
    // The west cell has only an outline. The east cell owns the seam but
    // has no visible ink, even where the west stroke would extend over it.
    await page.evaluate(() => window.chart.update({ theme: undefined, styleRules: [
      { when: { field: "id", eq: "west" }, style: { fillOpacity: 0, stroke: "#135579", strokeWidth: 6 } },
      { when: { field: "id", eq: "east" }, style: { fillOpacity: 0 } }
    ] }))
    assert.equal(await tip.isVisible(), false, renderer + " stale hover after restyling")
    for (const x of [450, 300, 150]) {
      await page.mouse.move(bounds.x + x, bounds.y + 200)
      assert.equal(await tip.isVisible(), false, renderer + " unpainted hover at " + x)
      assert.equal(await page.evaluate(() => window.chart.state().hovered), null)
      await page.mouse.click(bounds.x + x, bounds.y + 200)
      assert.equal(await page.evaluate(() => window.chart.state().selected), null)
      assert.equal(await tip.isVisible(), false, renderer + " unpainted click at " + x)
    }
    await page.mouse.move(bounds.x + 299, bounds.y + 200)
    await tip.waitFor({ timeout: 3000 })
    assert.equal(await tip.innerText(), "west · 1")
    await page.mouse.move(0, 0)
    await tip.waitFor({ state: "hidden", timeout: 3000 })
    await page.mouse.click(bounds.x + 299, bounds.y + 200)
    assert.equal(await page.evaluate(() => window.chart.state().selected?.id), "west")
    // Clicking a painted mark may leave keyboard focus on it.
    await page.keyboard.press("Escape")
    await page.mouse.move(0, 0)
    await tip.waitFor({ state: "hidden", timeout: 3000 })
    await page.evaluate(() => window.chart.dispose())
  }
  console.log(browserEngine + " painted treemap leaves A " + areas.A + " and B " + areas.B +
    " square units, kept a rejected push, matched a fresh mount, and checked hover, resize, focus and dismissal.")
}, pkg)
