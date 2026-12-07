import { readingPage } from "./readings.mjs"
import { loadChartSolvers } from "./solvers.mjs"
import { networkCanvasView } from "./network-canvas-view.mjs"

const axisStroke = "#829da1"
const polygonFills = ["#267582", "#1f7a4d", "#a33b3b", "#8a6a2f"]
const cursorStroke = "#16323d"

function copySeries(series) {
  if (!Array.isArray(series)) throw new TypeError("Expected radar series")
  return series.map(name => {
    if (typeof name !== "string") throw new TypeError("Expected a radar series name")
    return name
  })
}

function copyRows(rows) {
  if (!Array.isArray(rows)) throw new TypeError("Expected radar rows")
  return rows.map(row => {
    if (!row || typeof row !== "object" || Array.isArray(row)) throw new TypeError("Expected a radar row")
    const { id, values, ...rest } = row
    if (Object.keys(rest).length) throw new TypeError("Unknown radar field " + Object.keys(rest)[0])
    if (!Array.isArray(values)) throw new TypeError("Expected radar values")
    return { id, values: values.slice() }
  })
}

function summary(count) {
  return count + (count === 1 ? " polygon" : " polygons")
}

function bounds(points) {
  let left = Infinity
  let top = Infinity
  let right = -Infinity
  let bottom = -Infinity
  for (const [x, y] of points) {
    if (x < left) left = x
    if (y < top) top = y
    if (x > right) right = x
    if (y > bottom) bottom = y
  }
  return { x: left, y: top, width: right - left, height: bottom - top }
}

function tipText(mark) {
  return mark.id + " · " + mark.seriesNames.map((name, index) => name + " " + mark.values[index]).join(", ")
}

function trace(context, points, closed) {
  const [start, ...rest] = points
  context.beginPath()
  context.moveTo(start[0], start[1])
  for (const [x, y] of rest) context.lineTo(x, y)
  if (closed) context.closePath()
}

