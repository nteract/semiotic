import { formatValue } from "./value-format.mjs"
import { selectAnimation } from "@semiotic-experiment/host-core/animation-spec.js"
import { plotLayers } from "./plot-layers.mjs"
import { fields, rows } from "@semiotic-experiment/host-core/core/author-data.js"
import { drawingCompiler } from "@semiotic-experiment/host-core/core/author-geometry.js"
import { retainSeries } from "@semiotic-experiment/host-core/core/series.js"
import { chartMembers, framePlot, legendInteractionOf, openChartFrame, openTogether, readAxes, ruledRecords, splitFrameRequest } from "./chart-frame.mjs"
import { networkCanvasView } from "./network-canvas-view.mjs"
import { navigatePlot } from "./navigate-plot.mjs"
import { moveNodes, nodePins } from "./move-nodes.mjs"
import { perspective, tilt } from "./network-perspective.mjs"
import { home, cameraMove, magnify, project, minZoom, maxZoom } from "./network-camera.mjs"
import { seriesColor } from "./solver-geometry.mjs"
import { readingCount, indexedReadings } from "./readings.mjs"
import { graph, networkOptions, networkPlacement } from "./network-placement.mjs"
import { plotOptions, plotPlacement } from "./plot-placement.mjs"
import { draw, emphasize, footprint, pick, svg, svgPainter } from "./drawing.mjs"

const common = ["data", "plot", "title", "description", "animation",
  "id", "label", "colorBy", "members", "radius", "x", "y", "background", "foreground"]

// What only a network uses: its options and layout, and the ways a reader moves, turns and travels it.
// A plot is opened without them, so a page that draws only plots does not carry them.
const networkParts = { options: networkOptions, graph, placement: networkPlacement, pins: nodePins,
  perspective, tilt, moveNodes, navigatePlot }

function prepare(placed, data, plot, request, Path, previous, turn, interactive) {
  const { marks, columns, context, axes, relationships, layers } = placed
  const compile = drawingCompiler()
  const layer = key => layers?.[key] !== undefined ? compile(layers[key], key) :
    request[key] ? compile(request[key](context), key) : []
  const groups = new Map()
  const flat = marks.map((mark, index) => {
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
    return { index, id, kind, value, cells, source: mark.record, navParent: mark.parent, zIndex: mark.zIndex, members: [...members], parts, items, separate,
      proxy: separate && !parts.some(p => p.d), pointer: hitArea !== false,
      series, colored: mark.group !== undefined, anchorAtPointer: kind === "link" }
  })
  const compiled = { rows: flat, background: layer("background"), foreground: layer("foreground") }
  const { rows, background, foreground, order, floor } = turn ? turn(compiled) : compiled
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
  const furniture = { axes, series, swatch: "circle", legend: request.colorBy !== undefined && !interactive }
  const nodes = context?.nodes && new Map(context.nodes.map(node => [node.id, node]))
  return { data, plot, rows, columns, background, foreground, furniture, relationships, nodes, order, floor }
}

function index(scene, look, standalone = false) {
  const rows = scene.rows.map(row => {
    // Standalone evidence describes the actual ink. A DOM overlay is absent.
    const target = standalone && row.separate ?
      { ...row, items: row.parts.filter(p => p.d && !p.aside), separate: false } : row
    return { ...row, ...footprint(target, scene.plot, look) }
  })
  // The semantic protocol is a pair. Keep additional labels and degree
  // counts in the accessible table without comparing degrees with weights.
  const read = indexedReadings(rows.map(({ id, kind, cells, shape }) => ({
    id, cells: kind ? cells.slice(0, 2) : cells.slice(1), shape
  })))
  const paintOrder = scene.order ? scene.order.map(i => rows[i]) : rows.some(row => row.zIndex) ? [...rows].sort((a, b) => a.zIndex - b.zIndex) : rows
  return { ...scene, rows, read, paintOrder }
}

function around(scene, frame) {
  return { ...scene.furniture, records: ruledRecords(frame, () => scene.rows.map(row => ({
    id: row.id, value: row.value, category: scene.furniture.series[row.series].label,
    ...(!row.kind && typeof row.cells[1] === "number" && { x: row.cells[1] }),
    ...(!row.kind && typeof row.cells[2] === "number" && { y: row.cells[2] }),
    mark: (row.parts.find(p => p.d && !p.aside) ?? row.items[0]).line ? "line" : "fill"
  }))) }
}

