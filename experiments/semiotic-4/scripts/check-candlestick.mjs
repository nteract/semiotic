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
const riseFill = [31, 122, 77, 255]
const fallFill = [163, 59, 59, 255]
const wickFill = [22, 50, 61, 255]
const rise = { id: "rise", x: 0, open: 2, high: 5, low: 1, close: 4 }
const fall = { id: "fall", x: 1, open: 3, high: 5, low: 1, close: 2 }
const earlier = { id: "earlier", x: -1, open: 2, high: 5, low: 1, close: 4 }
const rows = [rise, fall]

function near(actual, expected, label) {
  assert.equal(actual.length, expected.length, label)
  for (let i = 0; i < expected.length; i++)
    assert.ok(Math.abs(actual[i] - expected[i]) <= 2, label + " " + actual + " vs " + expected)
}

function sameMarks(actual, expected) {
  assert.deepEqual(actual.map(mark => [mark.id, mark.role, mark.key, mark.x, mark.y, mark.width, mark.height,
    mark.mid, mark.wickY0, mark.wickY1, mark.open, mark.high, mark.low, mark.close]), expected)
}

function reading(mark) {
  return mark.id + " · open " + mark.open + ", high " + mark.high + ", low " + mark.low + ", close " + mark.close
}

// The tooltip stays inside the chart's frame: the plot, and the axes and legend around it.
function assertBesideBody(canvasBox, tipBox, body, frameBox) {
  const sx = canvasBox.width / width
  const sy = canvasBox.height / height
  const left = canvasBox.x + body.x * sx
  const right = canvasBox.x + (body.x + body.width) * sx
  const top = canvasBox.y + body.y * sy
  const bottom = canvasBox.y + (body.y + body.height) * sy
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
  assert.equal(coversCenter, false, "Tooltip covers the body center: " + JSON.stringify({ tipBox, cx, cy }))
  assert.ok(contained && beside, "Tooltip must fit the chart's frame and face a body edge: " + JSON.stringify({ tipBox, left, right, top, bottom }))
}

