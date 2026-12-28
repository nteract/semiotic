import assert from "node:assert/strict"
import { chartFeedRequest } from "./chart-feed-requests.mjs"
import { frameworkCharts } from "../packages/layout-feed/framework-charts.mjs"

export async function checkSceneMotion(page, name) {
  for (const kind of ["tree", "circle-pack", "orbit", "chord", "sankey", "process", "scatterplot-matrix", "plot", "network"]) {
    const [, mount] = frameworkCharts.find(([id]) => id === kind)
    const [request, next] = chartFeedRequest(kind)
    const result = await page.evaluate(async ({ name, kind, mount, request, next }) => {
      const open = (await import(name))[mount]
      const host = document.querySelector("main")
      const pixels = () => [...host.querySelectorAll("canvas")].map(canvas => canvas.toDataURL()).join()
      const chart = await open(host, { ...request, animation: { transition: { durationMs: 220 } } })
      const intro = await chart.animation.finished()
      const start = pixels()
      if (chart.replace) chart.replace(next)
      else if (kind === "scatterplot-matrix") await chart.push(next.rows)
      else if (Array.isArray(next)) chart.push(next.slice(-1))
      else chart.push({ nodes: [], edges: [next.edges.at(-1)] })
      const moving = chart.animation.transitioning
      const samples = new Set()
      while (chart.animation.transitioning) {
        samples.add(pixels())
        await new Promise(requestAnimationFrame)
      }
      if (chart.presentationError) throw chart.presentationError
      const end = pixels()
      samples.delete(start)
      samples.delete(end)
      if (kind === "network" || kind === "scatterplot-matrix") {
        chart.animation.setPaused(true)
        if (kind === "network") chart.replace(request.data)
        else await chart.push(request.data.rows)
        if (pixels() !== end) throw Error(kind + " changed while paused")
        chart.animation.setPaused(false)
        const resumed = pixels()
        if (resumed === end) throw Error(kind + " did not resume at the latest data")
        chart.animation.replay()
        if (pixels() === resumed) throw Error(kind + " replay skipped the entrance")
        await chart.animation.finished()
        if (pixels() !== resumed) throw Error(kind + " replay changed the final pixels")
      }
      chart.dispose()
      return [intro.entrance, moving, start !== end, samples.size > 0]
    }, { name, kind, mount, request, next })
    assert.deepEqual(result, [true, true, true, true], kind)
  }
  const counting = await page.evaluate(async name => {
    const { mountPlot, valueView } = await import(name)
    const host = document.querySelector("main")
    const formatted = []
    const request = value => valueView({ value, label: "Orders", animation: true,
      format(n) { formatted.push(n); return n + " orders" } }).request
    const chart = await mountPlot(host, request(200))
    await chart.animation.finished()
    chart.replace(request(300).data)
    const table = chart.semanticScene().table.rows
    await chart.animation.finished()
    const stable = JSON.stringify(table) === JSON.stringify(chart.semanticScene().table.rows)
    const revision = chart.snapshot().sourceRevision
    chart.dispose()
    return [formatted.some(n => n > 200 && n < 300), stable, revision]
  }, name)
  assert.deepEqual(counting, [true, true, 1])
  console.log("Verified connected layouts, the matrix, authored scenes and value counting")
}
