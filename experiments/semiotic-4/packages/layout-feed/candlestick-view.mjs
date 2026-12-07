import { readingPage } from "./readings.mjs"
import { loadChartSolvers } from "./solvers.mjs"
import { networkCanvasView } from "./network-canvas-view.mjs"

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

function tipText(mark) {
  return mark.id + " · open " + mark.open + ", high " + mark.high + ", low " + mark.low + ", close " + mark.close
}

export async function mountCandlestick(container, request = {}, options = {}) {
  const { plot, data, title = "Candlestick chart", description, animation, ...unknown } = request
  if (Object.keys(unknown).length) throw new TypeError("Unknown candlestick option " + Object.keys(unknown)[0])
  if (animation !== undefined && animation !== false) throw new TypeError("This mount supports immediate updates only")
  let width = 240
  let height = 160
  if (plot !== undefined) {
    if (!plot || typeof plot !== "object" || Array.isArray(plot)) throw new TypeError("Expected a candlestick plot")
    const { width: plotWidth, height: plotHeight, ...plotRest } = plot
    if (Object.keys(plotRest).length) throw new TypeError("Unknown candlestick plot " + Object.keys(plotRest)[0])
    width = plotWidth
    height = plotHeight
  }
  let rows = []
  if (data !== undefined) {
    if (!data || typeof data !== "object" || Array.isArray(data)) throw new TypeError("Expected candlestick data")
    const { rows: given = [], ...dataRest } = data
    if (Object.keys(dataRest).length) throw new TypeError("Unknown candlestick data " + Object.keys(dataRest)[0])
    rows = copyRows(given)
  }
  const engine = await loadChartSolvers(options.source)
  let view
  let revision = 0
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
    return order.map(candle => {
      const { source, wick, body } = candle
      const rising = source.close >= source.open
      if (!wick || !body || body.role !== (rising ? "rise" : "fall"))
        throw new Error("Candlestick scene does not match the source OHLC for " + candle.id)
      const paintedHeight = body.height === 0 ? Math.min(2, height) : body.height
      const top = body.height === 0 ? Math.max(0, Math.min(height - paintedHeight, body.y - paintedHeight / 2)) : body.y
      return {
        id: candle.id, role: body.role, key: body.key,
        box: { left: body.x, top, width: body.width, height: paintedHeight },
        x: body.x, y: body.y, width: body.width, height: body.height,
        mid: wick.points[0][0], wickY0: wick.points[0][1], wickY1: wick.points[1][1],
        open: source.open, high: source.high, low: source.low, close: source.close, label: candle.id
      }
    })
  }
  function semantics(offset, limit) {
    const pageRows = candles.map(candle => ({
      id: candle.id,
      cells: [candle.open, candle.close],
      shape: { kind: "rect", x: candle.box.left, y: candle.box.top, width: candle.box.width, height: candle.box.height }
    }))
    return readingPage({
      component: "CandlestickChart", frameType: "xy", title, basis: "render", scope: "source rows",
      columns, width, height, revision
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
  function draw(context, cursor) {
    context.save()
    context.beginPath()
    context.rect(0, 0, width, height)
    context.clip()
    for (const candle of candles) {
      const top = Math.min(candle.wickY0, candle.wickY1)
      const bottom = Math.max(candle.wickY0, candle.wickY1)
      context.fillStyle = wickFill
      context.fillRect(candle.mid - 1, top, 2, bottom - top)
    }
    for (const [index, candle] of candles.entries()) {
      context.fillStyle = candle.role === "rise" ? riseFill : fallFill
      const { left, top, width, height } = candle.box
      context.fillRect(left, top, width, height)
      if (index === cursor) {
        context.strokeStyle = cursorStroke
        context.lineWidth = 2
        context.strokeRect(left, top, width, height)
      }
    }
    context.restore()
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
  try {
    candles = solve(rows)
    view = networkCanvasView(container, {
      name: "candlestick", title, description, width, height, semantics, draw, contains, columns,
      cells: mark => [String(mark.open), String(mark.close)],
      tip: tipText
    })
    view.present(candles, summary(candles.length))
    return {
      semanticScene(offset, limit) { guard(); return semantics(offset, limit) },
      push(input) {
        guard()
        const next = parsePush(input)
        if (!next) return snapshot()
        const solved = solve(next)
        rows = next
        candles = solved
        revision++
        view.present(candles, summary(candles.length))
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
