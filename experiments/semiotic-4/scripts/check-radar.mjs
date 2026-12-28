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
const firstFill = [38, 117, 130, 255]
const halfFill = [31, 122, 77, 255]
const series = ["A", "B", "C"]
const first = { id: "first", values: [4, 4, 4] }
const half = { id: "half", values: [2, 2, 2] }
const rows = [first, half]

function vertex(index, reach) {
  const angle = Math.PI * 2 * index / series.length
  return [120 + reach * Math.sin(angle), 80 - reach * Math.cos(angle)]
}

function close(actual, expected, label) {
  assert.ok(Math.abs(actual - expected) < 1e-4, label + " " + actual + " vs " + expected)
}

function closePoints(actual, expected, label) {
  assert.equal(actual.length, expected.length, label)
  for (let i = 0; i < expected.length; i++) {
    close(actual[i][0], expected[i][0], label + " " + i + " x")
    close(actual[i][1], expected[i][1], label + " " + i + " y")
  }
}

function near(actual, expected, label) {
  assert.equal(actual.length, expected.length, label)
  for (let i = 0; i < expected.length; i++)
    assert.ok(Math.abs(actual[i] - expected[i]) <= 2, label + " " + actual + " vs " + expected)
}

function reading(mark) {
  return mark.id + " · " + series.map((name, index) => name + " " + mark.values[index]).join(", ")
}

// The tooltip stays inside the chart's frame: the plot, and the axes and legend around it.
function assertBeside(canvasBox, tipBox, mark, frameBox) {
  const sx = canvasBox.width / width
  const sy = canvasBox.height / height
  const left = canvasBox.x + mark.x * sx
  const right = canvasBox.x + (mark.x + mark.width) * sx
  const top = canvasBox.y + mark.y * sy
  const bottom = canvasBox.y + (mark.y + mark.height) * sy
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
  assert.equal(coversCenter, false, "Tooltip covers the polygon center: " + JSON.stringify({ tipBox, cx, cy }))
  assert.ok(contained && beside, "Tooltip must fit the chart's frame and face a polygon edge: " + JSON.stringify({ tipBox, left, right, top, bottom }))
}

