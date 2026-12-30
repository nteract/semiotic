import { interior } from "@semiotic-experiment/host-core/core/interior.js"
import { inventoryReading, linkLabel, readingPage, selectedNetworkScene } from "./readings.mjs"
import { networkCanvasView } from "./network-canvas-view.mjs"
import { legendInteractionOf, ruledRecords, splitFrameRequest } from "./chart-frame.mjs"
import { openNetwork } from "./network-mount.mjs"
import { networkPlot } from "./network-fit.mjs"
import { dimmed, pointGroups } from "./solver-furniture.mjs"
import { seriesColor } from "./solver-geometry.mjs"

const laneFill = "#267582"
const transferFill = "#829da1"
const cursorStroke = "#16323d"
// Transfers cross one another and pass behind lanes, so each stays see-through.
const transferOpacity = 0.55
// The height of a lane in a plot the request gave no size.
const laneHeight = 56
const reach = 4
const columns = ["Mark", "Value", "Start", "End"]

// A cubic Hermite centerline with zero end slopes. Equally spaced control
// times make the Bézier parameter exactly elapsed time, including for picking.
function strip(path, piece, plot, unit, taper = 0) {
  const left = piece.left * plot.width, right = piece.right * plot.width
  const from = piece.from * plot.height, to = piece.to * plot.height
  const half = piece.amount * unit * plot.height / 2
  const end = half * (1 - taper)
  const third = (right - left) / 3
  path.moveTo(left, from - half)
  path.bezierCurveTo(left + third, from - half, right - third, to - end, right, to - end)
  path.lineTo(right, to + end)
  path.bezierCurveTo(right - third, to + end, left + third, from + half, left, from + half)
  path.closePath()
  return { left, right, from, to, half, taper, amount: piece.amount }
}

function distance(piece, x, y) {
  if (x < piece.left || x > piece.right) return Infinity
  const t = (x - piece.left) / (piece.right - piece.left)
  const u = t * t * (3 - 2 * t)
  return Math.abs(y - (piece.from + (piece.to - piece.from) * u)) - piece.half * (1 - (piece.taper ?? 0) * u)
}

function anchor(piece) {
  const x = (piece.left + piece.right) / 2, y = (piece.from + piece.to) / 2
  const mid = piece.half * (1 - (piece.taper ?? 0) / 2)
  const half = Math.min((piece.right - piece.left) / 2, mid)
  return { x, y, box: { left: x - half, top: y - mid, width: 2 * half, height: 2 * mid } }
}

function marksOf(scene, plot, Path, taper) {
  if (!scene) return { lanes: [], transfers: [] }
  const { inventory, nodes, edges } = scene
  const domain = edges.length ? [Math.min(...edges.map(e => e.startTime)), Math.max(...edges.map(e => e.endTime))] : null
  const range = inventory.range.map(x => x * plot.width)
  const lanes = nodes.map((node, i) => {
    const stock = inventory.lanes[i], path = new Path()
    const pieces = stock.spans.map(span => strip(path, span, plot, inventory.unit))
    for (const [time, top, height] of stock.handoffs) {
      const left = time * plot.width - 0.5, y = (top + height / 2) * plot.height
      path.rect(left, top * plot.height, 1, height * plot.height)
      pieces.push({ left, right: left + 1, from: y, to: y, half: height * plot.height / 2, amount: 0 })
    }
    // Use the same anchor as native delivery. A one-pixel handoff can
    // otherwise win over a real span on a narrow display.
    const focusX = stock.anchor[0] * plot.width
    const focus = pieces.find(p => p.left <= focusX && focusX <= p.right)
    const start = focus ? domain[0] + node.localRect.x : null
    return { id: "node:" + node.id, node: node.id, kind: "node", label: node.label ?? node.id, value: node.value,
      group: node.group, start, end: focus ? start + node.localRect.width : null, selectable: !!focus,
      tipAtPointer: true, axis: stock.center * plot.height, stock, pieces, path, anchorAtPointer: true, ...(focus && anchor(focus)) }
  })
  const transfers = edges.map((edge, i) => {
    const path = new Path(), piece = strip(path, inventory.links[i], plot, inventory.unit, taper)
    return { id: "link:" + edge.id, source: edge.source, target: edge.target, kind: "link", value: edge.value,
      label: linkLabel(edge), start: edge.startTime, end: edge.endTime, anchorAtPointer: true, path, piece, ...anchor(piece) }
  }).sort((a, b) => a.start - b.start || a.end - b.end)
  return { lanes, transfers, domain, range }
}

