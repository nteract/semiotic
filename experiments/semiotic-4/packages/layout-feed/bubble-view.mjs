import { readingPage } from "./readings.mjs"
import { loadChartSolvers } from "./solvers.mjs"
import { networkCanvasView } from "./network-canvas-view.mjs"

const fill = "#267582"
const cursorStroke = "#16323d"
const columns = ["Point", "Size"]

function copyRows(rows) {
  if (!Array.isArray(rows)) throw new TypeError("Expected bubble rows")
  return rows.map(row => {
    if (!row || typeof row !== "object" || Array.isArray(row)) throw new TypeError("Expected a bubble row")
    const { id, x, y, size, ...rest } = row
    if (Object.keys(rest).length) throw new TypeError("Unknown bubble field " + Object.keys(rest)[0])
    return { id, x, y, size }
  })
}

function summary(count) {
  return count + (count === 1 ? " point" : " points")
}

export async function mountBubble(container, request = {}, options = {}) {
  const { plot, data, title = "Bubble chart", description, animation, ...unknown } = request
  if (Object.keys(unknown).length) throw new TypeError("Unknown bubble option " + Object.keys(unknown)[0])
  if (animation !== undefined && animation !== false) throw new TypeError("This mount supports immediate updates only")
  let width = 240
  let height = 160
  if (plot !== undefined) {
    if (!plot || typeof plot !== "object" || Array.isArray(plot)) throw new TypeError("Expected a bubble plot")
    const { width: plotWidth, height: plotHeight, ...plotRest } = plot
    if (Object.keys(plotRest).length) throw new TypeError("Unknown bubble plot " + Object.keys(plotRest)[0])
    width = plotWidth
    height = plotHeight
  }
  let maxRadius
  let rows = []
  if (data !== undefined) {
    if (!data || typeof data !== "object" || Array.isArray(data)) throw new TypeError("Expected bubble data")
    const { rows: given = [], maxRadius: radius, ...dataRest } = data
    if (Object.keys(dataRest).length) throw new TypeError("Unknown bubble data " + Object.keys(dataRest)[0])
    rows = copyRows(given)
    maxRadius = radius
  }
  const engine = await loadChartSolvers(options.source)
  let view
  let revision = 0
  let points = []
  let disposed = false
  function guard() {
    if (disposed) throw new Error("Chart is disposed")
  }
  function solve(nextRows, nextRadius) {
    const payload = { rows: nextRows }
    if (nextRadius !== undefined) payload.maxRadius = nextRadius
    const scene = engine.solve({ chart: "bubble", plot: { width, height }, data: payload })
    const sources = new Map(nextRows.map(row => [row.id, row]))
    if (scene.marks.length !== nextRows.length) throw new Error("Bubble scene does not match the submitted rows")
    return scene.marks.map(mark => {
      const id = mark.key?.[0]
      const source = sources.get(id)
      if (!source || mark.role !== "observation" || mark.shape !== "point" || mark.key.length !== 1)
        throw new Error("Bubble scene has no source row for " + JSON.stringify(mark.key))
      return {
        id, role: mark.role, key: mark.key, x: mark.x, y: mark.y, radius: mark.radius, size: source.size,
        label: id, value: source.size, r: mark.radius
      }
    })
  }
  function semantics(offset, limit) {
    const pageRows = points.map(point => ({
      id: point.id,
      cells: [point.id, point.size],
      shape: { kind: "point", x: point.x, y: point.y, radius: point.radius }
    }))
    return readingPage({
      component: "BubbleChart", frameType: "xy", title, basis: "render", scope: "source rows",
      columns, width, height, revision
    }, pageRows, offset, limit)
  }
  function draw(context, cursor) {
    context.save()
    context.beginPath()
    context.rect(0, 0, width, height)
    context.clip()
    for (const [index, point] of points.entries()) {
      context.beginPath()
      context.arc(point.x, point.y, point.radius, 0, Math.PI * 2)
      context.fillStyle = fill
      context.fill()
      if (index === cursor) {
        context.strokeStyle = cursorStroke
        context.lineWidth = 2
        context.stroke()
      }
    }
    context.restore()
  }
  function snapshot() {
    guard()
    return {
      chart: "bubble",
      width, height,
      sourceRevision: revision,
      rows: rows.map(row => ({ id: row.id, x: row.x, y: row.y, size: row.size })),
      marks: points.map(point => ({
        role: point.role, key: [...point.key], id: point.id,
        x: point.x, y: point.y, radius: point.radius, size: point.size
      }))
    }
  }
  function parsePush(input) {
    if (Array.isArray(input)) {
      if (!input.length) return null
      return { rows: copyRows(input), maxRadius }
    }
    if (!input || typeof input !== "object") throw new TypeError("Expected bubble rows")
    if (Array.isArray(input.rows)) {
      const { rows: given, maxRadius: radius, ...rest } = input
      if (Object.keys(rest).length) throw new TypeError("Unknown bubble update " + Object.keys(rest)[0])
      if (!given.length) return null
      return { rows: copyRows(given), maxRadius: radius === undefined ? maxRadius : radius }
    }
    return { rows: copyRows([input]), maxRadius }
  }
  try {
    points = solve(rows, maxRadius)
    view = networkCanvasView(container, {
      name: "bubble", title, description, width, height, semantics, draw, columns
    })
    view.present(points, summary(points.length))
    return {
      semanticScene(offset, limit) {
        guard()
        return semantics(offset, limit)
      },
      push(input) {
        guard()
        const next = parsePush(input)
        if (!next) return snapshot()
        const solved = solve(next.rows, next.maxRadius)
        rows = next.rows
        maxRadius = next.maxRadius
        points = solved
        revision++
        view.present(points, summary(points.length))
        return snapshot()
      },
      snapshot,
      dispose() {
        if (disposed) return
        disposed = true
        view?.dispose()
        engine.dispose()
      }
    }
  } catch (error) {
    view?.dispose()
    engine.dispose()
    throw error
  }
}
