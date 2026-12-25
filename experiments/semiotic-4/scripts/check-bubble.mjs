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
const fill = [38, 117, 130, 255]
const rows = [
  { id: "North", x: 1, y: 3, size: 1 },
  { id: "South", x: 3, y: 1, size: 4 }
]
const east = { id: "East", x: 2, y: 2, size: 1 }

function near(actual, expected, label) {
  assert.equal(actual.length, expected.length, label)
  for (let i = 0; i < expected.length; i++)
    assert.ok(Math.abs(actual[i] - expected[i]) <= 2, label + " " + actual + " vs " + expected)
}

function sameFrame(actual, expected) {
  assert.deepEqual(actual.map(mark => [mark.id, mark.role, mark.key, mark.x, mark.y, mark.radius, mark.size]), expected)
}

// The tooltip stays inside the chart's frame: the plot, and the axes and legend around it.
function assertBesideDisk(canvasBox, tipBox, disk, frameBox) {
  const sx = canvasBox.width / width
  const sy = canvasBox.height / height
  const left = canvasBox.x + (disk.x - disk.radius) * sx
  const right = canvasBox.x + (disk.x + disk.radius) * sx
  const top = canvasBox.y + (disk.y - disk.radius) * sy
  const bottom = canvasBox.y + (disk.y + disk.radius) * sy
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
  assert.equal(coversCenter, false, "Tooltip covers the disk center: " + JSON.stringify({ tipBox, cx, cy }))
  assert.ok(contained && beside, "Tooltip must fit the chart's frame and face a disk edge: " + JSON.stringify({ tipBox, left, right, top, bottom }))
}

