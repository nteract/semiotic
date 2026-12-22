import assert from "node:assert/strict"
import { withPackedBrowser } from "./packed-browser-consumer.mjs"

const [scatter, statics] = process.argv.slice(2)
assert.ok(scatter && statics, "Usage: node scripts/check-scatter-annotations.mjs SCATTER_TGZ STATIC_TGZ")
const hostPackage = "@semiotic-experiment/scatter-host"
const annotationPackage = "@semiotic-experiment/static-host"
const annotationEntry = annotationPackage + "/scatter-annotations"

await withPackedBrowser(scatter, async ({ page }) => {
  const fits = await page.evaluate(async ({ hostPackage, annotationEntry }) => {
    const { mountScatterplot } = await import(hostPackage)
    const { scatterAnnotations } = await import(annotationEntry)
    const root = document.querySelector("main")
    const result = []
    for (const regression of [true, "polynomial", "loess", false]) {
      const annotations = await scatterAnnotations({ regression })
      const data = [0, 1, 2, 3, 4].map(x => ({ id: String(x), x, y: x, size: 1 }))
      data.push({ id: "undrawn", x: 0, y: 4, size: null })
      const chart = await mountScatterplot(root, {
        data, plot: { width: 320, height: 160 },
        points: { size: { label: "Weight", domain: [0, 1], range: [2, 6] } }
      }, { animation: false, annotations })
      await chart.ready
      const label = root.querySelector("[data-annotation-id]")?.getAttribute("aria-label")
      const path = root.querySelector("[data-scatter-underlay] path")?.getAttribute("d")
      result.push([label ?? null, regression === true ? path : null])
      chart.dispose()
    }
    return result
  }, { hostPackage, annotationEntry })
  assert.deepEqual(fits, [["Linear trend", "M0,160 L80,120 L160,80 L240,40 L320,0"],
    ["Polynomial trend", null], ["LOESS trend", null], [null, null]])
  for (const renderer of ["svg", "canvas"]) for (const worker of [false, true]) {
    const latest = await page.evaluate(async ({ hostPackage, annotationEntry, renderer, worker }) => {
      const { mountScatter, mountWorkerScatter, loadScatterRuntime } = await import(hostPackage)
      const { scatterAnnotations } = await import(annotationEntry)
      const annotations = await scatterAnnotations([{ id: "latest", type: "label", anchor: "latest", label: "Last arrival" }])
      const [a, b, id] = renderer === "svg" ? ["a", "b", "last"] : [3, 4, 0]
      const root = document.querySelector("main")
      const last = { id, x: 5, y: 5, size: null }
      const request = { version: 2, capacity: 4, plot: { width: 320, height: 160 },
        idType: typeof id === "string" ? "string" : "u32",
        points: { size: { label: "Weight", domain: [0, 1], range: [2, 6] } },
        data: [{ id: a, x: 0, y: 0, size: 1 }, { id: b, x: 10, y: 10, size: 1 }, last] }
      const chart = worker ? mountWorkerScatter(root, request, { renderer, annotations })
        : mountScatter(root, await loadScatterRuntime(), request, { renderer, annotations })
      await chart.ready
      const visible = () => !!root.querySelector('[data-annotation-id="latest"]')
      const before = visible()
      const result = await chart.dispatch({ op: "update", row: { ...last, size: 1 }, expectedRevision: chart.committedRevision })
      if ("error" in result) throw Error(result.error)
      await chart.presented?.(result.revision)
      const after = visible()
      chart.dispose()
      return [before, after]
    }, { hostPackage, annotationEntry, renderer, worker })
    assert.deepEqual(latest, [false, true], "latest waits for the last retained row to have a mark")
    const ids = renderer === "svg" ? ["lo", "hi", "anchor", "crossing", "far"] : [3, 17, 0, 24, 37]
    await page.evaluate(async ({ hostPackage, annotationEntry, renderer, worker, ids }) => {
      const { loadScatterRuntime, mountScatter, mountWorkerScatter } = await import(hostPackage)
      const { scatterAnnotations } = await import(annotationEntry)
      const annotations = await scatterAnnotations({
        regression: { id: "fit", strokeWidth: 2.5, strokeDasharray: "5,4", color: "#70409a" },
        annotations: [
          { id: "alarm", type: "label", pointId: ids[2], label: "Check reading", priority: 1.75, allowedDataOverlap: 12 },
          { id: "range", type: "band", y0: 4, y1: 6, layer: "under", fill: "#ffee99", fillOpacity: 1 }
        ]
      })
      const root = document.querySelector("main")
      const request = { version: 2, capacity: 6, idType: typeof ids[2] === "string" ? "string" : "u32",
        plot: { width: 360, height: 200 }, data: [{ id: ids[0], x: 0, y: 0 }, { id: ids[1], x: 10, y: 10 }, { id: ids[2], x: 5, y: 5 }] }
      window.chart = worker ? mountWorkerScatter(root, request, { renderer, annotations })
        : mountScatter(root, await loadScatterRuntime(), request, { renderer, annotations })
      await chart.ready
      window.commit = async command => {
        const receipt = await chart.dispatch({ ...command, expectedRevision: chart.committedRevision })
        if ("error" in receipt) throw Error(receipt.error)
        await chart.presented?.(receipt.revision)
        if (chart.presentationError) throw chart.presentationError
      }
    }, { hostPackage, annotationEntry, renderer, worker, ids })
    const fit = page.locator('[data-scatter-underlay] [data-annotation-owner="fit"]')
    assert.deepEqual(await fit.evaluate(el => ["d", "stroke", "stroke-width", "stroke-dasharray"].map(k => el.getAttribute(k))),
      ["M0,200 L180,100 L360,0", "#70409a", "2.5", "5,4"])
    assert.equal(await page.locator('[data-annotation-id="fit"]').getAttribute("aria-label"), "Linear trend")
    const annotation = page.locator('[data-annotation-id="alarm"]')
    const under = page.locator('[data-scatter-underlay] [data-annotation-owner="range"]')
    await under.waitFor({ state: "visible" })
    assert.ok(await under.evaluate((shape, renderer) =>
      shape.closest("[data-scatter-underlay]").nextElementSibling.localName === renderer, renderer))
    async function labelBox() {
      const handle = await page.waitForFunction(() => {
        const rect = document.querySelector('[data-annotation-id="alarm"] [data-annotation-label]')?.getBoundingClientRect()
        return rect && rect.width > 0 && rect.height > 0 && rect.toJSON()
      })
      return handle.jsonValue()
    }
    assert.equal(await annotation.getAttribute("data-annotation-side"), "ne")
    const placed = await page.evaluate(() => chart.annotationScene())
    assert.equal(placed.status, "available")
    assert.deepEqual(placed.annotations.map(note => [note.id, note.kind, note.origin]), [
      ["fit", "trend", "authored"], ["alarm", "label", "authored"], ["range", "band", "authored"]])
    assert.equal(placed.annotations[0].placement, null)
    assert.equal(placed.annotations[0].text, "Linear trend")
    assert.equal(placed.annotations[1].placement.side, "ne")
    assert.equal(placed.annotations[1].pointId, ids[2])
    assert.equal(placed.annotations[2].placement, null)
    assert.match(placed.annotations[2].text, /band/i)
    const before = await labelBox()
    const graze = typeof ids[2] === "string" ? "skim" : 4
    await page.evaluate(async id => commit({ op: "append", row: { id, x: 182 / 36, y: 5.65 } }), graze)
    assert.equal(await annotation.getAttribute("data-annotation-side"), "ne", "A grazing mark stays within the author's overlap allowance")
    const near = await markLocation(graze)
    const grazedWidth = Math.max(0, Math.min(near.x + 3, before.right) - Math.max(near.x - 3, before.left))
    const grazedHeight = Math.max(0, Math.min(near.y + 3, before.bottom) - Math.max(near.y - 3, before.top))
    assert.ok(grazedWidth * grazedHeight > 0 && grazedWidth * grazedHeight <= 12)
    await page.evaluate(async id => {
      const r = await chart.push({ id, x: 5.6, y: 5.6 })
      if ("error" in r) throw Error(r.error)
      await chart.presented?.(r.revision)
    }, ids[3])
    const after = await labelBox()
    const side = await annotation.getAttribute("data-annotation-side")
    assert.notEqual(side, "ne")
    assert.ok(before.width > 0 && after.width > 0, JSON.stringify({ renderer, worker, before, after }))
    async function markLocation(sourceId = ids[3]) {
      return page.evaluate(({ renderer, id }) => {
        const surface = document.querySelector(renderer === "svg" ? "[data-scatter-plot] > svg[data-source-revision]" : "[data-scatter-plot] > canvas")
        const s = chart.snapshot(), names = new Map(s.sourceMap)
        const [,x,y] = s.marks.find(([key]) => names.get(key) === id)
        const box = surface.getBoundingClientRect()
        const { plotRect, viewport } = s.presentation
        return { x: box.left + (plotRect.x + x) * box.width / viewport.width,
          y: box.top + (plotRect.y + y) * box.height / viewport.height }
      }, { renderer, id: sourceId })
    }
    function inside(point, r) {
      return point.x >= r.x && point.x <= r.x + r.width && point.y >= r.y && point.y <= r.y + r.height
    }
    const location = await markLocation()
    assert.ok(inside(location, before), "The pushed mark occupies the old label")
    assert.ok(!inside(location, after), "The retained label clears the pushed mark")
    const pixels = await page.evaluate(async ({ png, x, y }) => {
      const img = new Image()
      img.src = "data:image/png;base64," + png
      await img.decode()
      const canvas = document.createElement("canvas")
      canvas.width = img.width
      canvas.height = img.height
      const ctx = canvas.getContext("2d")
      ctx.drawImage(img, 0, 0)
      const color = dx => Array.from(ctx.getImageData(Math.floor(x) + dx, Math.floor(y), 1, 1).data)
      return [color(0), color(-10)]
    }, { png: (await page.screenshot({ scale: "css" })).toString("base64"), ...location })
    assert.deepEqual(pixels, [[36,104,172,255], [255,238,153,255]], "The point is painted above its band")
    const tip = page.locator("main [role=tooltip]")
    async function hoverMark() {
      const point = await markLocation()
      await page.mouse.move(point.x, point.y)
      await tip.waitFor({ state: "visible" })
      assert.equal((await tip.innerText()).split("\n")[0], String(ids[3]))
      assert.match(await tip.innerText(), /5\.6/)
      const rect = await tip.boundingBox()
      assert.ok(Math.hypot(Math.max(rect.x - point.x, point.x - rect.x - rect.width, 0),
        Math.max(rect.y - point.y, point.y - rect.y - rect.height, 0)) < 30)
    }
    await hoverMark()
    await page.evaluate(async id => commit({ op: "append", row: { id, x: 1, y: 1 } }), ids[4])
    assert.equal(await annotation.getAttribute("data-annotation-side"), side)
    const samples = async () => (await fit.getAttribute("d")).match(/-?[\d.]+(?:e[+-]?\d+)?/gi).map(Number)
    const beforeFit = await samples()
    assert.equal(beforeFit.length, 12)
    assert.notEqual(beforeFit.at(-1), 0)
    await page.evaluate(async () => commit({ op: "resizeViewport", plot: { width: 300, height: 160 } }))
    await hoverMark()
    const resized = await samples()
    assert.equal(resized.at(-2), 300)
    assert.ok(Math.abs(resized.at(-1) - beforeFit.at(-1) * 0.8) < 1e-8)
    await page.locator("main [data-scatter-plot]").focus()
    await page.keyboard.press("Escape")
    await tip.waitFor({ state: "hidden" })
    await page.evaluate(async numeric => {
      const rows = [41, 42, 43].map(id => ({ id: numeric ? id : "next-" + id, x: 3, y: 3 }))
      await commit({ op: "appendBatch", rows })
    }, typeof ids[2] === "number")
    assert.equal(await annotation.count(), 0)
    const applied = await page.evaluate(async numeric => {
      const revision = chart.committedRevision
      const id = numeric ? 41 : "next-41"
      const scene = await chart.semanticScene()
      const row = scene.table.rows.find(row => row.id === id)
      const note = { type: "callout", pointId: row.id, label: "Reading " + row.cells[1] }
      const applied = await chart.setAnswerAnnotations([note], revision)
      const visible = document.querySelector('[data-annotation-id="answer-0"]')?.getAttribute("aria-label")
      const projected = chart.annotationScene()
      await commit({ op: "append", row: { id: numeric ? 99 : "new-observation", x: 8, y: 8 } })
      const stale = await chart.setAnswerAnnotations([note], revision)
      return { applied, visible, stale, returned: projected.annotations.find(n => n.origin === "answer")?.pointId,
        cleared: chart.annotationScene().annotations.every(n => n.origin === "authored") }
    }, typeof ids[2] === "number")
    assert.deepEqual(applied, { applied: true, visible: "Reading 3", stale: false,
      returned: typeof ids[2] === "number" ? 41 : "next-41", cleared: true })
    assert.equal(await page.locator('[data-annotation-id="answer-0"]').count(), 0)
    await page.evaluate(() => chart.dispose())
    assert.equal(await page.locator("[data-scatter-annotations]").count(), 0)
  }
}, hostPackage, [{ name: annotationPackage, specifier: annotationEntry, tarball: statics }])
console.log("Packed scatter annotations moved on collision, remained stable, and preserved mark interaction on SVG and Canvas, main and worker.")
