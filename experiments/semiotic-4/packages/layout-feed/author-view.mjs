import { plotLayers } from "./plot-layers.mjs"
import { fields, rows } from "./dist/author-data.js"
import { drawingCompiler } from "./dist/author-geometry.js"
import { retainSeries } from "./dist/series.js"
import { chartMembers, framePlot, openChartFrame, openTogether, ruledRecords, splitFrameRequest } from "./chart-frame.mjs"
import { networkCanvasView } from "./network-canvas-view.mjs"
import { navigatePlot } from "./navigate-plot.mjs"
import { home, cameraMove, magnify, project, minZoom, maxZoom } from "./network-camera.mjs"
import { seriesColor } from "./solver-geometry.mjs"
import { indexedReadings } from "./readings.mjs"
import { graph, networkOptions, networkPlacement } from "./network-placement.mjs"
import { plotOptions, plotPlacement } from "./plot-placement.mjs"
import { draw, emphasize, footprint, pick, svg, svgPainter } from "./drawing.mjs"

const common = ["data", "plot", "title", "description", "animation", "legendInteraction",
  "id", "label", "colorBy", "members", "radius", "x", "y", "background", "foreground"]

function prepare(placement, frame, data, plot, request, Path, previous) {
  const sizes = frame.sizes(plot)
  const { marks, columns, context, axes, relationships, layers } = placement.place(structuredClone(data), plot, sizes)
  const compile = drawingCompiler()
  const layer = key => layers?.[key] !== undefined ? compile(layers[key], key) :
    request[key] ? compile(request[key](context), key) : []
  const groups = new Map()
  const rows = marks.map((mark, index) => {
    const { id, cells, members, kind, value } = mark
    const custom = mark.drawing && Object.hasOwn(mark.drawing, "hitArea")
    if (custom) fields(mark.drawing, ["drawing", "hitArea"], id)
    const { drawing = [], hitArea } = custom ? mark.drawing : mark
    if (custom && hitArea === undefined) throw TypeError("Missing hitArea for " + id)
    const parts = compile(drawing, id)
    const separate = custom && hitArea !== false
    const items = (separate ? compile(hitArea, id + ".hitArea") : parts).filter(part => part.d)
    if (separate && items.some(p => !p.line && p.fill === "none" && !p.stroke))
      throw TypeError("Expected geometric targets for " + id)
    if (!items.length || items.every(p => p.fill === "none" && (!p.stroke || p.stroke === "none") && !p.line))
      throw TypeError("Expected visible geometry for " + id)
    const name = mark.group ?? "Series"
    if (!groups.has(name)) groups.set(name, groups.size)
    const series = groups.get(name)
    return { index, id, kind, value, cells, navParent: mark.parent, zIndex: mark.zIndex, members: [...members], parts, items, separate,
      proxy: separate && !parts.some(p => p.d), pointer: hitArea !== false,
      series, colored: mark.group !== undefined, anchorAtPointer: kind === "link" }
  })
  const background = layer("background"), foreground = layer("foreground")
  if (Path) {
    function bind(part) {
      if (!part.d) return
      const path = new Path(part.d)
      if (part.offset) {
        part.path = new Path()
        part.path.addPath(path, { e: part.offset[0], f: part.offset[1] })
      } else part.path = path
    }
    for (const row of rows) {
      row.parts.forEach(bind)
      if (row.separate) row.items.forEach(bind)
    }
    background.forEach(bind)
    foreground.forEach(bind)
  }
  const series = retainSeries(previous ?? [], Array.from(groups.keys(), label => ({ label })), seriesColor)
  const furniture = { axes, series, swatch: "circle", legend: request.colorBy !== undefined && !request.legendInteraction }
  return { data, plot, rows, columns, background, foreground, furniture, relationships }
}

function index(scene, look, standalone = false) {
  const rows = scene.rows.map(row => {
    // Standalone evidence describes the actual ink. A DOM overlay is absent.
    const target = standalone && row.separate ?
      { ...row, items: row.parts.filter(p => p.d), separate: false } : row
    return { ...row, ...footprint(target, scene.plot, look) }
  })
  // The semantic protocol is a pair. Keep additional labels and degree
  // counts in the accessible table without comparing degrees with weights.
  const read = indexedReadings(rows.map(({ id, kind, cells, shape }) => ({
    id, cells: kind ? cells.slice(0, 2) : cells.slice(1), shape
  })))
  const paintOrder = rows.some(row => row.zIndex) ? [...rows].sort((a, b) => a.zIndex - b.zIndex) : rows
  return { ...scene, rows, read, paintOrder }
}