await withPackedBrowser(tarball, async ({ page, browserEngine, consumer, wasmRequests }) => {
  if (browserEngine === "chromium") {
    await writeFile(join(consumer, "consumer.mts"), `
      import { mountBubble } from "@semiotic-experiment/chart-feeds"
      declare const host: HTMLElement
      const chart = await mountBubble(host, {
        animation: false,
        plot: { width: 240, height: 160 },
        data: { rows: [
          { id: "North", x: 1, y: 3, size: 1 },
          { id: "South", x: 3, y: 1, size: 4 }
        ] }
      })
      const south = chart.semanticScene().table.rows.find(row => row.id === "South")
      if (!south || south.cells[1] !== 4 || !south.shape || south.shape.kind !== "point" || south.shape.radius !== 12)
        throw new Error("South keeps source size 4")
      const replaced = chart.push([
        { id: "East", x: 2, y: 2, size: 1 },
        { id: "North", x: 1, y: 3, size: 1 },
        { id: "South", x: 3, y: 1, size: 4 }
      ])
      if (replaced.chart !== "bubble" || replaced.marks.find(mark => mark.id === "South")?.size !== 4)
        throw new Error("push returns the joined frame")
      // @ts-expect-error bubble rows require their size measure
      chart.push({ id: "East", x: 2, y: 2 })
      chart.dispose()
    `)
    const tsc = createRequire(import.meta.url).resolve("typescript/bin/tsc")
    execFileSync(process.execPath, [tsc, "--strict", "--noEmit", "--target", "es2022", "--module", "nodenext",
      "consumer.mts"], { cwd: consumer, stdio: "inherit" })
  }
  await page.emulateMedia({ reducedMotion: "reduce" })
  await assert.rejects(page.evaluate(async () => {
    const { mountBubble } = await import("@semiotic-experiment/chart-feeds")
    await mountBubble(document.querySelector("main"), { scale: "linear", animation: false })
  }), /Unknown bubble option scale/)
  assert.equal(await page.evaluate(() => document.querySelector("main canvas") !== null), false)

  const result = await page.evaluate(async ({ rows }) => {
    const { mountBubble } = await import("@semiotic-experiment/chart-feeds")
    function sample(canvas, x, y) {
      const px = Math.min(canvas.width - 1, Math.max(0, Math.round(x / 240 * canvas.width)))
      const py = Math.min(canvas.height - 1, Math.max(0, Math.round(y / 160 * canvas.height)))
      const pixel = canvas.getContext("2d").getImageData(px, py, 1, 1).data
      return [pixel[0], pixel[1], pixel[2], pixel[3]]
    }
    function read(host, chart) {
      const root = host.querySelector("[data-bubble]")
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
    let negativeMount
    try {
      await mountBubble(document.querySelector("main"), {
        animation: false,
        data: { rows: [{ id: "Bad", x: 1, y: 1, size: -1 }] }
      })
    } catch (error) { negativeMount = error.message }
    const negativePainted = document.querySelector("main canvas") !== null
    for (const request of [{ animation: false }, { animation: false, data: { rows: [] } }]) {
      const empty = await mountBubble(document.querySelector("aside"), request)
      const reading = empty.semanticScene()
      if (reading.table.totalRows !== 0 || reading.evidence.component !== "BubbleChart" ||
          reading.evidence.status !== "empty" || reading.sourceRevision !== 0)
        throw new Error("An empty mount must expose an empty bubble page")
      const idle = empty.push([])
      if (idle.sourceRevision !== 0 || idle.marks.length !== 0) throw new Error("An empty push must leave the empty frame")
      empty.dispose()
    }
    const chart = await mountBubble(document.querySelector("main"), {
      plot: { width: 240, height: 160 },
      title: "Cities",
      description: "Two places",
      animation: false,
      data: { rows }
    })
    window.chart = chart
    chart.semanticScene().table.columns[0] = "Edited by consumer"
    const initial = read(document.querySelector("main"), chart)
    const canvas = document.querySelector("main canvas")
    const byId = Object.fromEntries(initial.shot.marks.map(mark => [mark.id, mark]))
    const north = byId.North
    const south = byId.South
    const pixels = {
      north: sample(canvas, north.x, north.y),
      northInside: sample(canvas, north.x + north.radius * 0.75, north.y),
      northOutside: sample(canvas, north.x, north.y + north.radius + 4),
      south: sample(canvas, south.x, south.y),
      southInside: sample(canvas, south.x - south.radius * 0.75, south.y),
      clear: sample(canvas, 2, 2)
    }
    const revision = chart.semanticScene().sourceRevision
    const idle = chart.push([])
    let duplicate
    try { chart.push([{ ...rows[0] }, { ...rows[0] }]) }
    catch (error) { duplicate = error.message }
    let negative
    try { chart.push([{ ...rows[0] }, { id: "Bad", x: 0, y: 0, size: -1 }]) }
    catch (error) { negative = error.message }
    const preserved = JSON.stringify(chart.snapshot()) === JSON.stringify(initial.shot)
    const fresh = await mountBubble(document.querySelector("aside"), {
      plot: { width: 240, height: 160 }, animation: false, data: { rows }
    })
    const rebuilt = fresh.snapshot()
    fresh.dispose()
    return { negativeMount, negativePainted, initial, pixels, revision, idleRevision: idle.sourceRevision,
      duplicate, negative, preserved, rebuilt }
  }, { rows })

  assert.equal(result.negativeMount, "negative bubble size")
  assert.equal(result.negativePainted, false)
  assert.equal(result.duplicate, "expected distinct nonempty IDs of at most 256 bytes")
  assert.equal(result.negative, "negative bubble size")
  assert.equal(result.preserved, true)
  assert.equal(result.revision, 0)
  assert.equal(result.idleRevision, 0)
  const { initial } = result
  assert.equal(initial.shot.width, width)
  assert.equal(initial.shot.height, height)
  assert.equal(initial.shot.sourceRevision, 0)
  assert.equal(initial.summary, "2 points")
  assert.equal(initial.backing, width * 2)
  // The marks are Canvas. The one SVG is the chart's axes and legend, which Rust placed around the plot.
  assert.deepEqual(initial.marks, { circles: 0, svgs: 1, canvas: 1, hidden: "true", stops: [0, ...initial.table.map((_, i) => i ? -1 : 0)] })
  assert.deepEqual(initial.headers, ["Point", "X", "Y", "Size"])
  assert.deepEqual(initial.page.table.columns, ["Point", "Size"])
  assert.equal(initial.page.evidence.component, "BubbleChart")
  assert.equal(initial.page.evidence.frameType, "xy")
  assert.equal(initial.page.evidence.basis, "render")
  assert.equal(initial.page.evidence.scope, "source rows")
  assert.equal(initial.page.evidence.status, "ok")
  assert.equal(initial.page.evidence.markCount, 2)
  assert.deepEqual(initial.page.evidence.markCountByType, { point: 2 })
  sameFrame(initial.shot.marks, [
    ["North", "observation", ["North"], 12, 12, 6, 1],
    ["South", "observation", ["South"], 228, 148, 12, 4]
  ])
  sameFrame(result.rebuilt.marks, [
    ["North", "observation", ["North"], 12, 12, 6, 1],
    ["South", "observation", ["South"], 228, 148, 12, 4]
  ])
  const south = initial.shot.marks[1]
  const southRow = initial.page.table.rows.find(row => row.id === "South")
  const southTable = initial.table.find(row => row.id === "South")
  assert.equal(south.size, 4)
  assert.equal(south.radius, 12)
  assert.deepEqual(southRow.cells, ["South", 4])
  assert.deepEqual(southRow.shape, { kind: "point", x: 228, y: 148, radius: 12 })
  assert.deepEqual(southTable.cells, ["South", "3", "1", "4"])
  assert.equal(initial.page.table.statistics[1].max, 4)
  near(result.pixels.north, fill, "North center")
  near(result.pixels.northInside, fill, "inside North but outside a linear radius")
  near(result.pixels.northOutside, [0, 0, 0, 0], "outside North")
  near(result.pixels.south, fill, "South center")
  near(result.pixels.southInside, fill, "inside South but outside North's radius")
  near(result.pixels.clear, [0, 0, 0, 0], "empty corner")

  const tip = page.locator("main").getByRole("tooltip")
  const group = page.getByRole("group", { name: "Cities" })
  async function hover(mark) {
    const box = await page.locator("main canvas").boundingBox()
    assert.ok(box, "canvas is painted")
    await page.mouse.move(box.x + mark.x / width * box.width, box.y + mark.y / height * box.height)
    await tip.waitFor()
    assert.equal(await tip.innerText(), mark.id + " · " + mark.size)
    assert.equal(await group.getAttribute("aria-describedby"), await tip.getAttribute("id"))
    return { canvas: box, tip: await tip.boundingBox() }
  }
  const wide = await hover(south)
  assertBesideDisk(wide.canvas, wide.tip, south, await page.locator("main [role=group]").boundingBox())
  await page.mouse.move(0, 0)
  await tip.waitFor({ state: "hidden" })
  await group.focus()
  await page.keyboard.press("ArrowRight")
  await tip.waitFor()
  assert.equal(await tip.innerText(), "North · 1")
  await page.keyboard.press("ArrowRight")
  assert.equal(await tip.innerText(), "South · 4")
  const keyed = await page.locator("main canvas").boundingBox()
  assertBesideDisk(keyed, await tip.boundingBox(), south, await page.locator("main [role=group]").boundingBox())
  await page.evaluate(() => { document.querySelector("main").style.width = "160px" })
  await page.waitForFunction(() => document.querySelector("main canvas").getBoundingClientRect().width < 200)
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  const narrowCanvas = await page.locator("main canvas").boundingBox()
  assert.ok(narrowCanvas.width < keyed.width - 20, "160px shrinks the canvas below its intrinsic width")
  assert.equal(await tip.innerText(), "South · 4")
  assertBesideDisk(narrowCanvas, await tip.boundingBox(), south, await page.locator("main [role=group]").boundingBox())
  await page.keyboard.press("Shift+ArrowLeft")
  assert.equal(await tip.innerText(), "North · 1")
  await page.keyboard.press("Shift+ArrowRight")
  assert.equal(await tip.innerText(), "South · 4")
  await page.keyboard.press("Shift+ArrowUp")
  assert.equal(await tip.innerText(), "North · 1")
  await page.keyboard.press("Shift+ArrowDown")
  assert.equal(await tip.innerText(), "South · 4")
  const updated = await page.evaluate(async input => {
    const before = window.chart.semanticScene().table.rows.find(row => row.id === "South").rowIndex
    const shot = window.chart.push(input)
    const page = window.chart.semanticScene()
    const fresh = await (await import("@semiotic-experiment/chart-feeds")).mountBubble(document.querySelector("aside"), {
      plot: { width: 240, height: 160 }, animation: false, data: { rows: input }
    })
    const rebuilt = fresh.snapshot()
    fresh.dispose()
    return {
      before,
      after: page.table.rows.find(row => row.id === "South"),
      shot,
      rebuilt,
      summary: document.querySelector("main [data-bubble] p").textContent
    }
  }, [east, ...rows])
  assert.equal(updated.before, 1)
  assert.equal(updated.after.rowIndex, 2)
  assert.equal(updated.after.cells[1], 4)
  assert.deepEqual(updated.after.shape, { kind: "point", x: 228, y: 148, radius: 12 })
  assert.equal(await tip.innerText(), "South · 4")
  assert.equal(updated.shot.sourceRevision, 1)
  assert.equal(updated.summary, "3 points")
  sameFrame(updated.shot.marks, updated.rebuilt.marks.map(mark =>
    [mark.id, mark.role, mark.key, mark.x, mark.y, mark.radius, mark.size]))
  sameFrame(updated.shot.marks, [
    ["East", "observation", ["East"], 120, 80, 6, 1],
    ["North", "observation", ["North"], 12, 12, 6, 1],
    ["South", "observation", ["South"], 228, 148, 12, 4]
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
    return { message, scene, canvas: document.querySelector("main canvas") !== null, keep: document.querySelector("#keep") !== null }
  })
  assert.match(disposed.message, /disposed/)
  assert.match(disposed.scene, /disposed/)
  assert.equal(disposed.canvas, false)
  assert.equal(disposed.keep, true)

  // Categories color the points, name a legend and dim from it. They never move a point.
  {
    const request = { plot: { width: 240, height: 160 }, data: { rows: [
      { id: "one", x: 0, y: 0, size: 4, category: "East" }, { id: "two", x: 1, y: 1, size: 4, category: "West" }] } }
    const seen = await page.evaluate(async request => {
      const { mountBubble: mount } = await import("@semiotic-experiment/chart-feeds")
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
  // Each module is fetched once: the solver, and the furniture view that places the axes.
  assert.deepEqual(wasmRequests.map(request => request.file.split("/").pop()).sort(), ["chart-solvers.wasm", "rect-view.wasm"])
  console.log(browserEngine + " painted bubble radii 6 and 12, read South's source size 4, kept rejected pushes, and checked hover, resize, keys and dismissal.")
}, pkg, [], { deviceScaleFactor: 2 })
