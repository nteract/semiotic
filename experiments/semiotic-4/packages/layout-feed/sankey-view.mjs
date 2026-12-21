import { readingPage, selectedNetworkScene } from "./readings.mjs"
import { networkCanvasView } from "./network-canvas-view.mjs"
import { paintStyled, ruledRecords, splitFrameRequest, strokeEmphasis } from "./chart-frame.mjs"
import { openNetwork } from "./network-mount.mjs"
import { networkFit, networkPlot } from "./network-fit.mjs"

const nodeFill = "#267582"
const linkStroke = "#829da1"
const cursorStroke = "#16323d"
// How strongly a theme's category tints the links that leave its node.
const linkTint = 0.45
const linePath = /^M (-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?) L (-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)$/

function sceneOf(report) {
  return selectedNetworkScene(report)
}

function nodesOf(scene, fit) {
  if (!Array.isArray(scene?.nodes)) return []
  return scene.nodes.filter(node => node.shape === "rect" && [node.left, node.top, node.width, node.height].every(Number.isFinite))
    .map(node => {
      const box = fit.box({ left: node.left, top: node.top, width: node.width, height: node.height })
      return { id: "node:" + node.id, node: node.id, label: node.label ?? node.id, value: node.value, kind: "node",
        x: box.left + box.width / 2, y: box.top + box.height / 2, box }
    })
}

function linksOf(scene, fit) {
  if (!Array.isArray(scene?.edges)) return []
  const links = []
  for (const edge of scene.edges) {
    if (edge.shape !== "line" || edge.side != null || edge.fade != null || edge.part != null) continue
    const match = typeof edge.path === "string" ? linePath.exec(edge.path) : null
    if (!match || !Number.isFinite(edge.width)) continue
    const x1 = fit.x(Number(match[1])), y1 = fit.y(Number(match[2])), x2 = fit.x(Number(match[3])), y2 = fit.y(Number(match[4]))
    // A link's width is its share of a node's height, so it scales with the height.
    const width = Math.max(0, edge.width * fit.sy)
    const half = width / 2
    const x = (x1 + x2) / 2, y = (y1 + y2) / 2
    links.push({
      id: "link:" + edge.id, source: edge.source, target: edge.target, value: edge.value, kind: "link", width,
      label: edge.id + " · " + edge.source + " → " + edge.target,
      x1, y1, x2, y2, x, y,
      box: { left: x - half, top: y - half, width, height: width }
    })
  }
  return links
}

function distance(x, y, x1, y1, x2, y2) {
  const dx = x2 - x1, dy = y2 - y1
  const length = dx * dx + dy * dy
  if (length === 0) return Infinity
  const t = ((x - x1) * dx + (y - y1) * dy) / length
  if (t < 0 || t > 1) return Infinity
  return Math.hypot(x - (x1 + dx * t), y - (y1 + dy * t))
}

function commits(input) {
  if (Array.isArray(input)) return input.length > 0
  if (!input || typeof input !== "object") return false
  if (!Object.keys(input).some(key => key === "nodes" || key === "edges")) return true
  return (input.nodes?.length || 0) + (input.edges?.length || 0) > 0
}

