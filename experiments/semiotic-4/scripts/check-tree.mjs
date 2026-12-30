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

function geometry(nodes, edges) {
  return {
    nodes: nodes.map(({ id, x, y, r }) => ({ id, x, y, r })).sort((a, b) => a.id < b.id ? -1 : 1),
    edges: edges.map(({ source, target, x1, y1, x2, y2 }) => ({ source, target, x1, y1, x2, y2 }))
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
      import { mountTree, mountChord, mountHeatmap } from "@semiotic-experiment/chart-feeds"
      declare const host: HTMLElement
      await mountTree(host, {}, { nodeLabel: node => node.parent ?? node.id })
      await mountChord(host, {}, { nodeLabel: node => node.group ?? node.id })
      await mountHeatmap(host, {}, { format: { x: value => String(value), y: value => "Row " + value } })
      // @ts-expect-error Labels are text, not HTML elements.
      await mountTree(host, {}, { nodeLabel: () => host })
      // @ts-expect-error Heatmap color is not a position axis.
      await mountHeatmap(host, {}, { format: { value: String } })
      const chart = await mountTree(host, {
        nodeLabels: true, orientation: "radial", edgeStyle: "curve", branchPlacement: "centered", colorByDepth: true,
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
      if (!snapshot || snapshot.kind !== "tree") throw new Error("push returns a tree snapshot")
      if (chart.semanticScene().evidence.layout !== "tree") throw new Error("omission records the tree layout")
      chart.dispose()
      const cluster = await mountTree(host, {
        layout: "cluster",
        animation: false,
        nodes: [
          { id: "root", label: "All" },
          { id: "A", parent: "root", label: "A" },
          { id: "B", parent: "root", label: "B" }
        ]
      })
      if (cluster.semanticScene().evidence.layout !== "cluster") throw new Error("cluster evidence names its layout")
      const nested = cluster.push({ id: "A1", parent: "A", label: "A1" })
      if (!nested || nested.kind !== "cluster") throw new Error("push returns a cluster snapshot")
      cluster.dispose()
      // @ts-expect-error layout accepts only tree or cluster
      await mountTree(host, { layout: "radial" })
    `)
    const tsc = createRequire(import.meta.url).resolve("typescript/bin/tsc")
    execFileSync(process.execPath, [tsc, "--strict", "--noEmit", "--target", "es2022", "--module", "nodenext",
      "consumer.mts"], { cwd: consumer, stdio: "inherit" })
  }
  await page.emulateMedia({ reducedMotion: "reduce" })
  const result = await page.evaluate(async ({ hierarchy, added }) => {
    const { mountTree } = await import("@semiotic-experiment/chart-feeds")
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
      return { scene, nodes, edges, edgeCount: scene?.edges?.length ?? 0 }
    }
    function sample(canvas, x, y) {
      const px = Math.min(canvas.width - 1, Math.max(0, Math.round(x / 600 * canvas.width)))
      const py = Math.min(canvas.height - 1, Math.max(0, Math.round(y / 400 * canvas.height)))
      const pixel = canvas.getContext("2d").getImageData(px, py, 1, 1).data
      return [pixel[0], pixel[1], pixel[2], pixel[3]]
    }
    function read(host, chart) {
      const root = host.querySelector("[data-tree]")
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
      const empty = await mountTree(document.querySelector("aside"), { ...request, animation: false })
      const reading = empty.semanticScene(7, 1)
      if (reading.table.totalRows !== 0 || reading.table.offset !== 0 || reading.evidence.component !== "tree" ||
          reading.evidence.status !== "empty") throw Error("An empty mount must expose an empty tree page")
      empty.push({ id: "first", label: "First", value: 2 })
      const row = empty.semanticScene().table.rows[0]
      const alone = readScene(empty.snapshot())
      if (row.id !== "first" || row.shape.radius !== 7 || row.shape.x !== 300 || row.shape.y !== 200 || alone.edges.length !== 0)
        throw Error("A lone node must sit at the tree center with no branch")
      empty.dispose()
    }
    const main = document.querySelector("main")
    const aside = document.querySelector("aside")
    let unknown
    try { await mountTree(main, { capacity: 4, nodes: hierarchy }) }
    catch (error) { unknown = error.message }
    let placement
    try { await mountTree(main, { branchPlacement: "radial", nodes: hierarchy }) }
    catch (error) { placement = error.message }
    const unknownPainted = main.querySelector("canvas") !== null
    const fromData = await mountTree(document.createElement("div"), { data: hierarchy, animation: false })
    const dataScene = readScene(fromData.snapshot())
    fromData.dispose()

    const chart = await mountTree(main, {
      nodes: hierarchy, title: "Hierarchy", description: "Two leaves", animation: false
    })
    window.chart = chart
    const initial = read(main, chart)
    const canvas = main.querySelector("canvas")
    const root = initial.nodes.find(node => node.id === "root")
    const leaf = initial.nodes.find(node => node.x === 28)
    const branch = initial.edges.find(edge => edge.target === leaf.id)
    const pixels = {
      node: sample(canvas, leaf.x, leaf.y),
      edge: sample(canvas, (branch.x1 + branch.x2) / 2, (branch.y1 + branch.y2) / 2),
      clear: sample(canvas, 2, 2)
    }
    let duplicate
    try { chart.push({ id: hierarchy[0].id }) }
    catch (error) { duplicate = error.message }
    const kept = readScene(chart.snapshot())
    const preserved = JSON.stringify(kept.nodes) === JSON.stringify(initial.nodes) &&
      JSON.stringify(kept.edges) === JSON.stringify(initial.edges)
    const revision = chart.semanticScene().sourceRevision
    const idle = chart.push([])
    const idleRevision = chart.semanticScene().sourceRevision
    const pushed = chart.push(added)
    const after = read(main, chart)
    const fresh = await mountTree(aside, { nodes: [...hierarchy, added], animation: false })
    const rebuilt = read(aside, fresh)
    fresh.dispose()
    return { unknown, placement, unknownPainted, dataNodes: dataScene.nodes, dataEdges: dataScene.edges,
      initial, pixels, duplicate, preserved, revision,
      idleKind: idle?.kind ?? null, idleRevision, pushedKind: pushed?.kind ?? null, after, rebuilt, root, leaf }
  }, { hierarchy, added })

  assert.equal(result.unknown, "Unknown tree option capacity")
  assert.equal(result.placement, "Invalid tree branchPlacement")
  assert.equal(result.unknownPainted, false)
  assert.equal(result.duplicate, "invalid or duplicate node identity, label or group")
  assert.equal(result.preserved, true)
  assert.equal(result.revision, 0)
  assert.equal(result.idleKind, "tree")
  assert.equal(result.idleRevision, 0)
  assert.equal(result.pushedKind, "tree")
  near(result.pixels.node, nodeFill, "node center")
  branchPixel(result.pixels.edge, edgeStroke, "branch midpoint")
  near(result.pixels.clear, [0, 0, 0, 0], "empty corner")

  const { initial, after, rebuilt } = result
  assert.deepEqual(geometry(result.dataNodes, result.dataEdges), geometry(initial.nodes, initial.edges))
  assert.equal(initial.sceneSize.width, 600)
  assert.equal(initial.sceneSize.height, 400)
  assert.equal(initial.sceneSize.nodes, 3)
  assert.equal(initial.summary, "3 nodes")
  assert.deepEqual(initial.marks, { circles: 0, svgs: 0, canvas: 1, hidden: "true", stops: [0, ...initial.table.map((_, i) => i ? -1 : 0)] })
  assert.equal(initial.edgeCount, initial.edges.length)
  const byId = Object.fromEntries(initial.nodes.map(node => [node.id, node]))
  assert.equal(byId.root.x, 300)
  assert.equal(byId.root.y, 22)
  assert.equal(byId.root.r, 7)
  assert.equal(byId.root.value, 2)
  assert.deepEqual([byId.A.y, byId.B.y, byId.A.r, byId.B.r], [378, 378, 7, 7])
  assert.deepEqual([byId.A.x, byId.B.x].sort((a, b) => a - b), [28, 572])
  assert.ok(byId.root.y < byId.A.y)
  assert.equal(initial.edges.length, 2)
  for (const edge of initial.edges) {
    const source = byId[edge.source]
    const target = byId[edge.target]
    assert.equal(edge.source, "root")
    assert.deepEqual([edge.x1, edge.y1, edge.x2, edge.y2], [source.x, source.y, target.x, target.y])
  }
  assert.equal(initial.page.evidence.component, "tree")
  assert.equal(initial.page.evidence.frameType, "network")
  assert.equal(initial.page.evidence.scope, "node anchors")
  assert.equal(initial.page.evidence.basis, "layout")
  assert.equal(initial.page.evidence.layout, "tree")
  assert.equal(initial.page.sourceRevision, 0)
  assert.deepEqual(initial.page.table.columns, ["Node", "Value"])
  for (const node of initial.nodes) {
    const row = initial.page.table.rows.find(item => item.id === node.id)
    const table = initial.table.find(item => item.id === node.id)
    assert.deepEqual(row.shape, { kind: "point", x: node.x, y: node.y, radius: node.r })
    assert.deepEqual(row.cells, [node.label, node.value])
    assert.deepEqual(table.cells, [node.label, String(node.value)])
  }
  assert.deepEqual(geometry(after.nodes, after.edges), geometry(rebuilt.nodes, rebuilt.edges))
  assert.deepEqual(after.page.table.rows.map(row => [row.id, row.cells, row.shape]),
    rebuilt.page.table.rows.map(row => [row.id, row.cells, row.shape]))
  assert.deepEqual(after.nodes.map(node => node.id).sort(), ["A", "B", "C", "root"])
  assert.equal(after.edges.length, 3)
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

  const radial = await page.evaluate(async () => {
    const { mountTree } = await import("@semiotic-experiment/chart-feeds")
    const host = document.createElement("div")
    document.body.append(host)
    let message = ""
    try { await mountTree(host, { layout: "radial", nodes: [{ id: "root", label: "All" }] }) }
    catch (error) { message = error.message }
    const canvas = host.querySelector("canvas") !== null
    host.remove()
    return { message, canvas }
  })
  assert.equal(radial.message, "Expected a tree or cluster layout")
  assert.equal(radial.canvas, false)

  const projected = await page.evaluate(async nodes => {
    const { mountTree } = await import("@semiotic-experiment/chart-feeds")
    const host = document.querySelector("aside")
    const chart = await mountTree(host, { nodes, layout: "cluster", orientation: "radial", edgeStyle: "curve",
      branchPlacement: "centered", nodeLabels: true, colorByDepth: true, plot: { width: 400, height: 200 } })
    const read = () => {
      const report = chart.snapshot()
      const scene = report.candidates[report.ranking.selected].scene
      const rows = chart.semanticScene().table.rows
      const canvas = host.querySelector("canvas")
      const context = canvas.getContext("2d")
      const point = rows.find(row => row.id === "A").shape
      return { rows, policy: scene.branchPlacement.policy, curves: scene.edges.map(edge => edge.path.includes(" C")),
        pixel: [...context.getImageData(point.x * canvas.width / 400, point.y * canvas.height / 200, 1, 1).data] }
    }
    const before = read()
    chart.push({ id: "C", parent: "root" })
    const after = read()
    await chart.reset(nodes)
    const restored = read()
    chart.dispose()
    return { before, after, restored }
  }, hierarchy)
  assert.deepEqual(projected.restored, projected.before)
  for (const current of [projected.before, projected.after]) {
    assert.equal(current.policy, "centered")
    assert.deepEqual(current.curves, Array(current.rows.length - 1).fill(true))
    near(current.pixel, [192, 97, 48, 255], "depth color")
    for (const { id, shape } of current.rows) {
      const radius = Math.hypot(shape.x - 200, shape.y - 100)
      assert.ok(Math.abs(radius - (id === "root" ? 0 : 86)) < 0.001)
    }
  }

  async function levels(layout, expected) {
    const nodes = [
      { id: "root", label: "All" },
      { id: "A", parent: "root", label: "A" },
      { id: "B", parent: "root", label: "B" }
    ]
    const selected = await page.evaluate(async ({ layout, nodes }) => {
      const { mountTree } = await import("@semiotic-experiment/chart-feeds")
      const host = document.createElement("div")
      host.dataset.levels = layout
      document.body.append(host)
      const emptyHost = document.createElement("div")
      document.body.append(emptyHost)
      const empty = await mountTree(emptyHost, { layout, animation: false, nodes: [] })
      const emptyPage = empty.semanticScene()
      empty.dispose()
      emptyHost.remove()
      const chart = await mountTree(host, { layout, animation: false, title: "Levels", nodes })
      window.chart = chart
      const page = chart.semanticScene()
      return {
        emptyLayout: emptyPage.evidence.layout,
        emptyStatus: emptyPage.evidence.status,
        emptyRows: emptyPage.table.totalRows,
        layout: page.evidence.layout,
        kind: chart.snapshot().kind,
        index: page.table.rows.find(row => row.id === "B").rowIndex
      }
    }, { layout, nodes })
    assert.equal(selected.emptyLayout, layout)
    assert.equal(selected.emptyStatus, "empty")
    assert.equal(selected.emptyRows, 0)
    assert.equal(selected.layout, layout)
    assert.equal(selected.kind, layout)
    const group = page.locator("[data-levels='" + layout + "'] [role=group]")
    const tip = group.getByRole("tooltip")
    await group.focus()
    await page.keyboard.press("Home")
    for (let i = 0; i < selected.index; i++) await page.keyboard.press("ArrowRight")
    await tip.waitFor()
    assert.equal(await tip.innerText(), "B · 1")
    const placed = await page.evaluate(async ({ layout, nodes }) => {
      const { mountTree } = await import("@semiotic-experiment/chart-feeds")
      const chart = window.chart
      const before = chart.semanticScene().sourceRevision
      const beforeNodes = chart.snapshot()
      let rejected = ""
      try { chart.push({ id: "B" }) }
      catch (error) { rejected = error.message }
      const keptRevision = chart.semanticScene().sourceRevision
      function read(report) {
        const scene = report?.candidates?.[report.ranking?.selected]?.scene ?? report?.scene
        const drawn = (scene?.nodes ?? []).filter(node => node.shape === "circle").map(node => ({
          id: node.id, x: node.x, y: node.y, r: node.r, value: node.value
        }))
        const edges = (scene?.edges ?? []).filter(edge => edge.shape === "line").map(edge => ({
          source: edge.source, target: edge.target, path: edge.path
        }))
        return { drawn, edges }
      }
      function pack(readout) {
        return {
          nodes: readout.drawn.slice().sort((a, b) => a.id < b.id ? -1 : 1),
          edges: readout.edges.slice().sort((a, b) => (a.source + a.target) < (b.source + b.target) ? -1 : 1)
        }
      }
      const preserved = JSON.stringify(pack(read(beforeNodes))) === JSON.stringify(pack(read(chart.snapshot())))
      const idle = chart.push([])
      const idleRevision = chart.semanticScene().sourceRevision
      const report = chart.push({ id: "A1", parent: "A", label: "A1" })
      const scene = chart.semanticScene()
      const updated = read(report)
      const geometry = pack(updated)
      const four = [...nodes, { id: "A1", parent: "A", label: "A1" }]
      const freshHost = document.createElement("div")
      document.body.append(freshHost)
      const fresh = await mountTree(freshHost, { layout, animation: false, nodes: four })
      const freshLayout = fresh.semanticScene().evidence.layout
      const matched = JSON.stringify(geometry) === JSON.stringify(pack(read(fresh.snapshot())))
      fresh.dispose()
      freshHost.remove()
      let omitted = null
      if (layout === "tree") {
        const omittedHost = document.createElement("div")
        document.body.append(omittedHost)
        const plain = await mountTree(omittedHost, { animation: false, nodes: four })
        omitted = { geometry: pack(read(plain.snapshot())), layout: plain.semanticScene().evidence.layout }
        plain.dispose()
        omittedHost.remove()
      }
      const host = document.querySelector("[data-levels='" + layout + "']")
      const canvas = host.querySelector("canvas")
      const node = updated.drawn.find(item => item.id === "B")
      const px = Math.min(canvas.width - 1, Math.max(0, Math.round(node.x / 600 * canvas.width)))
      const py = Math.min(canvas.height - 1, Math.max(0, Math.round(node.y / 400 * canvas.height)))
      const pixel = canvas.getContext("2d").getImageData(px, py, 1, 1).data
      return {
        rejected, before, keptRevision, preserved, idleRevision, idleKind: idle?.kind ?? null,
        kind: report?.kind ?? null, revision: scene.sourceRevision, layout: scene.evidence.layout,
        y: Object.fromEntries(updated.drawn.map(item => [item.id, item.y])),
        geometry, matched, freshLayout, omitted, node,
        pixel: [pixel[0], pixel[1], pixel[2], pixel[3]]
      }
    }, { layout, nodes })
    assert.equal(await tip.innerText(), "B · 1")
    assert.equal(placed.rejected, "invalid or duplicate node identity, label or group")
    assert.equal(placed.preserved, true)
    assert.equal(placed.keptRevision, placed.before)
    assert.equal(placed.idleRevision, placed.before)
    assert.equal(placed.idleKind, layout)
    assert.equal(placed.kind, layout)
    assert.equal(placed.layout, layout)
    assert.equal(placed.freshLayout, layout)
    assert.equal(placed.revision, placed.before + 1)
    assert.equal(placed.matched, true)
    assert.deepEqual(placed.y, expected)
    if (layout === "tree") {
      assert.equal(placed.omitted.layout, "tree")
      assert.deepEqual(placed.omitted.geometry, placed.geometry)
    }
    near(placed.pixel, nodeFill, layout + " node B")
    const canvasBox = await page.locator("[data-levels='" + layout + "'] canvas").boundingBox()
    assertBesideNode(canvasBox, await tip.boundingBox(), placed.node)
    const closed = await page.evaluate(() => {
      const host = document.querySelector("[data-levels]")
      let message = ""
      window.chart.dispose()
      try { window.chart.push({ id: "D", parent: "root", label: "D" }) }
      catch (error) { message = error.message }
      const canvas = host.querySelector("canvas") !== null
      host.remove()
      return { message, canvas }
    })
    assert.match(closed.message, /disposed/)
    assert.equal(closed.canvas, false)
    return placed
  }

  const treeLevels = await levels("tree", { root: 22, A: 200, B: 200, A1: 378 })
  const clusterLevels = await levels("cluster", { root: 22, A: 200, B: 378, A1: 378 })
  console.log(browserEngine + " painted a tree with root at (" + byId.root.x + ", " + byId.root.y +
    "), leaves at y " + byId.A.y + ", kept a rejected push, matched a fresh mount, and checked hover, resize, keys and dismissal. " +
    "After nesting A1, tree B stayed at y " + treeLevels.y.B + " and cluster B moved to y " + clusterLevels.y.B + ".")
}, pkg)
