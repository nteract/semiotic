import { checkLabels, depthColors } from "./network-labels.mjs"
import { readingPage, selectedNetworkScene } from "./readings.mjs"
import { networkCanvasView } from "./network-canvas-view.mjs"
import { paintStyled, ruledRecords, splitFrameRequest, strokeEmphasis, traceDisk } from "./chart-frame.mjs"
import { openNetwork } from "./network-mount.mjs"
import { layoutSpace, networkFit, networkPlot } from "./network-fit.mjs"
import { paintBranch, parentLinks } from "./parent-links.mjs"
const nodeFill = "#267582"
const edgeStroke = "#829da1"
const cursorStroke = "#16323d"
const linePath = /^M(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?) L(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/

function nodesOf(report, fit) {
  const nodes = selectedNetworkScene(report)?.nodes
  if (!Array.isArray(nodes)) return []
  return nodes.filter(node => node.shape === "circle" && Number.isFinite(node.x) && Number.isFinite(node.y) && Number.isFinite(node.r))
    .map(node => ({ id: node.id, label: node.label ?? node.id, value: node.value, parent: node.parent ?? null,
      x: fit.x(node.x), y: fit.y(node.y), r: fit.marker(node.r) }))
}

function edgesOf(report, fit) {
  const edges = selectedNetworkScene(report)?.edges
  if (!Array.isArray(edges)) return []
  const lines = []
  for (const edge of edges) {
    const match = typeof edge.path === "string" ? linePath.exec(edge.path) : null
    if (!match || edge.shape !== "line") continue
    lines.push({ id: edge.id, source: edge.source, target: edge.target,
      x1: fit.x(Number(match[1])), y1: fit.y(Number(match[2])), x2: fit.x(Number(match[3])), y2: fit.y(Number(match[4])) })
  }
  return lines
}

function ringsOf(report, fit) {
  const guides = selectedNetworkScene(report)?.guides
  if (!Array.isArray(guides)) return []
  return guides.filter(guide => guide.kind === "ring" && Number.isFinite(guide.x) && Number.isFinite(guide.y) && Number.isFinite(guide.r))
    .map(guide => ({ parent: guide.parent ?? null, x: fit.x(guide.x), y: fit.y(guide.y), r: fit.length(guide.r) }))
}

export async function mountOrbit(container, request = {}, options = {}) {
  const [shared, own] = splitFrameRequest(request)
  const { nodes, data, plot: stated, title = "Orbit", description, animation, perspective, rotation = false,
    nodeLabels = options.nodeLabel !== undefined, colorByDepth = false, ...unknown } = own
  if (typeof rotation !== "boolean" && (!rotation || typeof rotation !== "object")) throw TypeError("Invalid orbit rotation")
  checkLabels(nodeLabels, colorByDepth)
  if (Object.keys(unknown).length) throw TypeError("Unknown orbit option " + Object.keys(unknown)[0])
  const { plot } = networkPlot(shared, stated)
  const { width, height } = plot
  const network = await openNetwork("orbit", { kind: "orbit" }, { nodes, data }, shared, options, plot)
  // Orbits are circles, so the layout keeps its shape and is centred.
  const fit = networkFit(layoutSpace, plot, "contain", network.frame.sizes(plot).point)
  let view, depth, clock, base
  let nodesDrawn = []
  let edges = []
  let rings = []
  function semantics(offset, limit) {
    const rows = nodesDrawn.map(node => ({ id: node.id, cells: [node.label, node.value],
      shape: { kind: "point", x: node.x, y: node.y, radius: node.r } }))
    return readingPage({ component: "orbit", frameType: "network", title, basis: "layout", scope: "node anchors",
      columns: ["Node", "Value"], width, height, revision: network.revision, ...network.place }, rows, offset, limit)
  }
  function disk(context, index, look, emphasis) {
    const node = nodesDrawn[index], style = look.style(index)
    context.beginPath()
    if (!traceDisk(context, node.x, node.y, style?.radius ?? node.r)) return
    paintStyled(context, depth?.(node.id, look) ?? look.series(0, nodeFill), style, { top: node.y - node.r, height: 2 * node.r })
    if (emphasis) strokeEmphasis(context, look, emphasis, cursorStroke)
  }
  function draw(context, cursor, { look }) {
    context.strokeStyle = look.ink("edge", edgeStroke)
    context.lineWidth = look.sizes.edge
    for (const ring of rings) {
      context.beginPath()
      if (traceDisk(context, ring.x, ring.y, ring.r)) context.stroke()
    }
    for (const edge of edges) {
      context.beginPath()
      context.moveTo(edge.x1, edge.y1)
      context.lineTo(edge.x2, edge.y2)
      context.stroke()
    }
    for (const index of nodesDrawn.keys()) disk(context, index, look, index === cursor && "cursor")
  }
  function emphasize(context, index, kind, look) { disk(context, index, look, kind) }
  const family = parentLinks({ drawn: () => nodesDrawn, relationships: id => network.place.relationships?.(id) })
  function rotate(degrees) {
    const rad = -degrees * Math.PI / 180, c = Math.cos(rad), s = Math.sin(rad)
    function turn(x, y) {
      const dx = x - width / 2, dy = y - height / 2
      return { x: width / 2 + c * dx - s * dy, y: height / 2 + s * dx + c * dy }
    }
    const point = item => ({ ...item, ...turn(item.x, item.y) })
    nodesDrawn = base.nodes.map(point)
    rings = base.rings.map(point)
    edges = base.edges.map(edge => {
      const from = turn(edge.x1, edge.y1), to = turn(edge.x2, edge.y2)
      return { ...edge, x1: from.x, y1: from.y, x2: to.x, y2: to.y }
    })
  }
  function present(report) {
    nodesDrawn = nodesOf(report, fit)
    edges = edgesOf(report, fit)
    rings = ringsOf(report, fit)
    if (clock) {
      base = { nodes: nodesDrawn, rings, edges }
      rotate(clock.handle.degrees)
    }
    if (colorByDepth) depth = depthColors(nodesDrawn)
    view.present(nodesDrawn, nodesDrawn.length + (nodesDrawn.length === 1 ? " node" : " nodes"), {
      series: [{ label: title, fill: nodeFill }],
      records: ruledRecords(network.frame, () => nodesDrawn.map(node => ({ id: node.id, value: node.value,
        category: node.parent ?? undefined, mark: "point", radius: node.r })))
    }, network.source)
  }
  try {
    view = networkCanvasView(container, { name: "orbit", nodeLabels, title, description, width, height, semantics, draw, emphasize,
      frame: network.frame, relations: family.relations, links: { read: family.read,
        paint: (context, link, look, cursor) => paintBranch(context, link, nodesDrawn, look, cursorStroke, disk, cursor) } })
    await network.prepareMotion(container, view, animation, perspective)
    if (rotation !== false) {
      const { orbitClock } = await import("./live-layout.mjs")
      clock = orbitClock(container, rotation, angle => {
        rotate(angle)
        view.sample(nodesDrawn)
      }, () => network.controller?.transitioning || network.controller?.paused)
    }
    return network.handle(view, present, input => !(Array.isArray(input) && !input.length),
      { semanticScene: semantics, rotation: clock?.handle }, clock?.stop)
  } catch (error) {
    clock?.stop()
    view?.dispose()
    network.dispose()
    throw error
  }
}
