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
  { id: "B", parent: "root", label: "B", value: 3 }
]
const added = { id: "C", parent: "root", label: "C", value: 2 }
const leafFill = [38, 117, 130, 255]
const parentFill = [197, 217, 214, 255]

function near(actual, expected, label) {
  assert.equal(actual.length, expected.length, label)
  for (let i = 0; i < expected.length; i++) {
    assert.ok(Math.abs(actual[i] - expected[i]) <= 2, label + " " + actual + " vs " + expected)
  }
}

function geometry(disks) {
  return disks.map(({ id, x, y, r }) => ({ id, x, y, r })).sort((a, b) => a.id < b.id ? -1 : 1)
}

function assertBesideDisk(canvasBox, tipBox, disk) {
  const sx = canvasBox.width / 600
  const sy = canvasBox.height / 400
  const left = canvasBox.x + (disk.x - disk.r) * sx
  const right = canvasBox.x + (disk.x + disk.r) * sx
  const top = canvasBox.y + (disk.y - disk.r) * sy
  const bottom = canvasBox.y + (disk.y + disk.r) * sy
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
  assert.equal(coversCenter, false, "Tooltip covers the disk center: " + JSON.stringify({ tipBox, cx, cy }))
  assert.ok(contained && beside, "Tooltip must fit the canvas and face a disk edge: " + JSON.stringify({ tipBox, left, right, top, bottom }))
}

