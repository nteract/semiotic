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
      import { mountTreemap } from "@semiotic-experiment/chart-feeds"
      declare const host: HTMLElement
      const chart = await mountTreemap(host, {
        animation: false,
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
  console.log(browserEngine + " painted treemap leaves A " + areas.A + " and B " + areas.B +
    " square units, kept a rejected push, matched a fresh mount, and checked hover, resize, focus and dismissal.")
}, pkg)
