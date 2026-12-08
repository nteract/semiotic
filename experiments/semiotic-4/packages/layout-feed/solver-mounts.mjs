import { loadChartSolvers } from "./solvers.mjs"
import { networkCanvasView } from "./network-canvas-view.mjs"
import { readingPage } from "./readings.mjs"
import { solverGeometry, paintSolverMark, inside, seriesColor } from "./solver-geometry.mjs"
import { solverObservations } from "./solver-observations.mjs"

const family = "sans-serif"
function measure(ctx, text, size) {
  ctx.font = size + "px " + family
  const m = ctx.measureText(text)
  const width = m.actualBoundingBoxLeft + m.actualBoundingBoxRight
  const height = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent
  if (!(width > 0 && height > 0)) throw RangeError("Expected visible word text")
  return { width, height, left: m.actualBoundingBoxLeft, ascent: m.actualBoundingBoxAscent }
}

function wordBoxes(ctx, words) {
  if (!Array.isArray(words) || words.length > 512) throw RangeError("Expected at most 512 words")
  return words.map(word => {
    if (!Number.isFinite(word.fontSize) || word.fontSize <= 0) throw RangeError("Expected a positive fontSize")
    if (word.width !== undefined || word.height !== undefined) {
      if (word.width === undefined || word.height === undefined) throw TypeError("Provide both word dimensions")
      return word
    }
    const { width, height } = measure(ctx, word.text, word.fontSize)
    return { ...word, width, height }
  })
}

function nearest(rows, item, x) {
  let left = item.first, right = item.end - 1
  while (left < right) {
    const mid = Math.floor((left + right) / 2)
    if (rows[mid].point[0] < x) left = mid + 1
    else right = mid
  }
  return left > item.first && x - rows[left - 1].point[0] <= rows[left].point[0] - x ? left - 1 : left
}

function prepare(chart, scene, data, win, ctx) {
  const items = [], rows = [], semantics = [], groups = new Map()
  const observations = solverObservations(chart, data, scene)
  let low = Infinity, high = -Infinity
  if (chart === "choropleth") for (const region of data) {
    low = Math.min(low, region.value)
    high = Math.max(high, region.value)
  }
  for (const mark of scene.marks) {
    const item = solverGeometry(win.Path2D, mark)
    const readings = observations(mark)
    item.first = rows.length
    const group = readings[0]?.group
    if (!groups.has(group)) groups.set(group, groups.size)
    item.color = seriesColor(groups.get(group))
    if (chart === "area") item.alpha = .65
    if (mark.role === "track" || mark.role === "cost-ring") item.color = "#a9b7bc"
    if (mark.role === "tile") item.color = group === "0" ? "#adced0" : "#cddfdd"
    if (mark.role === "region") {
      const t = low === high ? .5 : (readings[0].cells[1] - low) / (high - low)
      item.color = "hsl(190, 55%, " + (82 - t * 53) + "%)"
    }
    if (mark.shape === "text") item.textMetrics = measure(ctx, mark.text, mark.size)
    if (mark.role === "tile") {
      // An XYZ footprint can extend beyond every edge of a small viewport.
      // Anchor its label and reading in the visible portion of the tile.
      const { left, top, width, height } = item.box
      const x = Math.max(0, left), y = Math.max(0, top)
      item.visible = { left: x, top: y, width: Math.min(scene.width, left + width) - x,
        height: Math.min(scene.height, top + height) - y }
    }
    items.push(item)
    for (const { cells, detail, source, point } of readings) {
      const id = JSON.stringify(source === undefined ? [mark.role, mark.key] : [mark.role, mark.key, source])
      const box = point ? { left: point[0] - 2, top: point[1] - 2, width: 4, height: 4 } : item.visible ?? item.box
      const tip = [cells[0], cells[1], detail].filter(s => s !== "").join(" · ")
      rows.push({ id, cells, box, tip, point, item })
      const shape = item.empty ? null : point || mark.shape === "point"
        ? { kind: "point", x: point?.[0] ?? mark.x, y: point?.[1] ?? mark.y, radius: point ? 2 : mark.radius }
        : { kind: "rect", x: box.left, y: box.top, width: box.width, height: box.height }
      semantics.push({ id, cells, shape })
    }
    item.end = rows.length
  }
  return { data, scene, items, rows, semantics }
}

