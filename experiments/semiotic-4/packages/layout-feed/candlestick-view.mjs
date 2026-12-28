import { selectAnimation } from "@semiotic-experiment/host-core/animation-spec.js"
import { readingPage, strokeBox } from "./readings.mjs"
import { loadChartSolvers } from "./solvers.mjs"
import { networkCanvasView } from "./network-canvas-view.mjs"
import { chartMembers, framePlot, openChartFrame, openTogether, paintStyled, ruledRecords, splitFrameRequest, strokeEmphasis, traceDisk } from "./chart-frame.mjs"
import { xyAxes } from "./solver-furniture.mjs"

const riseFill = "#1f7a4d"
const fallFill = "#a33b3b"
const rangeFill = "#267582"
const wickFill = "#16323d"
const cursorStroke = "#0e1c22"

function copyRows(rows) {
  if (!Array.isArray(rows)) throw new TypeError("Expected candlestick rows")
  return rows.map(row => {
    if (!row || typeof row !== "object" || Array.isArray(row)) throw new TypeError("Expected a candlestick row")
    const { id, x, open, high, low, close, ...rest } = row
    if (Object.keys(rest).length) throw new TypeError("Unknown candlestick field " + Object.keys(rest)[0])
    return { id, x, ...(open != null && { open }), high, low, ...(close != null && { close }) }
  })
}

const prices = ["open", "high", "low", "close"]
/** Rows without an open and a close are ranges from low to high. The solver refuses a mix of the two. */
const rangesIn = rows => rows.length > 0 && rows[0].open === undefined

function summary(count, ranges) {
  const noun = ranges ? "range" : "candle"
  return count + " " + noun + (count === 1 ? "" : "s")
}

/** The request's `data`, which `reset` takes too. */
function readData(data, held) {
  if (data === undefined) return { rows: [] }
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new TypeError("Expected candlestick data")
  const { rows: given = [], bodyWidth = held, ...dataRest } = data
  if (Object.keys(dataRest).length) throw new TypeError("Unknown candlestick data " + Object.keys(dataRest)[0])
  if (bodyWidth !== undefined && (!Number.isFinite(bodyWidth) || bodyWidth <= 0)) throw new RangeError("Expected a positive bodyWidth")
  return { rows: copyRows(given), bodyWidth }
}

