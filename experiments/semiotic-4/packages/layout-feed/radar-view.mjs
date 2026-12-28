import { selectAnimation } from "@semiotic-experiment/host-core/animation-spec.js"
import { readingPage } from "./readings.mjs"
import { loadChartSolvers } from "./solvers.mjs"
import { networkCanvasView } from "./network-canvas-view.mjs"
import { chartMembers, framePlot, legendInteractionOf, openChartFrame, openTogether, paintStyled, ruledRecords, splitFrameRequest, strokeEmphasis } from "./chart-frame.mjs"

const radarColor = i => polygonFills[i % polygonFills.length]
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

function trace(context, points, closed) {
  const [start, ...rest] = points
  context.beginPath()
  context.moveTo(start[0], start[1])
  for (const [x, y] of rest) context.lineTo(x, y)
  if (closed) context.closePath()
}

/** The request's `data`, which `reset` takes too. */
function readData(data) {
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new TypeError("Expected radar data with series")
  const { series: givenSeries, rows: given = [], ...dataRest } = data
  if (Object.keys(dataRest).length) throw new TypeError("Unknown radar data " + Object.keys(dataRest)[0])
  return { series: copySeries(givenSeries), rows: copyRows(given) }
}

/** Each spoke's name, just past its outer end and turned away from the center. */
function spokeNotes(axes) {
  return axes.map(axis => {
    const [[cx, cy], [x, y]] = [axis.points[0], axis.points.at(-1)]
    const length = Math.hypot(x - cx, y - cy) || 1
    const dx = (x - cx) / length, dy = (y - cy) / length
    return { x: x + dx * 5, y: y + dy * 5, text: axis.key[0],
      anchor: dx > .3 ? "start" : dx < -.3 ? "end" : "middle",
      baseline: dy > .3 ? "hanging" : dy < -.3 ? "auto" : "middle" }
  })
}

export async function mountRadar(container, request = {}, options = {}) {
  const [shared, own] = splitFrameRequest(request)
  const { plot, data, title = "Radar chart", description, animation, ...unknown } = own
  const legendInteraction = legendInteractionOf(shared)
  if (Object.keys(unknown).length) throw new TypeError("Unknown radar option " + Object.keys(unknown)[0])
  const animate = selectAnimation(options.animation, animation, shared.styleRules)
  const { width, height } = framePlot(shared, plot, { width: 240, height: 160 })
  let { series, rows } = readData(data)
  const columns = ["", ""]
  const [frame, engine] = await openTogether(openChartFrame("radar", shared, options, { furnished: true, plot: { width, height }, interaction: legendInteraction }),
    loadChartSolvers(options.source))
  let view, motion, displayed, presentedRevision
  let exits = []
  let members
  let revision = 0
  let axes = []
  let polygons = []
  let disposed = false
  function guard() {
    if (disposed) throw new Error("Chart is disposed")
  }
  function updateColumns(next) {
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
      columns: columns.slice(), width, height, revision, ...members?.place,
      presentation: motion && { geometry: "committed-target", presentedRevision, paused: motion.controller.paused }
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
  function clipped(context, paint) {
    context.save()
    context.beginPath()
    context.rect(0, 0, width, height)
    context.clip()
    paint()
    context.restore()
  }
  function polygon(context, index, look, factor = 1, row = displayed[index]) {
    factor *= row.opacity ?? 1
    trace(context, row.points, true)
    const style = look.style(index)
    paintStyled(context, look.series(index, radarColor(index)), factor === 1 ? style :
      { ...style, opacity: factor * (style?.opacity ?? 1) }, row.box)
  }
  function draw(context, cursor, { look, highlighted }) {
    clipped(context, () => {
      context.strokeStyle = look.ink("edge", axisStroke)
      context.lineWidth = Math.min(1, look.sizes.stroke)
      for (const axis of axes) {
        trace(context, axis.points, false)
        context.stroke()
      }
      for (const old of exits) polygon(context, old.index, old.look, 1, old)
      for (const index of displayed.keys()) polygon(context, index, look,
        !highlighted || highlighted.has(index) ? 1 : look.selection.opacity)
      if (displayed[cursor]) {
        trace(context, displayed[cursor].points, true)
        strokeEmphasis(context, look, "cursor", cursorStroke)
      }
    })
  }
  function emphasize(context, index, kind, look) {
    clipped(context, () => {
      polygon(context, index, look)
      trace(context, displayed[index].points, true)
      strokeEmphasis(context, look, kind, cursorStroke)
    })
  }
  function present(reset = false) {
    if (motion?.controller.paused && displayed) return
    displayed = polygons
    exits = []
    presentedRevision = revision
    view.present(polygons, summary(polygons.length), {
      notes: spokeNotes(axes), legend: true,
      series: polygons.map((polygon, index) => ({ label: String(polygon.id), fill: radarColor(index) })),
      records: ruledRecords(frame, () => polygons.map(polygon => ({ id: String(polygon.id), category: String(polygon.id), mark: "fill" })))
    }, members.source)
    if (motion) motion.commit({ items: polygons.map((row, index) => ({ ...row, index, look: view.look })) }, reset, view)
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
  function replace(next, whole) {
    const solved = solve(next.series, next.rows)
    series = next.series
    rows = next.rows
    axes = solved.axes
    polygons = solved.polygons
    revision++
    updateColumns(series)
    members.changed(whole)
    present(whole)
    return snapshot()
  }
  try {
    const solved = solve(series, rows)
    axes = solved.axes
    polygons = solved.polygons
    updateColumns(series)
    if (animate) {
      const { rowMotion } = await import("./row-motion.mjs")
      motion = await rowMotion(container, animate, options.animationSource, frame => {
        displayed = frame.items
        exits = frame.exits ?? []
        view.sample(displayed)
      }, () => {
        if (!displayed) return
        present(true)
        frame.observations.geometryChanged()
      })
    }
    view = networkCanvasView(container, {
      name: "radar", palette: radarColor, legendInteraction, title, description, width, height, semantics, draw, emphasize, contains, columns, frame,
      cells: mark => mark.values.slice(0, 2).map(value => frame.word("value", value)),
      dataTable: { get columns() { return ["Row", ...series] },
        cells: mark => [mark.id, ...mark.values.map(value => frame.word("value", value))] },
      tip: mark => mark.id + " · " + mark.seriesNames.map((name, index) => name + " " + frame.word("value", mark.values[index])).join(", ")
    })
    members = chartMembers(frame, view, () => revision, () => { guard(); present(true) })
    present()
    return members.handle({
      get animation() { return motion?.controller },
      get presentationError() { return motion?.controller.error ?? null },
      contributorFrame: () => members.byId(rows),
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
        motion?.dispose()
        view?.dispose()
        engine.dispose()
        frame.dispose()
      }
    })
  } catch (error) {
    motion?.dispose()
    view?.dispose()
    engine.dispose()
    frame.dispose()
    throw error
  }
}
