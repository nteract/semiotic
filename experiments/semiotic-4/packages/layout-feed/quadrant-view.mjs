import { readingPage } from "./readings.mjs"
import { loadChartSolvers } from "./solvers.mjs"
import { networkCanvasView } from "./network-canvas-view.mjs"

const pointFill = "#267582"
const cursorStroke = "#16323d"
const columns = ["X", "Y"]
const regionFills = {
  left: { upper: "#c5ddd4", lower: "#d9c9b0" },
  right: { upper: "#c9d4e4", lower: "#e4d0c9" }
}

function copyRows(rows) {
  if (!Array.isArray(rows)) throw new TypeError("Expected quadrant rows")
  return rows.map(row => {
    if (!row || typeof row !== "object" || Array.isArray(row)) throw new TypeError("Expected a quadrant row")
    const { id, x, y, ...rest } = row
    if (Object.keys(rest).length) throw new TypeError("Unknown quadrant field " + Object.keys(rest)[0])
    return { id, x, y }
  })
}

function copyThreshold(threshold) {
  if (!Array.isArray(threshold) || threshold.length !== 2) throw new TypeError("Expected a quadrant threshold")
  return [threshold[0], threshold[1]]
}

function summary(count) {
  return count + (count === 1 ? " point" : " points")
}

export async function mountQuadrant(container, request = {}, options = {}) {
  const { plot, data, title = "Quadrant chart", description, animation, ...unknown } = request
  if (Object.keys(unknown).length) throw new TypeError("Unknown quadrant option " + Object.keys(unknown)[0])
  if (animation !== undefined && animation !== false) throw new TypeError("This mount supports immediate updates only")
  let width = 240
  let height = 160
  if (plot !== undefined) {
    if (!plot || typeof plot !== "object" || Array.isArray(plot)) throw new TypeError("Expected a quadrant plot")
    const { width: plotWidth, height: plotHeight, ...plotRest } = plot
    if (Object.keys(plotRest).length) throw new TypeError("Unknown quadrant plot " + Object.keys(plotRest)[0])
    width = plotWidth
    height = plotHeight
  }
  let threshold
  let rows = []
  if (data !== undefined) {
    if (!data || typeof data !== "object" || Array.isArray(data)) throw new TypeError("Expected quadrant data")
    const { rows: given = [], threshold: givenThreshold, ...dataRest } = data
    if (Object.keys(dataRest).length) throw new TypeError("Unknown quadrant data " + Object.keys(dataRest)[0])
    rows = copyRows(given)
    if (givenThreshold !== undefined) threshold = copyThreshold(givenThreshold)
  }
  const engine = await loadChartSolvers(options.source)
  let view
  let revision = 0
  let regions = []
  let points = []
  let disposed = false
  function guard() {
    if (disposed) throw new Error("Chart is disposed")
  }
  function solve(nextRows, nextThreshold) {
    const payload = { rows: nextRows }
    if (nextThreshold !== undefined) payload.threshold = nextThreshold
    const scene = engine.solve({ chart: "quadrant", plot: { width, height }, data: payload })
    const sources = new Map(nextRows.map(row => [row.id, row]))
    const nextRegions = []
    const nextPoints = []
    for (const mark of scene.marks) {
      if (mark.role === "quadrant" && mark.shape === "rect" && mark.key?.length === 2 && regionFills[mark.key[0]]?.[mark.key[1]]) {
        nextRegions.push({ role: mark.role, key: mark.key, x: mark.x, y: mark.y, width: mark.width, height: mark.height })
      } else if (mark.role === "observation" && mark.shape === "point" && mark.key?.length === 1) {
        const id = mark.key[0]
        const source = sources.get(id)
        if (!source) throw new Error("Quadrant scene has no source row for " + JSON.stringify(mark.key))
        nextPoints.push({
          id, role: mark.role, key: mark.key, x: mark.x, y: mark.y, radius: mark.radius, r: mark.radius,
          sourceX: source.x, sourceY: source.y, label: id
        })
      } else {
        throw new Error("Quadrant scene has an unexpected mark " + JSON.stringify(mark.key))
      }
    }
    if (nextRegions.length !== 4 || nextPoints.length !== nextRows.length)
      throw new Error("Quadrant scene does not match the submitted rows")
    return { regions: nextRegions, points: nextPoints }
  }
  function semantics(offset, limit) {
    const pageRows = points.map(point => ({
      id: point.id,
      cells: [point.sourceX, point.sourceY],
      shape: { kind: "point", x: point.x, y: point.y, radius: point.radius }
    }))
    return readingPage({
      component: "QuadrantChart", frameType: "xy", title, basis: "render", scope: "source rows",
      columns, width, height, revision
    }, pageRows, offset, limit)
  }
  function draw(context, cursor) {
    context.save()
    context.beginPath()
    context.rect(0, 0, width, height)
    context.clip()
    for (const region of regions) {
      context.fillStyle = regionFills[region.key[0]][region.key[1]]
      context.fillRect(region.x, region.y, region.width, region.height)
    }
    for (const [index, point] of points.entries()) {
      context.beginPath()
      context.arc(point.x, point.y, point.radius, 0, Math.PI * 2)
      context.fillStyle = pointFill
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
      chart: "quadrant", width, height, sourceRevision: revision,
      threshold: threshold === undefined ? null : [threshold[0], threshold[1]],
      rows: rows.map(row => ({ id: row.id, x: row.x, y: row.y })),
      regions: regions.map(region => ({
        role: region.role, key: [...region.key], x: region.x, y: region.y, width: region.width, height: region.height
      })),
      marks: points.map(point => ({
        role: point.role, key: [...point.key], id: point.id,
        x: point.x, y: point.y, radius: point.radius, sourceX: point.sourceX, sourceY: point.sourceY
      }))
    }
  }
  function parsePush(input) {
    if (Array.isArray(input)) {
      if (!input.length) return null
      return { rows: copyRows(input), threshold }
    }
    if (!input || typeof input !== "object") throw new TypeError("Expected quadrant rows")
    if (Array.isArray(input.rows)) {
      const { rows: given, threshold: nextThreshold, ...rest } = input
      if (Object.keys(rest).length) throw new TypeError("Unknown quadrant update " + Object.keys(rest)[0])
      if (!given.length) return null
      return { rows: copyRows(given), threshold: nextThreshold === undefined ? threshold : copyThreshold(nextThreshold) }
    }
    return { rows: copyRows([input]), threshold }
  }
  try {
    const solved = solve(rows, threshold)
    regions = solved.regions
    points = solved.points
    view = networkCanvasView(container, {
      name: "quadrant", title, description, width, height, semantics, draw, columns,
      cells: mark => [String(mark.sourceX), String(mark.sourceY)],
      tip: mark => mark.id + " · " + mark.sourceX + ", " + mark.sourceY
    })
    view.present(points, summary(points.length))
    return {
      semanticScene(offset, limit) { guard(); return semantics(offset, limit) },
      push(input) {
        guard()
        const next = parsePush(input)
        if (!next) return snapshot()
        const solvedNext = solve(next.rows, next.threshold)
        rows = next.rows
        threshold = next.threshold
        regions = solvedNext.regions
        points = solvedNext.points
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
