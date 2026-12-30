import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { writeFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { join } from "node:path"
import { checkNetworkCursor } from "./check-network-cursor.mjs"
import { withPackedBrowser } from "./packed-browser-consumer.mjs"

const [tarball] = process.argv.slice(2)
assert.ok(tarball, "Expected the installed chart-feeds tarball")
const pkg = "@semiotic-experiment/chart-feeds"
const hierarchy = [
  { id: "root", label: "All" },
  { id: "A", parent: "root", label: "A" },
  { id: "B", parent: "root", label: "B" }
]
const added = { id: "C", parent: "root", label: "C" }
const nodeFill = [38, 117, 130, 255]
const edgeStroke = [130, 157, 161, 255]

function near(actual, expected, label) {
  assert.equal(actual.length, expected.length, label)
  for (let i = 0; i < expected.length; i++) {
    assert.ok(Math.abs(actual[i] - expected[i]) <= 2, label + " " + actual + " vs " + expected)
  }
}

function branchPixel(actual, expected, label) {
  assert.ok(actual[3] > 128, label + " alpha " + actual[3])
  for (let i = 0; i < 3; i++) {
    assert.ok(Math.abs(actual[i] - expected[i]) <= 2, label + " " + actual + " vs " + expected)
  }
}

function geometry(nodes, edges, rings) {
  return {
    nodes: nodes.map(({ id, x, y, r }) => ({ id, x, y, r })).sort((a, b) => a.id < b.id ? -1 : 1),
    edges: edges.map(({ source, target, x1, y1, x2, y2 }) => ({ source, target, x1, y1, x2, y2 }))
      .sort((a, b) => (a.source + a.target) < (b.source + b.target) ? -1 : 1),
    rings: rings.map(({ parent, x, y, r }) => ({ parent, x, y, r }))
      .sort((a, b) => String(a.parent) < String(b.parent) ? -1 : 1)
  }
}

function apart(actual, expected, label) {
  assert.ok(Math.abs(actual - expected) < 0.05, label + " " + actual + " vs " + expected)
}

function assertBesideNode(canvasBox, tipBox, node) {
  const sx = canvasBox.width / 600
  const sy = canvasBox.height / 400
  const left = canvasBox.x + (node.x - node.r) * sx
  const right = canvasBox.x + (node.x + node.r) * sx
  const top = canvasBox.y + (node.y - node.r) * sy
  const bottom = canvasBox.y + (node.y + node.r) * sy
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
  assert.equal(coversCenter, false, "Tooltip covers the node center: " + JSON.stringify({ tipBox, cx, cy }))
  assert.ok(contained && beside, "Tooltip must fit the canvas and face a node edge: " + JSON.stringify({ tipBox, left, right, top, bottom }))
}

await withPackedBrowser(tarball, async ({ page, browserEngine, consumer }) => {
  if (browserEngine === "chromium") {
    await writeFile(join(consumer, "consumer.mts"), `
      import { mountOrbit } from "@semiotic-experiment/chart-feeds"
      declare const host: HTMLElement
      const chart = await mountOrbit(host, {
        nodeLabels: true, colorByDepth: true,
        animation: false,
        nodes: [
          { id: "root", label: "All" },
          { id: "A", parent: "root", label: "A" },
          { id: "B", parent: "root", label: "B" }
        ]
      })
      // @ts-expect-error The Rust wire rejects unknown node fields.
      chart.push({ id: "D", weight: 2 })
      const snapshot = chart.push({ id: "C", parent: "root", label: "C" })
      if (!snapshot || snapshot.kind !== "orbit") throw new Error("push returns an orbit snapshot")
      chart.dispose()
    `)
    const tsc = createRequire(import.meta.url).resolve("typescript/bin/tsc")
    execFileSync(process.execPath, [tsc, "--strict", "--noEmit", "--target", "es2022", "--module", "nodenext",
      "consumer.mts"], { cwd: consumer, stdio: "inherit" })
  }
  await page.emulateMedia({ reducedMotion: "reduce" })
  const result = await page.evaluate(async ({ hierarchy, added }) => {
    const { mountOrbit } = await import("@semiotic-experiment/chart-feeds")
    const linePath = /^M(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?) L(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/
    function sceneOf(report) {
      return report?.candidates?.[report.ranking?.selected]?.scene ?? report?.scene ?? null
    }
    function readScene(report) {
      const scene = sceneOf(report)
      const nodes = (scene?.nodes ?? []).filter(node => node.shape === "circle").map(node => ({
        id: node.id, label: node.label, value: node.value, parent: node.parent ?? null,
        x: node.x, y: node.y, r: node.r
      }))
      const edges = []
      for (const edge of scene?.edges ?? []) {
        const match = linePath.exec(edge.path ?? "")
        if (edge.shape === "line" && match) edges.push({
          id: edge.id, source: edge.source, target: edge.target,
          x1: Number(match[1]), y1: Number(match[2]), x2: Number(match[3]), y2: Number(match[4])
        })
      }
      const rings = (scene?.guides ?? []).filter(guide => guide.kind === "ring").map(guide => ({
        parent: guide.parent ?? null, x: guide.x, y: guide.y, r: guide.r
      }))
      return { scene, nodes, edges, rings, edgeCount: scene?.edges?.length ?? 0 }
    }
    function sample(canvas, x, y) {
      const px = Math.min(canvas.width - 1, Math.max(0, Math.round(x / 600 * canvas.width)))
      const py = Math.min(canvas.height - 1, Math.max(0, Math.round(y / 400 * canvas.height)))
      const pixel = canvas.getContext("2d").getImageData(px, py, 1, 1).data
      return [pixel[0], pixel[1], pixel[2], pixel[3]]
    }
    function ringSample(canvas, x, y) {
      let best = sample(canvas, x, y)
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const pixel = sample(canvas, x + dx, y + dy)
          if (pixel[3] > best[3]) best = pixel
        }
      }
      return best
    }
    function read(host, chart) {
      const root = host.querySelector("[data-orbit]")
      const parsed = readScene(chart.snapshot())
      const canvas = root.querySelector("canvas")
      return {
        ...parsed,
        table: [...root.querySelectorAll("tbody tr")].map(row => ({
          id: row.dataset.sourceId,
          cells: [...row.cells].map(cell => cell.textContent)
        })),
        page: chart.semanticScene(),
        summary: root.querySelector("p")?.textContent ?? "",
        sceneSize: parsed.scene && { width: parsed.scene.width, height: parsed.scene.height, nodes: parsed.scene.nodes.length },
        marks: {
          circles: root.querySelectorAll("circle").length,
          svgs: root.querySelectorAll("svg").length,
          canvas: root.querySelectorAll("canvas").length,
          hidden: canvas?.getAttribute("aria-hidden") ?? null,
          stops: [...root.querySelectorAll("[tabindex]")].map(node => node.tabIndex)
        }
      }
    }
    for (const request of [{}, { nodes: [] }]) {
      const empty = await mountOrbit(document.querySelector("aside"), { ...request, animation: false })
      const reading = empty.semanticScene(7, 1)
      if (reading.table.totalRows !== 0 || reading.table.offset !== 0 || reading.evidence.component !== "orbit" ||
          reading.evidence.status !== "empty") throw Error("An empty mount must expose an empty orbit page")
      empty.push({ id: "first", label: "First", value: 2 })
      const row = empty.semanticScene().table.rows[0]
      const alone = readScene(empty.snapshot())
      if (row.id !== "first" || row.shape.radius !== 7 || row.shape.x !== 300 || row.shape.y !== 200 ||
          alone.edges.length !== 0 || alone.rings.length !== 0)
        throw Error("A lone node must sit at the orbit center with no ring")
      empty.dispose()
    }
    const main = document.querySelector("main")
    const aside = document.querySelector("aside")
    let unknown
    try { await mountOrbit(main, { capacity: 4, nodes: hierarchy }) }
    catch (error) { unknown = error.message }
    let rotation
    try { await mountOrbit(main, { rotation: { degreesPerSecond: Infinity }, nodes: hierarchy }) }
    catch (error) { rotation = error.message }
    const unknownPainted = main.querySelector("canvas") !== null
    const fromData = await mountOrbit(document.createElement("div"), { data: hierarchy, animation: false })
    const dataScene = readScene(fromData.snapshot())
    fromData.dispose()

    const chart = await mountOrbit(main, {
      nodes: hierarchy, title: "Hierarchy", description: "Two leaves", animation: false
    })
    window.chart = chart
    const initial = read(main, chart)
    const canvas = main.querySelector("canvas")
    const root = initial.nodes.find(node => node.id === "root")
    const ring = initial.rings[0]
    const pixels = {
      node: sample(canvas, root.x, root.y),
      ring: ringSample(canvas, root.x, root.y - ring.r),
      clear: sample(canvas, 2, 2)
    }
    let duplicate
    try { chart.push({ id: hierarchy[0].id }) }
    catch (error) { duplicate = error.message }
    const kept = readScene(chart.snapshot())
    const preserved = JSON.stringify(kept.nodes) === JSON.stringify(initial.nodes) &&
      JSON.stringify(kept.edges) === JSON.stringify(initial.edges) &&
      JSON.stringify(kept.rings) === JSON.stringify(initial.rings)
    const revision = chart.semanticScene().sourceRevision
    const idle = chart.push([])
    const idleRevision = chart.semanticScene().sourceRevision
    const pushed = chart.push(added)
    const after = read(main, chart)
    const fresh = await mountOrbit(aside, { nodes: [...hierarchy, added], animation: false })
    const rebuilt = read(aside, fresh)
    fresh.dispose()
    return { unknown, rotation, unknownPainted, dataNodes: dataScene.nodes, dataEdges: dataScene.edges, dataRings: dataScene.rings,
      initial, pixels, duplicate, preserved, revision,
      idleKind: idle?.kind ?? null, idleRevision, pushedKind: pushed?.kind ?? null, after, rebuilt }
  }, { hierarchy, added })

  assert.equal(result.unknown, "Unknown orbit option capacity")
  assert.equal(result.rotation, "Invalid orbit rotation")
  assert.equal(result.unknownPainted, false)
  assert.equal(result.duplicate, "invalid or duplicate node identity, label or group")
  assert.equal(result.preserved, true)
  assert.equal(result.revision, 0)
  assert.equal(result.idleKind, "orbit")
  assert.equal(result.idleRevision, 0)
  assert.equal(result.pushedKind, "orbit")
  near(result.pixels.node, nodeFill, "node center")
  branchPixel(result.pixels.ring, edgeStroke, "parent ring")
  near(result.pixels.clear, [0, 0, 0, 0], "empty corner")

  const { initial, after, rebuilt } = result
  assert.deepEqual(geometry(result.dataNodes, result.dataEdges, result.dataRings), geometry(initial.nodes, initial.edges, initial.rings))
  assert.equal(initial.sceneSize.width, 600)
  assert.equal(initial.sceneSize.height, 400)
  assert.equal(initial.sceneSize.nodes, 3)
  assert.equal(initial.summary, "3 nodes")
  assert.deepEqual(initial.marks, { circles: 0, svgs: 0, canvas: 1, hidden: "true", stops: [0, ...initial.table.map((_, i) => i ? -1 : 0)] })
  assert.equal(initial.edgeCount, initial.edges.length)
  const byId = Object.fromEntries(initial.nodes.map(node => [node.id, node]))
  assert.equal(byId.root.x, 300)
  assert.equal(byId.root.y, 200)
  assert.equal(byId.root.r, 7)
  assert.equal(byId.root.value, 2)
  assert.equal(byId.A.r, 7)
  assert.equal(byId.B.r, 7)
  assert.equal(byId.A.value, 1)
  assert.equal(byId.B.value, 1)
  apart(Math.hypot(byId.A.x - byId.root.x, byId.A.y - byId.root.y), 110, "leaf A ring radius")
  apart(Math.hypot(byId.B.x - byId.root.x, byId.B.y - byId.root.y), 110, "leaf B ring radius")
  apart((byId.A.x + byId.B.x) / 2, byId.root.x, "opposite leaves share the root x")
  apart((byId.A.y + byId.B.y) / 2, byId.root.y, "opposite leaves share the root y")
  assert.equal(initial.rings.length, 1)
  assert.equal(initial.rings[0].parent, "root")
  assert.equal(initial.rings[0].x, 300)
  assert.equal(initial.rings[0].y, 200)
  assert.equal(initial.rings[0].r, 110)
  assert.equal(initial.edges.length, 2)
  for (const edge of initial.edges) {
    const source = byId[edge.source]
    const target = byId[edge.target]
    assert.equal(edge.source, "root")
    assert.deepEqual([edge.x1, edge.y1, edge.x2, edge.y2], [source.x, source.y, target.x, target.y])
  }
  assert.equal(initial.page.evidence.component, "orbit")
  assert.equal(initial.page.evidence.frameType, "network")
  assert.equal(initial.page.evidence.scope, "node anchors")
  assert.equal(initial.page.evidence.basis, "layout")
  assert.equal(initial.page.sourceRevision, 0)
  assert.deepEqual(initial.page.table.columns, ["Node", "Value"])
  for (const node of initial.nodes) {
    const row = initial.page.table.rows.find(item => item.id === node.id)
    const table = initial.table.find(item => item.id === node.id)
    assert.deepEqual(row.shape, { kind: "point", x: node.x, y: node.y, radius: node.r })
    assert.deepEqual(row.cells, [node.label, node.value])
    assert.deepEqual(table.cells, [node.label, String(node.value)])
  }
  assert.deepEqual(geometry(after.nodes, after.edges, after.rings), geometry(rebuilt.nodes, rebuilt.edges, rebuilt.rings))
  assert.deepEqual(after.page.table.rows.map(row => [row.id, row.cells, row.shape]),
    rebuilt.page.table.rows.map(row => [row.id, row.cells, row.shape]))
  assert.deepEqual(after.nodes.map(node => node.id).sort(), ["A", "B", "C", "root"])
  assert.equal(after.edges.length, 3)
  assert.equal(after.rings.length, 1)
  assert.equal(after.page.sourceRevision, 1)
  assert.equal(after.summary, "4 nodes")

  const tip = page.locator("main").getByRole("tooltip")
  const leaf = after.nodes.find(node => node.id === "A")
  async function hover(node) {
    const box = await page.locator("main canvas").boundingBox()
    assert.ok(box, "canvas is painted")
    await page.mouse.move(box.x + node.x / 600 * box.width, box.y + node.y / 400 * box.height)
    await tip.waitFor()
    assert.equal(await tip.innerText(), node.label + " · " + node.value)
    const described = await page.getByRole("group", { name: "Hierarchy" }).getAttribute("aria-describedby")
    assert.equal(described, await tip.getAttribute("id"))
    return { canvas: box, tip: await tip.boundingBox() }
  }
  const wide = await hover(leaf)
  assertBesideNode(wide.canvas, wide.tip, leaf)
  await page.evaluate(() => { document.querySelector("main").style.width = "40vw" })
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  const narrow = await hover(leaf)
  assert.ok(narrow.canvas.width < wide.canvas.width - 20, "40vw shrinks the canvas below its intrinsic width")
  assertBesideNode(narrow.canvas, narrow.tip, leaf)
  await page.mouse.move(0, 0)
  await tip.waitFor({ state: "hidden" })
  await page.getByRole("group", { name: "Hierarchy" }).focus()
  await page.keyboard.press("ArrowRight")
  await tip.waitFor()
  assert.equal(await tip.innerText(), after.nodes[0].label + " · " + after.nodes[0].value)
  await page.keyboard.press("ArrowRight")
  assert.equal(await tip.innerText(), after.nodes[1].label + " · " + after.nodes[1].value)
  const keyedCanvas = await page.locator("main canvas").boundingBox()
  const keyedTip = await tip.boundingBox()
  assertBesideNode(keyedCanvas, keyedTip, after.nodes[1])
  await page.keyboard.press("Escape")
  await tip.waitFor({ state: "hidden" })
  assert.equal(await page.getByRole("tooltip").count(), 0)
  await checkNetworkCursor(page, assertBesideNode, { id: "A1", parent: "A", label: "A1", value: 1 })
  const disposed = await page.evaluate(() => {
    window.chart.dispose()
    let message = ""
    try { window.chart.push({ id: "D", parent: "root", label: "D" }) }
    catch (error) { message = error.message }
    return { message, canvas: document.querySelector("main canvas") !== null, keep: document.querySelector("#keep") !== null }
  })
  assert.match(disposed.message, /disposed/)
  assert.equal(disposed.canvas, false)
  assert.equal(disposed.keep, true)
  console.log(browserEngine + " painted an orbit with root at (" + byId.root.x + ", " + byId.root.y +
    "), a ring of radius " + initial.rings[0].r + ", kept a rejected push, matched a fresh mount, and checked hover, resize, keys and dismissal.")
}, pkg)
