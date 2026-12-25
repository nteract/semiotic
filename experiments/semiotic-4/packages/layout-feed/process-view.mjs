import { linkLabel, readingPage, selectedNetworkScene } from "./readings.mjs"
import { networkCanvasView } from "./network-canvas-view.mjs"
import { legendInteractionOf, paintStyled, ruledRecords, splitFrameRequest, strokeEmphasis } from "./chart-frame.mjs"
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
// Room for a band's outline at the first and last time.
const inset = 4
// How far from a thin transfer a pointer still reads it.
const reach = 4
const columns = ["Mark", "Value", "Start", "End"]
const ribbonPath = /^M (-?\d+) (-?\d+) L (-?\d+) (-?\d+) L -?\d+ (-?\d+) L -?\d+ (-?\d+) Z$/
const affine = /^matrix\((\S+) 0 0 (\S+) (\S+) (\S+)\)$/

/**
 * Where the owner's timeline is drawn. The owner lays the lanes out evenly
 * with a margin around them. The axes need that room, so the first and last
 * times are brought to the plot's edges and each lane takes an equal share of
 * its height. Every mark moves by the same map.
 */
function placement(scene, plot) {
  const edges = scene?.edges ?? [], nodes = scene?.nodes ?? []
  const [scale, , left] = affine.exec(nodes[0]?.transform ?? "")?.slice(1).map(Number) ?? []
  const domain = edges.length
    ? [Math.min(...edges.map(edge => edge.startTime)), Math.max(...edges.map(edge => edge.endTime))] : null
  const range = [Math.min(inset, plot.width / 8), plot.width - Math.min(inset, plot.width / 8)]
  const centers = nodes.map(node => node.y)
  const first = Math.min(...centers)
  const pitch = nodes.length > 1 ? (Math.max(...centers) - first) / (nodes.length - 1) : laneHeight
  const sx = domain ? (range[1] - range[0]) / ((domain[1] - domain[0]) * scale) : 1
  const sy = plot.height / (pitch * Math.max(1, nodes.length))
  return { domain, range, x: v => range[0] + (v - left) * sx, y: v => (v - first + pitch / 2) * sy, sy }
}

function lanesOf(scene, at) {
  return (scene?.nodes ?? []).map(node => {
    // A lane without a transfer has no times. The layout spans it over the
    // whole domain, which would claim activity the data does not state.
    const idle = !(node.incoming > 0 || node.outgoing > 0)
    const start = idle ? null : at.domain[0] + node.localRect.x
    const left = idle ? at.range[0] : at.x(node.left), right = idle ? at.range[1] : at.x(node.left + node.width)
    const top = at.y(node.top), height = node.height * at.sy
    return { id: "node:" + node.id, node: node.id, kind: "node", label: node.label ?? node.id, value: node.value,
      group: node.group, start, end: idle ? null : start + node.localRect.width, selectable: !idle,
      x: (left + right) / 2, y: top + height / 2, box: { left, top, width: right - left, height } }
  }).sort((a, b) => a.y - b.y)
}

function transfersOf(scene, at, Path) {
  return (scene?.edges ?? []).map(edge => {
    const local = ribbonPath.exec(edge.path)?.slice(1).map(Number), matrix = affine.exec(edge.transform)?.slice(1).map(Number)
    if (!local || !matrix) throw Error("Process scene has no ribbon for " + JSON.stringify(edge.id))
    const [scale, rise, left, top] = matrix
    const x = v => at.x(left + v * scale), y = v => at.y(top + v * rise)
    const [x1, y1, x2, y2, y3, y4] = local
    const mark = { id: "link:" + edge.id, source: edge.source, target: edge.target, kind: "link", value: edge.value,
      label: linkLabel(edge), start: edge.startTime, end: edge.endTime,
      left: x(x1), right: x(x2), from: (y(y1) + y(y4)) / 2, to: (y(y2) + y(y3)) / 2,
      // The smallest transfer keeps a visible line.
      half: Math.max(0.5, (y(y4) - y(y1)) / 2), anchorAtPointer: true }
    const { from, to, half } = mark
    mark.x = (mark.left + mark.right) / 2
    mark.y = (from + to) / 2
    mark.box = { left: mark.x - half, top: mark.y - half, width: 2 * half, height: 2 * half }
    mark.path = new Path()
    mark.path.moveTo(mark.left, from - half)
    mark.path.lineTo(mark.right, to - half)
    mark.path.lineTo(mark.right, to + half)
    mark.path.lineTo(mark.left, from + half)
    mark.path.closePath()
    return mark
  }).sort((a, b) => a.start - b.start || a.end - b.end)
}

