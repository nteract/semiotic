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
      import { loadStaticEvidenceRenderer, mountConnectedScatterplot, type MountedConnectedScatterplot } from "@semiotic-experiment/static-host"
      declare const host: HTMLElement
      const image = (await loadStaticEvidenceRenderer())({ version: 4, chart: "connected-scatterplot", plot: { width: 200, height: 90 },
        rows: [{ id: "a", x: 0, y: 1 }, { id: "b", x: 1, y: 2 }], axes: { x: { extent: [-1, 2] }, y: { extent: [0, 3] } }, direction: true })
      if (image.evidence.direction?.status === "shown") image.evidence.direction.x.toFixed()
      const chart = mountConnectedScatterplot(host, {}, { onChartChange(owner) {
        if (owner) {
          const connected: MountedConnectedScatterplot = owner
          void connected.push({ id: "sample", x: 3, y: 2 })
        }
      } })
      interface Reading { id: string, x: number, y: number }
      const reading: Reading = { id: "one", x: 1, y: 1 }
      void chart.push(reading)
      void chart.update({ direction: true, orderField: "when", data: [
        { id: "b", x: 1, y: 2, when: new Date() }
      ], axes: { x: { extent: [-1, 2] }, y: { extent: [0, 3] } }, annotations: [{ type: "label", pointId: "b", label: "Now" }] })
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
      const paths = [...(marks?.querySelectorAll('[data-layer="line"]') ?? [])]
      return {
        d: paths.length ? paths.map(path => path.getAttribute("d")).join(" ") : null,
        ink: paths.map(path => [path.getAttribute("stroke"), Number(path.getAttribute("stroke-width"))]),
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
  assert.deepEqual(result.initial.ink, [["#440154", 1], ["#fde725", 5]])
  assert.equal(result.initial.d, "M120.0 80.0L0.0 0.0 M0.0 0.0L60.0 20.0")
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
  assert.equal(result.pushed.d, "M120.0 80.0L0.0 0.0 M0.0 0.0L60.0 20.0")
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
  // A request flag is not evidence of a visible direction. Read the actual
  // placed overlay, including the accessibility text, after each commit.
  await page.setViewportSize({ width: 1000, height: 800 })
  for (const renderer of ["svg", "canvas"]) {
    const test = await page.evaluate(async renderer => {
      const { mountConnectedScatterplot, mountLine } = await import("@semiotic-experiment/static-host")
      const host = document.querySelector("main")
      host.style.width = "650px"
      const a = { id: "A", x: 2, y: 0, day: new Date(1) }
      const b = { id: "B", x: 0, y: 2, day: new Date(2) }
      const c = { id: "C", x: 1, y: 1.5, day: new Date(3) }
      const request = { data: [c, a, b], capacity: 3, orderField: "day", direction: true,
        axes: { x: { extent: [-1, 3] }, y: { extent: [-1, 3] } }, animation: false, annotations: [{ type: "label", pointId: "A", label: "Start" }] }
      const chart = mountConnectedScatterplot(host, request, { renderer })
      await chart.ready
      async function read() {
        const placed = (await chart.annotationScene()).annotations
        return { ids: (await chart.semanticScene()).table.rows.map(r => r.id),
          notes: placed.map(a => [a.kind, a.text, a.origin, a.pointId]) }
      }
      const first = await read()
      const { xDomain, yDomain } = (await chart.push([])).scene
      const domain = [xDomain, yDomain]
      const arrow = host.querySelector('[data-annotation-id="path-direction"] path')
      const points = arrow.getAttribute("d").match(/[-+.\de]+/g).map(Number)
      if (arrow.getAttribute("fill") !== "#ffffff" || points.length !== 14) throw Error("Missing white arrow or stem")
      const lines = [points[0] - points[2], points[0] - points[12]]
      const name = host.querySelector('[data-annotation-id="path-direction"]')?.getAttribute("aria-label")
      const prior = await read()
      const d = { id: "D", x: 0.25, y: 0.2, day: 4 }
      const late = await chart.push([d, b]).catch(e => e.message)
      const duplicate = await chart.push([d, { ...d, day: 5 }]).catch(e => e.message)
      const after = await read()
      await chart.push([{ ...a, id: "E", day: 5 }, d])
      await chart.update(structuredClone(request))
      const pushed = await read()
      const failed = await chart.setData([a, { ...b, day: a.day }]).catch(e => e.message)
      const preserved = await read()
      await chart.clear()
      await chart.push([b, a])
      const restarted = await read()
      await chart.update({ ...request, annotations: [], data: [a, b, c].map(p => ({ ...p, day: +p.day + 10 })) })
      const boundary = await chart.push(d).catch(e => e.message)
      await chart.update({ ...request, annotations: [], direction: false })
      const removed = await read()
      const replace = chart.update({ direction: true, animation: false, data: [{ id: "a", x: 0, y: 0 }],
        capacity: undefined, orderField: undefined, axes: undefined, annotations: undefined })
      const queued = chart.push({ id: "b", x: 1, y: 1 })
      await Promise.all([replace, queued])
      const updated = await read()
      chart.dispose()

      const line = mountLine(host, { direction: true, animation: false }, { renderer })
      await line.ready
      const show = async data => {
        await line.setData(data)
        return (await line.annotationScene()).annotations.map(n => n.text)
      }
      const p = (x, y) => ({ x, y, id: String(x) + "/" + y })
      const gap = await show([p(0, 0), p(1, null), p(2, 1)])
      const trailing = await show([p(0, 0), p(1, 1), p(2, null)])
      const crowded = await show([p(0, 0), p(1, 1), p(1.001, 1.001)])
      const retraced = await show([p(0, 0), p(1, 1), { ...p(0, 0), id: "back" }])
      const clear = await show([p(0, 0), p(1, 1)])
      await line.update({ direction: true, data: [p(0, 0), p(1, 1)],
        annotations: [{ type: "band", y0: 0, y1: 1 }] })
      const covered = (await line.annotationScene()).annotations.map(n => n.kind)
      await line.update({ direction: true, animation: false, data: [p(0, 0), p(1, 2), p(2, 0)],
        annotations: [{ type: "trend", layer: "under" }] })
      const distinct = (await line.annotationScene()).annotations.map(n => n.kind)
      await line.setData([p(0, 0), p(1, 1), p(2, 2)])
      const coincident = (await line.annotationScene()).annotations.map(n => n.kind)
      const styled = { direction: true, animation: false, plot: { width: 48, height: 48 }, data: [p(0, 0), p(1, 1)] }
      const kinds = async () => (await line.annotationScene()).annotations.map(n => n.kind)
      await line.update({ ...styled, annotations: undefined })
      const plain = await kinds()
      await line.update({ ...styled, styleRules: [{ when: true, style: { radius: 28 } }] })
      const enlarged = await kinds()
      await line.update({ ...styled, styleRules: [{ when: true, style: { strokeWidth: 8 } }] })
      const thick = await kinds()
      await line.update({ ...styled, styleRules: [{ when: { field: "id", eq: "1/1" }, style: { dataState: "projected" } }] })
      const provisional = (await line.annotationScene()).annotations.map(n => n.text)
      line.dispose()
      return { plain, enlarged, thick, provisional, first, lines, domain, name, prior, late, duplicate, after, pushed, failed, preserved, restarted, boundary,
        removed, updated, gap, trailing, crowded, retraced, clear, covered, distinct, coincident }
    }, renderer)
    assert.deepEqual(test.first, { ids: ["A", "B", "C"], notes: [
      ["label", "Start", "authored", "A"], ["direction", "Latest step from B to C", "motion", "C"]] })
    assert.deepEqual(test.domain, [[-1, 3], [-1, 3]])
    assert.equal(test.name, "Latest step from B to C")
    assert.equal(test.lines.length, 2)
    assert.ok(test.lines.every(dx => dx > 0))
    assert.match(test.late, /advance/)
    assert.match(test.duplicate, /duplicateId/)
    assert.deepEqual(test.after, test.prior)
    assert.deepEqual(test.pushed, { ids: ["C", "D", "E"], notes: [["direction", "Latest step from D to E", "motion", "E"]] })
    assert.match(test.failed, /unique/)
    assert.deepEqual(test.preserved, test.pushed)
    assert.deepEqual(test.restarted.ids, ["A", "B"])
    assert.match(test.boundary, /advance/)
    assert.deepEqual(test.removed.notes, [])
    assert.deepEqual(test.updated.notes, [], "the single 1px segment has no room for an arrow")
    for (const key of ["gap", "trailing", "crowded", "retraced"]) assert.deepEqual(test[key], [], key)
    assert.deepEqual(test.clear, ["Latest step from 0/0 to 1/1"])
    assert.deepEqual(test.covered, ["band"])
    assert.deepEqual(test.distinct, ["trend", "direction"])
    assert.deepEqual(test.coincident, ["trend"])
    assert.deepEqual(test.plain, ["direction"])
    assert.deepEqual(test.enlarged, [])
    assert.deepEqual(test.thick, [])
    assert.deepEqual(test.provisional, ["Latest step from 0/0 to 1/1 (projected)"])
  }
  console.log(browserEngine + " drew connected scatter points A → B → C, including the leftward segment, for initial data and pushes, evicted the oldest point, and checked hover, resize, focus and dismissal.")
}, "@semiotic-experiment/static-host")