export async function mountRadar(container, request = {}, options = {}) {
  const { plot, data, title = "Radar chart", description, animation, ...unknown } = request
  if (Object.keys(unknown).length) throw new TypeError("Unknown radar option " + Object.keys(unknown)[0])
  if (animation !== undefined && animation !== false) throw new TypeError("This mount supports immediate updates only")
  let width = 240
  let height = 160
  if (plot !== undefined) {
    if (!plot || typeof plot !== "object" || Array.isArray(plot)) throw new TypeError("Expected a radar plot")
    const { width: plotWidth, height: plotHeight, ...plotRest } = plot
    if (Object.keys(plotRest).length) throw new TypeError("Unknown radar plot " + Object.keys(plotRest)[0])
    width = plotWidth
    height = plotHeight
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new TypeError("Expected radar data with series")
  const { series: givenSeries, rows: given = [], ...dataRest } = data
  if (Object.keys(dataRest).length) throw new TypeError("Unknown radar data " + Object.keys(dataRest)[0])
  let series = copySeries(givenSeries)
  let rows = copyRows(given)
  const columns = ["", ""]
  const engine = await loadChartSolvers(options.source)
  let view
  let revision = 0
  let axes = []
  let polygons = []
  let disposed = false
  function guard() {
    if (disposed) throw new Error("Chart is disposed")
  }
  function useSeries(next) {
    columns[0] = next[0] ?? ""
    columns[1] = next[1] ?? ""
  }
  function solve(nextSeries, nextRows) {
    const scene = engine.solve({
      chart: "radar", plot: { width, height },
      data: { series: nextSeries, rows: nextRows }
    })
    const sources = new Map(nextRows.map(row => [row.id, row]))
    const nextAxes = []
    const nextPolygons = []
    for (const mark of scene.marks) {
      if (mark.role === "axis" && mark.shape === "path" && mark.closed === false && mark.key?.length === 1) {
        nextAxes.push({ role: mark.role, key: mark.key.slice(), points: mark.points.map(point => point.slice()) })
      } else if (mark.role === "series" && mark.shape === "path" && mark.closed === true && mark.key?.length === 1) {
        const source = sources.get(mark.key[0])
        if (!source) throw new Error("Radar scene has no source row for " + JSON.stringify(mark.key))
        const points = mark.points.map(point => point.slice())
        const box = bounds(points)
        nextPolygons.push({
          id: source.id, role: mark.role, key: mark.key.slice(), points,
          ...box, box: { left: box.x, top: box.y, width: box.width, height: box.height },
          values: source.values.slice(), seriesNames: nextSeries.slice(), label: source.id
        })
      } else {
        throw new Error("Radar scene has an unexpected mark " + JSON.stringify(mark.key))
      }
    }
    if (nextRows.length === 0) {
      if (nextAxes.length || nextPolygons.length) throw new Error("Radar scene does not match the submitted rows")
    } else if (nextAxes.length !== nextSeries.length || nextPolygons.length !== nextRows.length) {
      throw new Error("Radar scene does not match the submitted rows")
    }
    return { axes: nextAxes, polygons: nextPolygons }
  }
  function semantics(offset, limit) {
    const pageRows = polygons.map(polygon => ({
      id: polygon.id,
      cells: [polygon.values[0], polygon.values[1]],
      shape: { kind: "rect", x: polygon.x, y: polygon.y, width: polygon.width, height: polygon.height }
    }))
    return readingPage({
      component: "RadarChart", frameType: "xy", title, basis: "render", scope: "source rows",
      columns: columns.slice(), width, height, revision
    }, pageRows, offset, limit)
  }
  function contains(_context, mark, x, y) {
    const points = mark.points
    let inside = false
    for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
      const xi = points[i][0]
      const yi = points[i][1]
      const xj = points[j][0]
      const yj = points[j][1]
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside
    }
    return inside
  }
  function draw(context, cursor) {
    context.save()
    context.beginPath()
    context.rect(0, 0, width, height)
    context.clip()
    context.strokeStyle = axisStroke
    context.lineWidth = 1
    for (const axis of axes) {
      trace(context, axis.points, false)
      context.stroke()
    }
    for (const [index, polygon] of polygons.entries()) {
      trace(context, polygon.points, true)
      context.fillStyle = polygonFills[index % polygonFills.length]
      context.fill()
    }
    const selected = polygons[cursor]
    if (selected) {
      trace(context, selected.points, true)
      context.strokeStyle = cursorStroke
      context.lineWidth = 2
      context.stroke()
    }
    context.restore()
  }
  function snapshot() {
    guard()
    return {
      chart: "radar", width, height, sourceRevision: revision,
      series: series.slice(),
      rows: rows.map(row => ({ id: row.id, values: row.values.slice() })),
      axes: axes.map(axis => ({ role: axis.role, key: axis.key.slice(), points: axis.points.map(point => point.slice()) })),
      marks: polygons.map(polygon => ({
        role: polygon.role, key: polygon.key.slice(), id: polygon.id,
        points: polygon.points.map(point => point.slice()),
        x: polygon.x, y: polygon.y, width: polygon.width, height: polygon.height,
        values: polygon.values.slice()
      }))
    }
  }
  function parsePush(input) {
    if (Array.isArray(input)) {
      if (!input.length) return null
      return { series, rows: copyRows(input) }
    }
    if (!input || typeof input !== "object") throw new TypeError("Expected radar rows")
    if (Array.isArray(input.rows) || Array.isArray(input.series)) {
      const { rows: given, series: nextSeries, ...rest } = input
      if (Object.keys(rest).length) throw new TypeError("Unknown radar update " + Object.keys(rest)[0])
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
    axes = solved.axes
    polygons = solved.polygons
    useSeries(series)
    view = networkCanvasView(container, {
      name: "radar", title, description, width, height, semantics, draw, contains, columns,
      cells: mark => [String(mark.values[0]), String(mark.values[1])],
      tip: tipText
    })
    view.present(polygons, summary(polygons.length))
    return {
      semanticScene(offset, limit) { guard(); return semantics(offset, limit) },
      push(input) {
        guard()
        const next = parsePush(input)
        if (!next) return snapshot()
        const solvedNext = solve(next.series, next.rows)
        series = next.series
        rows = next.rows
        axes = solvedNext.axes
        polygons = solvedNext.polygons
        revision++
        useSeries(series)
        view.present(polygons, summary(polygons.length))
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