await withPackedBrowser(tarball, async ({ page, browserEngine, consumer, wasmRequests }) => {
  if (browserEngine === "chromium") {
    await writeFile(join(consumer, "consumer.mts"), `
      import { mountCandlestick } from "@semiotic-experiment/chart-feeds"
      declare const host: HTMLElement
      const chart = await mountCandlestick(host, {
        animation: false,
        plot: { width: 240, height: 160 },
        data: { bodyWidth: 8, rows: [{ id: "rise", x: 0, open: 2, high: 5, low: 1, close: 4 }] }
      })
      const candle = chart.semanticScene().table.rows.find(row => row.id === "rise")
      if (!candle || candle.cells[0] !== 2 || candle.cells[1] !== 4 || !candle.shape || candle.shape.kind !== "rect" || candle.shape.height !== 80)
        throw new Error("rise keeps source open and close")
      const replaced = chart.push({ id: "fall", x: 1, open: 3, high: 5, low: 1, close: 2 })
      if (replaced.chart !== "candlestick" || replaced.marks.find(mark => mark.id === "fall")?.close !== 2)
        throw new Error("push returns the joined frame")
      // @ts-expect-error candlestick rows have no size measure
      chart.push({ id: "fall", x: 1, open: 3, high: 5, low: 1, close: 2, size: 4 })
      chart.dispose()
    `)
    const tsc = createRequire(import.meta.url).resolve("typescript/bin/tsc")
    execFileSync(process.execPath, [tsc, "--strict", "--noEmit", "--target", "es2022", "--module", "nodenext",
      "consumer.mts"], { cwd: consumer, stdio: "inherit" })
  }
  await page.emulateMedia({ reducedMotion: "reduce" })
  await assert.rejects(page.evaluate(async () => {
    const { mountCandlestick } = await import("@semiotic-experiment/chart-feeds")
    await mountCandlestick(document.querySelector("main"), { scale: "linear", animation: false })
  }), /Unknown candlestick option scale/)
  assert.equal(await page.evaluate(() => document.querySelector("main canvas") !== null), false)

  const result = await page.evaluate(async ({ rise, fall }) => {
    const { mountCandlestick } = await import("@semiotic-experiment/chart-feeds")
    function sample(canvas, x, y) {
      const px = Math.min(canvas.width - 1, Math.max(0, Math.round(x / 240 * canvas.width)))
      const py = Math.min(canvas.height - 1, Math.max(0, Math.round(y / 160 * canvas.height)))
      const pixel = canvas.getContext("2d").getImageData(px, py, 1, 1).data
      return [pixel[0], pixel[1], pixel[2], pixel[3]]
    }
    function read(host, chart) {
      const root = host.querySelector("[data-candlestick]")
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
    let invalid
    try {
      await mountCandlestick(document.querySelector("main"), {
        animation: false,
        data: { rows: [{ id: "bad", x: 0, open: 2, high: 3, low: 4, close: 2 }] }
      })
    } catch (error) { invalid = error.message }
    const invalidPainted = document.querySelector("main canvas") !== null
    const emptyShots = []
    for (const request of [{ animation: false }, { animation: false, data: { rows: [] } }]) {
      const empty = await mountCandlestick(document.querySelector("aside"), request)
      const reading = empty.semanticScene()
      const shot = empty.snapshot()
      const canvas = document.querySelector("aside canvas")
      emptyShots.push({
        total: reading.table.totalRows,
        component: reading.evidence.component,
        status: reading.evidence.status,
        revision: reading.sourceRevision,
        marks: shot.marks.length,
        idle: empty.push([]).sourceRevision,
        clear: sample(canvas, 120, 80)
      })
      empty.dispose()
    }
    const alone = await mountCandlestick(document.querySelector("aside"), {
      plot: { width: 240, height: 160 }, animation: false, data: { rows: [rise] }
    })
    const single = alone.snapshot()
    alone.dispose()
    const chart = await mountCandlestick(document.querySelector("main"), {
      plot: { width: 240, height: 160 },
      title: "Prices",
      description: "Two sessions",
      animation: false,
      data: { rows: [fall, rise] }
    })
    window.chart = chart
    chart.semanticScene().table.columns[0] = "Edited by consumer"
    const initial = read(document.querySelector("main"), chart)
    const canvas = document.querySelector("main canvas")
    const pixels = {
      rise: sample(canvas, 60, 80),
      wick: sample(canvas, 60, 10),
      gap: sample(canvas, 120, 80),
      fall: sample(canvas, 180, 100)
    }
    const revision = chart.semanticScene().sourceRevision
    const idle = chart.push([])
    const idleFrame = chart.push({ rows: [] })
    let duplicate
    try { chart.push([rise, { ...fall, x: rise.x }]) }
    catch (error) { duplicate = error.message }
    let broken
    try { chart.push([rise, { id: "bad", x: 2, open: 2, high: 3, low: 4, close: 2 }]) }
    catch (error) { broken = error.message }
    const preserved = JSON.stringify(chart.snapshot()) === JSON.stringify(initial.shot)
    const fresh = await mountCandlestick(document.querySelector("aside"), {
      plot: { width: 240, height: 160 }, animation: false, data: { rows: [fall, rise] }
    })
    const rebuilt = fresh.snapshot()
    fresh.dispose()
    return { invalid, invalidPainted, emptyShots, single, initial, pixels, revision,
      idleRevision: idle.sourceRevision, idleFrameRevision: idleFrame.sourceRevision,
      duplicate, broken, preserved, rebuilt }
  }, { rise, fall })

  assert.equal(result.invalid, "invalid OHLC interval")
  assert.equal(result.invalidPainted, false)
  assert.equal(result.duplicate, "duplicate candle x")
  assert.equal(result.broken, "invalid OHLC interval")
  assert.equal(result.preserved, true)
  assert.equal(result.revision, 0)
  assert.equal(result.idleRevision, 0)
  assert.equal(result.idleFrameRevision, 0)
  for (const empty of result.emptyShots) {
    assert.equal(empty.total, 0)
    assert.equal(empty.component, "CandlestickChart")
    assert.equal(empty.status, "empty")
    assert.equal(empty.revision, 0)
    assert.equal(empty.idle, 0)
    assert.equal(empty.marks, 0)
    near(empty.clear, [0, 0, 0, 0], "empty plot")
  }
  sameMarks(result.single.marks, [
    ["rise", "rise", ["rise"], 24, 40, 192, 80, 120, 160, 0, 2, 5, 1, 4]
  ])
  const { initial } = result
  assert.equal(initial.shot.width, width)
  assert.equal(initial.shot.height, height)
  assert.equal(initial.shot.sourceRevision, 0)
  assert.equal(initial.summary, "2 candles")
  assert.equal(initial.backing, width * 2)
  // The marks are Canvas. The one SVG is the chart's axes and legend, which Rust placed around the plot.
  assert.deepEqual(initial.marks, { circles: 0, svgs: 1, canvas: 1, hidden: "true", stops: [0, ...initial.table.map((_, i) => i ? -1 : 0)] })
  assert.deepEqual(initial.headers, ["Session", "X", "Open", "High", "Low", "Close"])
  assert.deepEqual(initial.page.table.columns, ["Open", "Close"])
  assert.equal(initial.page.evidence.component, "CandlestickChart")
  assert.equal(initial.page.evidence.frameType, "xy")
  assert.equal(initial.page.evidence.basis, "render")
  assert.equal(initial.page.evidence.scope, "source rows")
  assert.equal(initial.page.evidence.status, "ok")
  assert.equal(initial.page.evidence.markCount, 2)
  assert.deepEqual(initial.page.evidence.markCountByType, { rect: 2 })
  sameMarks(initial.shot.marks, [
    ["rise", "rise", ["rise"], 12, 40, 96, 80, 60, 160, 0, 2, 5, 1, 4],
    ["fall", "fall", ["fall"], 132, 80, 96, 40, 180, 160, 0, 3, 5, 1, 2]
  ])
  sameMarks(result.rebuilt.marks, [
    ["rise", "rise", ["rise"], 12, 40, 96, 80, 60, 160, 0, 2, 5, 1, 4],
    ["fall", "fall", ["fall"], 132, 80, 96, 40, 180, 160, 0, 3, 5, 1, 2]
  ])
  const riseMark = initial.shot.marks[0]
  const riseRow = initial.page.table.rows.find(row => row.id === "rise")
  const riseTable = initial.table.find(row => row.id === "rise")
  assert.equal(riseMark.close, 4)
  assert.equal(riseMark.height, 80)
  assert.notEqual(riseMark.height, riseMark.close)
  assert.deepEqual(riseRow.cells, [2, 4])
  assert.deepEqual(riseRow.shape, { kind: "rect", x: 12, y: 40, width: 96, height: 80 })
  assert.deepEqual(riseTable.cells, ["rise", "0", "2", "5", "1", "4"])
  assert.equal(initial.page.table.statistics[1].max, 4)
  near(result.pixels.rise, riseFill, "rise body")
  near(result.pixels.wick, wickFill, "rise wick above the body")
  near(result.pixels.gap, [0, 0, 0, 0], "gap that a single-candle body width would cover")
  near(result.pixels.fall, fallFill, "fall body")

  const tip = page.locator("main").getByRole("tooltip")
  const group = page.getByRole("group", { name: "Prices" })
  async function hover(x, y, mark) {
    const box = await page.locator("main canvas").boundingBox()
    assert.ok(box, "canvas is painted")
    await page.mouse.move(box.x + x / width * box.width, box.y + y / height * box.height)
    await tip.waitFor()
    assert.equal(await tip.innerText(), reading(mark))
    assert.equal(await group.getAttribute("aria-describedby"), await tip.getAttribute("id"))
    return { canvas: box, tip: await tip.boundingBox() }
  }
  await hover(60, 10, riseMark)
  const wide = await hover(60, 80, riseMark)
  assertBesideBody(wide.canvas, wide.tip, riseMark, await page.locator("main [role=group]").boundingBox())
  await page.mouse.move(0, 0)
  await tip.waitFor({ state: "hidden" })
  await group.focus()
  await page.keyboard.press("ArrowRight")
  await tip.waitFor()
  assert.equal(await tip.innerText(), reading(riseMark))
  await page.keyboard.press("ArrowRight")
  assert.equal(await tip.innerText(), reading(initial.shot.marks[1]))
  await page.keyboard.press("Shift+ArrowLeft")
  assert.equal(await tip.innerText(), reading(riseMark))
  const keyed = await page.locator("main canvas").boundingBox()
  assertBesideBody(keyed, await tip.boundingBox(), riseMark, await page.locator("main [role=group]").boundingBox())
  await page.evaluate(() => { document.querySelector("main").style.width = "160px" })
  await page.waitForFunction(() => document.querySelector("main canvas").getBoundingClientRect().width < 200)
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  const narrowCanvas = await page.locator("main canvas").boundingBox()
  assert.ok(narrowCanvas.width < keyed.width - 20, "160px shrinks the canvas below its intrinsic width")
  assert.equal(await tip.innerText(), reading(riseMark))
  assertBesideBody(narrowCanvas, await tip.boundingBox(), riseMark, await page.locator("main [role=group]").boundingBox())
  // A reading wider than either side can still fit alongside the candle by wrapping.
  await tip.evaluate(el => { el.style.font = "12px/16px monospace" })
  await page.keyboard.press("Shift+ArrowRight")
  await page.keyboard.press("Shift+ArrowLeft")
  const wrapped = await tip.boundingBox()
  assertBesideBody(narrowCanvas, wrapped, riseMark, await page.locator("main [role=group]").boundingBox())
  const rightEdge = narrowCanvas.x + (riseMark.x + riseMark.width) * narrowCanvas.width / width
  assert.ok(wrapped.x >= rightEdge + 5, "Wrapped OHLC reading clears the candle body")
  assert.equal(await tip.innerText(), reading(riseMark))
  await tip.evaluate(el => { el.style.lineHeight = "42px" })
  await page.keyboard.press("Shift+ArrowRight")
  await page.keyboard.press("Shift+ArrowLeft")
  const fallback = await tip.boundingBox()
  const narrowFrame = await page.locator("main [role=group]").boundingBox()
  assert.ok(fallback.width > wrapped.width && fallback.width <= narrowFrame.width + 1, JSON.stringify({ fallback, wrapped, narrowFrame }))
  assert.ok(fallback.height <= narrowFrame.height, "The side column falls back when its text is too tall")
  assert.equal(await tip.innerText(), reading(riseMark))
  await tip.evaluate(el => { el.style.removeProperty("font") })
  await page.keyboard.press("Shift+ArrowRight")
  assert.equal(await tip.innerText(), reading(initial.shot.marks[1]))
  await page.keyboard.press("Shift+ArrowLeft")
  assert.equal(await tip.innerText(), reading(riseMark))
  const updated = await page.evaluate(async input => {
    const before = window.chart.semanticScene().table.rows.find(row => row.id === "rise").rowIndex
    const shot = window.chart.push(input)
    const page = window.chart.semanticScene()
    const fresh = await (await import("@semiotic-experiment/chart-feeds")).mountCandlestick(document.querySelector("aside"), {
      plot: { width: 240, height: 160 }, animation: false, data: { rows: input }
    })
    const rebuilt = fresh.snapshot()
    fresh.dispose()
    return {
      before,
      after: page.table.rows.find(row => row.id === "rise"),
      shot,
      rebuilt,
      summary: document.querySelector("main [data-candlestick] p").textContent
    }
  }, [earlier, ...rows])
  assert.equal(updated.before, 0)
  assert.equal(updated.after.rowIndex, 1)
  assert.deepEqual(updated.after.cells, [2, 4])
  assert.deepEqual(updated.after.shape, { kind: "rect", x: 88, y: 40, width: 64, height: 80 })
  assert.equal(await tip.innerText(), reading(riseMark))
  assert.equal(updated.shot.sourceRevision, 1)
  assert.equal(updated.summary, "3 candles")
  sameMarks(updated.shot.marks, updated.rebuilt.marks.map(mark =>
    [mark.id, mark.role, mark.key, mark.x, mark.y, mark.width, mark.height, mark.mid, mark.wickY0, mark.wickY1, mark.open, mark.high, mark.low, mark.close]))
  sameMarks(updated.shot.marks, [
    ["earlier", "rise", ["earlier"], 8, 40, 64, 80, 40, 160, 0, 2, 5, 1, 4],
    ["rise", "rise", ["rise"], 88, 40, 64, 80, 120, 160, 0, 2, 5, 1, 4],
    ["fall", "fall", ["fall"], 168, 80, 64, 40, 200, 160, 0, 3, 5, 1, 2]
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
  const prices = [
    { id: "doji", x: 0, open: 2, high: 3, low: 1, close: 2 },
    { id: "flat", x: 1, open: 2, high: 2, low: 2, close: 2 }
  ]
  const zeroBodies = await page.evaluate(input => {
    const shot = window.chart.push(input)
    const canvas = document.querySelector("main canvas")
    const page = window.chart.semanticScene()
    return shot.marks.map(mark => {
      const x = mark.x + mark.width / 4
      const y = mark.y
      const pixels = canvas.getContext("2d").getImageData(
        Math.floor(x * canvas.width / shot.width), Math.floor(y * canvas.height / shot.height), 1, 1)
      const box = canvas.getBoundingClientRect()
      return { mark, shape: page.table.rows.find(row => row.id === mark.id).shape,
        pixel: [...pixels.data], clientX: box.left + x * box.width / shot.width,
        clientY: box.top + y * box.height / shot.height }
    })
  }, prices)
  for (const { mark, shape, pixel, clientX, clientY } of zeroBodies) {
    assert.equal(mark.height, 0)
    assert.ok(shape.height > 0, "The semantic body includes the horizontal price mark")
    near(pixel, riseFill, mark.id + " body away from wick")
    await page.mouse.move(clientX, clientY)
    await tip.waitFor()
    assert.equal(await tip.innerText(), reading(mark))
  }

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

  // Rows without an open and a close are ranges, read as low and high.
  {
    const seen = await page.evaluate(async rows => {
      const { mountCandlestick } = await import("@semiotic-experiment/chart-feeds")
      const host = document.querySelector("main")
      const chart = window.chart = await mountCandlestick(host, { plot: { width: 240, height: 160 }, title: "Ranges", data: { rows } })
      const canvas = host.querySelector("canvas")
      const ink = (x, y) => [...canvas.getContext("2d").getImageData(x * 2, y * 2, 1, 1).data]
      const first = { line: ink(60, 80), end: ink(62, 1), flat: ink(180, 80), beside: ink(68, 80) }
      const table = { columns: chart.semanticScene().table.columns, cells: chart.semanticScene().table.rows.map(row => row.cells),
        headers: [...host.querySelectorAll("thead th")].map(cell => cell.textContent), summary: host.querySelector("[data-candlestick] p").textContent }
      let mixed
      try { chart.push([rows[0], { ...rows[1], open: 3, close: 3 }]) } catch (error) { mixed = error.message }
      return { first, table, mixed, shot: chart.snapshot() }
    }, [{ id: "mon", x: 0, low: 1, high: 5 }, { id: "tue", x: 1, low: 3, high: 3 }])
    for (const place of ["line", "end", "flat"]) near(seen.first[place], [38, 117, 130, 255], "range " + place)
    assert.equal(seen.first.beside[3], 0)
    assert.deepEqual(seen.table, { columns: ["Low", "High"], cells: [[1, 5], [3, 3]], headers: ["Session", "X", "Low", "High"], summary: "2 ranges" })
    assert.equal(seen.mixed, "expected an open and a close on every row or on none")
    assert.deepEqual(seen.shot.rows, [{ id: "mon", x: 0, high: 5, low: 1 }, { id: "tue", x: 1, high: 3, low: 3 }])
    const box = await page.locator("main canvas").boundingBox()
    const words = page.locator("main").getByRole("tooltip")
    for (const [x, y, text] of [[60, 40, "mon · low 1, high 5"], [182, 82, "tue · low 3, high 3"]]) {
      await page.mouse.move(box.x + x / 240 * box.width, box.y + y / 160 * box.height)
      await page.waitForFunction(text => document.querySelector('main [role="tooltip"]')?.textContent === text, text)
      assert.equal(await words.innerText(), text)
    }
    await page.mouse.move(box.x + 120, box.y + 80)
    await words.waitFor({ state: "hidden" })
    // The same mount reads candles again when their open and close return.
    const back = await page.evaluate(candle => {
      window.chart.push([candle])
      const columns = window.chart.semanticScene().table.columns
      window.chart.dispose()
      return columns
    }, rise)
    assert.deepEqual(back, ["Open", "Close"])
  }
  const widthSeries = await page.evaluate(async rows => {
    const { mountCandlestick } = await import("@semiotic-experiment/chart-feeds")
    const chart = await mountCandlestick(document.querySelector("main"), { plot: { width: 240, height: 160 }, data: { rows, bodyWidth: 10 } })
    const values = () => [chart.snapshot().bodyWidth, chart.snapshot().marks[0].width, chart.semanticScene().table.rows[0].shape.width]
    const first = values()
    chart.push(rows.slice().reverse())
    const kept = values()
    let refusal
    try { chart.push({ rows, bodyWidth: 0 }) } catch (e) { refusal = e.message }
    const after = values()
    chart.reset({ rows })
    const reset = values()
    chart.dispose()
    return { first, kept, refusal, after, reset }
  }, rows)
  assert.deepEqual(widthSeries, { first: [10, 10, 10], kept: [10, 10, 10], refusal: "Expected a positive bodyWidth",
    after: [10, 10, 10], reset: [undefined, 96, 96] })
  // Each module is fetched once: the solver, and the furniture view that places the axes.
  assert.deepEqual(wasmRequests.map(request => request.file.split("/").pop()).sort(), ["chart-solvers.wasm", "rect-view.wasm"])
  console.log(browserEngine + " painted rise height 80 against source close 4, narrowed bodies when a second x arrived, kept rejected pushes, and checked hover, resize, keys and dismissal.")
}, pkg, [], { deviceScaleFactor: 2 })