export async function mountSankey(container, request = {}, options = {}) {
  const [shared, own] = splitFrameRequest(request)
  const { nodes, edges, data, plot: given, title = "Sankey", description, animation, ...unknown } = own
  if (Object.keys(unknown).length) throw TypeError("Unknown sankey option " + Object.keys(unknown)[0])
  if (animation !== undefined && animation !== false) throw TypeError("This mount supports immediate updates only")
  // A sankey not told its size is drawn at the size its layout found; one that is, fills it.
  const { plot, stated } = networkPlot(shared, given)
  let network
  let view
  let width = plot.width
  let height = plot.height
  let fit
  let drawn = []
  function semantics(offset, limit) {
    const rows = drawn.map(mark => ({ id: mark.id, cells: [mark.label, mark.value],
      shape: { kind: "rect", x: mark.box.left, y: mark.box.top, width: mark.box.width, height: mark.box.height } }))
    return readingPage({ component: "sankey", frameType: "network", title, basis: "layout", scope: "forward flows",
      columns: ["Mark", "Value"], width, height, revision: network.revision, ...network.place }, rows, offset, limit)
  }
  function contains(_context, mark, x, y) {
    if (mark.kind === "node") {
      const box = mark.box
      return x >= box.left && x <= box.left + box.width && y >= box.top && y <= box.top + box.height
    }
    return distance(x, y, mark.x1, mark.y1, mark.x2, mark.y2) <= mark.width / 2
  }
  // Each node's place among the nodes, which is the series a theme colors it as.
  let places = new Map()
  function link(context, index, look, emphasis) {
    const mark = drawn[index], style = look.style(index)
    if (!(mark.width > 0)) return
    context.lineCap = "butt"
    context.beginPath()
    context.moveTo(mark.x1, mark.y1)
    context.lineTo(mark.x2, mark.y2)
    // Under a theme a link takes the color of the node it leaves. The cursor recolors the whole link.
    const own = look.themed ? look.series(places.get(mark.source) ?? 0, linkStroke) : linkStroke
    context.globalAlpha = emphasis ? 1 : (style?.opacity ?? 1) * (style?.strokeOpacity ?? (look.themed ? linkTint : 1))
    context.strokeStyle = emphasis ? look.ink(emphasis === "selected" ? "selection" : "cursor", cursorStroke) : style?.stroke ?? own
    context.lineWidth = mark.width
    context.stroke()
    context.globalAlpha = 1
  }
  function node(context, index, look, emphasis) {
    const mark = drawn[index]
    context.beginPath()
    context.rect(mark.box.left, mark.box.top, mark.box.width, mark.box.height)
    paintStyled(context, look.series(places.get(mark.node) ?? 0, nodeFill), look.style(index))
    if (emphasis) strokeEmphasis(context, look, emphasis, cursorStroke)
  }
  function draw(context, cursor, { look }) {
    for (const [index, mark] of drawn.entries()) if (mark.kind === "link") link(context, index, look, index === cursor && "cursor")
    for (const [index, mark] of drawn.entries()) if (mark.kind === "node") node(context, index, look, index === cursor && "cursor")
  }
  function emphasize(context, index, kind, look) {
    if (drawn[index].kind === "node") return node(context, index, look, kind)
    link(context, index, look, kind)
    // The nodes at a link's two ends stay in front of it.
    for (const [other, mark] of drawn.entries()) if (mark.kind === "node") node(context, other, look, false)
  }
  /** Where the layout of one report is drawn. */
  function place(scene) {
    const space = { width: scene?.width, height: scene?.height }
    if (!stated) {
      if (Number.isFinite(space.width)) width = space.width
      if (Number.isFinite(space.height)) height = space.height
    }
    fit = networkFit(space, { width, height }, "stretch", network.frame.sizes({ width, height }).point)
  }
  function present(report) {
    const scene = sceneOf(report)
    place(scene)
    view?.resize(width, height)
    const nodesDrawn = nodesOf(scene, fit)
    const links = linksOf(scene, fit)
    drawn = [...links, ...nodesDrawn]
    places = new Map(nodesDrawn.map((mark, index) => [mark.node, index]))
    const nodeText = nodesDrawn.length + (nodesDrawn.length === 1 ? " node" : " nodes")
    const linkText = links.length + (links.length === 1 ? " link" : " links")
    view.present(drawn, nodeText + ", " + linkText, {
      series: nodesDrawn.map(mark => ({ label: String(mark.label), fill: nodeFill })),
      records: ruledRecords(network.frame, () => drawn.map(mark => ({ id: mark.id, value: mark.value,
        category: mark.kind, mark: mark.kind === "node" ? "fill" : "line" })))
    }, network.source)
  }
  network = await openNetwork("sankey", { kind: "sankey" }, { nodes, edges, data }, shared, options,
    stated ? plot : undefined)
  try {
    place(sceneOf(network.owner.snapshot()))
    view = networkCanvasView(container, {
      name: "sankey", title, description, width, height, semantics, draw, emphasize, contains, columns: ["Mark", "Value"],
      frame: network.frame
    })
    const handle = network.handle(view, present, commits, {
      semanticScene: semantics, contributorFrame: () => network.transferFrame(drawn)
    })
    present(network.owner.snapshot())
    return handle
  } catch (error) {
    view?.dispose()
    network.dispose()
    throw error
  }
}
