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
const nodes = [
  { id: "A", label: "A" },
  { id: "B", label: "B" }
]
const edges = [
  { id: "ab", source: "A", target: "B", value: 1 },
  { id: "ba", source: "B", target: "A", value: 1 }
]
const added = { nodes: [{ id: "C", label: "C" }] }
const nodeFill = [38, 117, 130, 255]
const ribbonFill = [197, 217, 214, 255]
const span = (Math.PI * 2 - 0.05) / 2

function near(actual, expected, label) {
  assert.equal(actual.length, expected.length, label)
  for (let i = 0; i < expected.length; i++) {
    assert.ok(Math.abs(actual[i] - expected[i]) <= 2, label + " " + actual + " vs " + expected)
  }
}

function apart(actual, expected, label) {
  assert.ok(Math.abs(actual - expected) < 0.05, label + " " + actual + " vs " + expected)
}

function geometry(groups, ribbons) {
  return {
    groups: groups.map(({ id, shape, x, y, r, startAngle, endAngle }) => ({ id, shape, x, y, r, startAngle, endAngle }))
      .sort((a, b) => a.id < b.id ? -1 : 1),
    ribbons: ribbons.map(({ source, target, value, direction, path }) => ({ source, target, value, direction, path }))
      .sort((a, b) => (a.source + a.target) < (b.source + b.target) ? -1 : 1)
  }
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
      import { mountChord } from "@semiotic-experiment/chart-feeds"
      declare const host: HTMLElement
      const chart = await mountChord(host, {
        nodeLabels: true, padAngle: 0.05, groupWidth: 24,
        animation: false,
        nodes: [{ id: "A", label: "A" }, { id: "B", label: "B" }],
        edges: [
          { id: "ab", source: "A", target: "B", value: 1 },
          { id: "ba", source: "B", target: "A", value: 1 }
        ]
      })
      const touching = chart.relations("A")
      if (touching.status !== "answered" || touching.relations.length !== 2) throw new Error("chord relations")
      const missing = chart.relations("missing")
      if (missing.status !== "not-found" || missing.sourceRevision !== touching.sourceRevision) throw new Error("unknown relation")
      // @ts-expect-error The Rust wire rejects unknown node fields.
      chart.push({ id: "D", weight: 2 })
      const snapshot = chart.push({ nodes: [{ id: "C", label: "C" }] })
      if (!snapshot || snapshot.kind !== "chord") throw new Error("push returns a chord snapshot")
      chart.dispose()
    `)
    const tsc = createRequire(import.meta.url).resolve("typescript/bin/tsc")
    execFileSync(process.execPath, [tsc, "--strict", "--noEmit", "--target", "es2022", "--module", "nodenext",
      "consumer.mts"], { cwd: consumer, stdio: "inherit" })
  }
  await page.emulateMedia({ reducedMotion: "reduce" })
  const result = await page.evaluate(async ({ nodes, edges, added }) => {
    const { mountChord } = await import("@semiotic-experiment/chart-feeds")
    function sceneOf(report) {
      return report?.candidates?.[report.ranking?.selected]?.scene ?? report?.scene ?? null
    }
    function readScene(report) {
      const scene = sceneOf(report)
      const groups = (scene?.nodes ?? []).map(node => ({
        id: node.id, label: node.label, value: node.value, shape: node.shape,
        x: node.x, y: node.y, r: node.shape === "circle" ? node.r : 7.5,
        startAngle: node.startAngle ?? null, endAngle: node.endAngle ?? null, path: node.path ?? null
      }))
      const ribbons = (scene?.edges ?? []).filter(edge => edge.shape === "ribbon").map(edge => ({
        id: edge.id, source: edge.source, target: edge.target, value: edge.value,
        direction: edge.direction, path: edge.path
      }))
      return { scene, groups, ribbons }
    }
    function sample(canvas, x, y) {
      const px = Math.min(canvas.width - 1, Math.max(0, Math.round(x / 600 * canvas.width)))
      const py = Math.min(canvas.height - 1, Math.max(0, Math.round(y / 400 * canvas.height)))
      const pixel = canvas.getContext("2d").getImageData(px, py, 1, 1).data
      return [pixel[0], pixel[1], pixel[2], pixel[3]]
    }
    function read(host, chart) {
      const root = host.querySelector("[data-chord]")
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
      const empty = await mountChord(document.querySelector("aside"), { ...request, animation: false })
      const reading = empty.semanticScene(7, 1)
      if (reading.table.totalRows !== 0 || reading.table.offset !== 0 || reading.evidence.component !== "chord" ||
          reading.evidence.status !== "empty") throw Error("An empty mount must expose an empty chord page")
      const missing = empty.relations("missing")
      if (missing.status !== "not-found" || missing.id !== "missing" || missing.sourceRevision !== 0 || missing.relations.length)
        throw Error("Empty graphs must return a revision-zero missing relation")
      empty.push({ id: "first", label: "First" })
      const row = empty.semanticScene().table.rows[0]
      const alone = readScene(empty.snapshot())
      const only = alone.groups[0]
      if (row.id !== "first" || only?.shape !== "circle" || only?.r !== 3 || only?.x !== 300 || only?.y !== 43 ||
          alone.ribbons.length !== 0) throw Error("A lone chord node must be a dot above the center: " + JSON.stringify(only))
      empty.dispose()
    }
    const main = document.querySelector("main")
    const aside = document.querySelector("aside")
    let unknown
    try { await mountChord(main, { padding: 0.1, nodes, edges }) }
    catch (error) { unknown = error.message }
    const unknownPainted = main.querySelector("canvas") !== null
    const wide = await mountChord(aside, { nodes, edges, nodeLabels: true, padAngle: 0.1, groupWidth: 34 })
    const arcs = readScene(wide.snapshot()).groups.filter(group => group.shape === "arc")
    if (!arcs.length || arcs.some(group => Math.abs(Math.hypot(group.x - 300, group.y - 200) - 148) > .001))
      throw Error("Wide chord groups should have centered anchors")
    if (!wide.semanticScene().table.rows.some(row => row.shape.radius === 17)) throw Error("Missing group radius")
    wide.dispose()
    const fromData = await mountChord(document.createElement("div"), { data: { nodes, edges }, animation: false })
    const dataScene = readScene(fromData.snapshot())
    fromData.dispose()

    const chart = await mountChord(main, {
      nodes, edges, title: "Hierarchy", description: "Two groups", animation: false
    })
    window.chart = chart
    const initial = read(main, chart)
    const canvas = main.querySelector("canvas")
    const group = initial.groups.find(item => item.id === "A")
    const dx = group.x - 300
    const dy = group.y - 200
    const length = Math.hypot(dx, dy)
    const pixels = {
      node: sample(canvas, group.x, group.y),
      ribbon: sample(canvas, 300 + dx / length * 100, 200 + dy / length * 100),
      clear: sample(canvas, 2, 2)
    }
    let duplicate
    try { chart.push({ id: nodes[0].id }) }
    catch (error) { duplicate = error.message }
    const kept = readScene(chart.snapshot())
    const preserved = JSON.stringify(kept.groups) === JSON.stringify(initial.groups) &&
      JSON.stringify(kept.ribbons) === JSON.stringify(initial.ribbons)
    const revision = chart.semanticScene().sourceRevision
    const idle = chart.push([])
    const idleRevision = chart.semanticScene().sourceRevision
    const pushed = chart.push(added)
    const after = read(main, chart)
    const fresh = await mountChord(aside, { nodes: [...nodes, ...added.nodes], edges, animation: false })
    const rebuilt = read(aside, fresh)
    fresh.dispose()
    return { unknown, unknownPainted, dataGroups: dataScene.groups, dataRibbons: dataScene.ribbons,
      initial, pixels, duplicate, preserved, revision,
      idleKind: idle?.kind ?? null, idleRevision, pushedKind: pushed?.kind ?? null, after, rebuilt }
  }, { nodes, edges, added })

  assert.equal(result.unknown, "Unknown chord option padding")
  assert.equal(result.unknownPainted, false)
  assert.equal(result.duplicate, "invalid or duplicate node identity, label or group")
  assert.equal(result.preserved, true)
  assert.equal(result.revision, 0)
  assert.equal(result.idleKind, "chord")
  assert.equal(result.idleRevision, 0)
  assert.equal(result.pushedKind, "chord")
  near(result.pixels.node, nodeFill, "group arc")
  near(result.pixels.ribbon, ribbonFill, "ribbon interior")
  near(result.pixels.clear, [0, 0, 0, 0], "empty corner")

  const { initial, after, rebuilt } = result
  assert.deepEqual(geometry(result.dataGroups, result.dataRibbons), geometry(initial.groups, initial.ribbons))
  assert.equal(initial.sceneSize.width, 600)
  assert.equal(initial.sceneSize.height, 400)
  assert.equal(initial.sceneSize.nodes, 2)
  assert.equal(initial.summary, "2 nodes")
  assert.deepEqual(initial.marks, { circles: 0, svgs: 0, canvas: 1, hidden: "true", stops: [0, ...initial.table.map((_, i) => i ? -1 : 0)] })
  assert.equal(initial.groups.length, 2)
  assert.equal(initial.ribbons.length, 1)
  const byId = Object.fromEntries(initial.groups.map(group => [group.id, group]))
  for (const id of ["A", "B"]) {
    assert.equal(byId[id].shape, "arc")
    assert.equal(byId[id].value, 1)
    apart(byId[id].endAngle - byId[id].startAngle, span, id + " arc span")
    apart(Math.hypot(byId[id].x - 300, byId[id].y - 200), 157, id + " arc radius")
  }
  apart((byId.A.x + byId.B.x) / 2, 300, "opposite groups share x")
  apart((byId.A.y + byId.B.y) / 2, 200, "opposite groups share y")
  assert.equal(initial.ribbons[0].direction, "both")
  assert.equal(initial.ribbons[0].value, 2)
  assert.equal(initial.ribbons[0].source, "A")
  assert.equal(initial.ribbons[0].target, "B")
  assert.equal(initial.ribbons[0].path.includes("Q"), true)
  assert.equal(initial.page.evidence.component, "chord")
  assert.equal(initial.page.evidence.frameType, "network")
  assert.equal(initial.page.evidence.scope, "node anchors")
  assert.equal(initial.page.evidence.basis, "layout")
  assert.equal(initial.page.sourceRevision, 0)
  assert.deepEqual(initial.page.table.columns, ["Node", "Value"])
  for (const group of initial.groups) {
    const row = initial.page.table.rows.find(item => item.id === group.id)
    const table = initial.table.find(item => item.id === group.id)
    assert.deepEqual(row.shape, { kind: "point", x: group.x, y: group.y, radius: group.r })
    assert.deepEqual(row.cells, [group.label, group.value])
    assert.deepEqual(table.cells, [group.label, String(group.value)])
  }
  assert.deepEqual(geometry(after.groups, after.ribbons), geometry(rebuilt.groups, rebuilt.ribbons))
  assert.deepEqual(after.page.table.rows.map(row => [row.id, row.cells, row.shape]),
    rebuilt.page.table.rows.map(row => [row.id, row.cells, row.shape]))
  assert.deepEqual(after.groups.map(group => group.id).sort(), ["A", "B", "C"])
  assert.equal(after.ribbons.length, 1)
  assert.equal(after.page.sourceRevision, 1)
  assert.equal(after.summary, "3 nodes")

  const tip = page.locator("main").getByRole("tooltip")
  const leaf = after.groups.find(group => group.id === "A")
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
  assert.equal(await tip.innerText(), after.groups[0].label + " · " + after.groups[0].value)
  await page.keyboard.press("ArrowRight")
  assert.equal(await tip.innerText(), after.groups[1].label + " · " + after.groups[1].value)
  const keyedCanvas = await page.locator("main canvas").boundingBox()
  const keyedTip = await tip.boundingBox()
  assertBesideNode(keyedCanvas, keyedTip, after.groups[1])
  await page.keyboard.press("Escape")
  await tip.waitFor({ state: "hidden" })
  assert.equal(await page.getByRole("tooltip").count(), 0)
  await checkNetworkCursor(page, assertBesideNode, { nodes: [{ id: "Z", label: "Z" }] })
  const disposed = await page.evaluate(() => {
    window.chart.dispose()
    let message = ""
    try { window.chart.push({ id: "D", label: "D" }) }
    catch (error) { message = error.message }
    return { message, canvas: document.querySelector("main canvas") !== null, keep: document.querySelector("#keep") !== null }
  })
  assert.match(disposed.message, /disposed/)
  assert.equal(disposed.canvas, false)
  assert.equal(disposed.keep, true)

  const relations = await page.evaluate(async () => {
    const { mountChord } = await import("@semiotic-experiment/chart-feeds")
    function listed(reading) {
      return reading.relations.map(link => ({ id: link.id, source: link.source, target: link.target, value: link.value }))
        .sort((a, b) => a.id < b.id ? -1 : 1)
    }
    const chart = await mountChord(document.createElement("div"), {
      animation: false,
      nodes: [{ id: "A", label: "A" }, { id: "B", label: "B" }],
      edges: [
        { id: "ab", source: "A", target: "B", value: 2 },
        { id: "ba", source: "B", target: "A", value: 3 }
      ]
    })
    const scene = chart.snapshot()?.candidates?.[chart.snapshot().ranking?.selected]?.scene ?? chart.snapshot()?.scene
    const ribbons = (scene?.edges ?? []).filter(edge => edge.shape === "ribbon").map(edge => ({
      direction: edge.direction, value: edge.value, records: (edge.records ?? []).length
    }))
    const before = chart.relations("A")
    const other = chart.relations("B")
    const missing = chart.relations("nope")
    let duplicate = ""
    try { chart.push({ id: "A" }) }
    catch (error) { duplicate = error.message }
    const kept = chart.relations("A")
    const idle = chart.push([])
    const idleReading = chart.relations("A")
    const pushed = chart.push({ nodes: [{ id: "C", label: "C" }], edges: [{ id: "ac", source: "A", target: "C", value: 4 }] })
    const after = chart.relations("A")
    const untouched = chart.relations("B")
    const arrived = chart.relations("C")
    const pageRevision = chart.semanticScene().sourceRevision
    chart.dispose()
    let disposedMessage = ""
    try { chart.relations("A") }
    catch (error) { disposedMessage = error.message }
    return {
      ribbons, before, other: listed(other), missing, duplicate,
      kept: { revision: kept.sourceRevision, relations: listed(kept) },
      idleKind: idle?.kind ?? null, idleRevision: idleReading.sourceRevision,
      pushedKind: pushed?.kind ?? null, after, untouched: listed(untouched), arrived: listed(arrived),
      pageRevision, disposedMessage
    }
  })
  assert.deepEqual(relations.ribbons, [{ direction: "both", value: 5, records: 2 }])
  assert.equal(relations.before.status, "answered")
  assert.equal(relations.before.sourceRevision, 0)
  assert.equal(relations.before.id, "A")
  assert.deepEqual(relations.before.relations.map(link => ({ id: link.id, source: link.source, target: link.target, value: link.value }))
    .sort((a, b) => a.id < b.id ? -1 : 1), [
    { id: "ab", source: "A", target: "B", value: 2 },
    { id: "ba", source: "B", target: "A", value: 3 }
  ])
  assert.deepEqual(relations.other, [
    { id: "ab", source: "A", target: "B", value: 2 },
    { id: "ba", source: "B", target: "A", value: 3 }
  ])
  assert.deepEqual(relations.missing, { sourceRevision: 0, id: "nope", status: "not-found", relations: [] })
  assert.match(relations.duplicate, /invalid or duplicate/)
  assert.equal(relations.kept.revision, 0)
  assert.deepEqual(relations.kept.relations, [
    { id: "ab", source: "A", target: "B", value: 2 },
    { id: "ba", source: "B", target: "A", value: 3 }
  ])
  assert.equal(relations.idleKind, "chord")
  assert.equal(relations.idleRevision, 0)
  assert.equal(relations.pushedKind, "chord")
  assert.equal(relations.after.sourceRevision, 1)
  assert.equal(relations.pageRevision, 1)
  assert.deepEqual(relations.after.relations.map(link => ({ id: link.id, source: link.source, target: link.target, value: link.value }))
    .sort((a, b) => a.id < b.id ? -1 : 1), [
    { id: "ab", source: "A", target: "B", value: 2 },
    { id: "ac", source: "A", target: "C", value: 4 },
    { id: "ba", source: "B", target: "A", value: 3 }
  ])
  assert.deepEqual(relations.untouched, [
    { id: "ab", source: "A", target: "B", value: 2 },
    { id: "ba", source: "B", target: "A", value: 3 }
  ])
  assert.deepEqual(relations.arrived, [{ id: "ac", source: "A", target: "C", value: 4 }])
  assert.match(relations.disposedMessage, /disposed/)
  console.log(browserEngine + " painted a chord with arcs of span " + span.toFixed(3) +
    " at radius 157, listed both directions inside one ribbon, kept a rejected push, matched a fresh mount, and checked hover, resize, keys and dismissal.")
}, pkg, [], { deviceScaleFactor: 2 })
