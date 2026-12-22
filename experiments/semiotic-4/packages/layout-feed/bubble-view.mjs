import { readingPage } from "./readings.mjs"
import { loadChartSolvers } from "./solvers.mjs"
import { networkCanvasView } from "./network-canvas-view.mjs"
import { chartMembers, framePlot, openChartFrame, openTogether, paintStyled, ruledRecords, splitFrameRequest, strokeEmphasis, traceDisk,
  usualSizes } from "./chart-frame.mjs"
import { xyAxes } from "./solver-furniture.mjs"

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

/** The request's `data`, which `reset` takes too. */
function readData(data) {
  if (data === undefined) return { rows: [], maxRadius: undefined }
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new TypeError("Expected bubble data")
  const { rows: given = [], maxRadius, ...dataRest } = data
  if (Object.keys(dataRest).length) throw new TypeError("Unknown bubble data " + Object.keys(dataRest)[0])
  return { rows: copyRows(given), maxRadius }
}

export async function mountBubble(container, request = {}, options = {}) {
  const [shared, own] = splitFrameRequest(request)
  const { plot, data, title = "Bubble chart", description, animation, ...unknown } = own
  if (Object.keys(unknown).length) throw new TypeError("Unknown bubble option " + Object.keys(unknown)[0])
  if (animation !== undefined && animation !== false) throw new TypeError("This mount supports immediate updates only")
  const { width, height } = framePlot(shared, plot, { width: 240, height: 160 })
  let { rows, maxRadius } = readData(data)
  const [frame, engine] = await openTogether(openChartFrame("bubble", shared, options, { furnished: true, plot: { width, height } }),
    loadChartSolvers(options.source))
  let view
  let members
  let revision = 0
  let points = []
  let scales = []
  let disposed = false
  function guard() {
    if (disposed) throw new Error("Chart is disposed")
  }
  // The largest bubble is the plot's largest sized mark unless the data says how large.
  const fitted = frame.sizes({ width, height }).mark
  function solve(nextRows, nextRadius) {
    const payload = { rows: nextRows }
    if (nextRadius !== undefined) payload.maxRadius = nextRadius
    else if (fitted !== usualSizes.mark) payload.maxRadius = fitted
    const scene = engine.solve({ chart: "bubble", plot: { width, height }, data: payload })
    const sources = new Map(nextRows.map(row => [row.id, row]))
    if (scene.marks.length !== nextRows.length) throw new Error("Bubble scene does not match the submitted rows")
    return { scales: scene.scales ?? [], points: scene.marks.map(mark => {
      const id = mark.key?.[0]
      const source = sources.get(id)
      if (!source || mark.role !== "observation" || mark.shape !== "point" || mark.key.length !== 1)
        throw new Error("Bubble scene has no source row for " + JSON.stringify(mark.key))
      return {
        id, role: mark.role, key: mark.key, x: mark.x, y: mark.y, radius: mark.radius, size: source.size,
        label: id, value: source.size, r: mark.radius, sourceX: source.x, sourceY: source.y
      }
    }) }
  }
  function semantics(offset, limit) {
    const pageRows = points.map(point => ({
      id: point.id,
      cells: [point.id, point.size],
      shape: { kind: "point", x: point.x, y: point.y, radius: point.radius }
    }))
    return readingPage({
      component: "BubbleChart", frameType: "xy", title, basis: "render", scope: "source rows",
      columns, width, height, revision, ...members?.place
    }, pageRows, offset, limit)
  }
  function disk(context, index, look, emphasis) {
    const point = points[index], style = look.style(index)
    context.beginPath()
    if (!traceDisk(context, point.x, point.y, style?.radius ?? point.radius)) return
    paintStyled(context, look.series(0, fill), style)
    if (emphasis) strokeEmphasis(context, look, emphasis, cursorStroke)
  }
  function clipped(context, paint) {
    context.save()
    context.beginPath()
    context.rect(0, 0, width, height)
    context.clip()
    paint()
    context.restore()
  }
  function draw(context, cursor, { look }) {
    clipped(context, () => { for (const index of points.keys()) disk(context, index, look, index === cursor && "cursor") })
  }
  function emphasize(context, index, kind, look) {
    clipped(context, () => disk(context, index, look, kind))
  }
  function present() {
    view.present(points, summary(points.length), {
      axes: xyAxes(scales), series: [{ label: title, fill }],
      records: ruledRecords(frame, () => points.map(point => ({ id: point.id, value: point.size, x: point.sourceX,
        y: point.sourceY, mark: "point", radius: point.radius })))
    }, members.source)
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
  function replace(next, whole) {
    const solved = solve(next.rows, next.maxRadius)
    rows = next.rows
    maxRadius = next.maxRadius
    points = solved.points
    scales = solved.scales
    revision++
    members.changed(whole)
    present()
    return snapshot()
  }
  try {
    ({ points, scales } = solve(rows, maxRadius))
    view = networkCanvasView(container, {
      name: "bubble", title, description, width, height, semantics, draw, emphasize, columns, frame,
      cells: mark => [mark.id, frame.word("value", mark.size)],
      tip: mark => mark.id + " · " + frame.word("value", mark.size),
      dataTable: { columns: ["Point", "X", "Y", "Size"], cells: mark =>
        [mark.id, frame.word("x", mark.sourceX), frame.word("y", mark.sourceY), frame.word("value", mark.size)] }
    })
    members = chartMembers(frame, view, () => revision, () => { guard(); present() })
    present()
    return members.handle({
      contributorFrame: () => members.byId(rows),
      semanticScene(offset, limit) {
        guard()
        return semantics(offset, limit)
      },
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
