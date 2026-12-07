import { readingPage } from "./readings.mjs"
import { loadChartSolvers } from "./solvers.mjs"
import { networkCanvasView } from "./network-canvas-view.mjs"

const pointFill = "#267582"
const cursorStroke = "#16323d"
const distributionFill = "#c5d5dc"
const columns = ["X", "Y"]

function copySeries(series) {
  if (!Array.isArray(series)) throw new TypeError("Expected scatterplot matrix series")
  return series.map(name => {
    if (typeof name !== "string") throw new TypeError("Expected a scatterplot matrix series name")
    return name
  })
}

function copyRows(rows) {
  if (!Array.isArray(rows)) throw new TypeError("Expected scatterplot matrix rows")
  return rows.map(row => {
    if (!row || typeof row !== "object" || Array.isArray(row)) throw new TypeError("Expected a scatterplot matrix row")
    const { id, values, ...rest } = row
    if (Object.keys(rest).length) throw new TypeError("Unknown scatterplot matrix field " + Object.keys(rest)[0])
    if (!Array.isArray(values)) throw new TypeError("Expected scatterplot matrix values")
    return { id, values: values.slice() }
  })
}

function summary(count) {
  return count + (count === 1 ? " point" : " points")
}

function markId(key) {
  return JSON.stringify(key)
}

function tipText(mark) {
  return mark.sourceId + " · " + mark.column + " " + mark.xValue + ", " + mark.row + " " + mark.yValue
}