await withPackedBrowser(tarball, async ({ page, browserEngine, consumer }) => {
  if (browserEngine === "chromium") {
    await writeFile(join(consumer, "consumer.mts"), `
      import { mountCirclePack } from "@semiotic-experiment/chart-feeds"
      declare const host: HTMLElement
      const chart = await mountCirclePack(host, {
        nodeLabels: true, colorByDepth: true,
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
      if (!snapshot || snapshot.kind !== "circlepack") throw new Error("push returns a circle pack snapshot")
      chart.dispose()
    `)
    const tsc = createRequire(import.meta.url).resolve("typescript/bin/tsc")
    execFileSync(process.execPath, [tsc, "--strict", "--noEmit", "--target", "es2022", "--module", "nodenext",
      "consumer.mts"], { cwd: consumer, stdio: "inherit" })
  }
  await page.emulateMedia({ reducedMotion: "reduce" })
  const result = await page.evaluate(async ({ hierarchy, added }) => {
    const { mountCirclePack } = await import("@semiotic-experiment/chart-feeds")
    function sceneOf(report) {
      return report?.candidates?.[report.ranking?.selected]?.scene ?? report?.scene ?? null
    }
    function disksOf(report) {
      const nodes = sceneOf(report)?.nodes ?? []
      return nodes.filter(node => node.shape === "circle").map(node => ({
        id: node.id, label: node.label, value: node.value, parent: node.parent ?? null,
        x: node.x, y: node.y, r: node.r
      }))
    }
    function sample(canvas, x, y) {
      const px = Math.min(canvas.width - 1, Math.max(0, Math.round(x / 600 * canvas.width)))
      const py = Math.min(canvas.height - 1, Math.max(0, Math.round(y / 400 * canvas.height)))
      const pixel = canvas.getContext("2d").getImageData(px, py, 1, 1).data
      return [pixel[0], pixel[1], pixel[2], pixel[3]]
    }
    function read(host, chart) {
      const root = host.querySelector("[data-circle-pack]")
      const report = chart.snapshot()
      const scene = sceneOf(report)
      const disks = disksOf(report)
      const canvas = root.querySelector("canvas")
      return {
        disks,
        table: [...root.querySelectorAll("tbody tr")].map(row => ({
          id: row.dataset.sourceId,
          cells: [...row.cells].map(cell => cell.textContent)
        })),
        page: chart.semanticScene(),
        summary: root.querySelector("p")?.textContent ?? "",
        scene: scene && { width: scene.width, height: scene.height, nodes: scene.nodes.length },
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
      const empty = await mountCirclePack(document.querySelector("aside"), { ...request, animation: false })
      const reading = empty.semanticScene(7, 1)
      if (reading.table.totalRows !== 0 || reading.table.offset !== 0 || reading.evidence.component !== "circlepack" ||
          reading.evidence.status !== "empty") throw Error("An empty mount must expose an empty circle-pack page")
      empty.push({ id: "first", label: "First", value: 2 })
      const row = empty.semanticScene().table.rows[0]
      if (row.id !== "first" || Math.abs(row.shape.radius - 182) > 1e-6) throw Error("A lone disk must fill the pack radius")
      empty.dispose()
    }
    const main = document.querySelector("main")
    const aside = document.querySelector("aside")
    let unknown
    try { await mountCirclePack(main, { capacity: 4, nodes: hierarchy }) }
    catch (error) { unknown = error.message }
    const unknownPainted = main.querySelector("canvas") !== null
    const fromData = await mountCirclePack(document.createElement("div"), { data: hierarchy, animation: false })
    const dataDisks = disksOf(fromData.snapshot())
    fromData.dispose()

    const chart = await mountCirclePack(main, {
      nodes: hierarchy, title: "Pack", description: "Three disks", animation: false
    })
    window.chart = chart
    const initial = read(main, chart)
    const canvas = main.querySelector("canvas")
    const root = initial.disks.find(disk => disk.id === "root")
    let parentPoint = null
    for (let i = 0; i < 36 && !parentPoint; i++) {
      const angle = i / 36 * Math.PI * 2
      const x = root.x + Math.cos(angle) * (root.r - 4)
      const y = root.y + Math.sin(angle) * (root.r - 4)
      const insideChild = initial.disks.some(disk => disk.id !== "root" &&
        (x - disk.x) ** 2 + (y - disk.y) ** 2 <= disk.r ** 2)
      if (!insideChild) parentPoint = { x, y }
    }
    if (!parentPoint) throw Error("No pixel belongs only to the parent disk")
    const leaf = initial.disks.find(disk => disk.id === "A")
    const pixels = {
      leaf: sample(canvas, leaf.x, leaf.y),
      parent: sample(canvas, parentPoint.x, parentPoint.y),
      clear: sample(canvas, 2, 2)
    }
    let duplicate
    try { chart.push({ id: hierarchy[0].id }) }
    catch (error) { duplicate = error.message }
    const preserved = JSON.stringify(disksOf(chart.snapshot())) === JSON.stringify(initial.disks)
    const revision = chart.semanticScene().sourceRevision
    const idle = chart.push([])
    const idleRevision = chart.semanticScene().sourceRevision
    const pushed = chart.push(added)
    const after = read(main, chart)
    const fresh = await mountCirclePack(aside, { nodes: [...hierarchy, added], animation: false })
    const rebuilt = read(aside, fresh)
    fresh.dispose()
    return { unknown, unknownPainted, dataDisks, initial, pixels, duplicate, preserved, revision,
      idleKind: idle?.kind ?? null, idleRevision, pushedKind: pushed?.kind ?? null, after, rebuilt }
  }, { hierarchy, added })

  assert.equal(result.unknown, "Unknown circle pack option capacity")
  assert.equal(result.unknownPainted, false)
  assert.equal(result.duplicate, "invalid or duplicate node identity, label or group")
  assert.equal(result.preserved, true)
  assert.equal(result.revision, 0)
  assert.equal(result.idleKind, "circlepack")
  assert.equal(result.idleRevision, 0)
  assert.equal(result.pushedKind, "circlepack")
  near(result.pixels.leaf, leafFill, "leaf center")
  near(result.pixels.parent, parentFill, "parent ring")
  near(result.pixels.clear, [0, 0, 0, 0], "empty corner")

  const { initial, after, rebuilt } = result
  assert.deepEqual(geometry(result.dataDisks), geometry(initial.disks))
  assert.equal(initial.scene.width, 600)
  assert.equal(initial.scene.height, 400)
  assert.equal(initial.scene.nodes, 3)
  assert.equal(initial.summary, "3 disks")
  assert.deepEqual(initial.marks, { circles: 0, svgs: 0, canvas: 1, hidden: "true", stops: [0, ...initial.table.map((_, i) => i ? -1 : 0)] })
  assert.deepEqual(initial.disks.map(disk => disk.id), ["root", "A", "B"])
  const byId = Object.fromEntries(initial.disks.map(disk => [disk.id, disk]))
  assert.equal(byId.root.x, 300)
  assert.equal(byId.root.y, 200)
  assert.ok(Math.abs(byId.root.r - 182) < 1e-6, "root radius " + byId.root.r)
  assert.equal(byId.root.value, 4)
  assert.ok(Math.abs(byId.B.r ** 2 / byId.A.r ** 2 - 3) < 1e-6, "leaf area ratio " + (byId.B.r ** 2 / byId.A.r ** 2))
  for (const disk of initial.disks) {
    if (!disk.parent) continue
    const parent = byId[disk.parent]
    const distance = Math.hypot(disk.x - parent.x, disk.y - parent.y)
    assert.ok(distance + disk.r <= parent.r + 1e-3, disk.id + " escapes " + disk.parent)
  }
  assert.equal(initial.page.evidence.component, "circlepack")
  assert.equal(initial.page.evidence.frameType, "network")
  assert.equal(initial.page.evidence.scope, "node anchors")
  assert.equal(initial.page.evidence.basis, "layout")
  assert.equal(initial.page.sourceRevision, 0)
  assert.deepEqual(initial.page.table.columns, ["Node", "Value"])
  for (const disk of initial.disks) {
    const row = initial.page.table.rows.find(item => item.id === disk.id)
    const table = initial.table.find(item => item.id === disk.id)
    assert.deepEqual(row.shape, { kind: "point", x: disk.x, y: disk.y, radius: disk.r })
    assert.deepEqual(row.cells, [disk.label, disk.value])
    assert.deepEqual(table.cells, [disk.label, String(disk.value)])
  }
  assert.deepEqual(geometry(after.disks), geometry(rebuilt.disks))
  assert.deepEqual(after.page.table.rows.map(row => [row.id, row.cells, row.shape]),
    rebuilt.page.table.rows.map(row => [row.id, row.cells, row.shape]))
  assert.deepEqual(after.disks.map(disk => disk.id).sort(), ["A", "B", "C", "root"])
  assert.equal(after.page.sourceRevision, 1)
  assert.equal(after.summary, "4 disks")

  const tip = page.locator("main").getByRole("tooltip")
  const leaf = after.disks.find(disk => disk.id === "A")
  async function hover(disk) {
    const box = await page.locator("main canvas").boundingBox()
    assert.ok(box, "canvas is painted")
    await page.mouse.move(box.x + disk.x / 600 * box.width, box.y + disk.y / 400 * box.height)
    await tip.waitFor()
    assert.equal(await tip.innerText(), disk.label + " · " + disk.value)
    const described = await page.getByRole("group", { name: "Pack" }).getAttribute("aria-describedby")
    assert.equal(described, await tip.getAttribute("id"))
    return { canvas: box, tip: await tip.boundingBox() }
  }
  const wide = await hover(leaf)
  assertBesideDisk(wide.canvas, wide.tip, leaf)
  await page.evaluate(() => { document.querySelector("main").style.width = "40vw" })
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  const narrow = await hover(leaf)
  assert.ok(narrow.canvas.width < wide.canvas.width - 20, "40vw shrinks the canvas below its intrinsic width")
  assertBesideDisk(narrow.canvas, narrow.tip, leaf)
  await page.mouse.move(0, 0)
  await tip.waitFor({ state: "hidden" })
  await page.getByRole("group", { name: "Pack" }).focus()
  await page.keyboard.press("ArrowRight")
  await tip.waitFor()
  assert.equal(await tip.innerText(), after.disks[0].label + " · " + after.disks[0].value)
  await page.keyboard.press("ArrowRight")
  assert.equal(await tip.innerText(), after.disks[1].label + " · " + after.disks[1].value)
  const keyedCanvas = await page.locator("main canvas").boundingBox()
  const keyedTip = await tip.boundingBox()
  assertBesideDisk(keyedCanvas, keyedTip, after.disks[1])
  await page.keyboard.press("Escape")
  await tip.waitFor({ state: "hidden" })
  assert.equal(await page.getByRole("tooltip").count(), 0)
  await checkNetworkCursor(page, assertBesideDisk, { id: "A1", parent: "A", label: "A1", value: 1 })
  const disposed = await page.evaluate(() => {
    window.chart.dispose()
    let message = ""
    try { window.chart.push({ id: "D", parent: "root", label: "D", value: 1 }) }
    catch (error) { message = error.message }
    return { message, canvas: document.querySelector("main canvas") !== null, keep: document.querySelector("#keep") !== null }
  })
  assert.match(disposed.message, /disposed/)
  assert.equal(disposed.canvas, false)
  assert.equal(disposed.keep, true)
  console.log(browserEngine + " painted circle-pack disks at root radius " + byId.root.r +
    " with leaf area ratio " + (byId.B.r ** 2 / byId.A.r ** 2) +
    ", kept a rejected push, matched a fresh mount, and checked hover, resize, keys and dismissal.")
}, pkg)
