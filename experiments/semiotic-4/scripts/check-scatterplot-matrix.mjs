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
const pointFill = [38, 117, 130, 255]
const distributionFill = [197, 213, 220, 255]
const series = ["A", "B"]
const morning = { id: "morning", values: [1, 3] }
const evening = { id: "evening", values: [3, 1] }
const night = { id: "night", values: [2, 2] }
const dawn = { id: "dawn", values: [2, 2] }
const rows = [morning, evening, night]

function markId(key) {
  return JSON.stringify(key)
}

function near(actual, expected, label) {
  assert.equal(actual.length, expected.length, label)
  for (let i = 0; i < expected.length; i++)
    assert.ok(Math.abs(actual[i] - expected[i]) <= 2, label + " " + actual + " vs " + expected)
}

function samePoints(actual, expected) {
  assert.deepEqual(actual.map(mark => [mark.key, mark.x, mark.y, mark.radius, mark.xValue, mark.yValue]), expected)
}

function reading(mark) {
  return mark.sourceId + " · " + mark.column + " " + mark.xValue + ", " + mark.row + " " + mark.yValue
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
      import { mountScatterplotMatrix } from "@semiotic-experiment/chart-feeds"
      declare const host: HTMLElement
      await mountScatterplotMatrix(host, { data: { series: ["A", "B", "C"] } })
      // @ts-expect-error mounting needs initial dimensions
      await mountScatterplotMatrix(host)
      const chart = await mountScatterplotMatrix(host, {
        animation: false,
        plot: { width: 240, height: 160 },
        data: { series: ["A", "B"], rows: [{ id: "night", values: [2, 2] }] }
      })
      const point = chart.semanticScene().table.rows.find(row => row.cells[0] === 2 && row.cells[1] === 2)
      if (!point || !point.shape || point.shape.kind !== "point" || point.shape.radius !== 2)
        throw new Error("night keeps source values 2 and 2")
      const replaced = chart.push({ id: "morning", values: [1, 3] })
      if (replaced.chart !== "scatterplot-matrix" || !replaced.marks.some(mark => mark.sourceId === "morning" && mark.xValue === 1 && mark.yValue === 3))
        throw new Error("push returns the joined frame")
      // @ts-expect-error scatterplot matrix rows require a values list
      chart.push({ id: "morning" })
      chart.dispose()
    `)
    const tsc = createRequire(import.meta.url).resolve("typescript/bin/tsc")
    execFileSync(process.execPath, [tsc, "--strict", "--noEmit", "--target", "es2022", "--module", "nodenext",
      "consumer.mts"], { cwd: consumer, stdio: "inherit" })
  }
  await page.emulateMedia({ reducedMotion: "reduce" })
  await assert.rejects(page.evaluate(async () => {
    const { mountScatterplotMatrix } = await import("@semiotic-experiment/chart-feeds")
    await mountScatterplotMatrix(document.querySelector("main"), { scale: "linear", animation: false })
  }), /Unknown scatterplot matrix option scale/)
  assert.equal(await page.evaluate(() => document.querySelector("main canvas") !== null), false)

  await assert.rejects(page.evaluate(async () => {
    const { mountScatterplotMatrix } = await import("@semiotic-experiment/chart-feeds")
    await mountScatterplotMatrix(document.querySelector("aside"))
  }), /data with series/)

  const result = await page.evaluate(async ({ series, rows }) => {
    const { mountScatterplotMatrix } = await import("@semiotic-experiment/chart-feeds")
    function sample(canvas, x, y) {
      const px = Math.min(canvas.width - 1, Math.max(0, Math.round(x / 240 * canvas.width)))
      const py = Math.min(canvas.height - 1, Math.max(0, Math.round(y / 160 * canvas.height)))
      const pixel = canvas.getContext("2d").getImageData(px, py, 1, 1).data
      return [pixel[0], pixel[1], pixel[2], pixel[3]]
    }
    function read(host, chart) {
      const root = host.querySelector("[data-matrix]")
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
    const collision = await mountScatterplotMatrix(document.querySelector("aside"), {
      data: { series: ["A", "A\u001fA"], rows: [{ id: "row", values: [1, 3] }] }
    })
    const page = collision.semanticScene()
    page.table.columns[0] = "mutated"
    const ids = [...document.querySelectorAll("aside tbody tr")].map(row => row.dataset.sourceId)
    if (new Set(ids).size !== 2 || ids.some((id,i) => JSON.stringify(collision.snapshot().marks[i].key) !== id) ||
        collision.semanticScene().table.columns[0] !== "X") throw Error("Panel identity or reading isolation failed")
    collision.dispose()
    const emptyShots = []
    for (const request of [
      { animation: false, data: { series, rows: [] } },
      { animation: false, data: { series } }
    ]) {
      const empty = await mountScatterplotMatrix(document.querySelector("aside"), request)
      const reading = empty.semanticScene()
      const shot = empty.snapshot()
      const canvas = document.querySelector("aside canvas")
      emptyShots.push({
        total: reading.table.totalRows,
        component: reading.evidence.component,
        status: reading.evidence.status,
        revision: reading.sourceRevision,
        regions: shot.regions.length,
        marks: shot.marks.length,
        idle: empty.push([]).sourceRevision,
        clear: sample(canvas, 120, 80)
      })
      empty.dispose()
    }
    const chart = await mountScatterplotMatrix(document.querySelector("main"), {
      plot: { width: 240, height: 160 },
      title: "Sessions",
      description: "Two measures",
      animation: false,
      data: { series, rows }
    })
    window.chart = chart
    const initial = read(document.querySelector("main"), chart)
    const canvas = document.querySelector("main canvas")
    const pixels = {
      bin: sample(canvas, 7.5, 40),
      gap: sample(canvas, 22, 40),
      night: sample(canvas, 180, 40),
      outsideNight: sample(canvas, 180, 46),
      morning: sample(canvas, 238, 78)
    }
    const revision = chart.semanticScene().sourceRevision
    const idle = chart.push([])
    const idleFrame = chart.push({ rows: [] })
    let duplicate
    try { chart.push([rows[0], rows[0]]) }
    catch (error) { duplicate = error.message }
    let short
    try { chart.push([rows[0], { id: "bad", values: [1] }]) }
    catch (error) { short = error.message }
    const preserved = JSON.stringify(chart.snapshot()) === JSON.stringify(initial.shot)
    const fresh = await mountScatterplotMatrix(document.querySelector("aside"), {
      plot: { width: 240, height: 160 }, animation: false, data: { series, rows }
    })
    const rebuilt = fresh.snapshot()
    fresh.dispose()
    return { emptyShots, initial, pixels, revision, idleRevision: idle.sourceRevision,
      idleFrameRevision: idleFrame.sourceRevision, duplicate, short, preserved, rebuilt }
  }, { series, rows })

  assert.equal(result.duplicate, "expected distinct nonempty IDs of at most 256 bytes")
  assert.equal(result.short, "one value required per series")
  assert.equal(result.preserved, true)
  assert.equal(result.revision, 0)
  assert.equal(result.idleRevision, 0)
  assert.equal(result.idleFrameRevision, 0)
  for (const empty of result.emptyShots) {
    assert.equal(empty.total, 0)
    assert.equal(empty.component, "ScatterplotMatrix")
    assert.equal(empty.status, "empty")
    assert.equal(empty.revision, 0)
    assert.equal(empty.idle, 0)
    assert.equal(empty.regions, 0)
    assert.equal(empty.marks, 0)
    near(empty.clear, [0, 0, 0, 0], "empty plot")
  }
  const { initial } = result
  assert.equal(initial.shot.width, width)
  assert.equal(initial.shot.height, height)
  assert.equal(initial.shot.sourceRevision, 0)
  assert.deepEqual(initial.shot.series, series)
  assert.equal(initial.summary, "6 points")
  assert.equal(initial.backing, width * 2)
  // The marks are Canvas. The one SVG is the chart's axes and legend, which Rust placed around the plot.
  assert.deepEqual(initial.marks, { circles: 0, svgs: 1, canvas: 1, hidden: "true", stops: [0, ...initial.table.map((_, i) => i ? -1 : 0)] })
  assert.deepEqual(initial.headers, ["Point", "X field", "X", "Y field", "Y"])
  assert.deepEqual(initial.page.table.columns, ["X", "Y"])
  assert.equal(initial.page.evidence.component, "ScatterplotMatrix")
  assert.equal(initial.page.evidence.frameType, "xy")
  assert.equal(initial.page.evidence.basis, "render")
  assert.equal(initial.page.evidence.scope, "panel observations")
  assert.equal(initial.page.evidence.status, "ok")
  assert.equal(initial.page.evidence.markCount, 6)
  assert.deepEqual(initial.page.evidence.markCountByType, { point: 6 })
  assert.equal(initial.shot.regions.length, 6)
  const bin = initial.shot.regions.find(region => region.key[0] === "A" && region.key[1] === "4")
  assert.deepEqual([bin.x, bin.y, bin.width, bin.height], [60, 0, 15, 80])
  samePoints(initial.shot.marks, [
    [["A", "B", "morning"], 2, 82, 2, 1, 3],
    [["A", "B", "evening"], 118, 158, 2, 3, 1],
    [["A", "B", "night"], 60, 120, 2, 2, 2],
    [["B", "A", "morning"], 238, 78, 2, 3, 1],
    [["B", "A", "evening"], 122, 2, 2, 1, 3],
    [["B", "A", "night"], 180, 40, 2, 2, 2]
  ])
  samePoints(result.rebuilt.marks, initial.shot.marks.map(mark => [mark.key, mark.x, mark.y, mark.radius, mark.xValue, mark.yValue]))
  const interior = initial.shot.marks[5]
  const interiorId = markId(interior.key)
  const interiorRow = initial.page.table.rows.find(row => row.id === interiorId)
  const interiorTable = initial.table.find(row => row.id === interiorId)
  assert.equal(interior.xValue, 2)
  assert.equal(interior.yValue, 2)
  assert.equal(interior.radius, 2)
  assert.deepEqual(interiorRow.cells, [2, 2])
  assert.deepEqual(interiorRow.shape, { kind: "point", x: 180, y: 40, radius: 2 })
  assert.deepEqual(interiorTable.cells, ["night", "B", "2", "A", "2"])
  near(result.pixels.bin, distributionFill, "eight-bin diagonal")
  near(result.pixels.gap, [0, 0, 0, 0], "empty histogram bin")
  near(result.pixels.night, pointFill, "night inside the B by A panel")
  near(result.pixels.outsideNight, [0, 0, 0, 0], "outside night")
  near(result.pixels.morning, pointFill, "morning at the corpus position")

  const tip = page.locator("main").getByRole("tooltip")
  const group = page.getByRole("group", { name: "Sessions" })
  async function hover(mark) {
    const box = await page.locator("main canvas").boundingBox()
    assert.ok(box, "canvas is painted")
    await page.mouse.move(box.x + mark.x / width * box.width, box.y + mark.y / height * box.height)
    await tip.waitFor()
    assert.equal(await tip.innerText(), reading(mark))
    assert.equal(await group.getAttribute("aria-describedby"), await tip.getAttribute("id"))
    return { canvas: box, tip: await tip.boundingBox() }
  }
  const wide = await hover(interior)
  assertBesidePoint(wide.canvas, wide.tip, interior, await page.locator("main [role=group]").boundingBox())
  await page.mouse.move(0, 0)
  await tip.waitFor({ state: "hidden" })
  await group.focus()
  await page.keyboard.press("ArrowRight")
  await tip.waitFor()
  assert.equal(await tip.innerText(), reading(initial.shot.marks[0]))
  for (let step = 0; step < 5; step++) await page.keyboard.press("ArrowRight")
  assert.equal(await tip.innerText(), reading(interior))
  const keyed = await page.locator("main canvas").boundingBox()
  assertBesidePoint(keyed, await tip.boundingBox(), interior, await page.locator("main [role=group]").boundingBox())
  await page.evaluate(() => { document.querySelector("main").style.width = "160px" })
  await page.waitForFunction(() => document.querySelector("main canvas").getBoundingClientRect().width < 200)
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  const narrowCanvas = await page.locator("main canvas").boundingBox()
  assert.ok(narrowCanvas.width < keyed.width - 20, "160px shrinks the canvas below its intrinsic width")
  assert.equal(await tip.innerText(), reading(interior))
  assertBesidePoint(narrowCanvas, await tip.boundingBox(), interior, await page.locator("main [role=group]").boundingBox())
  await page.keyboard.press("Shift+ArrowRight")
  assert.equal(await tip.innerText(), reading(initial.shot.marks[3]))
  await page.keyboard.press("Shift+ArrowLeft")
  assert.equal(await tip.innerText(), reading(interior))
  const updated = await page.evaluate(async input => {
    const id = JSON.stringify(["B", "A", "night"])
    const before = window.chart.semanticScene().table.rows.find(row => row.id === id).rowIndex
    const shot = window.chart.push(input)
    const page = window.chart.semanticScene()
    const fresh = await (await import("@semiotic-experiment/chart-feeds")).mountScatterplotMatrix(document.querySelector("aside"), {
      plot: { width: 240, height: 160 }, animation: false, data: { series: ["A", "B"], rows: input }
    })
    const rebuilt = fresh.snapshot()
    fresh.dispose()
    return {
      before,
      after: page.table.rows.find(row => row.id === id),
      shot,
      rebuilt,
      summary: document.querySelector("main [data-matrix] p").textContent
    }
  }, [dawn, ...rows])
  assert.equal(updated.before, 5)
  assert.equal(updated.after.rowIndex, 7)
  assert.deepEqual(updated.after.cells, [2, 2])
  assert.deepEqual(updated.after.shape, { kind: "point", x: 180, y: 40, radius: 2 })
  assert.equal(await tip.innerText(), reading(interior))
  assert.equal(updated.shot.sourceRevision, 1)
  assert.equal(updated.summary, "8 points")
  samePoints(updated.shot.marks, updated.rebuilt.marks.map(mark => [mark.key, mark.x, mark.y, mark.radius, mark.xValue, mark.yValue]))
  const moved = updated.shot.marks.find(mark => mark.key[0] === "B" && mark.key[1] === "A" && mark.key[2] === "night")
  assert.deepEqual([moved.x, moved.y, moved.radius, moved.xValue, moved.yValue], [180, 40, 2, 2, 2])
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
  // Each module is fetched once: the solver, and the furniture view that places the axes.
  assert.deepEqual(wasmRequests.map(request => request.file.split("/").pop()).sort(), ["chart-solvers.wasm", "rect-view.wasm"])
  console.log(browserEngine + " painted morning at (238, 78) and night at (180, 40), read night's source values 2 and 2, kept rejected pushes, and checked hover, resize, keys and dismissal.")
}, pkg, [], { deviceScaleFactor: 2 })