export async function mountScatterplotMatrix(container, request = {}, options = {}) {
  const { plot, data, title = "Scatterplot matrix", description, animation, ...unknown } = request
  if (Object.keys(unknown).length) throw new TypeError("Unknown scatterplot matrix option " + Object.keys(unknown)[0])
  if (animation !== undefined && animation !== false) throw new TypeError("This mount supports immediate updates only")
  let width = 240
  let height = 160
  if (plot !== undefined) {
    if (!plot || typeof plot !== "object" || Array.isArray(plot)) throw new TypeError("Expected a scatterplot matrix plot")
    const { width: plotWidth, height: plotHeight, ...plotRest } = plot
    if (Object.keys(plotRest).length) throw new TypeError("Unknown scatterplot matrix plot " + Object.keys(plotRest)[0])
    width = plotWidth
    height = plotHeight
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new TypeError("Expected scatterplot matrix data with series")
  const { series: givenSeries, rows: given = [], ...dataRest } = data
  if (Object.keys(dataRest).length) throw new TypeError("Unknown scatterplot matrix data " + Object.keys(dataRest)[0])
  let series = copySeries(givenSeries)
  let rows = copyRows(given)
  const engine = await loadChartSolvers(options.source)
  let view
  let revision = 0
  let regions = []
  let points = []
  let disposed = false
  function guard() {
    if (disposed) throw new Error("Chart is disposed")
  }
  function solve(nextSeries, nextRows) {
    const scene = engine.solve({
      chart: "scatterplot-matrix", plot: { width, height },
      data: { series: nextSeries, rows: nextRows }
    })
    const sources = new Map(nextRows.map(row => [row.id, row]))
    const index = new Map(nextSeries.map((name, position) => [name, position]))
    const nextRegions = []
    const nextPoints = []
    for (const mark of scene.marks) {
      if (mark.role === "distribution" && mark.shape === "rect" && mark.key?.length === 2) {
        nextRegions.push({ role: mark.role, key: mark.key, x: mark.x, y: mark.y, width: mark.width, height: mark.height })
      } else if (mark.role === "observation" && mark.shape === "point" && mark.key?.length === 3) {
        const [column, rowName, sourceId] = mark.key
        const source = sources.get(sourceId)
        const cx = index.get(column)
        const ry = index.get(rowName)
        if (!source || cx === undefined || ry === undefined)
          throw new Error("Scatterplot matrix scene has no source row for " + JSON.stringify(mark.key))
        nextPoints.push({
          id: markId(mark.key), role: mark.role, key: mark.key,
          x: mark.x, y: mark.y, radius: mark.radius, r: mark.radius,
          column, row: rowName, sourceId, xValue: source.values[cx], yValue: source.values[ry],
          label: sourceId
        })
      } else {
        throw new Error("Scatterplot matrix scene has an unexpected mark " + JSON.stringify(mark.key))
      }
    }
    const expected = nextRows.length * nextSeries.length * Math.max(0, nextSeries.length - 1)
    if (nextPoints.length !== expected) throw new Error("Scatterplot matrix scene does not match the submitted rows")
    return { regions: nextRegions, points: nextPoints }
  }
  function semantics(offset, limit) {
    const pageRows = points.map(point => ({
      id: point.id,
      cells: [point.xValue, point.yValue],
      shape: { kind: "point", x: point.x, y: point.y, radius: point.radius }
    }))
    return readingPage({
      component: "ScatterplotMatrix", frameType: "xy", title, basis: "render", scope: "panel observations",
      columns, width, height, revision
    }, pageRows, offset, limit)
  }
  function draw(context, cursor) {
    context.save()
    context.beginPath()
    context.rect(0, 0, width, height)
    context.clip()
    context.fillStyle = distributionFill
    for (const region of regions) context.fillRect(region.x, region.y, region.width, region.height)
    for (const point of points) {
      context.beginPath()
      context.arc(point.x, point.y, point.radius, 0, Math.PI * 2)
      context.fillStyle = pointFill
      context.fill()
    }
    const point = points[cursor]
    if (point) {
      context.beginPath()
      context.arc(point.x, point.y, point.radius, 0, Math.PI * 2)
      context.strokeStyle = cursorStroke
      context.lineWidth = 2
      context.stroke()
    }
    context.restore()
  }
  function snapshot() {
    guard()
    return {
      chart: "scatterplot-matrix", width, height, sourceRevision: revision,
      series: series.slice(),
      rows: rows.map(row => ({ id: row.id, values: row.values.slice() })),
      regions: regions.map(region => ({
        role: region.role, key: [...region.key], x: region.x, y: region.y, width: region.width, height: region.height
      })),
      marks: points.map(point => ({
        role: point.role, key: [...point.key], id: point.id,
        x: point.x, y: point.y, radius: point.radius,
        column: point.column, row: point.row, sourceId: point.sourceId,
        xValue: point.xValue, yValue: point.yValue
      }))
    }
  }
  function parsePush(input) {
    if (Array.isArray(input)) {
      if (!input.length) return null
      return { series, rows: copyRows(input) }
    }
    if (!input || typeof input !== "object") throw new TypeError("Expected scatterplot matrix rows")
    if (Array.isArray(input.rows) || Array.isArray(input.series)) {
      const { rows: given, series: nextSeries, ...rest } = input
      if (Object.keys(rest).length) throw new TypeError("Unknown scatterplot matrix update " + Object.keys(rest)[0])
      if (Array.isArray(given) && !given.length) return null
      return {
        series: nextSeries === undefined ? series : copySeries(nextSeries),
        rows: given === undefined ? rows.map(row => ({ id: row.id, values: row.values.slice() })) : copyRows(given)
      }
    }
    return { series, rows: copyRows([input]) }
  }
  try {
    const solved = solve(series, rows)
    regions = solved.regions
    points = solved.points
    view = networkCanvasView(container, {
      name: "matrix", title, description, width, height, semantics, draw, columns,
      cells: mark => [String(mark.xValue), String(mark.yValue)],
      tip: tipText
    })
    view.present(points, summary(points.length))
    return {
      semanticScene(offset, limit) { guard(); return semantics(offset, limit) },
      push(input) {
        guard()
        const next = parsePush(input)
        if (!next) return snapshot()
        const solvedNext = solve(next.series, next.rows)
        series = next.series
        rows = next.rows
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