function mount(chart, component, frameType) {
  return async (container, request, options = {}) => {
    const { data, plot = { width: 240, height: 160 }, title = component, description, animation = false, ...rest } = request
    if (Object.keys(rest).length) throw TypeError("Unknown " + chart + " option " + Object.keys(rest)[0])
    if (animation !== false) throw TypeError("This mount supports immediate updates only")
    if (Object.keys(plot).some(key => key !== "width" && key !== "height")) throw TypeError("Unknown plot option")
    const { width, height } = plot
    const initial = structuredClone(data)
    const doc = container.ownerDocument, win = doc.defaultView
    const ctx = chart === "word-cloud" ? doc.createElement("canvas").getContext("2d") : undefined
    const engine = await loadChartSolvers(options.source)
    let frame, view, revision = 0, disposed = false
    function active() { if (disposed) throw Error("Chart is disposed") }
    function solve(input) {
      const measured = chart === "word-cloud" ? wordBoxes(ctx, input) : input
      const scene = engine.solve({ chart, plot: { width, height }, data: measured })
      return prepare(chart, scene, input, win, ctx)
    }
    function snapshot() {
      active()
      return structuredClone({ ...frame.scene, chart, data: frame.data, sourceRevision: revision })
    }
    const columns = ["Observation", "Reading"]
    function semanticScene(offset, limit) {
      active()
      return structuredClone(readingPage({ component, frameType, title, basis: "render", columns, width, height,
        scope: "solver mark readings", revision }, frame.semantics, offset, limit))
    }
    function draw(context, cursor) {
      for (const item of frame.items) paintSolverMark(context, item, false, family)
      const selected = frame.rows[cursor]
      if (selected) {
        paintSolverMark(context, selected.item, true, family)
        if (selected.point) {
          context.fillStyle = "#182831"
          context.beginPath()
          context.arc(...selected.point, 3, 0, Math.PI * 2)
          context.fill()
        }
      }
    }
    function pick(context, x, y) {
      context.save()
      try {
        context.resetTransform()
        context.lineWidth = 5
        for (let i = frame.items.length - 1; i >= 0; i--) {
          const item = frame.items[i]
          if (item.end > item.first && inside(context, item, x, y))
            return item.end === item.first + 1 ? item.first : nearest(frame.rows, item, x)
        }
        return -1
      } finally { context.restore() }
    }
    function present() {
      view.present(frame.rows, frame.items.length + " marks · " + frame.rows.length + " readings")
    }
    try {
      frame = solve(initial)
      view = networkCanvasView(container, { name: chart.replace(/-([a-z])/g, (_, c) => c.toUpperCase()),
        title, description, width, height, draw, pick, semantics: semanticScene, columns,
        cells: mark => mark.cells.map(String), tip: mark => mark.tip })
      present()
    } catch (error) {
      view?.dispose()
      engine.dispose()
      throw error
    }
    return {
      snapshot, semanticScene,
      push(input) {
        active()
        frame = solve(structuredClone(input))
        revision++
        present()
        return snapshot()
      },
      dispose() {
        if (disposed) return
        disposed = true
        view.dispose()
        engine.dispose()
        frame = undefined
      }
    }
  }
}

export const mountBump = mount("bump", "BumpChart", "xy")
export const mountArea = mount("area", "AreaChart", "xy")
export const mountDifference = mount("difference", "DifferenceChart", "xy")
export const mountStackedArea = mount("stacked-area", "StackedAreaChart", "xy")
export const mountMultiAxisLine = mount("multi-axis-line", "MultiAxisLineChart", "xy")
export const mountGroupedBar = mount("grouped-bar", "GroupedBarChart", "ordinal")
export const mountStackedBar = mount("stacked-bar", "StackedBarChart", "ordinal")
export const mountLikert = mount("likert", "LikertChart", "ordinal")
export const mountSwimlane = mount("swimlane", "SwimlaneChart", "ordinal")
export const mountDot = mount("dot", "DotPlot", "ordinal")
export const mountSwarm = mount("swarm", "SwarmPlot", "ordinal")
export const mountBox = mount("box", "BoxPlot", "ordinal")
export const mountViolin = mount("violin", "ViolinPlot", "ordinal")
export const mountPie = mount("pie", "PieChart", "ordinal")
export const mountDonut = mount("donut", "DonutChart", "ordinal")
export const mountGauge = mount("gauge", "GaugeChart", "ordinal")
export const mountFunnel = mount("funnel", "FunnelChart", "ordinal")
export const mountChoropleth = mount("choropleth", "ChoroplethMap", "xy")
export const mountProportionalSymbolMap = mount("proportional-symbol-map", "ProportionalSymbolMap", "xy")
export const mountFlowMap = mount("flow-map", "FlowMap", "xy")
export const mountTileMap = mount("tile-map", "TileMap", "xy")
export const mountDistanceCartogram = mount("distance-cartogram", "DistanceCartogram", "xy")
export const mountWordCloud = mount("word-cloud", "WordCloud", "ordinal")
export const mountMotifBraid = mount("motif-braid", "MotifBraidChart", "network")
export const mountDependencyForest = mount("dependency-forest", "DependencyForestChart", "network")
export const mountResolutionAtlas = mount("resolution-atlas", "ResolutionAtlasChart", "network")
export const mountBoundaryLoom = mount("boundary-loom", "BoundaryLoomChart", "network")
