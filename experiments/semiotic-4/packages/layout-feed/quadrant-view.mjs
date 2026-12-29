import { selectAnimation } from "@semiotic-experiment/host-core/animation-spec.js"
import { readingPage } from "./readings.mjs"
import { loadChartSolvers } from "./solvers.mjs"
import { networkCanvasView } from "./network-canvas-view.mjs"
import { chartMembers, framePlot, legendInteractionOf, openChartFrame, openTogether, paintStyled, ruledRecords, splitFrameRequest, strokeEmphasis, traceDisk } from "./chart-frame.mjs"
import { categoryOf, dimmed, hiddenNote, legendFilter, pointGroups, shownPoints, xyAxes } from "./solver-furniture.mjs"
import { seriesColor } from "./solver-geometry.mjs"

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
// The name a request gives each region, and the size and inset it is drawn at in the plot's corner.
const labelKeys = { left: { upper: "topLeft", lower: "bottomLeft" }, right: { upper: "topRight", lower: "bottomRight" } }
const labelNames = ["topLeft", "topRight", "bottomLeft", "bottomRight"]
const labelSize = 12
const labelInset = 6

function copyRows(rows) {
  if (!Array.isArray(rows)) throw new TypeError("Expected quadrant rows")
  return rows.map(row => {
    if (!row || typeof row !== "object" || Array.isArray(row)) throw new TypeError("Expected a quadrant row")
    const { id, x, y, category, ...rest } = row
    if (Object.keys(rest).length) throw new TypeError("Unknown quadrant field " + Object.keys(rest)[0])
    return { id, x, y, ...categoryOf(category) }
  })
}

function copyThreshold(threshold) {
  if (!Array.isArray(threshold) || threshold.length !== 2) throw new TypeError("Expected a quadrant threshold")
  return [threshold[0], threshold[1]]
}

function copyQuadrants(quadrants) {
  if (!quadrants || typeof quadrants !== "object" || Array.isArray(quadrants)) throw new TypeError("Expected quadrant labels")
  const copy = {}
  for (const [key, label] of Object.entries(quadrants)) {
    if (!labelNames.includes(key)) throw new TypeError("Unknown quadrant label " + key)
    if (label === undefined) continue
    if (typeof label !== "string") throw new TypeError("Expected quadrants." + key + " to be a string")
    copy[key] = label
  }
  return copy
}

/** What the data says of the regions rather than of the points. A push keeps each one it does not state. */
function readRegions({ threshold, quadrants, centerLines, pointRadius }, held = {}) {
  if (pointRadius !== undefined && (!Number.isFinite(pointRadius) || pointRadius <= 0)) throw new RangeError("Expected a positive pointRadius")
  if (centerLines !== undefined && typeof centerLines !== "boolean") throw new TypeError("Expected centerLines to be a boolean")
  return {
    ...held,
    ...(pointRadius !== undefined && { pointRadius }),
    ...(threshold !== undefined && { threshold: copyThreshold(threshold) }),
    ...(quadrants !== undefined && { quadrants: copyQuadrants(quadrants) }),
    ...(centerLines !== undefined && { centerLines })
  }
}

function summary(count) {
  return count + (count === 1 ? " point" : " points")
}

/** The request's `data`, which `reset` takes too. */
function readData(data) {
  if (data === undefined) return { rows: [], about: {} }
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new TypeError("Expected quadrant data")
  const { rows: given = [], threshold, quadrants, centerLines, pointRadius, ...dataRest } = data
  if (Object.keys(dataRest).length) throw new TypeError("Unknown quadrant data " + Object.keys(dataRest)[0])
  return { rows: copyRows(given), about: readRegions({ threshold, quadrants, centerLines, pointRadius }) }
}