function commits(input) {
  if (Array.isArray(input)) return input.length > 0
  if (!input || typeof input !== "object") return false
  if (!("nodes" in input) && !("edges" in input)) return true
  return (input.nodes?.length || 0) + (input.edges?.length || 0) > 0
}

export async function mountProcess(container, request = {}, options = {}) {
  const [shared, own] = splitFrameRequest(request)
  const { nodes, edges, data, plot: given, title = "Process", description, animation, orientation = "horizontal", taper = 0, ...unknown } = own
  if (!["vertical", "horizontal"].includes(orientation)) throw TypeError("Invalid process orientation")
  if (!Number.isFinite(taper) || taper < 0 || taper > 1) throw TypeError("Expected taper between 0 and 1")
  const vertical = orientation === "vertical"
  if (Object.keys(unknown).length) throw TypeError("Unknown process option " + Object.keys(unknown)[0])
  const legendInteraction = legendInteractionOf(shared)
  const { plot, stated } = networkPlot(shared, given)
  const { Path2D } = container.ownerDocument.defaultView
  let { width, height } = plot
  if (!stated && vertical) height = plot.width
  let network, view, drawn = [], series = new Map(), grouped = false

  const word = value => value === null ? "" : network.frame.word(vertical ? "y" : "x", value)
  const cells = mark => [mark.label, network.frame.word("value", mark.value), word(mark.start), word(mark.end)]
  const amount = value => network.frame.word("value", value)
  const tip = (mark, pointer) => {
    if (mark.kind === "link") return mark.label + " · " + amount(mark.value) + " · " + word(mark.start) + " to " + word(mark.end)
    const piece = pointer && mark.pieces.find(p => distance(p, vertical ? pointer.top : pointer.left, vertical ? pointer.left : pointer.top) <= 0)
    const here = piece ? piece.amount ? amount(piece.amount) + " held · " : "Immediate handoff · " : ""
    return mark.label + " · " + here + "Opening " + amount(mark.stock.opening) +
      " · Peak " + amount(mark.stock.peak) + " · Closing " + amount(mark.stock.closing)
  }

  function semantics(offset, limit) {
    const rows = drawn.map(mark => ({ id: mark.id, cells: [mark.label, mark.value, mark.start, mark.end],
      ...(mark.stock && { details: { inventory: inventoryReading(mark.stock) } }),
      missing: mark.start === null ? ["start", "end"] : [],
      shape: mark.start === null ? null
        : { kind: "rect", x: mark.box.left, y: mark.box.top, width: mark.box.width, height: mark.box.height } }))
    return readingPage({ component: "process", frameType: "network", title, basis: "layout", scope: "timed transfers",
      columns, width, height, revision: network.revision, ...network.place }, rows, offset, limit)
  }
  function pick(_context, x, y) {
    if (vertical) [x, y] = [y, x]
    let nearest = -1, best = reach
    for (let i = drawn.length - 1; i >= 0; i--) {
      const mark = drawn[i]
      if (mark.kind === "node") {
        if (mark.pieces.some(p => distance(p, x, y) <= 0)) return i
      } else {
        const gap = distance(mark.piece, x, y)
        if (gap <= 0) return i
        if (gap < best) [nearest, best] = [i, gap]
      }
    }
    return nearest
  }
  // Without groups a chart keeps one color for its lanes, and a theme gives each lane its own.
  const place = mark => series.get(mark.kind === "node" ? mark.node : mark.source)
  const ink = (mark, look, plain) => look.series(place(mark), grouped ? seriesColor(place(mark)) : plain)
  function transfer(context, index, look, emphasis, highlighted) {
    const mark = drawn[index], style = dimmed(look.style(index), grouped ? place(mark) : undefined, look, highlighted)
    const fill = emphasis ? look.ink(emphasis === "selected" ? "selection" : "cursor", cursorStroke) : ink(mark, look, transferFill)
    paintPath(context, mark, fill, emphasis ? undefined : { fillOpacity: transferOpacity, ...style })
  }
  function paintPath(context, { path, box }, fill, style) {
    const own = style?.fill ?? fill
    if (own !== "none") {
      interior(context, own, style, style?.opacity ?? 1, 1, box)
      context.fill(path)
    }
    if (style?.stroke && style.stroke !== "none") {
      context.globalAlpha = (style.opacity ?? 1) * (style.strokeOpacity ?? 1)
      context.strokeStyle = style.strokeFromMark ? fill : style.stroke
      context.lineWidth = style.strokeWidth ?? 1
      context.setLineDash(style.dash ?? [])
      context.stroke(path)
      context.setLineDash([])
    }
    context.globalAlpha = 1
  }
  function lane(context, index, look, emphasis, highlighted) {
    const mark = drawn[index]
    if (!mark.selectable) return
    paintPath(context, mark, ink(mark, look, laneFill), dimmed(look.style(index), grouped ? place(mark) : undefined, look, highlighted))
    if (emphasis) {
      context.strokeStyle = look.ink(emphasis === "selected" ? "selection" : "cursor", cursorStroke)
      context.lineWidth = 2
      context.stroke(mark.path)
    }
  }
  function draw(context, cursor, { look, highlighted }) {
    for (const [index, mark] of drawn.entries()) if (mark.kind === "link") transfer(context, index, look, index === cursor && "cursor", highlighted)
    network.flow(context, look)
    for (const [index, mark] of drawn.entries()) if (mark.kind === "node") lane(context, index, look, index === cursor && "cursor", highlighted)
  }
  function emphasize(context, index, kind, look) {
    if (drawn[index].kind === "node") return lane(context, index, look, kind)
    transfer(context, index, look, kind)
    // The lanes stay in front of a transfer.
    for (const [other, mark] of drawn.entries()) if (mark.kind === "node") lane(context, other, look, false)
  }
  function size(scene) {
    if (stated) return
    const across = laneHeight * Math.max(1, scene?.nodes?.length ?? 0)
    if (vertical) width = across
    else height = across
  }
  function present(report) {
    const scene = selectedNetworkScene(report)
    size(scene)
    view.resize(width, height)
    const { lanes, transfers, domain, range } = marksOf(scene, vertical ? { width: height, height: width } : { width, height }, Path2D, taper)
    const groups = pointGroups(lanes.map(mark => ({ category: mark.group ?? undefined })))
    grouped = groups.names.length > 0
    // A lane that names no group among lanes that do is a group of its own.
    const key = grouped ? [...groups.series] : lanes.map(mark => ({ label: String(mark.label), fill: laneFill }))
    const other = key.length
    if (grouped && lanes.some(mark => mark.group == null)) key.push({ label: "No group", fill: seriesColor(other) })
    series = new Map(lanes.map((mark, index) => [mark.node, grouped ? groups.place({ category: mark.group ?? undefined }) ?? other : index]))
    drawn = [...transfers, ...lanes.sort((a, b) => a.axis - b.axis)]
    if (vertical) for (const mark of drawn) {
      const path = new Path2D()
      path.addPath(mark.path, { a: 0, b: 1, c: 1, d: 0, e: 0, f: 0 })
      mark.path = path
      if (mark.box) {
        const { left, top, width, height } = mark.box
        mark.box = { left: top, top: left, width: height, height: width }
        const x = mark.x
        mark.x = mark.y
        mark.y = x
      }
    }
    for (const mark of drawn) mark.series = grouped ? place(mark) : undefined
    const count = (n, name) => n + " " + name + (n === 1 ? "" : "s")
    const span = domain ? ", " + word(domain[0]) + " to " + word(domain[1]) : ""
    const axes = [{ side: vertical ? "bottom" : "left", scale: "band", dimension: vertical ? "x" : "y", ticks: lanes.map(mark => ({ at: mark.axis, label: String(mark.label) })) }]
    if (domain) axes.unshift({ side: vertical ? "left" : "bottom", scale: "linear", dimension: vertical ? "y" : "x", format: vertical ? "y" : "x", domain, range, grid: true })
    view.present(drawn, count(lanes.length, "lane") + ", " + count(transfers.length, "transfer") + span, {
      axes: lanes.length ? axes : [], series: key, legend: grouped, keyless: !grouped,
      records: ruledRecords(network.frame, () => drawn.map(mark => ({ id: mark.id, value: mark.value,
        category: mark.kind, mark: "fill" })))
    }, network.source)
  }
  network = await openNetwork("process", { kind: "process" }, { nodes, edges, data }, shared, { ...options, animation: options.animation ?? animation }, stated ? plot : undefined, true, legendInteraction)
  try {
    size(selectedNetworkScene(network.owner.snapshot()))
    view = networkCanvasView(container, {
      name: "process", title, description, width, height, semantics, draw, emphasize, pick, columns, cells, tip, legendInteraction,
      frame: network.frame, relations: id => network.place.relationships?.(id)
    })
    await network.prepareMotion(container, view, animation, undefined, {
      project: ([x, y]) => vertical ? [y * width, x * height] : [x * width, y * height]
    })
    return network.handle(view, present, commits, {
      semanticScene: semantics, contributorFrame: () => network.transferFrame(drawn)
    })
  } catch (error) {
    view?.dispose()
    network.dispose()
    throw error
  }
}