async function open(net, request, options, container) {
  const network = net !== undefined
  const chart = network ? "network" : "plot", component = network ? "Network" : "Plot"
  const [shared, own] = splitFrameRequest(request)
  fields(own, [...common, ...network ? net.options : plotOptions], chart)
  const { title = component, description, data, zoomable = false, draggable = false } = own
  const legendInteraction = legendInteractionOf(shared)
  if (options.keyboardScope !== undefined && (!network || !["visible", "all"].includes(options.keyboardScope)))
    throw TypeError("Expected a network keyboardScope of visible or all")
  if (options.onActivate !== undefined && typeof options.onActivate !== "function") throw TypeError("Expected an activation callback")
  if (options.embedded !== undefined && typeof options.embedded !== "boolean") throw TypeError("Expected a boolean embedded option")
  if (options.onMove !== undefined && (!network || typeof options.onMove !== "function")) throw TypeError("Expected a network move callback")
  if (typeof zoomable !== "boolean") throw TypeError("Expected a boolean zoomable option")
  if (typeof draggable !== "boolean") throw TypeError("Expected a boolean draggable option")
  if (typeof title !== "string" || !title.trim() || description !== undefined && typeof description !== "string")
    throw TypeError("Expected a title and optional description as text")
  if (legendInteraction !== undefined && own.colorBy === undefined) throw TypeError("Legend highlighting requires colorBy")
  for (const key of ["mark", "nodeMark", "edgeMark", "background", "foreground"]) {
    if (own[key] !== undefined && typeof own[key] !== "function") throw TypeError("Expected a function for " + key)
  }
  const animate = selectAnimation(options.animation, own.animation, container && options.renderer !== "svg" ? shared.styleRules : undefined)
  if (!["canvas", "svg"].includes(options.renderer ?? "canvas") || (animate && (!container || options.renderer === "svg")))
    throw TypeError("Animation requires a mounted Canvas renderer")
  if (own.simulation !== undefined && own.simulation !== false && (!network || !container))
    throw TypeError("Simulation requires a mounted network")
  const initial = structuredClone(network ? net.graph(data) : rows(data === undefined ? [] : data, "data"))
  const plot = framePlot(shared, own.plot, { width: 600, height: 400 })
  const owner = network ? net.placement(own, options.source) : plotPlacement(own, readAxes(shared.axes))
  // Both are read before anything is opened, so a refusal leaves nothing behind.
  // A positioned graph keeps its pixels through a resize, so a moved node does too.
  let pins = network ? net.pins(own.pins, own.layout !== "positioned", plot) : undefined
  let tilted = network ? net.perspective(own.perspective) : null
  const [frame, placement] = await openTogether(openChartFrame(chart, shared, options,
    { furnished: !network || own.colorBy !== undefined, plot, interaction: legendInteraction, extents: !network }), owner)
  let simulation, positions
  let laid, solved, camera = home, stop, hold, layers
  let current, view, motion, members, disposed = false, revision = 0, busy = false
  const Path = container?.ownerDocument.defaultView.Path2D
  function active() { if (disposed) throw Error("Chart is disposed") }
  function dispose() {
    if (disposed) return
    disposed = true
    stop?.()
    hold?.dispose()
    simulation?.dispose()
    motion?.dispose()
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
  function present(reset = true) {
    if (!reset) motion?.capture()
    view.present(current.rows, readingCount(current.rows.length), around(current, frame), members.source)
    layers?.update(current.plot, camera)
    motion?.commit(reset, view.look)
  }
  /** Lay the data out, or draw the last layout again when only the pins changed. */
  function stage(data, plot, held = pins, seen = tilted, layout = placement.place(structuredClone(data), Object.freeze(plot), frame.sizes(plot))) {
    const placed = network ? layout(layout === laid && positions
      ? new Map([...positions, ...held.on(plot)]) : held.on(plot)) : layout
    const proposed = prepare(placed, data, plot, own, Path, current?.furniture.series,
      seen && (compiled => net.tilt(seen, compiled, plot)), legendInteraction !== undefined)
    // Resolve the style rules before clipping, and before committing the source.
    const { look } = place(proposed)
    return { proposed, look, layout, projected: index(project(proposed, camera, Path), look, !container) }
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
  /** Draw the same layout with other pins or from another side. */
  function redraw(next, seen = tilted, dragging = false) {
    active()
    if (busy) throw Error("Cannot redraw a network during layout")
    busy = true
    try {
      const { proposed, projected, look } = stage(current.data, current.plot, next, seen, laid)
      replace(projected, look, dragging)
      solved = proposed
      pins = next
      tilted = seen
      present()
      members.resized()
    } finally { busy = false }
  }
  const nodeOf = id => id?.startsWith("node:") && solved.nodes?.has(id.slice(5)) ? id.slice(5) : undefined
  /** What the pointer and keyboard need to know about nodes, in pixels as drawn. */
  const nodes = {
    node([x, y], slack) {
      const row = current.rows[view.markAt(x, y)]
      if (row?.kind === "node") return nodeOf(row.id)
      let nearest, best = slack
      if (slack) for (const { id } of current.rows.filter(r => r.kind === "node" && r.pointer && r.selectable !== false)) {
        const [cx, cy] = nodes.place(nodeOf(id)), away = Math.hypot(cx - x, cy - y)
        if (away <= best) { best = away; nearest = nodeOf(id) }
      }
      return nearest
    },
    focused: () => nodeOf(frame.observations.state().focused?.id),
    hovered: () => nodeOf(frame.observations.state().hovered?.id),
    label: id => solved.nodes.get(id).label,
    place(id, unscaled) {
      const node = solved.nodes.get(id), k = 2 ** camera.zoom, { floor } = solved
      if (!node || unscaled) return node && [node.x, node.y]
      const [x, y] = floor ? floor.project(node.x, node.y, floor.foot(id)) : [node.x, node.y]
      return [x * k + camera.x, y * k + camera.y]
    },
    move(id, [x, y]) {
      const k = 2 ** camera.zoom, { floor } = solved, { width, height } = current.plot
      let at = [(x - camera.x) / k, (y - camera.y) / k]
      // A node slides along the edge of the floor. Past it, the flat view could not show the node.
      if (floor) at = floor.unproject(...at, floor.foot(id)).map((v, i) => {
        const size = i ? height : width, edge = Math.min(8, size / 2)
        return Math.min(size - edge, Math.max(edge, v))
      })
      redraw(pins.with([{ id, x: at[0], y: at[1] }], current.plot), tilted, true)
    },
    pin: id => pins.get(id),
    restore: (id, pin) => redraw(pins.replace(id, pin), tilted, true),
    finish(id, input) {
      // New data can take the node away while it is held. Then there is no move to report.
      const at = nodes.place(id, true)
      if (at) options.onMove?.({ id, x: at[0], y: at[1], pinned: pins.get(id) !== undefined }, input)
    },
    say: text => view.say(text)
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
  /** Pan just far enough to bring a reading into the plot, or center one that cannot fit. */
  function reveal(id) {
    const items = solved.rows.find(row => row.id === id)?.items
    if (!items?.length) return false
    const k = 2 ** camera.zoom, margin = 24
    const shift = (start, end, offset, size) => {
      const low = Math.min(...items.map(item => item.box[start])) * k + offset
      const high = Math.max(...items.map(item => item.box[start] + item.box[end])) * k + offset
      if (high - low > size - 2 * margin) return size / 2 - (low + high) / 2
      return low < margin ? margin - low : high > size - margin ? size - margin - high : 0
    }
    const { width, height } = current.plot
    move(cameraMove(camera, shift("left", "width", camera.x, width), shift("top", "height", camera.y, height)))
    return true
  }
  const moving = {
    get pins() { active(); return pins.list(current.plot) },
    pin: list => redraw(pins.with(list, current.plot)),
    unpin: ids => redraw(pins.without(ids))
  }
  const turning = {
    setPerspective: next => redraw(pins, net.perspective(next)),
    locate([x, y], z = 0) {
      active()
      const [px, py] = solved.floor ? solved.floor.project(x, y, z) : [x, y], k = 2 ** camera.zoom
      return [px * k + camera.x, py * k + camera.y]
    }
  }
  function update(input, operation) {
    active()
    if (busy) throw Error("Cannot update a chart during layout")
    busy = true
    try {
      let { data, plot } = current
      if (operation === "resize") plot = framePlot(shared, input, plot)
      else {
        const batch = structuredClone(network ? net.graph(input) : rows(input, "data"))
        if (operation === "reset" || operation === "replace") data = batch
        else if (network) {
          if (!batch.nodes.length && !batch.edges.length) return snapshot()
          data = net.graph({ nodes: data.nodes.concat(batch.nodes), edges: data.edges.concat(batch.edges) })
        } else {
          if (!batch.length) return snapshot()
          data = data.concat(batch)
        }
      }
      const { proposed, projected, look, layout } = stage(data, plot)
      active()
      const resized = plot.width !== current.plot.width || plot.height !== current.plot.height
      replace(projected, look, resized)
      solved = proposed
      laid = layout
      positions = undefined
      simulation?.reset()
      if (resized) view.resize(plot.width, plot.height)
      if (operation !== "resize") {
        revision++
        members.changed(operation === "reset")
      }
      present(operation === "reset" || operation === "resize")
      if (operation === "resize") members.resized()
      return snapshot()
    } finally { busy = false }
  }
  try {
    const first = stage(initial, plot)
    solved = first.proposed
    laid = first.layout
    current = first.projected
    if (!container) {
      try { return { svg: render(), scene: semanticScene(), snapshot: snapshot() } }
      finally { dispose() }
    }
    const vector = options.renderer === "svg" ? svgPainter() : undefined
    view = networkCanvasView(container, { name: chart, title, description, ...plot, frame,
      drawSvg: vector && ((...args) => vector(current, ...args)),
      embedded: options.embedded, nestedReadings: network, keyboardAll: options.keyboardScope === "all",
      relations: network ? id => current.relationships?.(id) : undefined, reveal: network && zoomable ? reveal : undefined, onActivate: options.onActivate,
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
    if (animate) {
      const { sceneMotion } = await import("./scene-motion.mjs")
      const format = own.mark?.[formatValue]
      const number = format && (() => current.data.find(row => row.id === "value")?.value)
      motion = await sceneMotion(container, animate, options.animationSource, () => [view.canvas], value => {
        const text = format && current.rows.find(row => row.id === "value")?.parts[0]?.text
        if (!text || value === undefined || value === number()) return view.repaint()
        const accepted = text.text
        try {
          text.text = format(Number.isInteger(number()) ? Math.round(value) : value)
          view.repaint()
        } finally { text.text = accepted }
      }, number)
    }
    present(false)
    // A plot's request has neither option, so only a network reaches these.
    if (draggable && frame.reading) hold = net.moveNodes(view.canvas, nodes, () => current.plot, zoomable ? "grab" : "")
    if (zoomable && frame.reading) stop = net.navigatePlot(view.canvas, navigation, () => current.plot, "nodes", hold?.holds)
    if (own.simulation !== undefined && own.simulation !== false) {
      const { forceController } = await import("./force-controller.mjs")
      simulation = forceController(container, own.simulation, () => ({
        nodes: solved.nodes, edges: solved.rows.filter(r => r.kind === "link").map(r => r.source),
        pins: pins.on(current.plot), plot: current.plot
      }), next => {
        if (busy) throw Error("Cannot step during layout")
        busy = true
        const previous = positions
        try {
          positions = next
          const { proposed, projected, look } = stage(current.data, current.plot, pins, tilted, laid)
          replace(projected, look)
          solved = proposed
          view.sample(current.rows)
          frame.observations.geometryChanged()
        } catch (error) { positions = previous; throw error }
        finally { busy = false }
      }, () => motion?.controller.transitioning || motion?.controller.paused)
    }
    const handle = members.handle({
      ...(simulation && { simulation: simulation.handle }),
      snapshot, semanticScene, dispose, toSVG: render,
      get animation() { return motion?.controller },
      get presentationError() { return motion?.controller.error ?? null },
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
      replace: input => update(input, "replace"),
      reset: input => update(input, "reset"),
      resize: plot => update(plot, "resize"),
      relayout: () => update(current.plot, "resize")
    })
    if (network) for (const members of [navigation, moving, turning]) Object.defineProperties(handle, Object.getOwnPropertyDescriptors(members))
    return handle
  } catch (error) { dispose(); throw error }
}

export const mountPlot = (container, request = {}, options = {}) => open(undefined, request, options, container)
export const mountNetwork = (container, request = {}, options = {}) => open(networkParts, request, options, container)
export const renderPlot = (request = {}, options = {}) => open(undefined, request, options)
export const renderNetwork = (request = {}, options = {}) => open(networkParts, request, options)
