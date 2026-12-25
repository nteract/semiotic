import assert from "node:assert/strict"

// Exercise the installed host. A preference change must cancel an active
// replay without redrawing or losing the static directional information.
export async function checkMotionAnnotations(page) {
  await page.emulateMedia({ reducedMotion: "no-preference" })
  const first = await page.evaluate(async () => {
    const { loadInteraction, mountChart, motionPaths, mountMotionAnnotations } =
      await import("@semiotic-experiment/static-host")
    const reader = await loadInteraction()
    const container = document.createElement("div")
    document.body.append(container)
    const plot = { width: 400, height: 200 }
    const rows = [1, 2, 3, 4, 5].map((x, i) => ({ id: "p" + i, x, y: [0, 2, 4, 3, 6][i] }))
    const chart = mountChart(container, { version: 4, chart: "line", plot,
      title: "Samples", axes: { y: { label: "Units" } }, rows })
    let scene
    try {
      await chart.ready
      const frame = await reader.captureLayout(chart, { pageSize: 2 })
      const observations = rows.slice(1, 4).map(({ id }, i) => ({ id, atMs: [0, 2000, 10000][i] }))
      scene = reader.seriesMotion(frame, [{ id: "sample", observations }])
      if (!scene.visible.length) throw Error("Missing line path " + JSON.stringify(scene.readings))
      const group = reader.seriesMotion(frame, [{ id: "sample", observations }], {
        questions: [{ id: "history", subjects: ["sample"], kind: "original" }]
      })
      if (!group.evidence.answers[0].covered || group.readings[0].glyph !== "trajectory")
        throw Error("A heading cannot substitute for a requested trajectory")
    } finally {
      chart.dispose()
      container.remove()
    }
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg")
    svg.setAttribute("viewBox", "0 0 400 200")
    svg.setAttribute("width", "400")
    document.body.append(svg)
    const layer = await mountMotionAnnotations(svg, scene, { motion: "none" })
    const path = motionPaths(JSON.parse(JSON.stringify(scene)))[0]
    const arrow = () => svg.querySelector("path[data-annotation-subject]").getAttribute("d")
    const canvas = document.createElement("canvas")
    canvas.width = 400
    canvas.height = 200
    const ctx = canvas.getContext("2d")
    ctx.stroke(new Path2D(path.d))
    const { x, y } = scene.readings[0].anchor
    const ink = ctx.getImageData(x - 3, y - 3, 6, 6).data.some(v => v !== 0)
    if (layer.replay()) throw Error("Explicit no-motion was ignored")
    layer.setMotion("system")
    if (!layer.replay()) throw Error("Expected replay after enabling system motion")
    window.testMotion = { svg, layer, arrow }
    return [ink, path.d.endsWith(arrow()), svg.querySelector("[data-annotation-id]").getAttribute("aria-label"),
      svg.querySelector("[data-motion-replay]").getAnimations()[0].effect.getKeyframes().map(k => k.offset)]
  })
  assert.deepEqual(first.slice(0, 2), [true, true])
  assert.match(first[2], /sample.*trajectory.*plot px\/s/)
  assert.deepEqual(first[3], [0, 0.2, 1])
  const before = await page.evaluate(() => window.testMotion.arrow())
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.waitForFunction(() => window.testMotion.layer.reduced &&
    !window.testMotion.svg.querySelector("[data-motion-replay]"))
  const after = await page.evaluate(() => {
    const { svg, layer, arrow } = window.testMotion
    return [arrow(), layer.replay(), svg.getAnimations({ subtree: true }).length]
  })
  assert.deepEqual(after, [before, false, 0])
  await page.emulateMedia({ reducedMotion: "no-preference" })
  await page.waitForFunction(() => !window.testMotion.layer.reduced)
  await page.evaluate(() => {
    const { layer, svg } = window.testMotion
    if (svg.querySelector("[data-motion-replay]") || !layer.replay()) throw Error("Replay should require an explicit restart")
    layer.update(layer.scene)
    if (svg.querySelector("[data-motion-replay]")) throw Error("Stale replay")
    layer.dispose()
    if (svg.childElementCount) throw Error("Leaked layer")
    svg.remove()
    delete window.testMotion
  })
  await page.emulateMedia({ reducedMotion: null })
}