export async function mountCandlestick(container, request = {}, options = {}) {
  const [shared, own] = splitFrameRequest(request)
  const { plot, data, title = "Candlestick chart", description, animation, ...unknown } = own
  if (Object.keys(unknown).length) throw new TypeError("Unknown candlestick option " + Object.keys(unknown)[0])
  const animate = selectAnimation(options.animation, animation, shared.styleRules)
  const { width, height } = framePlot(shared, plot, { width: 240, height: 160 })
  let { rows, bodyWidth } = readData(data)
  const [frame, engine] = await openTogether(openChartFrame("candlestick", shared, options, { furnished: true, plot: { width, height } }),
    loadChartSolvers(options.source))
  const { edge, point: dot } = frame.sizes({ width, height })
  const measures = () => rangesIn(rows) ? ["low", "high"] : prices
  const columns = () => rangesIn(rows) ? ["Low", "High"] : ["Open", "Close"]
  let view, motion, displayed, presentedRevision
  let exits = []
  let members
  let revision = 0
  let scales = []
  let candles = []
  let disposed = false
  function guard() {
    if (disposed) throw new Error("Chart is disposed")
  }
  function solve({ rows: nextRows, bodyWidth }) {
    const scene = engine.solve({ chart: "candlestick", plot: { width, height }, data: bodyWidth === undefined ? nextRows : { rows: nextRows, bodyWidth } })
    const sources = new Map(nextRows.map(row => [row.id, row]))
    const order = []
    const byId = new Map()
    for (const mark of scene.marks) {
      const id = mark.key?.[0]
      const source = id === undefined ? undefined : sources.get(id)
      if (!source || mark.key.length !== 1) throw new Error("Candlestick scene has no source row for " + JSON.stringify(mark.key))
      let candle = byId.get(id)
      if (!candle) {
        candle = { id, source }
        byId.set(id, candle)
        order.push(candle)
      }
      if ((mark.role === "wick" || mark.role === "range") && mark.shape === "path" && mark.points?.length === 2)
        candle.wick = mark
      else if ((mark.role === "rise" || mark.role === "fall") && mark.shape === "rect")
        candle.body = mark
      else throw new Error("Candlestick scene has an unexpected mark " + JSON.stringify(mark.key))
    }
    if (order.length !== nextRows.length) throw new Error("Candlestick scene does not match the submitted rows")
    return { scales: scene.scales ?? [], candles: order.map(candle => {
      const { source, wick, body } = candle
      if (wick?.role === "range" && !body && source.open === undefined) {
        const [[mid, wickY0], [, wickY1]] = wick.points
        const top = Math.min(wickY0, wickY1), tall = Math.abs(wickY1 - wickY0)
        return {
          id: candle.id, role: "range", key: wick.key,
          box: strokeBox({ left: mid, top, width: 0, height: tall }, 2 * dot, { width, height }),
          x: mid, y: top, width: 0, height: tall, mid, wickY0, wickY1,
          high: source.high, low: source.low, label: candle.id, sourceX: source.x
        }
      }
      const rising = source.close >= source.open
      if (!wick || !body || body.role !== (rising ? "rise" : "fall"))
        throw new Error("Candlestick scene does not match the source OHLC for " + candle.id)
      // A candle that did not move is a line as thick as an edge.
      const paintedHeight = body.height === 0 ? Math.min(edge, height) : body.height
      const top = body.height === 0 ? Math.max(0, Math.min(height - paintedHeight, body.y - paintedHeight / 2)) : body.y
      return {
        id: candle.id, role: body.role, key: body.key,
        box: { left: body.x, top, width: body.width, height: paintedHeight },
        x: body.x, y: body.y, width: body.width, height: body.height,
        mid: wick.points[0][0], wickY0: wick.points[0][1], wickY1: wick.points[1][1],
        open: source.open, high: source.high, low: source.low, close: source.close, label: candle.id, sourceX: source.x
      }
    }) }
  }
  function semantics(offset, limit) {
    const pageRows = candles.map(candle => ({
      id: candle.id,
      cells: candle.role === "range" ? [candle.low, candle.high] : [candle.open, candle.close],
      shape: { kind: "rect", x: candle.box.left, y: candle.box.top, width: candle.box.width, height: candle.box.height }
    }))
    return readingPage({
      component: "CandlestickChart", frameType: "xy", title, basis: "render", scope: "source rows",
      columns: columns(), width, height, revision, ...members?.place,
      presentation: motion && { geometry: "committed-target", presentedRevision, paused: motion.controller.paused }
    }, pageRows, offset, limit)
  }
  function contains(_context, mark, x, y) {
    if (mark.role === "range") {
      const reach = Math.max(3, dot)
      return Math.abs(x - mark.mid) <= reach && y >= mark.y - reach && y <= mark.y + mark.height + reach
    }
    const { left, top: bodyTop, width, height } = mark.box
    const inBody = x >= left && x <= left + width && y >= bodyTop && y <= bodyTop + height
    const top = Math.min(mark.wickY0, mark.wickY1)
    const bottom = Math.max(mark.wickY0, mark.wickY1)
    const onWick = Math.abs(x - mark.mid) <= 3 && y >= top && y <= bottom
    return inBody || onWick
  }
  function clipped(context, paint) {
    context.save()
    context.beginPath()
    context.rect(0, 0, width, height)
    context.clip()
    paint()
    context.restore()
  }
  /** A line from low to high with a dot at each end, so an interval of no length is still seen. */
  function range(context, index, look, emphasis, row = displayed[index]) {
    const { mid, wickY0, wickY1 } = row
    const base = look.style(index)
    const style = { ...base, opacity: (row.opacity ?? 1) * (base?.opacity ?? 1) }
    const ink = style?.fill ?? look.ink("series", rangeFill)
    const line = () => {
      context.beginPath()
      context.moveTo(mid, wickY0)
      context.lineTo(mid, wickY1)
    }
    const ends = () => {
      context.beginPath()
      for (const y of [wickY0, wickY1]) {
        context.moveTo(mid + dot, y)
        traceDisk(context, mid, y, style?.radius ?? dot)
      }
    }
    line()
    paintStyled(context, "none", { fill: "none", stroke: style?.stroke ?? ink, strokeWidth: style?.strokeWidth ?? edge,
      opacity: style?.opacity, strokeOpacity: style?.strokeOpacity, dash: style?.dash })
    ends()
    paintStyled(context, ink, style && { fill: ink, opacity: style.opacity, fillOpacity: style.fillOpacity, tile: style.tile })
    if (!emphasis) return
    ends()
    strokeEmphasis(context, look, emphasis, cursorStroke)
  }
  function wick(context, candle, look) {
    const top = Math.min(candle.wickY0, candle.wickY1)
    const bottom = Math.max(candle.wickY0, candle.wickY1)
    context.fillStyle = look.ink("text", wickFill)
    // A wick is never wider than its candle.
    const thick = Math.min(look.sizes.edge, candle.box.width)
    context.globalAlpha = candle.opacity ?? 1
    context.fillRect(candle.mid - thick / 2, top, thick, bottom - top)
    context.globalAlpha = 1
  }
  function body(context, index, look, emphasis, candle = displayed[index]) {
    const style = look.style(index)
    const { left, top, width, height } = candle.box
    context.beginPath()
    const corner = look.theme?.marks.bar.cornerRadius
    if (corner) context.roundRect(left, top, width, height, corner)
    else context.rect(left, top, width, height)
    paintStyled(context, candle.role === "rise" ? look.ink("rise", riseFill) : look.ink("fall", fallFill),
      candle.opacity === undefined ? style : { ...style, opacity: candle.opacity * (style?.opacity ?? 1) }, candle.box)
    if (emphasis) strokeEmphasis(context, look, emphasis, cursorStroke)
  }
  function draw(context, cursor, { look }) {
    clipped(context, () => {
      for (const old of exits) {
        if (old.role === "range") range(context, old.index, old.look, false, old)
        else { wick(context, old, old.look); body(context, old.index, old.look, false, old) }
      }
      if (displayed[0]?.role === "range") {
        for (const index of displayed.keys()) range(context, index, look, index === cursor && "cursor")
        return
      }
      for (const candle of displayed) wick(context, candle, look)
      for (const index of displayed.keys()) body(context, index, look, index === cursor && "cursor")
    })
  }
  function emphasize(context, index, kind, look) {
    clipped(context, () => {
      if (displayed[index].role === "range") return range(context, index, look, kind)
      wick(context, displayed[index], look)
      body(context, index, look, kind)
    })
  }
  function present(reset = false) {
    if (motion?.controller.paused && displayed) return
    displayed = candles
    exits = []
    presentedRevision = revision
    const ranges = rangesIn(rows)
    view.present(candles, summary(candles.length, ranges), {
      axes: xyAxes(scales), series: ranges ? [{ label: "range", fill: rangeFill }] : [{ label: "rise", fill: riseFill }, { label: "fall", fill: fallFill }],
      records: ruledRecords(frame, () => candles.map(candle => ({ id: candle.id, value: candle.close ?? candle.high, x: candle.sourceX,
        y: candle.close ?? candle.high, ...(!ranges && { category: candle.role }), mark: "fill" })))
    }, members.source)
    if (motion) motion.commit({ items: candles.map((row, index) => ({ ...row, index, look: view.look })) }, reset, view)
  }
  function snapshot() {
    guard()
    return {
      chart: "candlestick", width, height, sourceRevision: revision,
      ...(bodyWidth !== undefined && { bodyWidth }),
      rows: rows.map(row => ({ ...row })),
      marks: candles.map(candle => ({
        role: candle.role, key: [...candle.key], id: candle.id,
        x: candle.x, y: candle.y, width: candle.width, height: candle.height,
        mid: candle.mid, wickY0: candle.wickY0, wickY1: candle.wickY1,
        ...(candle.role === "range" ? { high: candle.high, low: candle.low }
          : { open: candle.open, high: candle.high, low: candle.low, close: candle.close })
      }))
    }
  }
  function parsePush(input) {
    if (Array.isArray(input)) {
      if (!input.length) return null
      return { rows: copyRows(input), bodyWidth }
    }
    if (!input || typeof input !== "object") throw new TypeError("Expected candlestick rows")
    if (Array.isArray(input.rows)) {
      const next = readData(input, bodyWidth)
      return next.rows.length ? next : null
    }
    return { rows: copyRows([input]), bodyWidth }
  }
  function replace(next, whole) {
    const solved = solve(next)
    rows = next.rows
    bodyWidth = next.bodyWidth
    ;({ candles, scales } = solved)
    revision++
    members.changed(whole)
    present(whole)
    return snapshot()
  }
  try {
    ({ candles, scales } = solve({ rows, bodyWidth }))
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
      name: "candlestick", title, description, width, height, semantics, draw, emphasize, contains, columns, frame,
      cells: mark => (mark.role === "range" ? [mark.low, mark.high] : [mark.open, mark.close]).map(value => frame.word("y", value)),
      dataTable: { columns: () => ["Session", "X", ...measures().map(key => key[0].toUpperCase() + key.slice(1))],
        cells: mark => [mark.id, frame.word("x", mark.sourceX), ...measures().map(key => frame.word("y", mark[key]))] },
      tip: mark => mark.id + " · " + measures().map(key => key + " " + frame.word("y", mark[key])).join(", ")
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
