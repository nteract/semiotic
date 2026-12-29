import { selectAnimation } from "@semiotic-experiment/host-core/animation-spec.js"
import { readingPage } from "./readings.mjs"
import { loadChartSolvers } from "./solvers.mjs"
import { networkCanvasView } from "./network-canvas-view.mjs"
import { chartMembers, framePlot, legendInteractionOf, openChartFrame, openTogether, paintStyled, ruledRecords, splitFrameRequest, strokeEmphasis, traceDisk, usualSizes } from "./chart-frame.mjs"
import { categoryOf, dimmed, hiddenNote, legendFilter, pointGroups, shownPoints, xyAxes } from "./solver-furniture.mjs"
import { seriesColor } from "./solver-geometry.mjs"

const fill = "#267582"
const cursorStroke = "#16323d"
const columns = ["Point", "Size"]

function copyRows(rows) {
  if (!Array.isArray(rows)) throw new TypeError("Expected bubble rows")
  return rows.map(row => {
    if (!row || typeof row !== "object" || Array.isArray(row)) throw new TypeError("Expected a bubble row")
    const { id, x, y, size, category, ...rest } = row
    if (Object.keys(rest).length) throw new TypeError("Unknown bubble field " + Object.keys(rest)[0])
    return { id, x, y, size, ...categoryOf(category) }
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
  const animate = selectAnimation(options.animation, animation)
  const legendInteraction = legendInteractionOf(shared, true)
  const { width, height } = framePlot(shared, plot, { width: 240, height: 160 })
  let { rows, maxRadius } = readData(data)
  const [frame, engine] = await openTogether(openChartFrame("bubble", shared, options, { furnished: true, plot: { width, height }, interaction: legendInteraction }),
    loadChartSolvers(options.source))
  let view, motion, displayed, presentedRevision
  let exits = []
  let members
  let revision = 0
  let points = []
  let scales = []
  let groups = pointGroups([])
  // The categories a reader has taken out of the drawing through the legend.
  let hidden = new Set()
  let disposed = false
  function guard() {
    if (disposed) throw new Error("Chart is disposed")
  }
  // The largest bubble is the plot's largest sized mark unless the data says how large.
  const fitted = frame.sizes({ width, height }).mark
  function solve(givenRows, nextRadius, wanted = hidden) {
    const { groups: nextGroups, hidden: nextHidden, rows: nextRows } = shownPoints(givenRows, wanted)
    const payload = { rows: nextRows }
    if (nextRadius !== undefined) payload.maxRadius = nextRadius
    else if (fitted !== usualSizes.mark) payload.maxRadius = fitted
    const scene = engine.solve({ chart: "bubble", plot: { width, height }, data: payload })
    const sources = new Map(nextRows.map(row => [row.id, row]))
    if (scene.marks.length !== nextRows.length) throw new Error("Bubble scene does not match the submitted rows")
    return { groups: nextGroups, hidden: nextHidden, scales: scene.scales ?? [], points: scene.marks.map(mark => {
      const id = mark.key?.[0]
      const source = sources.get(id)
      if (!source || mark.role !== "observation" || mark.shape !== "point" || mark.key.length !== 1)
        throw new Error("Bubble scene has no source row for " + JSON.stringify(mark.key))
      return {
        id, role: mark.role, key: mark.key, x: mark.x, y: mark.y, radius: mark.radius, size: source.size,
        label: id, value: source.size, r: mark.radius, sourceX: source.x, sourceY: source.y,
        category: source.category, series: nextGroups.place(source)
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
      component: "BubbleChart", frameType: "xy", title, basis: "render", scope: "source rows" + (hidden.size ? ", " + hiddenNote(hidden, groups.names.length) + " in the legend" : ""),
      columns, width, height, revision, ...members?.place,
      presentation: motion && { geometry: "committed-target", presentedRevision, paused: motion.controller.paused }
    }, pageRows, offset, limit)
  }
  function disk(context, index, look, emphasis, highlighted, point = displayed[index]) {
    const base = dimmed(look.style(index), point.series, look, highlighted)
    const style = point.opacity === undefined ? base : { ...base, opacity: point.opacity * (base?.opacity ?? 1) }
    context.beginPath()
    if (!traceDisk(context, point.x, point.y, style?.radius ?? point.radius)) return
    paintStyled(context, look.series(point.series ?? 0, fill), style)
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
  function draw(context, cursor, { look, highlighted }) {
    clipped(context, () => { for (const old of exits) disk(context, old.index, old.look, false, undefined, old)
      for (const index of displayed.keys()) disk(context, index, look, index === cursor && "cursor", highlighted) })
  }
  function emphasize(context, index, kind, look) {
    clipped(context, () => disk(context, index, look, kind))
  }
  function present(reset = false) {
    if (motion?.controller.paused && displayed) return
    displayed = points
    exits = []
    presentedRevision = revision
    view.present(points, summary(points.length) + (hidden.size ? " · " + hiddenNote(hidden, groups.names.length) : ""), {
      axes: xyAxes(scales), ...(groups.names.length ? { series: groups.series, legend: true, swatch: "circle" } : { keyless: true, series: [{ label: title, fill }] }),
      records: ruledRecords(frame, () => points.map(point => ({ id: point.id, value: point.size, x: point.sourceX,
        y: point.sourceY, mark: "point", radius: point.radius, ...categoryOf(point.category) })))
    }, members.source)
    if (motion) motion.commit({ items: points.map((row, index) => ({ ...row, index, look: view.look })) }, reset, view)
  }
  function snapshot() {
    guard()
    return {
      chart: "bubble",
      width, height,
      sourceRevision: revision,
      rows: rows.map(row => ({ id: row.id, x: row.x, y: row.y, size: row.size, ...categoryOf(row.category) })),
      marks: points.map(point => ({
        role: point.role, key: [...point.key], id: point.id,
        x: point.x, y: point.y, radius: point.radius, size: point.size, ...categoryOf(point.category)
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
    groups = solved.groups
    hidden = solved.hidden
    revision++
    members.changed(whole)
    present(whole)
    return snapshot()
  }
  const filter = legendInteraction === "filter" ? legendFilter({
    names: () => groups.names, hidden: () => hidden, guard, say: text => view.say(text),
    turn(next) {
      ({ points, scales, groups, hidden } = solve(rows, maxRadius, next))
      revision++
      members.changed(true)
      present()
    }
  }) : undefined
  try {
    ({ points, scales, groups } = solve(rows, maxRadius))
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
      name: "bubble", title, description, width, height, semantics, draw, emphasize, columns, frame,
      palette: seriesColor, legendInteraction, filter: filter?.view,
      cells: mark => [mark.id, frame.word("value", mark.size)],
      tip: mark => [mark.id, frame.word("value", mark.size), mark.category].filter(part => part !== undefined).join(" · "),
      dataTable: { columns: () => ["Point", "X", "Y", "Size", ...(groups.names.length ? ["Category"] : [])], cells: mark =>
        [mark.id, frame.word("x", mark.sourceX), frame.word("y", mark.sourceY), frame.word("value", mark.size),
          ...(mark.category === undefined ? [] : [mark.category])] }
    })
    members = chartMembers(frame, view, () => revision, () => { guard(); present(true) })
    present()
    const mounted = {
      get animation() { return motion?.controller },
      get presentationError() { return motion?.controller.error ?? null },
      contributorFrame: () => members.byId(hidden.size ? points : rows),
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