await withPackedBrowser(tarball, async ({ page, browserEngine, consumer, wasmRequests }) => {
  if (browserEngine === "chromium") {
    await writeFile(join(consumer, "consumer.mts"), `
      import { mountRadar } from "@semiotic-experiment/chart-feeds"
      declare const host: HTMLElement
      await mountRadar(host, { data: { series: ["A", "B", "C"] } })
      // @ts-expect-error mounting needs initial dimensions
      await mountRadar(host)
      const chart = await mountRadar(host, {
        animation: false,
        plot: { width: 240, height: 160 },
        data: { series: ["A", "B", "C"], rows: [{ id: "first", values: [4, 4, 4] }] }
      })
      const row = chart.semanticScene().table.rows.find(row => row.id === "first")
      if (!row || row.cells[0] !== 4 || row.cells[1] !== 4 || !row.shape || row.shape.kind !== "rect")
        throw new Error("first keeps source values 4 and 4")
      const replaced = chart.push({ id: "half", values: [2, 2, 2] })
      if (replaced.chart !== "radar" || !replaced.marks.some(mark => mark.id === "half" && mark.values[0] === 2 && mark.values[1] === 2 && mark.values[2] === 2))
        throw new Error("push returns the joined frame")
      // @ts-expect-error radar rows require a values list
      chart.push({ id: "half" })
      chart.dispose()
    `)
    const tsc = createRequire(import.meta.url).resolve("typescript/bin/tsc")
    execFileSync(process.execPath, [tsc, "--strict", "--noEmit", "--target", "es2022", "--module", "nodenext",
      "consumer.mts"], { cwd: consumer, stdio: "inherit" })
  }
  await page.emulateMedia({ reducedMotion: "reduce" })
  await assert.rejects(page.evaluate(async () => {
    const { mountRadar } = await import("@semiotic-experiment/chart-feeds")
    await mountRadar(document.querySelector("main"), { scale: "linear", animation: false })
  }), /Unknown radar option scale/)
  assert.equal(await page.evaluate(() => document.querySelector("main canvas") !== null), false)
  await assert.rejects(page.evaluate(async () => {
    const { mountRadar } = await import("@semiotic-experiment/chart-feeds")
    await mountRadar(document.querySelector("main"), { animation: { transition: { staggerMs: 10 } }, data: { series: ["A", "B", "C"], rows: [] } })
  }), /Solver transitions take/)

  await assert.rejects(page.evaluate(async () => {
    const { mountRadar } = await import("@semiotic-experiment/chart-feeds")
    await mountRadar(document.querySelector("aside"))
  }), /data with series/)

  const result = await page.evaluate(async ({ series, rows }) => {
    const { mountRadar } = await import("@semiotic-experiment/chart-feeds")
    function sample(canvas, x, y) {
      const px = Math.min(canvas.width - 1, Math.max(0, Math.round(x / 240 * canvas.width)))
      const py = Math.min(canvas.height - 1, Math.max(0, Math.round(y / 160 * canvas.height)))
      const pixel = canvas.getContext("2d").getImageData(px, py, 1, 1).data
      return [pixel[0], pixel[1], pixel[2], pixel[3]]
    }
    function read(host, chart) {
      const root = host.querySelector("[data-radar]")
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
    let twoAxes = ""
    let twoCanvas = false
    try {
      await mountRadar(document.querySelector("aside"), { animation: false, data: { series: ["A", "B"], rows: [] } })
    } catch (error) {
      twoAxes = error.message
    }
    twoCanvas = document.querySelector("aside canvas") !== null
    const emptyShots = []
    for (const request of [
      { animation: false, data: { series, rows: [] } },
      { animation: false, data: { series } }
    ]) {
      const empty = await mountRadar(document.querySelector("aside"), request)
      const reading = empty.semanticScene()
      const shot = empty.snapshot()
      const canvas = document.querySelector("aside canvas")
      emptyShots.push({
        total: reading.table.totalRows,
        component: reading.evidence.component,
        status: reading.evidence.status,
        revision: reading.sourceRevision,
        axes: shot.axes.length,
        marks: shot.marks.length,
        idle: empty.push([]).sourceRevision,
        clear: sample(canvas, 120, 80)
      })
      empty.dispose()
    }
    const chart = await mountRadar(document.querySelector("main"), {
      plot: { width: 240, height: 160 },
      title: "Readings",
      description: "Three axes",
      animation: false,
      data: { series, rows }
    })
    window.chart = chart
    const initial = read(document.querySelector("main"), chart)
    const canvas = document.querySelector("main canvas")
    const pixels = {
      first: sample(canvas, 120, 10),
      half: sample(canvas, 120, 80),
      outside: sample(canvas, 20, 20),
      bboxGap: sample(canvas, 55, 100)
    }
    const revision = chart.semanticScene().sourceRevision
    const idle = chart.push([])
    const idleFrame = chart.push({ rows: [], series: ["A", "B", "D"] })
    let duplicate
    try { chart.push([rows[0], rows[0]]) }
    catch (error) { duplicate = error.message }
    let short
    try { chart.push([rows[0], { id: "bad", values: [1, 1] }]) }
    catch (error) { short = error.message }
    let negative
    try { chart.push({ id: "neg", values: [-1, 1, 1] }) }
    catch (error) { negative = error.message }
    let field
    try { chart.push({ id: "sized", values: [1, 1, 1], size: 2 }) }
    catch (error) { field = error.message }
    const preserved = JSON.stringify(chart.snapshot()) === JSON.stringify(initial.shot)
    const fresh = await mountRadar(document.querySelector("aside"), {
      plot: { width: 240, height: 160 }, animation: false, data: { series, rows }
    })
    const rebuilt = fresh.snapshot()
    fresh.dispose()
    return { twoAxes, twoCanvas, emptyShots, initial, pixels, revision, idleRevision: idle.sourceRevision,
      idleFrameRevision: idleFrame.sourceRevision, duplicate, short, negative, field, preserved, rebuilt }
  }, { series, rows })

  assert.equal(result.twoAxes, "radar requires three axes")
  assert.equal(result.twoCanvas, false)
  assert.equal(result.duplicate, "expected distinct nonempty IDs of at most 256 bytes")
  assert.equal(result.short, "one value required per series")
  assert.equal(result.negative, "negative radar value")
  assert.equal(result.field, "Unknown radar field size")
  assert.equal(result.preserved, true)
  assert.equal(result.revision, 0)
  assert.equal(result.idleRevision, 0)
  assert.equal(result.idleFrameRevision, 0)
  for (const empty of result.emptyShots) {
    assert.equal(empty.total, 0)
    assert.equal(empty.component, "RadarChart")
    assert.equal(empty.status, "empty")
    assert.equal(empty.revision, 0)
    assert.equal(empty.idle, 0)
    assert.equal(empty.axes, 0)
    assert.equal(empty.marks, 0)
    near(empty.clear, [0, 0, 0, 0], "empty plot")
  }
  const { initial } = result
  assert.equal(initial.shot.chart, "radar")
  assert.equal(initial.shot.width, width)
  assert.equal(initial.shot.height, height)
  assert.equal(initial.shot.sourceRevision, 0)
  assert.deepEqual(initial.shot.series, series)
  assert.equal(initial.summary, "2 polygons")
  assert.equal(initial.backing, width * 2)
  // The marks are Canvas. The one SVG is the chart's axes and legend, which Rust placed around the plot.
  assert.deepEqual(initial.marks, { circles: 0, svgs: 1, canvas: 1, hidden: "true", stops: [0, ...initial.table.map((_, i) => i ? -1 : 0)] })
  assert.deepEqual(initial.headers, ["Row", "A", "B", "C"])
  assert.deepEqual(initial.page.table.columns, ["A", "B"])
  assert.equal(initial.page.evidence.component, "RadarChart")
  assert.equal(initial.page.evidence.frameType, "xy")
  assert.equal(initial.page.evidence.basis, "render")
  assert.equal(initial.page.evidence.scope, "source rows")
  assert.equal(initial.page.evidence.status, "ok")
  assert.equal(initial.page.evidence.markCount, 2)
  assert.deepEqual(initial.page.evidence.markCountByType, { rect: 2 })
  const rim = [0, 1, 2].map(index => vertex(index, 80))
  const inner = [0, 1, 2].map(index => vertex(index, 40))
  assert.equal(initial.shot.axes.length, 3)
  for (let index = 0; index < 3; index++) {
    assert.deepEqual(initial.shot.axes[index].key, [series[index]])
    closePoints(initial.shot.axes[index].points, [[120, 80], rim[index]], series[index] + " axis")
  }
  const full = initial.shot.marks.find(mark => mark.id === "first")
  const innerMark = initial.shot.marks.find(mark => mark.id === "half")
  closePoints(full.points, rim, "first")
  closePoints(innerMark.points, inner, "half")
  closePoints(result.rebuilt.marks.find(mark => mark.id === "first").points, full.points, "rebuilt first")
  assert.deepEqual(full.values, [4, 4, 4])
  assert.deepEqual(innerMark.values, [2, 2, 2])
  assert.ok(Math.abs(rim[0][0] - 120) < 1e-4 && rim[0][1] < 1, "axis A points up")
  assert.ok(rim[1][0] > 180 && Math.abs(rim[1][1] - 120) < 1e-4, "axis B ends on the lower right")
  const fullRow = initial.page.table.rows.find(row => row.id === "first")
  const halfRow = initial.page.table.rows.find(row => row.id === "half")
  const fullTable = initial.table.find(row => row.id === "first")
  assert.deepEqual(fullRow.cells, [4, 4])
  assert.deepEqual(halfRow.cells, [2, 2])
  assert.equal(fullRow.shape.kind, "rect")
  assert.equal(halfRow.rowIndex, 1)
  assert.ok(halfRow.shape.y > fullRow.shape.y, "the half polygon sits below the full triangle")
  assert.ok(innerMark.x + innerMark.width / 2 < full.x + full.width / 2, "half's box center is left of the full triangle")
  assert.deepEqual(fullTable.cells, ["first", "4", "4", "4"])
  near(result.pixels.first, firstFill, "inside the full triangle")
  near(result.pixels.half, halfFill, "the later polygon owns the center")
  near(result.pixels.outside, [0, 0, 0, 0], "outside the triangle")
  near(result.pixels.bboxGap, [0, 0, 0, 0], "inside the bounding box and outside the triangle")

  const tip = page.locator("main").getByRole("tooltip")
  const group = page.getByRole("group", { name: "Readings" })
  async function hover(x, y) {
    const box = await page.locator("main canvas").boundingBox()
    assert.ok(box, "canvas is painted")
    await page.mouse.move(box.x + x / width * box.width, box.y + y / height * box.height)
    return box
  }
  await hover(55, 100)
  await tip.waitFor({ state: "hidden" })
  await hover(120, 10)
  await tip.waitFor()
  assert.equal(await tip.innerText(), reading(full))
  await hover(120, 80)
  await tip.waitFor()
  assert.equal(await tip.innerText(), reading(innerMark))
  assert.equal(await group.getAttribute("aria-describedby"), await tip.getAttribute("id"))
  const wide = { canvas: await page.locator("main canvas").boundingBox(), tip: await tip.boundingBox() }
  assertBeside(wide.canvas, wide.tip, innerMark, await page.locator("main [role=group]").boundingBox())
  await page.mouse.move(0, 0)
  await tip.waitFor({ state: "hidden" })
  await group.focus()
  await page.keyboard.press("ArrowRight")
  await tip.waitFor()
  assert.equal(await tip.innerText(), reading(full))
  await page.keyboard.press("ArrowRight")
  assert.equal(await tip.innerText(), reading(innerMark))
  const keyed = await page.locator("main canvas").boundingBox()
  assertBeside(keyed, await tip.boundingBox(), innerMark, await page.locator("main [role=group]").boundingBox())
  await page.evaluate(() => { document.querySelector("main").style.width = "160px" })
  await page.waitForFunction(() => document.querySelector("main canvas").getBoundingClientRect().width < 200)
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  const narrowCanvas = await page.locator("main canvas").boundingBox()
  assert.ok(narrowCanvas.width < keyed.width - 20, "160px shrinks the canvas below its intrinsic width")
  assert.equal(await tip.innerText(), reading(innerMark))
  assertBeside(narrowCanvas, await tip.boundingBox(), innerMark, await page.locator("main [role=group]").boundingBox())
  await page.keyboard.press("Shift+ArrowUp")
  assert.equal(await tip.innerText(), reading(full))
  await page.keyboard.press("Shift+ArrowLeft")
  assert.equal(await tip.innerText(), reading(innerMark))
  await page.keyboard.press("Shift+ArrowRight")
  assert.equal(await tip.innerText(), reading(full))
  await page.keyboard.press("Shift+ArrowRight")
  assert.equal(await tip.innerText(), reading(full))
  await page.keyboard.press("Shift+ArrowDown")
  assert.equal(await tip.innerText(), reading(innerMark))
  await page.keyboard.press("Shift+ArrowUp")
  assert.equal(await tip.innerText(), reading(full))
  const updated = await page.evaluate(async input => {
    const before = window.chart.semanticScene().table.rows.find(row => row.id === "first").rowIndex
    const shot = window.chart.push(input)
    const page = window.chart.semanticScene()
    const fresh = await (await import("@semiotic-experiment/chart-feeds")).mountRadar(document.querySelector("aside"), {
      plot: { width: 240, height: 160 }, animation: false, data: { series: ["A", "B", "C"], rows: input }
    })
    const rebuilt = fresh.snapshot()
    fresh.dispose()
    return {
      before,
      after: page.table.rows.find(row => row.id === "first"),
      shot,
      rebuilt,
      summary: document.querySelector("main [data-radar] p").textContent
    }
  }, [half, first])
  assert.equal(updated.before, 0)
  assert.equal(updated.after.rowIndex, 1)
  assert.deepEqual(updated.after.cells, [4, 4])
  closePoints(updated.after.shape ? updated.shot.marks.find(mark => mark.id === "first").points : [], full.points, "pushed first")
  assert.equal(await tip.innerText(), reading(full))
  assert.equal(updated.shot.sourceRevision, 1)
  assert.equal(updated.summary, "2 polygons")
  await page.keyboard.press("Home")
  assert.equal(await tip.innerText(), reading(innerMark))
  const hasOutline = await page.locator("main canvas").evaluate(canvas => {
    const pixels = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data
    return pixels.some((red, i) => i % 4 === 0 && red === 22 && pixels[i+1] === 50 && pixels[i+2] === 61 && pixels[i+3] === 255)
  })
  assert.ok(hasOutline, "The selected inner polygon stays visible behind a later fill")
  closePoints(updated.shot.marks.find(mark => mark.id === "first").points, updated.rebuilt.marks.find(mark => mark.id === "first").points, "pushed rebuild")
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
  // A new spoke must become readable even when the first two coordinates do not change.
  await page.evaluate(() => window.chart.push({
    series: ["A", "B", "C", "D"], rows: [{ id: "first", values: [4, 4, 5, 9] }]
  }))
  assert.deepEqual(await page.locator("main thead th").allTextContents(), ["Row", "A", "B", "C", "D"])
  assert.deepEqual(await page.locator("main tbody td").allTextContents(), ["first", "4", "4", "5", "9"])
  assert.match(await page.locator("main tbody button").getAttribute("aria-label"), /C 5, D 9/)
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
  console.log(browserEngine + " painted axis A upward, read first as A 4, B 4, C 4, kept the half polygon at the center, and checked hover, resize, keys and dismissal.")
}, pkg, [], { deviceScaleFactor: 2 })
