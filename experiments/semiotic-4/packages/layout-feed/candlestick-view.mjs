import { readingPage } from "./readings.mjs"
import { loadChartSolvers } from "./solvers.mjs"
import { networkCanvasView } from "./network-canvas-view.mjs"
import { chartMembers, framePlot, openChartFrame, openTogether, paintStyled, ruledRecords, splitFrameRequest, strokeEmphasis } from "./chart-frame.mjs"
import { xyAxes } from "./solver-furniture.mjs"

const riseFill = "#1f7a4d"
const fallFill = "#a33b3b"
const wickFill = "#16323d"
const cursorStroke = "#0e1c22"
const columns = ["Open", "Close"]

function copyRows(rows) {
  if (!Array.isArray(rows)) throw new TypeError("Expected candlestick rows")
  return rows.map(row => {
    if (!row || typeof row !== "object" || Array.isArray(row)) throw new TypeError("Expected a candlestick row")
    const { id, x, open, high, low, close, ...rest } = row
    if (Object.keys(rest).length) throw new TypeError("Unknown candlestick field " + Object.keys(rest)[0])
    return { id, x, open, high, low, close }
  })
}

function summary(count) {
  return count + (count === 1 ? " candle" : " candles")
}

const prices = ["open", "high", "low", "close"]

/** The request's `data`, which `reset` takes too. */
function readData(data) {
  if (data === undefined) return []
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new TypeError("Expected candlestick data")
  const { rows: given = [], ...dataRest } = data
  if (Object.keys(dataRest).length) throw new TypeError("Unknown candlestick data " + Object.keys(dataRest)[0])
  return copyRows(given)
}

export async function mountCandlestick(container, request = {}, options = {}) {
  const [shared, own] = splitFrameRequest(request)
  const { plot, data, title = "Candlestick chart", description, animation, ...unknown } = own
  if (Object.keys(unknown).length) throw new TypeError("Unknown candlestick option " + Object.keys(unknown)[0])
  if (animation !== undefined && animation !== false) throw new TypeError("This mount supports immediate updates only")
  const { width, height } = framePlot(shared, plot, { width: 240, height: 160 })
  let rows = readData(data)
  const [frame, engine] = await openTogether(openChartFrame("candlestick", shared, options, { furnished: true, plot: { width, height } }),
    loadChartSolvers(options.source))
  const edge = frame.sizes({ width, height }).edge
  let view
  let members
  let revision = 0
  let scales = []
  let candles = []
  let disposed = false
  function guard() {
    if (disposed) throw new Error("Chart is disposed")
  }
  function solve(nextRows) {
    const scene = engine.solve({ chart: "candlestick", plot: { width, height }, data: nextRows })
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
      if (mark.role === "wick" && mark.shape === "path" && mark.points?.length === 2)
        candle.wick = mark
      else if ((mark.role === "rise" || mark.role === "fall") && mark.shape === "rect")
        candle.body = mark
      else throw new Error("Candlestick scene has an unexpected mark " + JSON.stringify(mark.key))
    }
    if (order.length !== nextRows.length) throw new Error("Candlestick scene does not match the submitted rows")
    return { scales: scene.scales ?? [], candles: order.map(candle => {
      const { source, wick, body } = candle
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
      cells: [candle.open, candle.close],
      shape: { kind: "rect", x: candle.box.left, y: candle.box.top, width: candle.box.width, height: candle.box.height }
    }))
    return readingPage({
      component: "CandlestickChart", frameType: "xy", title, basis: "render", scope: "source rows",
      columns, width, height, revision, ...members?.place
    }, pageRows, offset, limit)
  }
  function contains(_context, mark, x, y) {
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
  function wick(context, candle, look) {
    const top = Math.min(candle.wickY0, candle.wickY1)
    const bottom = Math.max(candle.wickY0, candle.wickY1)
    context.fillStyle = look.ink("text", wickFill)
    // A wick is never wider than its candle.
    const thick = Math.min(look.sizes.edge, candle.box.width)
    context.fillRect(candle.mid - thick / 2, top, thick, bottom - top)
  }
  function body(context, index, look, emphasis) {
    const candle = candles[index]
    const { left, top, width, height } = candle.box
    context.beginPath()
    context.rect(left, top, width, height)
    paintStyled(context, candle.role === "rise" ? look.ink("rise", riseFill) : look.ink("fall", fallFill), look.style(index))
    if (emphasis) strokeEmphasis(context, look, emphasis, cursorStroke)
  }
  function draw(context, cursor, { look }) {
    clipped(context, () => {
      for (const candle of candles) wick(context, candle, look)
      for (const index of candles.keys()) body(context, index, look, index === cursor && "cursor")
    })
  }
  function emphasize(context, index, kind, look) {
    clipped(context, () => {
      wick(context, candles[index], look)
      body(context, index, look, kind)
    })
  }
  function present() {
    view.present(candles, summary(candles.length), {
      axes: xyAxes(scales), series: [{ label: "rise", fill: riseFill }, { label: "fall", fill: fallFill }],
      records: ruledRecords(frame, () => candles.map(candle => ({ id: candle.id, value: candle.close, x: candle.sourceX,
        y: candle.close, category: candle.role, mark: "fill" })))
    }, members.source)
  }
  function snapshot() {
    guard()
    return {
      chart: "candlestick", width, height, sourceRevision: revision,
      rows: rows.map(row => ({ id: row.id, x: row.x, open: row.open, high: row.high, low: row.low, close: row.close })),
      marks: candles.map(candle => ({
        role: candle.role, key: [...candle.key], id: candle.id,
        x: candle.x, y: candle.y, width: candle.width, height: candle.height,
        mid: candle.mid, wickY0: candle.wickY0, wickY1: candle.wickY1,
        open: candle.open, high: candle.high, low: candle.low, close: candle.close
      }))
    }
  }
  function parsePush(input) {
    if (Array.isArray(input)) {
      if (!input.length) return null
      return copyRows(input)
    }
    if (!input || typeof input !== "object") throw new TypeError("Expected candlestick rows")
    if (Array.isArray(input.rows)) {
      const { rows: given, ...rest } = input
      if (Object.keys(rest).length) throw new TypeError("Unknown candlestick update " + Object.keys(rest)[0])
      if (!given.length) return null
      return copyRows(given)
    }
    return copyRows([input])
  }
  function replace(next, whole) {
    const solved = solve(next)
    rows = next
    ;({ candles, scales } = solved)
    revision++
    members.changed(whole)
    present()
    return snapshot()
  }
  try {
    ({ candles, scales } = solve(rows))
    view = networkCanvasView(container, {
      name: "candlestick", title, description, width, height, semantics, draw, emphasize, contains, columns, frame,
      cells: mark => [frame.word("y", mark.open), frame.word("y", mark.close)],
      dataTable: { columns: ["Session", "X", "Open", "High", "Low", "Close"],
        cells: mark => [mark.id, frame.word("x", mark.sourceX), ...prices.map(key => frame.word("y", mark[key]))] },
      tip: mark => mark.id + " · " + prices.map(key => key + " " + frame.word("y", mark[key])).join(", ")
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
