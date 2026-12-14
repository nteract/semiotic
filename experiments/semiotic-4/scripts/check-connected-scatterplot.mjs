import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { writeFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { join } from "node:path"
import { checkMountedLayout } from "./check-mounted-layout.mjs"
import { assertBesideTooltip, auditMountedChart, withPackedBrowser } from "./packed-browser-consumer.mjs"

const [tarball] = process.argv.slice(2)
assert.ok(tarball, "Expected a static-host tarball")

const full = [
  { id: "A", x: 120, y: 80 },
  { id: "B", x: 0, y: 0 },
  { id: "C", x: 60, y: 20 }
]
const left = [
  { id: "A", x: 120, y: 80 },
  { id: "B", x: 0, y: 0 }
]
const kept = [
  { id: "B", x: 0, y: 0 },
  { id: "C", x: 120, y: 80 }
]

await withPackedBrowser(tarball, async ({ page, browserEngine, consumer }) => {
  if (browserEngine === "chromium") {
    await writeFile(join(consumer, "consumer.mts"), `
      import { mountConnectedScatterplot, type MountedConnectedScatterplot } from "@semiotic-experiment/static-host"
      declare const host: HTMLElement
      const chart = mountConnectedScatterplot(host, {}, { onChartChange(owner) {
        if (owner) {
          const connected: MountedConnectedScatterplot = owner
          void connected.push({ id: "sample", x: 3, y: 2 })
        }
      } })
      chart()
    `)
    const tsc = createRequire(import.meta.url).resolve("typescript/bin/tsc")
    execFileSync(process.execPath, [tsc, "--strict", "--noEmit", "--target", "es2022", "--module", "nodenext",
      "consumer.mts"], { cwd: consumer, stdio: "inherit" })
  }
  await page.emulateMedia({ reducedMotion: "reduce" })
  const result = await page.evaluate(async () => {
    const api = await import("@semiotic-experiment/static-host")
    const mountConnectedScatterplot = (host, request, options) => api.mountConnectedScatterplot(host, request, { ...options, renderer: "svg" })
    const points = [
      { id: "A", x: 2, y: 0 },
      { id: "B", x: 0, y: 2 },
      { id: "C", x: 1, y: 1.5 }
    ]
    const plot = { width: 120, height: 80 }
    function ink(root) {
      const marks = root.querySelector('[data-layer="marks"]')
      const path = marks?.querySelector('[data-layer="line"]')
      return {
        d: path ? path.getAttribute("d") : null,
        circles: [...(marks?.querySelectorAll("circle") ?? [])].map(mark => ({
          id: mark.getAttribute("data-source-id"),
          x: Number(mark.getAttribute("cx")),
          y: Number(mark.getAttribute("cy"))
        }))
      }
    }
    function read(root, frame) {
      return {
        ...ink(root),
        rows: frame.scene.rows.map(row => row.id),
        segment: frame.scene.segments
      }
    }
    const scratch = document.createElement("div")
    document.body.append(scratch)
    let order
    try { mountConnectedScatterplot(scratch, { orderAccessor: "t", data: points, plot, animation: false }) }
    catch (error) { order = error.message }
    const orderPainted = scratch.querySelector("svg") !== null
    let missingInitial
    try { mountConnectedScatterplot(scratch, { data: [{ id: "A", x: 1, y: null }], plot, animation: false }) }
    catch (error) { missingInitial = error.message }
    scratch.remove()

    const main = document.querySelector("main")
    main.style.width = "40vw"
    const aside = document.querySelector("aside")
    const initialChart = mountConnectedScatterplot(main, { data: points, plot, animation: false })
    const pushedChart = mountConnectedScatterplot(aside, { plot, animation: false })
    window.initialChart = initialChart
    window.pushedChart = pushedChart
    await Promise.all([initialChart.ready, pushedChart.ready])
    const initial = read(main, await initialChart.push([]))
    await pushedChart.push(points[0])
    const afterAB = read(aside, await pushedChart.push(points[1]))
    const pushed = read(aside, await pushedChart.push(points[2]))
    const before = JSON.stringify(ink(aside))
    const observations = await pushedChart.semanticScene()
    let duplicate
    try { await pushedChart.push({ id: "A", x: 9, y: 9 }) }
    catch (error) { duplicate = error.message }
    const valid = { id: "valid", x: 0, y: 1 }
    const missing = await pushedChart.push([valid, { id: "D", x: 1, y: null }])
      .catch(error => error.message)
    const preserved = JSON.stringify(ink(aside)) === before
    const afterRejections = await pushedChart.semanticScene()
    const recovered = read(aside, await pushedChart.push(valid))

    const windowHost = document.createElement("div")
    document.body.append(windowHost)
    const windowInitialChart = mountConnectedScatterplot(windowHost, { data: points, capacity: 2, plot, animation: false })
    await windowInitialChart.ready
    const windowInitial = read(windowHost, await windowInitialChart.push([]))
    windowInitialChart.dispose()
    windowHost.replaceChildren()
    const owners = []
    const windowPushChart = mountConnectedScatterplot(windowHost, { capacity: 2, plot, animation: false },
      { onChartChange: owner => owners.push(owner) })
    await windowPushChart.ready
    await windowPushChart.push(points[0])
    await windowPushChart.push(points[1])
    const windowPushed = read(windowHost, await windowPushChart.push(points[2]))
    const retained = await windowPushChart.semanticScene(0, 1)
    windowPushChart()
    const lifecycle = owners.map(owner => owner === null ? "disposed" : owner === windowPushChart ? "mounted" : "other")
    windowHost.remove()

    const emptyHost = document.createElement("div")
    document.body.append(emptyHost)
    const emptyChart = mountConnectedScatterplot(emptyHost, { data: [], plot, animation: false })
    await emptyChart.ready
    const empty = read(emptyHost, await emptyChart.push([]))
    emptyChart.dispose()
    emptyHost.remove()

    return {
      order, orderPainted, missingInitial, initial, afterAB, pushed, duplicate, missing, preserved,
      windowInitial, windowPushed, empty, observations, afterRejections, recovered, retained, lifecycle,
      title: main.querySelector("svg")?.getAttribute("aria-label") ?? ""
    }
  })

  assert.equal(result.order, "Unknown connected scatter option orderAccessor")
  assert.equal(result.orderPainted, false)
  assert.match(result.missingInitial, /finite y/)
  assert.deepEqual(result.initial.rows, ["A", "B", "C"])
  assert.deepEqual(result.initial.segment, [full])
  assert.deepEqual(result.initial.circles, full)
  assert.equal(result.initial.d, "M120.0 80.0L0.0 0.0L60.0 20.0")
  assert.ok(result.initial.circles[1].x < result.initial.circles[0].x)
  assert.ok(result.initial.circles[2].x > result.initial.circles[1].x)
  assert.deepEqual(result.afterAB.rows, ["A", "B"])
  assert.deepEqual(result.afterAB.segment, [left])
  assert.deepEqual(result.afterAB.circles, left)
  assert.equal(result.afterAB.d, "M120.0 80.0L0.0 0.0")
  assert.ok(result.afterAB.circles[1].x < result.afterAB.circles[0].x)
  assert.deepEqual(result.pushed.rows, ["A", "B", "C"])
  assert.deepEqual(result.pushed.segment, [full])
  assert.deepEqual(result.pushed.circles, full)
  assert.equal(result.pushed.d, "M120.0 80.0L0.0 0.0L60.0 20.0")
  assert.equal(result.duplicate, "duplicateId")
  assert.match(result.missing, /finite y/)
  assert.equal(result.preserved, true)
  assert.deepEqual(result.afterRejections, result.observations)
  assert.deepEqual(result.recovered.rows, ["A", "B", "C", "valid"])
  assert.deepEqual(result.recovered.circles.map(mark => mark.id), result.recovered.rows)
  assert.deepEqual(result.lifecycle, ["mounted", "disposed"])
  const { table, evidence } = result.observations
  assert.equal(evidence.component, "ConnectedScatterplot")
  assert.equal(evidence.ariaLabel, "Connected scatterplot")
  assert.deepEqual(evidence.markCountByType, { point: 3, line: 1 })
  assert.equal(evidence.sourceRowCount, 3)
  assert.equal(evidence.drawnRowCount, 3)
  assert.equal(evidence.omittedRowCount, 0)
  assert.deepEqual(table.rows.map(({ id, shape }) => ({ id, x: shape.x, y: shape.y })), result.pushed.circles)
  assert.equal(table.rows[1].navigation.next, 2)
  assert.equal(table.rows[2].navigation.left, 1)
  assert.equal(result.retained.table.totalRows, 2)
  assert.deepEqual(result.retained.table.rows.map(row => row.id), ["B"])
  assert.equal(result.retained.table.nextOffset, 1)
  assert.deepEqual(result.windowInitial.rows, ["B", "C"])
  assert.deepEqual(result.windowInitial.segment, [kept])
  assert.deepEqual(result.windowInitial.circles, kept)
  assert.equal(result.windowInitial.d, "M0.0 0.0L120.0 80.0")
  assert.deepEqual(result.windowPushed.rows, ["B", "C"])
  assert.deepEqual(result.windowPushed.segment, [kept])
  assert.deepEqual(result.windowPushed.circles, kept)
  assert.equal(result.windowPushed.d, "M0.0 0.0L120.0 80.0")
  assert.deepEqual(result.empty.rows, [])
  assert.deepEqual(result.empty.segment, [])
  assert.deepEqual(result.empty.circles, [])
  assert.equal(result.empty.d, null)
  assert.equal(result.title, "Connected scatterplot")
  assert.deepEqual(await page.locator("main tbody tr").evaluateAll(rows =>
    rows.map(row => Array.from(row.cells, cell => cell.textContent))), [
    ["A", "2", "0", "Plotted"], ["B", "0", "2", "Plotted"], ["C", "1", "1.5", "Plotted"]
  ])

  await checkMountedLayout(page, "initialChart", "connected scatterplot")
  await auditMountedChart(page, "main")
  const mark = page.locator('main [data-source-id="C"]')
  const tip = page.locator("main").getByRole("tooltip")
  await mark.hover()
  await tip.waitFor()
  assert.equal(await tip.innerText(), "C · X: 1 · Y: 1.5")
  await assertBesideTooltip(mark, tip)
  const graphic = page.locator("main svg").first()
  const wide = await graphic.boundingBox()
  await page.setViewportSize({ width: 400, height: 700 })
  const narrow = await graphic.boundingBox()
  assert.ok(narrow.width < wide.width, "The plotted SVG shrank")
  await page.mouse.move(0, 0)
  await tip.waitFor({ state: "hidden" })
  const box = await mark.boundingBox()
  await page.mouse.move(Math.round(box.x + box.width / 2), Math.round(box.y + box.height / 2))
  await tip.waitFor()
  await assertBesideTooltip(mark, tip)
  await page.mouse.move(0, 0)
  await tip.waitFor({ state: "hidden" })
  await mark.focus()
  await tip.waitFor()
  assert.equal(await tip.innerText(), "C · X: 1 · Y: 1.5")
  await page.keyboard.press("Shift+ArrowRight")
  assert.equal(await page.locator(":focus").getAttribute("data-source-id"), "A")
  await page.keyboard.press("ArrowRight")
  assert.equal(await page.locator(":focus").getAttribute("data-source-id"), "B")
  await page.keyboard.press("Escape")
  await tip.waitFor({ state: "hidden" })
  assert.equal(await page.getByRole("tooltip").count(), 0)
  await page.evaluate(() => {
    window.initialChart.dispose()
    window.pushedChart.dispose()
  })
  console.log(browserEngine + " drew connected scatter points A → B → C, including the leftward segment, for initial data and pushes, evicted the oldest point, and checked hover, resize, focus and dismissal.")
}, "@semiotic-experiment/static-host")