export async function mountQuadrant(container, request = {}, options = {}) {
  const [shared, own] = splitFrameRequest(request)
  const { plot, data, title = "Quadrant chart", description, animation, ...unknown } = own
  if (Object.keys(unknown).length) throw new TypeError("Unknown quadrant option " + Object.keys(unknown)[0])
  const animate = selectAnimation(options.animation, animation)
  const legendInteraction = legendInteractionOf(shared, true)
  const { width, height } = framePlot(shared, plot, { width: 240, height: 160 })
  let { rows, about } = readData(data)
  const [frame, engine] = await openTogether(openChartFrame("quadrant", shared, options, { furnished: true, plot: { width, height }, interaction: legendInteraction }),
    loadChartSolvers(options.source))
  // A point the solver draws at the usual radius is drawn at the radius this plot has room for.
  const pointRadius = frame.sizes({ width, height }).point
  let view, motion, displayed, presentedRevision
  let exits = []
  let members
  let revision = 0
  let scales = []
  let regions = []
  let points = []
  let groups = pointGroups([])
  // The categories a reader has taken out of the drawing through the legend.
  let hidden = new Set()
  let disposed = false
  function guard() {
    if (disposed) throw new Error("Chart is disposed")
  }
  function solve({ rows: givenRows, about: next }, wanted = hidden) {
    const { groups: nextGroups, hidden: nextHidden, rows: nextRows } = shownPoints(givenRows, wanted)
    const scene = engine.solve({ chart: "quadrant", plot: { width, height }, data: { rows: nextRows, pointRadius: Math.min(pointRadius, width / 4, height / 4), ...next } })
    const [middleX, middleY] = next.threshold ?? [0, 0]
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
        const radius = mark.radius
        nextPoints.push({
          id, role: mark.role, key: mark.key, x: mark.x, y: mark.y, radius, r: radius,
          sourceX: source.x, sourceY: source.y, label: id,
          category: source.category, series: nextGroups.place(source),
          // A value on the threshold belongs to the right or the upper region.
          region: next.quadrants?.[labelKeys[source.x >= middleX ? "right" : "left"][source.y >= middleY ? "upper" : "lower"]]
        })
      } else {
        throw new Error("Quadrant scene has an unexpected mark " + JSON.stringify(mark.key))
      }
    }
    if (nextRegions.length !== 4 || nextPoints.length !== nextRows.length)
      throw new Error("Quadrant scene does not match the submitted rows")
    return { regions: nextRegions, points: nextPoints, scales: scene.scales ?? [], groups: nextGroups, hidden: nextHidden }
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
      component: "QuadrantChart", frameType: "xy", title, basis: "render", scope: "source rows" + (hidden.size ? ", " + hiddenNote(hidden, groups.names.length) + " in the legend" : ""),
      columns, width, height, revision, ...members?.place,
      presentation: motion && { geometry: "committed-target", presentedRevision, paused: motion.controller.paused }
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
  function disk(context, index, look, emphasis, highlighted, point = displayed[index]) {
    const base = dimmed(look.style(index), point.series, look, highlighted)
    const style = point.opacity === undefined ? base : { ...base, opacity: point.opacity * (base?.opacity ?? 1) }
    context.beginPath()
    if (!traceDisk(context, point.x, point.y, style?.radius ?? point.radius)) return
    // On a theme's tinted regions the displayed are drawn in its text color.
    paintStyled(context, point.series === undefined ? look.ink("text", pointFill) : look.series(point.series, pointFill), style)
    if (emphasis) strokeEmphasis(context, look, emphasis, cursorStroke)
  }
  /** The lines where the regions meet, and each region's name in its outer corner when it has room for one. */
  function divide(context, look) {
    const [{ width: middleX, height: middleY }] = regions
    if (about.centerLines ?? groups.names.length > 0) {
      context.strokeStyle = look.ink("edge", "#829da1")
      context.lineWidth = Math.min(1, look.sizes.stroke)
      context.beginPath()
      context.moveTo(middleX, 0)
      context.lineTo(middleX, height)
      context.moveTo(0, middleY)
      context.lineTo(width, middleY)
      context.stroke()
    }
    if (!about.quadrants) return
    context.fillStyle = look.ink("text", "#182831")
    context.font = labelSize + "px " + look.font("sans-serif")
    for (const { key: [side, level], width: across, height: down } of regions) {
      const text = about.quadrants[labelKeys[side][level]]
      if (!text || down < labelSize + 2 * labelInset || context.measureText(text).width > across - 2 * labelInset) continue
      context.textAlign = side
      context.textBaseline = level === "upper" ? "top" : "bottom"
      context.fillText(text, side === "left" ? labelInset : width - labelInset, level === "upper" ? labelInset : height - labelInset)
    }
  }
  function draw(context, cursor, { look, highlighted }) {
    clipped(context, () => {
      // With categories a hue means a category, so the regions carry none.
      if (!groups.names.length) for (const region of regions) {
        const [side, level] = region.key
        const place = regionOrder.findIndex(entry => entry[0] === side && entry[1] === level)
        context.globalAlpha = look.themed ? regionTint : (about.centerLines ? .32 : 1)
        context.fillStyle = look.series(place, regionFills[side][level])
        context.fillRect(region.x, region.y, region.width, region.height)
      }
      context.globalAlpha = 1
      divide(context, look)
      for (const old of exits) disk(context, old.index, old.look, false, undefined, old)
      for (const index of displayed.keys()) disk(context, index, look, index === cursor && "cursor", highlighted)
    })
  }
  function emphasize(context, index, kind, look) {
    clipped(context, () => disk(context, index, look, kind))
  }
  function present(reset = false) {
    if (motion?.controller.paused && displayed) return
    displayed = points
    exits = []
    presentedRevision = revision
    const axes = xyAxes(scales)
    if (about.centerLines ?? groups.names.length > 0) {
      for (const axis of axes) axis.offset = axis.dimension === "x" ? regions[0].height : regions[0].width
    }
    view.present(points, summary(points.length) + (hidden.size ? " · " + hiddenNote(hidden, groups.names.length) : ""), {
      axes,
      ...(groups.names.length ? { series: groups.series, legend: true, swatch: "circle" } : { keyless: true, series: regionSeries }),
      records: ruledRecords(frame, () => points.map(point => ({ id: point.id, x: point.sourceX, y: point.sourceY,
        mark: "point", radius: point.radius, ...categoryOf(point.category) })))
    }, members.source)
    if (motion) motion.commit({ items: points.map((row, index) => ({ ...row, index, look: view.look })) }, reset, view)
  }
  function snapshot() {
    guard()
    return {
      chart: "quadrant", width, height, sourceRevision: revision,
      threshold: about.threshold ? [...about.threshold] : null,
      ...(about.pointRadius !== undefined && { pointRadius: about.pointRadius }),
      ...(about.quadrants && { quadrants: { ...about.quadrants } }),
      ...(about.centerLines !== undefined && { centerLines: about.centerLines }),
      rows: rows.map(row => ({ id: row.id, x: row.x, y: row.y, ...categoryOf(row.category) })),
      regions: regions.map(region => ({
        role: region.role, key: [...region.key], x: region.x, y: region.y, width: region.width, height: region.height
      })),
      marks: points.map(point => ({
        role: point.role, key: [...point.key], id: point.id,
        x: point.x, y: point.y, radius: point.radius, sourceX: point.sourceX, sourceY: point.sourceY,
        ...categoryOf(point.category)
      }))
    }
  }
  function parsePush(input) {
    if (Array.isArray(input)) {
      if (!input.length) return null
      return { rows: copyRows(input), about }
    }
    if (!input || typeof input !== "object") throw new TypeError("Expected quadrant rows")
    if (Array.isArray(input.rows)) {
      const { rows: given, threshold, quadrants, centerLines, pointRadius, ...rest } = input
      if (Object.keys(rest).length) throw new TypeError("Unknown quadrant update " + Object.keys(rest)[0])
      if (!given.length) return null
      return { rows: copyRows(given), about: readRegions({ threshold, quadrants, centerLines, pointRadius }, about) }
    }
    return { rows: copyRows([input]), about }
  }
  function replace(next, whole) {
    const solved = solve(next)
    rows = next.rows
    about = next.about
    ;({ regions, points, scales, groups, hidden } = solved)
    revision++
    members.changed(whole)
    present(whole)
    return snapshot()
  }
  const filter = legendInteraction === "filter" ? legendFilter({
    names: () => groups.names, hidden: () => hidden, guard, say: text => view.say(text),
    turn(next) {
      ({ regions, points, scales, groups, hidden } = solve({ rows, about }, next))
      revision++
      members.changed(true)
      present()
    }
  }) : undefined
  try {
    ({ regions, points, scales, groups } = solve({ rows, about }))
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
      name: "quadrant", title, description, width, height, semantics, draw, emphasize, columns, frame,
      palette: seriesColor, legendInteraction, filter: filter?.view,
      cells: coordinates,
      dataTable: {
        columns: () => ["Point", "X", "Y", ...(about.quadrants ? ["Quadrant"] : []), ...(groups.names.length ? ["Category"] : [])],
        cells: mark => [mark.id, ...coordinates(mark), ...(about.quadrants ? [mark.region ?? ""] : []),
          ...(mark.category === undefined ? [] : [mark.category])]
      },
      tip: mark => [mark.id, coordinates(mark).join(", "), mark.region, mark.category].filter(part => part !== undefined).join(" · ")
    })
    members = chartMembers(frame, view, () => revision, () => { guard(); present(true) })
    present()
    const mounted = {
      get animation() { return motion?.controller },
      get presentationError() { return motion?.controller.error ?? null },
      contributorFrame: () => members.byId(hidden.size ? points : rows),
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
    }
    if (filter) Object.defineProperties(mounted, filter.members)
    return members.handle(mounted)
  } catch (error) {
    motion?.dispose()
    view?.dispose()
    engine.dispose()
    frame.dispose()
    throw error
  }
}