/** How far a point is above or below a transfer's center line, or Infinity outside its times. */
function away(mark, x, y) {
  if (x < mark.left || x > mark.right) return Infinity
  return Math.abs(y - (mark.from + (mark.to - mark.from) * (x - mark.left) / (mark.right - mark.left)))
}

function commits(input) {
  if (Array.isArray(input)) return input.length > 0
  if (!input || typeof input !== "object") return false
  if (!("nodes" in input) && !("edges" in input)) return true
  return (input.nodes?.length || 0) + (input.edges?.length || 0) > 0
}

export async function mountProcess(container, request = {}, options = {}) {
  const [shared, own] = splitFrameRequest(request)
  const { nodes, edges, data, plot: given, title = "Process", description, animation, ...unknown } = own
  if (Object.keys(unknown).length) throw TypeError("Unknown process option " + Object.keys(unknown)[0])
  if (animation !== undefined && animation !== false) throw TypeError("This mount supports immediate updates only")
  const legendInteraction = legendInteractionOf(shared)
  const { plot, stated } = networkPlot(shared, given)
  const { Path2D } = container.ownerDocument.defaultView
  const { width } = plot
  let { height } = plot
  let network, view, drawn = [], series = new Map(), grouped = false

  const word = value => value === null ? "" : network.frame.word("x", value)
  const cells = mark => [mark.label, network.frame.word("value", mark.value), word(mark.start), word(mark.end)]
  const tip = mark => mark.label + " · " + network.frame.word("value", mark.value) +
    (mark.start === null ? "" : " · " + word(mark.start) + " to " + word(mark.end))

  function semantics(offset, limit) {
    const rows = drawn.map(mark => ({ id: mark.id, cells: [mark.label, mark.value, mark.start, mark.end],
      missing: mark.start === null ? ["start", "end"] : [],
      shape: mark.start === null ? null
        : { kind: "rect", x: mark.box.left, y: mark.box.top, width: mark.box.width, height: mark.box.height } }))
    return readingPage({ component: "process", frameType: "network", title, basis: "layout", scope: "timed transfers",
      columns, width, height, revision: network.revision, ...network.place }, rows, offset, limit)
  }
  function pick(_context, x, y) {
    const lane = drawn.findIndex(mark => mark.kind === "node" && mark.selectable &&
      x >= mark.box.left && x <= mark.box.left + mark.box.width && y >= mark.box.top && y <= mark.box.top + mark.box.height)
    if (lane >= 0) return lane
    const top = drawn.findLastIndex(mark => mark.kind === "link" && away(mark, x, y) <= mark.half)
    if (top >= 0) return top
    let nearest = -1, best = reach
    for (const [index, mark] of drawn.entries()) {
      const gap = mark.kind === "link" ? away(mark, x, y) - mark.half : Infinity
      if (gap <= best) [nearest, best] = [index, gap]
    }
    return nearest
  }
  // Without groups a chart keeps one color for its lanes, and a theme gives each lane its own.
  const place = mark => series.get(mark.kind === "node" ? mark.node : mark.source)
  const ink = (mark, look, plain) => look.series(place(mark), grouped ? seriesColor(place(mark)) : plain)
  function transfer(context, index, look, emphasis, highlighted) {
    const mark = drawn[index], style = dimmed(look.style(index), grouped ? place(mark) : undefined, look, highlighted)
    const fill = emphasis ? look.ink(emphasis === "selected" ? "selection" : "cursor", cursorStroke) : ink(mark, look, transferFill)
    paintPath(context, mark.path, fill, emphasis ? undefined : { fillOpacity: transferOpacity, ...style })
  }
  function paintPath(context, path, fill, style) {
    context.globalAlpha = (style?.opacity ?? 1) * (style?.fillOpacity ?? 1)
    const own = style?.fill ?? fill
    if (own !== "none") {
      context.fillStyle = own
      context.fill(path)
    }
    if (style?.stroke && style.stroke !== "none") {
      context.globalAlpha = (style.opacity ?? 1) * (style.strokeOpacity ?? 1)
      context.strokeStyle = style.stroke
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
    context.beginPath()
    context.rect(mark.box.left, mark.box.top, mark.box.width, mark.box.height)
    paintStyled(context, ink(mark, look, laneFill), dimmed(look.style(index), grouped ? place(mark) : undefined, look, highlighted))
    if (emphasis) strokeEmphasis(context, look, emphasis, cursorStroke)
  }
  function draw(context, cursor, { look, highlighted }) {
    for (const [index, mark] of drawn.entries()) if (mark.kind === "link") transfer(context, index, look, index === cursor && "cursor", highlighted)
    for (const [index, mark] of drawn.entries()) if (mark.kind === "node") lane(context, index, look, index === cursor && "cursor", highlighted)
  }
  function emphasize(context, index, kind, look) {
    if (drawn[index].kind === "node") return lane(context, index, look, kind)
    transfer(context, index, look, kind)
    // The lanes stay in front of a transfer.
    for (const [other, mark] of drawn.entries()) if (mark.kind === "node") lane(context, other, look, false)
  }
  function size(scene) {
    if (!stated) height = laneHeight * Math.max(1, scene?.nodes?.length ?? 0)
  }
  function present(report) {
    const scene = selectedNetworkScene(report)
    size(scene)
    view.resize(width, height)
    const at = placement(scene, { width, height })
    const lanes = lanesOf(scene, at)
    const transfers = transfersOf(scene, at, Path2D)
    drawn = [...transfers, ...lanes]
    const groups = pointGroups(lanes.map(mark => ({ category: mark.group ?? undefined })))
    grouped = groups.names.length > 0
    // A lane that names no group among lanes that do is a group of its own.
    const key = grouped ? [...groups.series] : lanes.map(mark => ({ label: String(mark.label), fill: laneFill }))
    const other = key.length
    if (grouped && lanes.some(mark => mark.group == null)) key.push({ label: "No group", fill: seriesColor(other) })
    series = new Map(lanes.map((mark, index) => [mark.node, grouped ? groups.place({ category: mark.group ?? undefined }) ?? other : index]))
    for (const mark of drawn) mark.series = grouped ? place(mark) : undefined
    const count = (n, name) => n + " " + name + (n === 1 ? "" : "s")
    const span = at.domain ? ", " + word(at.domain[0]) + " to " + word(at.domain[1]) : ""
    const axes = [{ side: "left", scale: "band", dimension: "y", ticks: lanes.map(mark => ({ at: mark.y, label: String(mark.label) })) }]
    if (at.domain) axes.unshift({ side: "bottom", scale: "linear", dimension: "x", format: "x", domain: at.domain, range: at.range, grid: true })
    view.present(drawn, count(lanes.length, "lane") + ", " + count(transfers.length, "transfer") + span, {
      axes: lanes.length ? axes : [], series: key, legend: grouped, keyless: !grouped,
      records: ruledRecords(network.frame, () => drawn.map(mark => ({ id: mark.id, value: mark.value,
        category: mark.kind, mark: "fill" })))
    }, network.source)
  }
  network = await openNetwork("process", { kind: "process" }, { nodes, edges, data }, shared, options, stated ? plot : undefined, true, legendInteraction)
  try {
    size(selectedNetworkScene(network.owner.snapshot()))
    view = networkCanvasView(container, {
      name: "process", title, description, width, height, semantics, draw, emphasize, pick, columns, cells, tip, legendInteraction,
      frame: network.frame, relations: id => network.place.relationships?.(id)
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
