import { readingPage } from "./readings.mjs"
import { loadChartSolvers } from "./solvers.mjs"
import { networkCanvasView } from "./network-canvas-view.mjs"
import { chartMembers, framePlot, openChartFrame, openTogether, paintStyled, ruledRecords, splitFrameRequest, strokeEmphasis, traceDisk,
  usualSizes } from "./chart-frame.mjs"
import { xyAxes } from "./solver-furniture.mjs"

const pointFill = "#267582"
const cursorStroke = "#16323d"
const columns = ["X", "Y"]
const regionFills = {
  left: { upper: "#c5ddd4", lower: "#d9c9b0" },
  right: { upper: "#c9d4e4", lower: "#e4d0c9" }
}
// The four regions in the order a theme's categories color them.
const regionOrder = [["left", "upper"], ["right", "upper"], ["left", "lower"], ["right", "lower"]]
const regionSeries = regionOrder.map(([side, level]) => ({ label: level + " " + side, fill: regionFills[side][level] }))
// How strongly a theme's category tints its region behind the points.
const regionTint = 0.22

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

/** The request's `data`, which `reset` takes too. */
function readData(data) {
  if (data === undefined) return { rows: [], threshold: undefined }
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new TypeError("Expected quadrant data")
  const { rows: given = [], threshold, ...dataRest } = data
  if (Object.keys(dataRest).length) throw new TypeError("Unknown quadrant data " + Object.keys(dataRest)[0])
  return { rows: copyRows(given), threshold: threshold === undefined ? undefined : copyThreshold(threshold) }
}

export async function mountQuadrant(container, request = {}, options = {}) {
  const [shared, own] = splitFrameRequest(request)
  const { plot, data, title = "Quadrant chart", description, animation, ...unknown } = own
  if (Object.keys(unknown).length) throw new TypeError("Unknown quadrant option " + Object.keys(unknown)[0])
  if (animation !== undefined && animation !== false) throw new TypeError("This mount supports immediate updates only")
  const { width, height } = framePlot(shared, plot, { width: 240, height: 160 })
  let { rows, threshold } = readData(data)
  const [frame, engine] = await openTogether(openChartFrame("quadrant", shared, options, { furnished: true, plot: { width, height } }),
    loadChartSolvers(options.source))
  // A point the solver draws at the usual radius is drawn at the radius this plot has room for.
  const pointRadius = frame.sizes({ width, height }).point
  const fit = radius => Math.min(radius, pointRadius * radius / usualSizes.point)
  let view
  let members
  let revision = 0
  let scales = []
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
          id, role: mark.role, key: mark.key, x: mark.x, y: mark.y, radius: fit(mark.radius), r: fit(mark.radius),
          sourceX: source.x, sourceY: source.y, label: id
        })
      } else {
        throw new Error("Quadrant scene has an unexpected mark " + JSON.stringify(mark.key))
      }
    }
    if (nextRegions.length !== 4 || nextPoints.length !== nextRows.length)
      throw new Error("Quadrant scene does not match the submitted rows")
    return { regions: nextRegions, points: nextPoints, scales: scene.scales ?? [] }
  }
  function coordinates(mark) {
    return [frame.word("x", mark.sourceX), frame.word("y", mark.sourceY)]
  }
  function semantics(offset, limit) {
    const pageRows = points.map(point => ({
      id: point.id,
      cells: [point.sourceX, point.sourceY],
      shape: { kind: "point", x: point.x, y: point.y, radius: point.radius }
    }))
    return readingPage({
      component: "QuadrantChart", frameType: "xy", title, basis: "render", scope: "source rows",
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
  function disk(context, index, look, emphasis) {
    const point = points[index], style = look.style(index)
    context.beginPath()
    if (!traceDisk(context, point.x, point.y, style?.radius ?? point.radius)) return
    // On a theme's tinted regions the points are drawn in its text color.
    paintStyled(context, look.ink("text", pointFill), style)
    if (emphasis) strokeEmphasis(context, look, emphasis, cursorStroke)
  }
  function draw(context, cursor, { look }) {
    clipped(context, () => {
      for (const region of regions) {
        const [side, level] = region.key
        const place = regionOrder.findIndex(entry => entry[0] === side && entry[1] === level)
        context.globalAlpha = look.themed ? regionTint : 1
        context.fillStyle = look.series(place, regionFills[side][level])
        context.fillRect(region.x, region.y, region.width, region.height)
      }
      context.globalAlpha = 1
      for (const index of points.keys()) disk(context, index, look, index === cursor && "cursor")
    })
  }
  function emphasize(context, index, kind, look) {
    clipped(context, () => disk(context, index, look, kind))
  }
  function present() {
    view.present(points, summary(points.length), {
      axes: xyAxes(scales), series: regionSeries,
      records: ruledRecords(frame, () => points.map(point => ({ id: point.id, x: point.sourceX, y: point.sourceY,
        mark: "point", radius: point.radius })))
    }, members.source)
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
  function replace(next, whole) {
    const solved = solve(next.rows, next.threshold)
    rows = next.rows
    threshold = next.threshold
    ;({ regions, points, scales } = solved)
    revision++
    members.changed(whole)
    present()
    return snapshot()
  }
  try {
    ({ regions, points, scales } = solve(rows, threshold))
    view = networkCanvasView(container, {
      name: "quadrant", title, description, width, height, semantics, draw, emphasize, columns, frame,
      cells: coordinates,
      dataTable: { columns: ["Point", "X", "Y"], cells: mark => [mark.id, ...coordinates(mark)] },
      tip: mark => mark.id + " · " + coordinates(mark).join(", ")
    })
    members = chartMembers(frame, view, () => revision, () => { guard(); present() })
    present()
    return members.handle({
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
