import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { writeFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { join } from "node:path"
import { withPackedBrowser } from "./packed-browser-consumer.mjs"

const [tarball] = process.argv.slice(2)
assert.ok(tarball, "Expected the installed chart-feeds tarball")
const pkg = "@semiotic-experiment/chart-feeds"
const width = 240
const height = 160
const fills = {
  "left,upper": [197, 221, 212, 255],
  "left,lower": [217, 201, 176, 255],
  "right,upper": [201, 212, 228, 255],
  "right,lower": [228, 208, 201, 255]
}
const pointFill = [38, 117, 130, 255]
const rows = [
  { id: "a", x: -1, y: -2 },
  { id: "b", x: 3, y: 2 },
  { id: "d", x: 1, y: 1 }
]
const added = { id: "e", x: 2, y: 0 }

function near(actual, expected, label) {
  assert.equal(actual.length, expected.length, label)
  for (let i = 0; i < expected.length; i++)
    assert.ok(Math.abs(actual[i] - expected[i]) <= 2, label + " " + actual + " vs " + expected)
}

function samePoints(actual, expected) {
  assert.deepEqual(actual.map(mark => [mark.id, mark.role, mark.key, mark.x, mark.y, mark.radius, mark.sourceX, mark.sourceY]), expected)
}

function sameRegions(actual, expected) {
  assert.deepEqual(actual.map(region => [region.role, region.key, region.x, region.y, region.width, region.height]), expected)
}

// The tooltip stays inside the chart's frame: the plot, and the axes and legend around it.
function assertBesidePoint(canvasBox, tipBox, point, frameBox) {
  const sx = canvasBox.width / width
  const sy = canvasBox.height / height
  const left = canvasBox.x + (point.x - point.radius) * sx
  const right = canvasBox.x + (point.x + point.radius) * sx
  const top = canvasBox.y + (point.y - point.radius) * sy
  const bottom = canvasBox.y + (point.y + point.radius) * sy
  const cx = (left + right) / 2
  const cy = (top + bottom) / 2
  const epsilon = 1.5
  const coversCenter = tipBox.x - epsilon <= cx && cx <= tipBox.x + tipBox.width + epsilon &&
    tipBox.y - epsilon <= cy && cy <= tipBox.y + tipBox.height + epsilon
  const contained = tipBox.width > 0 && tipBox.height > 0 &&
    tipBox.x >= frameBox.x - epsilon && tipBox.x + tipBox.width <= frameBox.x + frameBox.width + epsilon &&
    tipBox.y >= frameBox.y - epsilon && tipBox.y + tipBox.height <= frameBox.y + frameBox.height + epsilon
  const alignedX = tipBox.x - epsilon <= cx && cx <= tipBox.x + tipBox.width + epsilon
  const alignedY = tipBox.y - epsilon <= cy && cy <= tipBox.y + tipBox.height + epsilon
  const gap = 24
  const beside = (alignedY && (Math.abs(tipBox.x - right) <= gap || Math.abs(tipBox.x + tipBox.width - left) <= gap)) ||
    (alignedX && (Math.abs(tipBox.y + tipBox.height - top) <= gap || Math.abs(tipBox.y - bottom) <= gap))
  assert.equal(coversCenter, false, "Tooltip covers the point center: " + JSON.stringify({ tipBox, cx, cy }))
  assert.ok(contained && beside, "Tooltip must fit the chart's frame and face a point edge: " + JSON.stringify({ tipBox, left, right, top, bottom }))
}

await withPackedBrowser(tarball, async ({ page, browserEngine, consumer, wasmRequests }) => {
  if (browserEngine === "chromium") {
    await writeFile(join(consumer, "consumer.mts"), `
      import { mountQuadrant } from "@semiotic-experiment/chart-feeds"
      declare const host: HTMLElement
      const chart = await mountQuadrant(host, {
        animation: false,
        plot: { width: 240, height: 160 },
        data: { pointRadius: 7, threshold: [0, 0], rows: [
          { id: "a", x: -1, y: -2 },
          { id: "d", x: 1, y: 1 }
        ] }
      })
      const point = chart.semanticScene().table.rows.find(row => row.id === "d")
      if (!point || point.cells[0] !== 1 || point.cells[1] !== 1 || !point.shape || point.shape.kind !== "point")
        throw new Error("d keeps source coordinates")
      const replaced = chart.push({ id: "b", x: 3, y: 2 })
      if (replaced.chart !== "quadrant" || replaced.marks.find(mark => mark.id === "b")?.sourceY !== 2)
        throw new Error("push returns the joined frame")
      // @ts-expect-error quadrant rows have no size measure
      chart.push({ id: "b", x: 3, y: 2, size: 4 })
      chart.dispose()
    `)
    const tsc = createRequire(import.meta.url).resolve("typescript/bin/tsc")
    execFileSync(process.execPath, [tsc, "--strict", "--noEmit", "--target", "es2022", "--module", "nodenext",
      "consumer.mts"], { cwd: consumer, stdio: "inherit" })
  }
  await page.emulateMedia({ reducedMotion: "reduce" })
  await assert.rejects(page.evaluate(async () => {
    const { mountQuadrant } = await import("@semiotic-experiment/chart-feeds")
    await mountQuadrant(document.querySelector("main"), { scale: "linear", animation: false })
  }), /Unknown quadrant option scale/)
  await assert.rejects(page.evaluate(async () => {
    const { mountQuadrant } = await import("@semiotic-experiment/chart-feeds")
    await mountQuadrant(document.querySelector("main"), { animation: { transition: { staggerMs: 10 } } })
  }), /Solver transitions take/)
  assert.equal(await page.evaluate(() => document.querySelector("main canvas") !== null), false)

  const result = await page.evaluate(async ({ rows }) => {
    const { mountQuadrant } = await import("@semiotic-experiment/chart-feeds")
    function sample(canvas, x, y) {
      const px = Math.min(canvas.width - 1, Math.max(0, Math.round(x / 240 * canvas.width)))
      const py = Math.min(canvas.height - 1, Math.max(0, Math.round(y / 160 * canvas.height)))
      const pixel = canvas.getContext("2d").getImageData(px, py, 1, 1).data
      return [pixel[0], pixel[1], pixel[2], pixel[3]]
    }
    function read(host, chart) {
      const root = host.querySelector("[data-quadrant]")
      const shot = chart.snapshot()
      const canvas = root.querySelector("canvas")
      return {
        shot,
        table: [...root.querySelectorAll("tbody tr")].map(row => ({
          id: row.dataset.sourceId,
          cells: [...row.cells].map(cell => cell.textContent)
        })),
        headers: [...root.querySelectorAll("thead th")].map(cell => cell.textContent),
        page: chart.semanticScene(),
        summary: root.querySelector("p")?.textContent ?? "",
        backing: canvas?.width ?? 0,
        marks: {
          circles: root.querySelectorAll("circle").length,
          svgs: root.querySelectorAll("svg").length,
          canvas: root.querySelectorAll("canvas").length,
          hidden: canvas?.getAttribute("aria-hidden") ?? null,
          stops: [...root.querySelectorAll("[tabindex]")].map(node => node.tabIndex)
        }
      }
    }
    let sized
    try {
      await mountQuadrant(document.querySelector("main"), {
        animation: false,
        data: { rows: [{ id: "Bad", x: 1, y: 1, size: 4 }] }
      })
    } catch (error) { sized = error.message }
    const sizedPainted = document.querySelector("main canvas") !== null
    const emptyShots = []
    for (const request of [{ animation: false }, { animation: false, data: { rows: [] } }]) {
      const empty = await mountQuadrant(document.querySelector("aside"), request)
      const reading = empty.semanticScene()
      const shot = empty.snapshot()
      const canvas = document.querySelector("aside canvas")
      emptyShots.push({
        total: reading.table.totalRows,
        component: reading.evidence.component,
        status: reading.evidence.status,
        revision: reading.sourceRevision,
        regions: shot.regions,
        idle: empty.push([]),
        framed: empty.push({ rows: [], threshold: [1, 1] }),
        left: sample(canvas, 30, 40),
        centerSide: sample(canvas, 90, 40),
        right: sample(canvas, 150, 40)
      })
      empty.dispose()
    }
    const symmetric = await mountQuadrant(document.querySelector("aside"), {
      plot: { width: 240, height: 160 }, animation: false,
      data: { threshold: [0, 0], rows: [{ id: "a", x: -1, y: -2 }, { id: "b", x: 1, y: 2 }] }
    })
    const corpus = symmetric.snapshot()
    symmetric.dispose()
    const chart = await mountQuadrant(document.querySelector("main"), {
      plot: { width: 240, height: 160 },
      title: "Priorities",
      description: "Three observations",
      animation: false,
      data: { threshold: [0, 0], rows }
    })
    window.chart = chart
    chart.semanticScene().table.columns[0] = "Edited by consumer"
    const initial = read(document.querySelector("main"), chart)
    const canvas = document.querySelector("main canvas")
    const pixels = {
      leftUpper: sample(canvas, 30, 40),
      leftLower: sample(canvas, 30, 120),
      offCenter: sample(canvas, 90, 40),
      rightUpper: sample(canvas, 150, 40),
      rightLower: sample(canvas, 150, 120),
      point: sample(canvas, 120, 40),
      besidePoint: sample(canvas, 120, 48)
    }
    const revision = chart.semanticScene().sourceRevision
    const idle = chart.push([])
    const idleFrame = chart.push({ rows: [] })
    let duplicate
    try { chart.push([{ ...rows[0] }, { ...rows[0] }]) }
    catch (error) { duplicate = error.message }
    let sizedPush
    try { chart.push([{ ...rows[0] }, { id: "Bad", x: 0, y: 0, size: 1 }]) }
    catch (error) { sizedPush = error.message }
    const preserved = JSON.stringify(chart.snapshot()) === JSON.stringify(initial.shot)
    const fresh = await mountQuadrant(document.querySelector("aside"), {
      plot: { width: 240, height: 160 }, animation: false, data: { threshold: [0, 0], rows }
    })
    const rebuilt = fresh.snapshot()
    fresh.dispose()
    return { sized, sizedPainted, emptyShots, corpus, initial, pixels, revision,
      idleRevision: idle.sourceRevision, idleFrameRevision: idleFrame.sourceRevision,
      duplicate, sizedPush, preserved, rebuilt }
  }, { rows })

  assert.equal(result.sized, "Unknown quadrant field size")
  assert.equal(result.sizedPainted, false)
  assert.equal(result.duplicate, "expected distinct nonempty IDs of at most 256 bytes")
  assert.equal(result.sizedPush, "Unknown quadrant field size")
  assert.equal(result.preserved, true)
  assert.equal(result.revision, 0)
  assert.equal(result.idleRevision, 0)
  assert.equal(result.idleFrameRevision, 0)
  for (const empty of result.emptyShots) {
    assert.equal(empty.total, 0)
    assert.equal(empty.component, "QuadrantChart")
    assert.equal(empty.status, "empty")
    assert.equal(empty.revision, 0)
    assert.equal(empty.idle.sourceRevision, 0)
    assert.equal(empty.framed.sourceRevision, 0)
    sameRegions(empty.regions, [
      ["quadrant", ["left", "upper"], 0, 0, 120, 80],
      ["quadrant", ["left", "lower"], 0, 80, 120, 80],
      ["quadrant", ["right", "upper"], 120, 0, 120, 80],
      ["quadrant", ["right", "lower"], 120, 80, 120, 80]
    ])
    near(empty.left, fills["left,upper"], "empty left region")
    near(empty.centerSide, fills["left,upper"], "empty midpoint split stays left of x=120")
    near(empty.right, fills["right,upper"], "empty right region")
  }
  sameRegions(result.corpus.regions, [
    ["quadrant", ["left", "upper"], 0, 0, 120, 80],
    ["quadrant", ["left", "lower"], 0, 80, 120, 80],
    ["quadrant", ["right", "upper"], 120, 0, 120, 80],
    ["quadrant", ["right", "lower"], 120, 80, 120, 80]
  ])
  samePoints(result.corpus.marks, [
    ["a", "observation", ["a"], 3, 157, 3, -1, -2],
    ["b", "observation", ["b"], 237, 3, 3, 1, 2]
  ])
  const { initial } = result
  assert.equal(initial.shot.width, width)
  assert.equal(initial.shot.height, height)
  assert.equal(initial.shot.sourceRevision, 0)
  assert.deepEqual(initial.shot.threshold, [0, 0])
  assert.equal(initial.summary, "3 points")
  assert.equal(initial.backing, width * 2)
  // The marks are Canvas. The one SVG is the chart's axes and legend, which Rust placed around the plot.
  assert.deepEqual(initial.marks, { circles: 0, svgs: 1, canvas: 1, hidden: "true", stops: [0, ...initial.table.map((_, i) => i ? -1 : 0)] })
  assert.deepEqual(initial.headers, ["Point", "X", "Y"])
  assert.deepEqual(initial.page.table.columns, ["X", "Y"])
  assert.equal(initial.page.evidence.component, "QuadrantChart")
  assert.equal(initial.page.evidence.frameType, "xy")
  assert.equal(initial.page.evidence.basis, "render")
  assert.equal(initial.page.evidence.scope, "source rows")
  assert.equal(initial.page.evidence.status, "ok")
  assert.equal(initial.page.evidence.markCount, 3)
  assert.deepEqual(initial.page.evidence.markCountByType, { point: 3 })
  sameRegions(initial.shot.regions, [
    ["quadrant", ["left", "upper"], 0, 0, 61.5, 80],
    ["quadrant", ["left", "lower"], 0, 80, 61.5, 80],
    ["quadrant", ["right", "upper"], 61.5, 0, 178.5, 80],
    ["quadrant", ["right", "lower"], 61.5, 80, 178.5, 80]
  ])
  samePoints(initial.shot.marks, [
    ["a", "observation", ["a"], 3, 157, 3, -1, -2],
    ["b", "observation", ["b"], 237, 3, 3, 3, 2],
    ["d", "observation", ["d"], 120, 41.5, 3, 1, 1]
  ])
  samePoints(result.rebuilt.marks, [
    ["a", "observation", ["a"], 3, 157, 3, -1, -2],
    ["b", "observation", ["b"], 237, 3, 3, 3, 2],
    ["d", "observation", ["d"], 120, 41.5, 3, 1, 1]
  ])
  const interior = initial.shot.marks[2]
  const interiorRow = initial.page.table.rows.find(row => row.id === "d")
  const interiorTable = initial.table.find(row => row.id === "d")
  assert.equal(interior.sourceX, 1)
  assert.equal(interior.sourceY, 1)
  assert.equal(interior.radius, 3)
  assert.deepEqual(interiorRow.cells, [1, 1])
  assert.deepEqual(interiorRow.shape, { kind: "point", x: 120, y: 41.5, radius: 3 })
  assert.deepEqual(interiorTable.cells, ["d", "1", "1"])
  assert.equal(initial.page.table.statistics[0].min, -1)
  assert.equal(initial.page.table.statistics[0].max, 3)
  near(result.pixels.leftUpper, fills["left,upper"], "left upper")
  near(result.pixels.leftLower, fills["left,lower"], "left lower")
  near(result.pixels.offCenter, fills["right,upper"], "x=90 is right of the threshold, not the plot center")
  near(result.pixels.rightUpper, fills["right,upper"], "right upper")
  near(result.pixels.rightLower, fills["right,lower"], "right lower")
  near(result.pixels.point, pointFill, "interior point")
  near(result.pixels.besidePoint, fills["right,upper"], "outside the interior point")

  const tip = page.locator("main").getByRole("tooltip")
  const group = page.getByRole("group", { name: "Priorities" })
  async function hover(mark) {
    const box = await page.locator("main canvas").boundingBox()
    assert.ok(box, "canvas is painted")
    await page.mouse.move(box.x + mark.x / width * box.width, box.y + mark.y / height * box.height)
    await tip.waitFor()
    assert.equal(await tip.innerText(), mark.id + " · " + mark.sourceX + ", " + mark.sourceY)
    assert.equal(await group.getAttribute("aria-describedby"), await tip.getAttribute("id"))
    return { canvas: box, tip: await tip.boundingBox() }
  }
  const wide = await hover(interior)
  assert.equal(await tip.getAttribute("data-semiotic-hover-run"), "first")
  assert.equal(await page.evaluate(() => window.chart.state().hoverRun), "first")
  assertBesidePoint(wide.canvas, wide.tip, interior, await page.locator("main [role=group]").boundingBox())
  await page.mouse.move(0, 0)
  await tip.waitFor({ state: "hidden" })
  await group.focus()
  await page.keyboard.press("ArrowRight")
  await tip.waitFor()
  assert.equal(await tip.innerText(), "a · -1, -2")
  await page.keyboard.press("ArrowRight")
  assert.equal(await tip.innerText(), "b · 3, 2")
  await page.keyboard.press("ArrowRight")
  assert.equal(await tip.innerText(), "d · 1, 1")
  assert.equal(await tip.getAttribute("data-semiotic-hover-run"), "continuing")
  const keyed = await page.locator("main canvas").boundingBox()
  assertBesidePoint(keyed, await tip.boundingBox(), interior, await page.locator("main [role=group]").boundingBox())
  await page.evaluate(() => { document.querySelector("main").style.width = "160px" })
  await page.waitForFunction(() => document.querySelector("main canvas").getBoundingClientRect().width < 200)
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  const narrowCanvas = await page.locator("main canvas").boundingBox()
  assert.ok(narrowCanvas.width < keyed.width - 20, "160px shrinks the canvas below its intrinsic width")
  assert.equal(await tip.innerText(), "d · 1, 1")
  assertBesidePoint(narrowCanvas, await tip.boundingBox(), interior, await page.locator("main [role=group]").boundingBox())
  await page.keyboard.press("Shift+ArrowLeft")
  assert.equal(await tip.innerText(), "a · -1, -2")
  await page.keyboard.press("Shift+ArrowRight")
  assert.equal(await tip.innerText(), "d · 1, 1")
  await page.keyboard.press("Shift+ArrowUp")
  assert.equal(await tip.innerText(), "b · 3, 2")
  await page.keyboard.press("Shift+ArrowDown")
  assert.equal(await tip.innerText(), "d · 1, 1")
  const updated = await page.evaluate(async input => {
    const before = window.chart.semanticScene().table.rows.find(row => row.id === "d").rowIndex
    const shot = window.chart.push(input)
    const page = window.chart.semanticScene()
    const fresh = await (await import("@semiotic-experiment/chart-feeds")).mountQuadrant(document.querySelector("aside"), {
      plot: { width: 240, height: 160 }, animation: false, data: { threshold: [0, 0], rows: input }
    })
    const rebuilt = fresh.snapshot()
    fresh.dispose()
    return {
      before,
      after: page.table.rows.find(row => row.id === "d"),
      shot,
      rebuilt,
      summary: document.querySelector("main [data-quadrant] p").textContent
    }
  }, [added, ...rows])
  assert.equal(updated.before, 2)
  assert.equal(updated.after.rowIndex, 3)
  assert.deepEqual(updated.after.cells, [1, 1])
  assert.deepEqual(updated.after.shape, { kind: "point", x: 120, y: 41.5, radius: 3 })
  assert.equal(await tip.innerText(), "d · 1, 1")
  assert.equal(updated.shot.sourceRevision, 1)
  assert.equal(updated.summary, "4 points")
  samePoints(updated.shot.marks, updated.rebuilt.marks.map(mark =>
    [mark.id, mark.role, mark.key, mark.x, mark.y, mark.radius, mark.sourceX, mark.sourceY]))
  samePoints(updated.shot.marks, [
    ["e", "observation", ["e"], 178.5, 80, 3, 2, 0],
    ["a", "observation", ["a"], 3, 157, 3, -1, -2],
    ["b", "observation", ["b"], 237, 3, 3, 3, 2],
    ["d", "observation", ["d"], 120, 41.5, 3, 1, 1]
  ])
  sameRegions(updated.shot.regions, [
    ["quadrant", ["left", "upper"], 0, 0, 61.5, 80],
    ["quadrant", ["left", "lower"], 0, 80, 61.5, 80],
    ["quadrant", ["right", "upper"], 61.5, 0, 178.5, 80],
    ["quadrant", ["right", "lower"], 61.5, 80, 178.5, 80]
  ])
  await page.keyboard.press("Escape")
  await tip.waitFor({ state: "hidden" })
  const nextControl = page.getByRole("textbox", { name: "After chart" })
  await page.evaluate(() => {
    const control = document.createElement("input")
    control.setAttribute("aria-label", "After chart")
    document.querySelector("main").after(control)
  })
  await page.keyboard.press("Tab")
  // The chart's data table opens from the next stop. The page's own control follows it.
  assert.ok(await page.evaluate(() => document.activeElement?.matches("main details > summary")))
  await page.keyboard.press("Tab")
  assert.ok(await nextControl.evaluate(control => control === document.activeElement))
  assert.equal(await group.getAttribute("aria-describedby"), null)
  const disposed = await page.evaluate(() => {
    window.chart.dispose()
    let message = ""
    try { window.chart.push([]) }
    catch (error) { message = error.message }
    let scene = ""
    try { window.chart.semanticScene() }
    catch (error) { scene = error.message }
    window.chart.dispose()
    return { message, scene, canvas: document.querySelector("main canvas") !== null, keep: document.querySelector("#keep") !== null }
  })
  assert.match(disposed.message, /disposed/)
  assert.match(disposed.scene, /disposed/)
  assert.equal(disposed.canvas, false)
  assert.equal(disposed.keep, true)

  // Categories color the points, name a legend and dim from it. They never move a point.
  {
    const request = { plot: { width: 240, height: 160 }, data: { rows: [
      { id: "one", x: -1, y: -1, category: "East" }, { id: "two", x: 1, y: 1, category: "West" }, { id: "three", x: 2, y: 2, category: "West" }] } }
    const seen = await page.evaluate(async request => {
      const { mountQuadrant: mount } = await import("@semiotic-experiment/chart-feeds")
      const host = document.querySelector("main")
      window.chart = await mount(host, { ...request, title: "Regions", legend: { interaction: "highlight" } })
      window.ink = id => {
        const canvas = host.querySelector("canvas"), shot = window.chart.snapshot()
        const mark = shot.marks.find(mark => mark.id === id || mark.sourceId === id)
        return [...canvas.getContext("2d").getImageData(Math.min(canvas.width - 1, Math.round(mark.x / shot.width * canvas.width)),
          Math.min(canvas.height - 1, Math.round(mark.y / shot.height * canvas.height)), 1, 1).data]
      }
      const plain = await mount(document.querySelector("aside"), { ...request,
        data: { ...request.data, rows: request.data.rows.map(({ category, ...row }) => row) } })
      const places = shot => shot.marks.map(mark => [mark.id, mark.x, mark.y, mark.radius])
      const same = JSON.stringify(places(plain.snapshot())) === JSON.stringify(places(window.chart.snapshot()))
      plain.dispose()
      let mixed
      try { window.chart.push([request.data.rows[0], { ...request.data.rows[1], category: undefined }]) } catch (error) { mixed = error.message }
      return { same, mixed, one: window.ink("one"), two: window.ink("two"),
        headers: [...host.querySelectorAll("thead th")].map(cell => cell.textContent) }
    }, request)
    assert.equal(seen.same, true)
    assert.equal(seen.mixed, "expected a category on every point or on none")
    near(seen.one, [38, 117, 130, 255], "first category")
    near(seen.two, [166, 83, 37, 255], "second category")
    assert.equal(seen.headers.at(-1), "Category")
    const keys = page.locator('main [role="toolbar"] button')
    assert.deepEqual(await keys.allTextContents(), ["East", "West"])
    await keys.first().hover()
    const dimmed = await page.evaluate(() => [window.ink("one"), window.ink("two")])
    near(dimmed[0], seen.one, "the chosen category keeps its color")
    assert.ok(dimmed[1][3] < 200, "the other category steps back: " + dimmed[1])
    const box = await page.locator("main canvas").boundingBox()
    const at = await page.evaluate(() => { const s = window.chart.snapshot(), m = s.marks.find(m => m.id === "two" || m.sourceId === "two"); return [m.x / s.width, m.y / s.height] })
    await page.mouse.move(box.x + at[0] * box.width, box.y + at[1] * box.height)
    const words = page.locator("main").getByRole("tooltip")
    await words.waitFor()
    assert.match(await words.innerText(), / · West$/)
    // The first category leaves. The survivor keeps its color, and without categories the key goes too.
    const later = await page.evaluate(rows => {
      window.chart.push(rows.map(row => ({ ...row, category: "West" })))
      const kept = window.ink("two")
      window.chart.push(rows.map(({ category, ...row }) => row))
      const bar = document.querySelector('main [role="toolbar"]')
      const result = { kept, plain: window.ink("two"), shown: getComputedStyle(bar).display }
      window.chart.dispose()
      return result
    }, request.data.rows)
    near(later.kept, seen.two, "a surviving category keeps its color")
    near(later.plain, [38, 117, 130, 255], "points without categories share one color")
    assert.equal(later.shown, "none")
  }

  // A region's name is drawn in its corner when it fits, and read with every point in it.
  {
    const seen = await page.evaluate(async () => {
      const { mountQuadrant } = await import("@semiotic-experiment/chart-feeds")
      const host = document.querySelector("main")
      const data = { threshold: [0, 0], rows: [{ id: "one", x: -1, y: -1 }, { id: "two", x: 0, y: 0 }, { id: "three", x: 1, y: 1 }] }
      const chart = window.chart = await mountQuadrant(host, { plot: { width: 240, height: 160 }, title: "Named", data })
      const canvas = host.querySelector("canvas")
      const pixels = (x, y, w, h) => {
        const data = canvas.getContext("2d").getImageData(x * 2, y * 2, w * 2, h * 2).data
        const seen = new Set()
        for (let i = 0; i < data.length; i += 4) seen.add(data.slice(i, i + 4).join())
        return seen.size
      }
      // Keep the labels probe outside the six-pixel disks at the extremes.
      const corners = () => [pixels(8, 4, 56, 16), pixels(170, 4, 60, 16), pixels(8, 140, 56, 16), pixels(170, 140, 60, 16)].map(count => count > 1)
      const line = () => pixels(110, 30, 20, 1) > 2
      const before = [corners(), line()]
      const labels = { topLeft: "Watch", topRight: "Lead", bottomRight: "A name with far more words than its corner holds" }
      chart.push({ rows: data.rows, quadrants: labels, centerLines: true })
      const named = [corners(), line()]
      // A plain push keeps what the data said of the regions. A reset does not.
      chart.push(data.rows)
      const kept = [corners(), line(), chart.snapshot().quadrants]
      const rows = [...host.querySelectorAll("tbody tr")].map(row => row.lastElementChild.textContent)
      const refusals = [{ middle: "A" }, { topLeft: 3 }, { topLeft: " " }].map(quadrants => {
        try { chart.push({ rows: data.rows, quadrants }) } catch (error) { return error.message }
      })
      const ticks = [...host.querySelectorAll("[data-axis]")].map(tick => [tick.dataset.axis, +tick.getAttribute("x"), +tick.getAttribute("y")])
      return { before, named, kept, rows, refusals, ticks }
    })
    assert.deepEqual(seen.before, [[false, false, false, false], false])
    assert.ok(seen.ticks.some(([axis, x, y]) => axis === "x" && y > 80 && y < 105))
    assert.ok(seen.ticks.some(([axis, x]) => axis === "y" && x > 100 && x < 120))
    assert.deepEqual(seen.named, [[true, true, false, false], true])
    assert.deepEqual(seen.kept.slice(0, 2), seen.named)
    assert.equal(seen.kept[2].topRight, "Lead")
    assert.deepEqual(seen.rows, ["", "Lead", "Lead"], "a value on the threshold belongs to the right and the top")
    assert.deepEqual(seen.refusals, ["Unknown quadrant label middle", "Expected quadrants.topLeft to be a string",
      "expected nonempty quadrant labels of at most 256 bytes"])
    await page.getByRole("group", { name: "Named" }).focus()
    await page.keyboard.press("End")
    assert.equal(await page.locator("main").getByRole("tooltip").innerText(), "three · 1, 1 · Lead")
    const cleared = await page.evaluate(() => {
      const shot = window.chart.reset({ rows: [] })
      window.chart.dispose()
      return shot
    })
    assert.equal(cleared.quadrants, undefined)
    assert.equal(cleared.centerLines, undefined)
  }
  const fitted = await page.evaluate(async () => {
    const { mountQuadrant } = await import("@semiotic-experiment/chart-feeds")
    const rows = [{ id: "left", x: -4, y: 1 }, { id: "right", x: 4, y: -1 }]
    const chart = await mountQuadrant(document.querySelector("main"), { plot: { width: 240, height: 160 }, data: { rows, pointRadius: 8 } })
    const values = () => [chart.snapshot().pointRadius, chart.snapshot().marks[0].x, chart.semanticScene().table.rows[0].shape.radius]
    const first = values()
    chart.push(rows)
    const kept = values()
    let refusal
    try { chart.push({ rows, pointRadius: 80 }) } catch (e) { refusal = e.message }
    const after = values()
    chart.reset({ rows })
    const reset = values()
    chart.dispose()
    return { first, kept, refusal, after, reset }
  })
  assert.deepEqual(fitted, { first: [8, 8, 8], kept: [8, 8, 8], refusal: "point radius leaves no scale",
    after: [8, 8, 8], reset: [undefined, 3, 3] })
  // Each module is fetched once: the solver, and the furniture view that places the axes.
  assert.deepEqual(wasmRequests.map(request => request.file.split("/").pop()).sort(), ["chart-solvers.wasm", "rect-view.wasm"])
  console.log(browserEngine + " painted the quadrant split at x=61.5, read d's source coordinates 1 and 1, kept rejected pushes, and checked hover, resize, keys and dismissal.")
}, pkg, [], { deviceScaleFactor: 2 })
