import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { writeFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { join } from "node:path"
import { withPackedBrowser } from "./packed-browser-consumer.mjs"

const [tarball] = process.argv.slice(2)
assert.ok(tarball, "Expected the installed chart-feeds tarball")
const pkg = "@semiotic-experiment/chart-feeds"
const fixture = JSON.parse(readFileSync(new URL("../fixtures/frames/port-layout.json", import.meta.url), "utf8"))
const nodes = fixture.nodes
const edges = fixture.edges
const depot = {
  nodes: [{ id: "depot", label: "Depot", layer: 2 }],
  edges: [{ id: "to-depot", source: "north", target: "depot", value: 4 }]
}
const combined = { nodes: [...nodes, ...depot.nodes], edges: [...edges, ...depot.edges] }
const nodeFill = [38, 117, 130, 255]
const unit = 32 / 17
const linePath = /^M (-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?) L (-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)$/

function near(actual, expected, label) {
  assert.equal(actual.length, expected.length, label)
  for (let i = 0; i < expected.length; i++) {
    assert.ok(Math.abs(actual[i] - expected[i]) <= 2, label + " " + actual + " vs " + expected)
  }
}

function apart(actual, expected, label) {
  assert.ok(Math.abs(actual - expected) < 1e-6, label + " " + actual + " vs " + expected)
}

function assertBesideLink(canvasBox, tipBox, link, scene) {
  const sx = canvasBox.width / scene.width
  const sy = canvasBox.height / scene.height
  const left = canvasBox.x + link.box.left * sx
  const right = left + link.box.width * sx
  const top = canvasBox.y + link.box.top * sy
  const bottom = top + link.box.height * sy
  const cx = (left + right) / 2
  const cy = (top + bottom) / 2
  const epsilon = 1.5
  const coversCenter = tipBox.x - epsilon <= cx && cx <= tipBox.x + tipBox.width + epsilon &&
    tipBox.y - epsilon <= cy && cy <= tipBox.y + tipBox.height + epsilon
  const contained = tipBox.width > 0 && tipBox.height > 0 &&
    tipBox.x >= canvasBox.x - epsilon && tipBox.x + tipBox.width <= canvasBox.x + canvasBox.width + epsilon &&
    tipBox.y >= canvasBox.y - epsilon && tipBox.y + tipBox.height <= canvasBox.y + canvasBox.height + epsilon
  const alignedX = tipBox.x - epsilon <= cx && cx <= tipBox.x + tipBox.width + epsilon
  const alignedY = tipBox.y - epsilon <= cy && cy <= tipBox.y + tipBox.height + epsilon
  const gap = 24
  const beside = (alignedY && (Math.abs(tipBox.x - right) <= gap || Math.abs(tipBox.x + tipBox.width - left) <= gap)) ||
    (alignedX && (Math.abs(tipBox.y + tipBox.height - top) <= gap || Math.abs(tipBox.y - bottom) <= gap))
  assert.equal(coversCenter, false, "Tooltip covers the link anchor: " + JSON.stringify({ tipBox, cx, cy, link: link.id }))
  assert.ok(contained && beside, "Tooltip must fit the canvas and face a link edge: " + JSON.stringify({ tipBox, left, right, top, bottom, link: link.id }))
}

await withPackedBrowser(tarball, async ({ page, browserEngine, consumer }) => {
  if (browserEngine === "chromium") {
    await writeFile(join(consumer, "consumer.mts"), `
      import { mountSankey } from "@semiotic-experiment/chart-feeds"
      declare const host: HTMLElement
      const chart = await mountSankey(host, {
        nodeLabels: true, orientation: "vertical", edgeColorBy: "target",
        animation: false,
        nodes: ${JSON.stringify(nodes)},
        edges: ${JSON.stringify(edges)}
      })
      const north = chart.semanticScene().table.rows.find(row => row.id === "link:to-north")
      if (!north || north.cells[1] !== 7) throw new Error("to-north value")
      // @ts-expect-error The Rust wire rejects unknown edge fields.
      chart.push({ edges: [{ id: "extra", source: "dispatch", target: "north", value: 1, weight: 1 }] })
      const snapshot = chart.push(${JSON.stringify(depot)})
      if (!snapshot || snapshot.kind !== "sankey") throw new Error("push returns a sankey snapshot")
      chart.dispose()
    `)
    const tsc = createRequire(import.meta.url).resolve("typescript/bin/tsc")
    execFileSync(process.execPath, [tsc, "--strict", "--noEmit", "--target", "es2022", "--module", "nodenext",
      "consumer.mts"], { cwd: consumer, stdio: "inherit" })
  }
  await page.emulateMedia({ reducedMotion: "reduce" })
  const counts = await page.evaluate(async () => {
    const { mountSankey } = await import("@semiotic-experiment/chart-feeds")
    const nodes = [{ id: "a", layer: 0 }, { id: "b", layer: 1 }]
    const edges = [{ id: "ab", source: "a", target: "b", value: 10 },
      ...[1, 2, 3, 4, 5].map(value => ({ id: "back" + value, source: "b", target: "a", value }))]
    const counts = []
    for (const routing of [{}, { maxFullLinks: 0 }, { maxFullLinks: 5 }]) {
      const chart = await mountSankey(document.querySelector("main"), { nodes, edges, routing })
      const report = chart.snapshot()
      counts.push(report.candidates[report.ranking.selected].routing.counts)
      chart.dispose()
    }
    return counts
  })
  assert.deepEqual(counts, [{ full: 4, faded: 1 }, { full: 0, faded: 5 }, { full: 5, faded: 0 }])
  const result = await page.evaluate(async ({ nodes, edges, depot, combined }) => {
    const { mountSankey } = await import("@semiotic-experiment/chart-feeds")
    const linePath = /^M (-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?) L (-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)$/
    function sceneOf(report) {
      return report?.candidates?.[report.ranking?.selected]?.scene ?? report?.scene ?? null
    }
    function sample(canvas, x, y, scene) {
      const px = Math.min(canvas.width - 1, Math.max(0, Math.round(x / scene.width * canvas.width)))
      const py = Math.min(canvas.height - 1, Math.max(0, Math.round(y / scene.height * canvas.height)))
      const pixel = canvas.getContext("2d").getImageData(px, py, 1, 1).data
      return [pixel[0], pixel[1], pixel[2], pixel[3]]
    }
    function ink(pixel) {
      return pixel[3] > 128 && Math.abs(pixel[0] - 130) <= 12 && Math.abs(pixel[1] - 157) <= 12 && Math.abs(pixel[2] - 161) <= 12
    }
    function parseLink(edge) {
      const match = typeof edge.path === "string" ? linePath.exec(edge.path) : null
      if (!match) return null
      const x1 = Number(match[1]), y1 = Number(match[2]), x2 = Number(match[3]), y2 = Number(match[4])
      const x = (x1 + x2) / 2, y = (y1 + y2) / 2, half = edge.width / 2
      return {
        id: edge.id, source: edge.source, target: edge.target, value: edge.value, width: edge.width, path: edge.path,
        x1, y1, x2, y2, x, y,
        box: { left: x - half, top: y - half, width: edge.width, height: edge.width }
      }
    }
    function readScene(report) {
      const scene = sceneOf(report)
      const raw = (scene?.edges ?? []).map(edge => ({
        id: edge.id, shape: edge.shape, path: edge.path ?? null, side: edge.side ?? null,
        fade: edge.fade ?? null, part: edge.part ?? null, width: edge.width, value: edge.value
      }))
      const links = []
      for (const edge of scene?.edges ?? []) {
        if (edge.shape !== "line" || edge.side != null || edge.fade != null || edge.part != null) continue
        const link = parseLink(edge)
        if (!link) return { scene, nodes: [], links: [], raw, unparsed: edge.path ?? null }
        links.push(link)
      }
      const sceneNodes = (scene?.nodes ?? []).map(node => ({
        id: node.id, label: node.label, value: node.value, shape: node.shape,
        left: node.left, top: node.top, width: node.width, height: node.height,
        x: node.left + node.width / 2, y: node.top + node.height / 2
      }))
      return { scene, nodes: sceneNodes, links, raw, unparsed: null }
    }
    function thickness(canvas, link, scene) {
      const dx = link.x2 - link.x1, dy = link.y2 - link.y1
      const len = Math.hypot(dx, dy) || 1
      const px = -dy / len, py = dx / len
      const step = 0.25
      const at = t => sample(canvas, link.x + px * t, link.y + py * t, scene)
      const center = at(0)
      if (!ink(center)) return { span: 0, center }
      let lo = 0, hi = 0
      while (lo > -80 && ink(at(lo - step))) lo -= step
      while (hi < 80 && ink(at(hi + step))) hi += step
      return { span: hi - lo, center }
    }
    function read(host, chart) {
      const root = host.querySelector("[data-sankey]")
      const parsed = readScene(chart.snapshot())
      const canvas = root?.querySelector("canvas")
      const scene = parsed.scene
      const measured = {}
      if (canvas && scene && !parsed.unparsed) {
        for (const link of parsed.links) measured[link.id] = thickness(canvas, link, scene)
      }
      return {
        ...parsed,
        measured,
        table: [...(root?.querySelectorAll("tbody tr") ?? [])].map(row => ({
          id: row.dataset.sourceId,
          cells: [...row.cells].map(cell => cell.textContent)
        })),
        headers: [...(root?.querySelectorAll("thead th") ?? [])].map(cell => cell.textContent),
        page: chart.semanticScene(),
        summary: root?.querySelector("p")?.textContent ?? "",
        sceneSize: scene && { width: scene.width, height: scene.height },
        canvasSize: canvas && { width: canvas.width, height: canvas.height, styleWidth: canvas.style.width },
        pixels: canvas && scene && parsed.nodes.some(node => node.id === "dispatch") ? {
          node: sample(canvas, parsed.nodes.find(node => node.id === "dispatch").x, parsed.nodes.find(node => node.id === "dispatch").y, scene),
          clear: sample(canvas, 2, 2, scene)
        } : null,
        marks: root ? {
          circles: root.querySelectorAll("circle").length,
          paths: root.querySelectorAll("path").length,
          svgs: root.querySelectorAll("svg").length,
          canvas: root.querySelectorAll("canvas").length,
          hidden: canvas?.getAttribute("aria-hidden") ?? null,
          stops: [...root.querySelectorAll("[tabindex]")].map(node => node.tabIndex)
        } : null
      }
    }
    const main = document.querySelector("main")
    const aside = document.querySelector("aside")
    let unknown
    try { await mountSankey(main, { orientation: "radial", nodes, edges }) }
    catch (error) { unknown = error.message }
    const unknownPainted = main.querySelector("canvas") !== null
    const empty = await mountSankey(aside, { nodes: [], animation: false })
    const emptyPage = empty.semanticScene()
    const emptySummary = aside.querySelector("[data-sankey] p")?.textContent ?? ""
    const emptyPainted = aside.querySelector("canvas") !== null
    empty.push({ nodes, edges })
    const filled = read(aside, empty)
    empty.dispose()
    const fromData = await mountSankey(document.createElement("div"), { data: { nodes, edges }, animation: false })
    const dataScene = readScene(fromData.snapshot())
    fromData.dispose()
    const chart = await mountSankey(main, {
      nodes, edges, title: "Dispatch flows", description: "Forward flows", animation: false
    })
    window.chart = chart
    const initial = read(main, chart)
    return {
      unknown, unknownPainted, emptyPainted, emptySummary,
      emptyRows: emptyPage.table.totalRows, emptyStatus: emptyPage.evidence.status, emptyComponent: emptyPage.evidence.component,
      filledNodes: filled.nodes, filledLinks: filled.links, filledUnparsed: filled.unparsed,
      dataNodes: dataScene.nodes, dataLinks: dataScene.links, dataUnparsed: dataScene.unparsed,
      initial
    }
  }, { nodes, edges, depot, combined })

  assert.equal(result.unknown, "Invalid sankey orientation")
  assert.equal(result.unknownPainted, false)
  assert.equal(result.emptyPainted, true)
  assert.equal(result.emptyRows, 0)
  assert.equal(result.emptyStatus, "empty")
  assert.equal(result.emptyComponent, "sankey")
  assert.equal(result.emptySummary, "0 nodes, 0 links")
  assert.equal(result.filledUnparsed, null, "Unparsed path after an empty mount: " + JSON.stringify(result.filledLinks))
  assert.equal(result.dataUnparsed, null)
  const shared = await page.evaluate(async () => {
    const { mountSankey } = await import("@semiotic-experiment/chart-feeds")
    const host = document.querySelector("aside")
    const chart = await mountSankey(host, { nodes: [{ id: "A", layer: 0 }, { id: "B", layer: 1 }],
      edges: [{ id: "A", source: "A", target: "B", value: 7 }] })
    window.sharedSankey = chart
    const report = chart.snapshot()
    const scene = report.candidates?.[report.ranking?.selected]?.scene ?? report.scene
    const box = host.querySelector("canvas").getBoundingClientRect()
    return {
      ids: chart.semanticScene().table.rows.map(row => row.id).sort(),
      table: [...host.querySelectorAll("tbody tr")].map(row => row.dataset.sourceId).sort(),
      centers: scene.nodes.map(node => [box.left + node.x * box.width / scene.width, box.top + node.y * box.height / scene.height])
    }
  })
  const sharedTip = page.locator("aside").getByRole("tooltip")
  for (const [index, point] of shared.centers.entries()) {
    await page.mouse.move(...point)
    await sharedTip.waitFor()
    assert.equal(await sharedTip.innerText(), (index === 0 ? "A" : "B") + " · 7")
  }
  assert.deepEqual(shared.ids, ["link:A", "node:A", "node:B"])
  assert.deepEqual(shared.table, shared.ids)
  await page.mouse.move((shared.centers[0][0] + shared.centers[1][0]) / 2, shared.centers[0][1])
  await sharedTip.waitFor()
  assert.equal(await sharedTip.innerText(), "A · A → B · 7")
  await page.evaluate(() => window.sharedSankey.push({ id: "C", layer: 1 }))
  assert.equal(await sharedTip.innerText(), "A · A → B · 7")
  await page.evaluate(() => window.sharedSankey.dispose())

  const vertical = await page.evaluate(async () => {
    const { mountSankey } = await import("@semiotic-experiment/chart-feeds")
    const host = document.querySelector("aside")
    const chart = await mountSankey(host, { orientation: "vertical", nodeLabels: true,
      theme: "light", edgeColorBy: "target", plot: { width: 240, height: 280 },
      styleRules: [{ when: { field: "id", eq: "node:In" }, style: { dataState: "projected" } }],
      edgeStyleBy: { projected: "source" },
      nodes: [{ id: "In", layer: 0 }, { id: "Out", layer: 1 }],
      edges: [{ id: "send", source: "In", target: "Out", value: 7 }] })
    window.vertical = chart
    return Object.fromEntries(chart.semanticScene().table.rows.map(row => [row.id, row.shape]))
  })
  assert.ok(vertical["node:Out"].y > vertical["node:In"].y)
  const verticalCanvas = page.locator("aside canvas")
  for (const width of [240, 160]) {
    await verticalCanvas.evaluate((canvas, w) => { canvas.style.width = w + "px" }, width)
    const box = await verticalCanvas.boundingBox()
    const edge = vertical["link:send"]
    const x = box.x + (edge.x + edge.width / 2) * box.width / 240
    const y = box.y + (edge.y + edge.height / 2) * box.height / 280
    await page.mouse.move(x, y)
    await sharedTip.waitFor()
    assert.equal(await sharedTip.innerText(), "send · In → Out · 7")
    const anchor = await sharedTip.boundingBox()
    assert.ok(Math.abs(anchor.x + anchor.width / 2 - x) < 30)
    await page.mouse.move(0, 0)
    await sharedTip.waitFor({ state: "hidden" })
  }
  await page.evaluate(() => window.vertical.dispose())

  const { initial } = result
  assert.equal(initial.unparsed, null, "Unparsed forward path: " + JSON.stringify(initial.raw))
  assert.equal(initial.sceneSize.width, 500)
  assert.equal(initial.sceneSize.height, initial.page.evidence.height)
  assert.equal(initial.page.evidence.width, initial.sceneSize.width)
  assert.equal(initial.summary, "5 nodes, 4 links")
  assert.deepEqual(initial.marks, { circles: 0, paths: 0, svgs: 0, canvas: 1, hidden: "true", stops: [0, ...initial.table.map((_, i) => i ? -1 : 0)] })
  assert.equal(initial.nodes.length, 5)
  assert.equal(initial.links.length, 4, "Forward links: " + JSON.stringify(initial.raw))
  for (const node of initial.nodes) {
    assert.equal(node.shape, "rect")
    apart(node.width, 14, node.id + " width")
  }
  const dispatch = initial.nodes.find(node => node.id === "dispatch")
  apart(dispatch.height, 32, "dispatch height")
  apart(dispatch.value, 17, "dispatch value")
  for (const edge of edges) {
    const link = initial.links.find(item => item.id === edge.id)
    assert.ok(link, edge.id)
    assert.equal(link.source, edge.source)
    assert.equal(link.target, edge.target)
    assert.equal(link.value, edge.value)
    apart(link.width / link.value, unit, edge.id + " scene width")
    const row = initial.page.table.rows.find(item => item.id === "link:" + edge.id)
    const table = initial.table.find(item => item.id === "link:" + edge.id)
    const label = edge.id + " · " + edge.source + " → " + edge.target
    assert.deepEqual(row.cells, [label, edge.value])
    assert.deepEqual(table.cells, [label, String(edge.value)])
    assert.deepEqual(row.shape, { kind: "rect", x: link.box.left, y: link.box.top, width: link.box.width, height: link.box.height })
    const measured = initial.measured[edge.id]
    assert.ok(measured.span > 0, edge.id + " center pixel " + measured.center)
    assert.ok(Math.abs(measured.span - link.width) < 3, edge.id + " painted " + measured.span + " vs scene " + link.width)
  }
  const north = initial.links.find(link => link.id === "to-north")
  const south = initial.links.find(link => link.id === "to-south")
  apart(north.width / south.width, 7 / 2, "scene width ratio")
  const paintedRatio = initial.measured["to-north"].span / initial.measured["to-south"].span
  assert.ok(Math.abs(paintedRatio - 3.5) < 0.75, "painted width ratio " + paintedRatio)
  near(initial.pixels.node, nodeFill, "dispatch fill")
  near(initial.pixels.clear, [0, 0, 0, 0], "empty corner")
  assert.deepEqual(initial.headers, ["Mark", "Value"])
  assert.equal(initial.page.evidence.component, "sankey")
  assert.equal(initial.page.evidence.frameType, "network")
  assert.equal(initial.page.evidence.scope, "forward flows")
  assert.equal(initial.page.evidence.basis, "layout")
  assert.equal(initial.page.sourceRevision, 0)
  assert.deepEqual(initial.page.table.columns, ["Mark", "Value"])
  assert.equal(initial.canvasSize.styleWidth, initial.sceneSize.width + "px")
  const geometry = value => JSON.stringify({
    nodes: value.nodes.map(({ id, left, top, width, height, value: flow }) => ({ id, left, top, width, height, value: flow })),
    links: value.links.map(({ id, source, target, value: flow, width, path }) => ({ id, source, target, value: flow, width, path }))
  })
  assert.equal(geometry({ nodes: result.dataNodes, links: result.dataLinks }), geometry(initial))
  assert.equal(geometry({ nodes: result.filledNodes, links: result.filledLinks }), geometry(initial))

  const tip = page.locator("main").getByRole("tooltip")
  async function hover(link, scene) {
    const box = await page.locator("main canvas").boundingBox()
    assert.ok(box, "canvas is painted")
    await page.mouse.move(box.x + link.x / scene.width * box.width, box.y + link.y / scene.height * box.height)
    await tip.waitFor()
    assert.equal(await tip.innerText(), link.id + " · " + link.source + " → " + link.target + " · " + link.value)
    const described = await page.getByRole("group", { name: "Dispatch flows" }).getAttribute("aria-describedby")
    assert.equal(described, await tip.getAttribute("id"))
    return { canvas: box, tip: await tip.boundingBox() }
  }
  for (const link of initial.links) {
    const placed = await hover(link, initial.sceneSize)
    assertBesideLink(placed.canvas, placed.tip, link, initial.sceneSize)
  }
  const nodeBox = await page.locator("main canvas").boundingBox()
  await page.mouse.move(
    nodeBox.x + dispatch.x / initial.sceneSize.width * nodeBox.width,
    nodeBox.y + dispatch.y / initial.sceneSize.height * nodeBox.height
  )
  await tip.waitFor()
  assert.equal(await tip.innerText(), "Dispatch · 17")
  await page.mouse.move(0, 0)
  await tip.waitFor({ state: "hidden" })
  const northRow = initial.page.table.rows.find(row => row.id === "link:to-north")
  await page.getByRole("group", { name: "Dispatch flows" }).focus()
  await page.keyboard.press("Home")
  await tip.waitFor()
  for (let step = 0; step < northRow.rowIndex; step++) await page.keyboard.press("ArrowRight")
  assert.equal(await tip.innerText(), "to-north · dispatch → north · 7")
  const keyedCanvas = await page.locator("main canvas").boundingBox()
  const keyedTip = await tip.boundingBox()
  assertBesideLink(keyedCanvas, keyedTip, north, initial.sceneSize)
  const rightIndex = northRow.navigation.right ?? northRow.rowIndex
  const rightRow = initial.page.table.rows.find(row => row.rowIndex === rightIndex)
  await page.keyboard.press("Shift+ArrowRight")
  assert.equal(await tip.innerText(), rightRow.cells[0] + " · " + rightRow.cells[1])
  await page.keyboard.press("Escape")
  await tip.waitFor({ state: "hidden" })
  assert.equal(await page.getByRole("tooltip").count(), 0)

  const updated = await page.evaluate(async ({ depot, combined }) => {
    const { mountSankey } = await import("@semiotic-experiment/chart-feeds")
    const chart = window.chart
    const before = JSON.stringify(chart.snapshot())
    const revision = chart.semanticScene().sourceRevision
    let duplicate
    try { chart.push({ edges: [{ id: "to-north", source: "dispatch", target: "north", value: 7 }] }) }
    catch (error) { duplicate = error.message }
    const preserved = JSON.stringify(chart.snapshot()) === before
    const keptRevision = chart.semanticScene().sourceRevision
    const idle = chart.push([])
    const idleRevision = chart.semanticScene().sourceRevision
    const pushed = chart.push(depot)
    const after = chart.semanticScene()
    const scene = pushed?.candidates?.[pushed.ranking?.selected]?.scene ?? pushed?.scene
    const northEdge = (scene?.edges ?? []).find(edge => edge.id === "to-north")
    const canvas = document.querySelector("main [data-sankey] canvas")
    const fresh = await mountSankey(document.querySelector("aside"), { ...combined, animation: false })
    const freshSnapshot = fresh.snapshot()
    const matched = JSON.stringify(freshSnapshot) === JSON.stringify(pushed)
    const freshScene = fresh.semanticScene()
    fresh.dispose()
    return {
      duplicate, preserved, revision, keptRevision,
      idleKind: idle?.kind ?? null, idleRevision, pushedKind: pushed?.kind ?? null,
      afterRevision: after.sourceRevision,
      north: northEdge && { value: northEdge.value, width: northEdge.width, source: northEdge.source, target: northEdge.target },
      sceneSize: scene && { width: scene.width, height: scene.height },
      canvasSize: canvas && { width: canvas.width, height: canvas.height, styleWidth: canvas.style.width },
      summary: document.querySelector("main [data-sankey] p")?.textContent ?? "",
      matched,
      rows: after.table.rows.map(row => [row.id, row.cells]),
      freshRows: freshScene.table.rows.map(row => [row.id, row.cells])
    }
  }, { depot, combined })

  assert.match(updated.duplicate, /invalid or duplicate edge id/)
  assert.equal(updated.preserved, true)
  assert.equal(updated.revision, 0)
  assert.equal(updated.keptRevision, 0)
  assert.equal(updated.idleKind, "sankey")
  assert.equal(updated.idleRevision, 0)
  assert.equal(updated.pushedKind, "sankey")
  assert.equal(updated.afterRevision, 1)
  assert.equal(updated.north.value, 7)
  assert.equal(updated.north.source, "dispatch")
  assert.equal(updated.north.target, "north")
  apart(updated.north.width, north.width, "to-north width after the depot push")
  assert.ok(updated.sceneSize.width > initial.sceneSize.width, "a third column widens the scene")
  assert.equal(updated.canvasSize.styleWidth, updated.sceneSize.width + "px")
  assert.ok(updated.canvasSize.width > initial.canvasSize.width, "the bitmap follows the wider scene")
  assert.equal(updated.summary, "6 nodes, 5 links")
  assert.equal(updated.matched, true)
  assert.deepEqual(updated.rows, updated.freshRows)
  const depotRow = updated.rows.find(row => row[0] === "link:to-depot")
  assert.deepEqual(depotRow[1], ["to-depot · north → depot", 4])

  const moved = await page.evaluate(() => {
    const chart = window.chart
    const scene = chart.snapshot().candidates?.[chart.snapshot().ranking?.selected]?.scene ?? chart.snapshot().scene
    const edge = scene.edges.find(item => item.id === "to-north")
    const match = /^M (-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?) L (-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)$/.exec(edge.path)
    const x1 = Number(match[1]), y1 = Number(match[2]), x2 = Number(match[3]), y2 = Number(match[4])
    const x = (x1 + x2) / 2, y = (y1 + y2) / 2, half = edge.width / 2
    return {
      scene: { width: scene.width, height: scene.height },
      link: { id: edge.id, source: edge.source, target: edge.target, value: edge.value, x, y,
        box: { left: x - half, top: y - half, width: edge.width, height: edge.width } }
    }
  })
  const wide = await hover(moved.link, moved.scene)
  assertBesideLink(wide.canvas, wide.tip, moved.link, moved.scene)
  await page.evaluate(() => { document.querySelector("main").style.width = "420px" })
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  const narrow = await hover(moved.link, moved.scene)
  assert.ok(narrow.canvas.width < wide.canvas.width - 20, "420px shrinks the canvas below its intrinsic width")
  assertBesideLink(narrow.canvas, narrow.tip, moved.link, moved.scene)

  const disposed = await page.evaluate(() => {
    window.chart.dispose()
    let message = ""
    try { window.chart.push({ nodes: [{ id: "later", label: "Later", layer: 3 }] }) }
    catch (error) { message = error.message }
    return {
      message,
      canvas: document.querySelector("main [data-sankey]") !== null,
      keep: document.querySelector("#keep") !== null
    }
  })
  assert.match(disposed.message, /disposed/)
  assert.equal(disposed.canvas, false)
  assert.equal(disposed.keep, true)
  console.log(browserEngine + " painted forward Sankey links at " + unit.toFixed(4) +
    " per unit of value, kept a rejected edge, widened the scene for a new column, and checked hover, resize, keys and dismissal.")
}, pkg, [], { deviceScaleFactor: 2 })
