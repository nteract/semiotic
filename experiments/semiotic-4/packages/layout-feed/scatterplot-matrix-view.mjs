import { readingPage } from "./readings.mjs"
import { loadChartSolvers } from "./solvers.mjs"
import { networkCanvasView } from "./network-canvas-view.mjs"
import { chartMembers, framePlot, openChartFrame, openTogether, paintStyled, ruledRecords, splitFrameRequest, strokeEmphasis, traceDisk,
  usualSizes } from "./chart-frame.mjs"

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

/** The request's `data`, which `reset` takes too. */
function readData(data) {
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new TypeError("Expected scatterplot matrix data with series")
  const { series: givenSeries, rows: given = [], ...dataRest } = data
  if (Object.keys(dataRest).length) throw new TypeError("Unknown scatterplot matrix data " + Object.keys(dataRest)[0])
  return { series: copySeries(givenSeries), rows: copyRows(given) }
}

export async function mountScatterplotMatrix(container, request = {}, options = {}) {
  const [shared, own] = splitFrameRequest(request)
  const { plot, data, title = "Scatterplot matrix", description, animation, ...unknown } = own
  if (Object.keys(unknown).length) throw new TypeError("Unknown scatterplot matrix option " + Object.keys(unknown)[0])
  if (animation !== undefined && animation !== false) throw new TypeError("This mount supports immediate updates only")
  const { width, height } = framePlot(shared, plot, { width: 240, height: 160 })
  let { series, rows } = readData(data)
  const [frame, engine] = await openTogether(openChartFrame("scatterplot-matrix", shared, options, { furnished: true, plot: { width, height } }),
    loadChartSolvers(options.source))
  // A panel's points are two thirds of a point's radius, as the solver draws them at the usual size.
  const pointRadius = frame.sizes({ width, height }).point
  const fit = radius => Math.min(radius, pointRadius * 2 / usualSizes.point)
  let view
  let members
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
          x: mark.x, y: mark.y, radius: fit(mark.radius), r: fit(mark.radius),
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
      columns, width, height, revision, ...members?.place
    }, pageRows, offset, limit)
  }
  function clipped(context, paint) {
    context.save()
    context.beginPath()
    context.rect(0, 0, width, height)
    context.clip()
    paint()
    context.restore()
  }
  function dot(context, index, look) {
    const point = points[index], style = look.style(index)
    context.beginPath()
    if (!traceDisk(context, point.x, point.y, style?.radius ?? point.radius)) return
    paintStyled(context, look.series(0, pointFill), style)
  }
  function ring(context, index, look, kind) {
    const point = points[index]
    context.beginPath()
    if (!traceDisk(context, point.x, point.y, point.radius)) return
    strokeEmphasis(context, look, kind, cursorStroke)
  }
  function draw(context, cursor, { look }) {
    clipped(context, () => {
      context.fillStyle = look.ink("grid", distributionFill)
      for (const region of regions) context.fillRect(region.x, region.y, region.width, region.height)
      for (const index of points.keys()) dot(context, index, look)
      if (points[cursor]) ring(context, cursor, look, "cursor")
    })
  }
  function emphasize(context, index, kind, look) {
    clipped(context, () => {
      dot(context, index, look)
      ring(context, index, look, kind)
    })
  }
  /** Each dimension names its column under the matrix and its row beside it. */
  function panelAxes() {
    const count = series.length
    if (!count || !points.length) return []
    const along = size => series.map((label, index) => ({ at: (index + .5) * size / count, label }))
    return [{ side: "bottom", scale: "band", dimension: "x", ticks: along(width) },
      { side: "left", scale: "band", dimension: "y", ticks: along(height) }]
  }
  function present() {
    view.present(points, summary(points.length), {
      axes: panelAxes(), series: [{ label: title, fill: pointFill }],
      records: ruledRecords(frame, () => points.map(point => ({ id: point.id, x: point.xValue, y: point.yValue,
        category: String(point.sourceId), mark: "point", radius: point.radius })))
    }, members.source)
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
  function replace(next, whole) {
    const solved = solve(next.series, next.rows)
    series = next.series
    rows = next.rows
    regions = solved.regions
    points = solved.points
    revision++
    members.changed(whole)
    present()
    return snapshot()
  }
  try {
    const solved = solve(series, rows)
    regions = solved.regions
    points = solved.points
    view = networkCanvasView(container, {
      name: "matrix", title, description, width, height, semantics, draw, emphasize, columns, frame,
      cells: mark => [String(mark.xValue), String(mark.yValue)],
      dataTable: { columns: ["Point", "X field", "X", "Y field", "Y"],
        cells: mark => [mark.sourceId, mark.column, mark.xValue, mark.row, mark.yValue] },
      tip: tipText
    })
    members = chartMembers(frame, view, () => revision, () => { guard(); present() })
    present()
    return members.handle({
      contributorFrame() {
        guard()
        return { sourceRevision: revision, marks: points.map(({ id, sourceId }) => ({ id, members: [sourceId] })) }
      },
      semanticScene(offset, limit) { guard(); return semantics(offset, limit) },
      push(input) {
        guard()
        const next = parsePush(input)
        return next ? replace(next, false) : snapshot()
      },
      /** Replace the data whole. The view, its table and the reader's place in it are kept. */
      reset(next) {
        guard()
        return replace(readData(next), true)
      },
      snapshot,
      dispose() {
        if (disposed) return
        disposed = true
        view?.dispose()
        engine.dispose()
        frame.dispose()
      }
    })
  } catch (error) {
    view?.dispose()
    engine.dispose()
    frame.dispose()
    throw error
  }
}