function around(scene, frame) {
  return { ...scene.furniture, records: ruledRecords(frame, () => scene.rows.map(row => ({
    id: row.id, value: row.value, category: scene.furniture.series[row.series].label,
    ...(!row.kind && typeof row.cells[1] === "number" && { x: row.cells[1] }),
    ...(!row.kind && typeof row.cells[2] === "number" && { y: row.cells[2] }),
    mark: (row.parts.find(p => p.d) ?? row.items[0]).line ? "line" : "fill"
  }))) }
}

async function open(network, request, options, container) {
  const chart = network ? "network" : "plot", component = network ? "Network" : "Plot"
  const [shared, own] = splitFrameRequest(request)
  fields(own, [...common, ...network ? networkOptions : plotOptions], chart)
  const { title = component, description, legendInteraction, nodes, edges, data, zoomable = false } = own
  if (options.keyboardScope !== undefined && (!network || !["visible", "all"].includes(options.keyboardScope)))
    throw TypeError("Expected a network keyboardScope of visible or all")
  if (options.onActivate !== undefined && typeof options.onActivate !== "function") throw TypeError("Expected an activation callback")
  if (options.embedded !== undefined && typeof options.embedded !== "boolean") throw TypeError("Expected a boolean embedded option")
  if (typeof zoomable !== "boolean") throw TypeError("Expected a boolean zoomable option")
  if (typeof title !== "string" || !title.trim() || description !== undefined && typeof description !== "string")
    throw TypeError("Expected a title and optional description as text")
  if (legendInteraction !== undefined && (legendInteraction !== "highlight" || own.colorBy === undefined))
    throw TypeError("Legend highlighting requires colorBy and legendInteraction: highlight")
  for (const key of ["mark", "nodeMark", "edgeMark", "background", "foreground"]) {
    if (own[key] !== undefined && typeof own[key] !== "function") throw TypeError("Expected a function for " + key)
  }
  if (!["canvas", "svg"].includes(options.renderer ?? "canvas") || (options.animation ?? own.animation ?? false) !== false)
    throw TypeError("Expected an SVG or Canvas renderer with immediate updates")
  if (network && data !== undefined && (nodes !== undefined || edges !== undefined))
    throw TypeError("Use data or nodes and edges once")
  const initial = structuredClone(network ? graph(data === undefined ? { nodes, edges } : data) : rows(data === undefined ? [] : data, "data"))
  const plot = framePlot(shared, own.plot, { width: 600, height: 400 })
  const owner = network ? networkPlacement(own, options.source) : plotPlacement(own)
  const [frame, placement] = await openTogether(openChartFrame(chart, shared, options,
    { furnished: !network || own.colorBy !== undefined, plot }), owner)
  let solved, camera = home, stop, layers
  let current, view, members, disposed = false, revision = 0, busy = false
  const Path = container?.ownerDocument.defaultView.Path2D
  function active() { if (disposed) throw Error("Chart is disposed") }
  function dispose() {
    if (disposed) return
    disposed = true
    stop?.()
    layers?.dispose()
    view?.dispose()
    placement.dispose()
    frame.dispose()
  }
  function snapshot() {
    active()
    return structuredClone({ chart, sourceRevision: revision, plot: current.plot, data: current.data,
      marks: current.rows.map(({ id, box, cells }) => ({ id, box, cells })) })
  }
  function place(scene) { return frame.place({ plot: scene.plot, ...around(scene, frame) }) }
  function semanticScene(offset, limit) {
    active()
    const { plot, columns, read, relationships } = current
    const viewport = view?.viewport ?? place(current).viewport
    return structuredClone(read({ component, frameType: network ? "network" :
      current.furniture.axes.some(a => a.scale === "band") ? "ordinal" : "xy", title, basis: network ? "layout" : "render",
      scope: network ? "nodes and directed links" : "observations", columns: network ? columns.slice(0, 2) : columns.slice(1), ...plot, relationships, revision,
      origin: [viewport.plot.x, viewport.plot.y], outer: [viewport.width, viewport.height] }, offset, limit))
  }
  // Frameworks retain both the chart and geometry when formatters change.
  // Read the current wording for tooltips, observed state and exported titles.
  function words({ kind, cells }) {
    return cells.map((v, i) => v === null ? "" : kind && (i !== 1 || typeof v !== "number") ? String(v) :
      frame.word(kind ? "value" : i === 1 ? "x" : "y", v))
  }
  function text(row) {
    if (row.kind === "node" && row.cells[1] === null) return row.cells[0] + " · " + row.value + (row.value === 1 ? " link" : " links")
    return words(row).filter(Boolean).join(" · ")
  }
  function render() {
    active()
    return svg(current, place(current), title, description, text)
  }
  function present() {
    view.present(current.rows, current.rows.length + " readings", around(current, frame), members.source)
    layers?.update(current.plot, camera)
  }
  function stage(data, plot) {
    const proposed = prepare(placement, frame, data, Object.freeze(plot), own, Path, current?.furniture.series)
    // Resolve the style rules before clipping, and before committing the source.
    const { look } = place(proposed)
    return { proposed, look, projected: index(project(proposed, camera, Path), look, !container) }
  }
  function replace(projected, look, resized = false) {
    // Corrections and theme changes can narrow a stroke without moving the
    // mark. Test the pointer with the same rules used to clip the new frame.
    view.dismissPointer(resized ? undefined : (ctx, x, y, id) =>
      projected.rows[pick(projected, ctx, x, y, look)]?.id === id)
    current = projected
  }
  function move(next) {
    active()
    if (busy) throw Error("Cannot navigate during layout")
    busy = true
    try {
      const projected = index(project(solved, next, Path), view.look)
      view.dismissPointer()
      camera = next
      current = projected
      present()
      members.resized()
    } finally { busy = false }
  }
  const navigation = {
    get view() { active(); return { ...camera } },
    pan: (x, y) => move(cameraMove(camera, x, y)),
    zoomBy: (delta, anchor = [current.plot.width / 2, current.plot.height / 2]) => move(magnify(camera, delta, anchor)),
    setView({ zoom, x, y }) {
      if (!Number.isFinite(zoom) || zoom < minZoom || zoom > maxZoom) throw RangeError("Expected zoom from Math.log2(0.1) to 6")
      active()
      if (zoom !== camera.zoom || x !== camera.x || y !== camera.y) move(cameraMove({ ...home, zoom }, x, y))
    },
    fit: () => move(home)
  }
  function update(input, operation) {
    active()
    if (busy) throw Error("Cannot update a chart during layout")
    busy = true
    try {
      let { data, plot } = current
      if (operation === "resize") plot = framePlot(shared, input, plot)
      else {
        const batch = structuredClone(network ? graph(input) : rows(input, "data"))
        if (operation === "reset") data = batch
        else if (network) {
          if (!batch.nodes.length && !batch.edges.length) return snapshot()
          data = graph({ nodes: data.nodes.concat(batch.nodes), edges: data.edges.concat(batch.edges) })
        } else {
          if (!batch.length) return snapshot()
          data = data.concat(batch)
        }
      }
      const { proposed, projected, look } = stage(data, plot)
      active()
      const resized = plot.width !== current.plot.width || plot.height !== current.plot.height
      replace(projected, look, resized)
      solved = proposed
      if (resized) view.resize(plot.width, plot.height)
      if (operation !== "resize") {
        revision++
        members.changed(operation === "reset")
      }
      present()
      if (operation === "resize") members.resized()
      return snapshot()
    } finally { busy = false }
  }
  try {
    const first = stage(initial, plot)
    solved = first.proposed
    current = first.projected
    if (!container) {
      try { return { svg: render(), scene: semanticScene(), snapshot: snapshot() } }
      finally { dispose() }
    }
    const vector = options.renderer === "svg" ? svgPainter() : undefined
    view = networkCanvasView(container, { name: chart, title, description, ...plot, frame,
      drawSvg: vector && ((...args) => vector(current, ...args)),
      embedded: options.embedded, nestedReadings: network, keyboardAll: options.keyboardScope === "all", onActivate: options.onActivate,
      columns: () => current.columns, cells: words, tip: text,
      semantics: semanticScene, legendInteraction,
      draw: (...args) => draw(current, ...args), emphasize: (...args) => emphasize(current, ...args),
      pick: (ctx, x, y) => pick(current, ctx, x, y, view.look) })
    members = chartMembers(frame, view, () => revision, () => {
      // Restyling can expose a clipped stroke without changing the layout.
      const { look } = place(current)
      replace(index(current, look), look)
      present()
    })
    present()
    if (zoomable && frame.reading) stop = navigatePlot(view.canvas, navigation, () => current.plot, "nodes")
    const handle = members.handle({
      snapshot, semanticScene, dispose, toSVG: render,
      layer(side = "foreground") {
        active()
        if (!layers) {
          layers = plotLayers(view.canvas)
          layers.update(current.plot, camera)
        }
        return layers.get(side)
      },
      contributorFrame() {
        active()
        return { sourceRevision: revision, marks: current.rows.map(({ id, members }) => ({ id, members: [...members] })) }
      },
      push: input => update(input, "push"),
      reset: input => update(input, "reset"),
      resize: plot => update(plot, "resize"),
      relayout: () => update(current.plot, "resize")
    })
    if (network) Object.defineProperties(handle, Object.getOwnPropertyDescriptors(navigation))
    return handle
  } catch (error) { dispose(); throw error }
}

export const mountPlot = (container, request = {}, options = {}) => open(false, request, options, container)
export const mountNetwork = (container, request = {}, options = {}) => open(true, request, options, container)
export const renderPlot = (request = {}, options = {}) => open(false, request, options)
export const renderNetwork = (request = {}, options = {}) => open(true, request, options)
