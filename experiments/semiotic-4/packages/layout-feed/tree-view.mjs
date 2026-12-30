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

function nodesOf(report, fit) {
  const nodes = selectedNetworkScene(report)?.nodes
  if (!Array.isArray(nodes)) return []
  return nodes.filter(node => node.shape === "circle" && Number.isFinite(node.x) && Number.isFinite(node.y) && Number.isFinite(node.r))
    .map(node => ({ id: node.id, label: node.label ?? node.id, value: node.value, parent: node.parent ?? null,
      x: fit.x(node.x), y: fit.y(node.y), r: fit.marker(node.r) }))
}

export async function mountTree(container, request = {}, options = {}) {
  const [shared, own] = splitFrameRequest(request)
  const { nodes, data, plot: stated, title = "Tree", description, animation, perspective, layout = "tree",
    nodeLabels = options.nodeLabel !== undefined, colorByDepth = false, orientation = "vertical", edgeStyle = "line", branchPlacement, ...unknown } = own
  checkLabels(nodeLabels, colorByDepth)
  if (Object.keys(unknown).length) throw TypeError("Unknown tree option " + Object.keys(unknown)[0])
  if (layout !== "tree" && layout !== "cluster") throw TypeError("Expected a tree or cluster layout")
  if (!["vertical", "horizontal", "radial"].includes(orientation)) throw TypeError("Invalid tree orientation")
  if (!["curve", "line"].includes(edgeStyle)) throw TypeError("Invalid tree edgeStyle")
  if (branchPlacement !== undefined && !["shortest-horizontal", "centered"].includes(branchPlacement))
    throw TypeError("Invalid tree branchPlacement")
  const { plot } = networkPlot(shared, stated)
  const { width, height } = plot
  const network = await openNetwork("tree", { kind: layout, ...(orientation !== "vertical" && { orientation }),
    ...(edgeStyle !== "line" && { edgeStyle }), ...(branchPlacement && { branchPlacement }) }, { nodes, data }, shared, options, plot)
  const fit = networkFit(layoutSpace, plot, orientation === "radial" ? "contain" : "stretch", network.frame.sizes(plot).point)
  let view, depth
  let nodesDrawn = []
  const branches = new Map()
  function semantics(offset, limit) {
    const rows = nodesDrawn.map(node => ({ id: node.id, cells: [node.label, node.value],
      shape: { kind: "point", x: node.x, y: node.y, radius: node.r } }))
    const page = readingPage({ component: "tree", frameType: "network", title, basis: "layout", scope: "node anchors",
      columns: ["Node", "Value"], width, height, revision: network.revision, ...network.place }, rows, offset, limit)
    page.evidence.layout = layout
    return page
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
    for (const path of branches.values()) context.stroke(path)
    for (const index of nodesDrawn.keys()) disk(context, index, look, index === cursor && "cursor")
  }
  function emphasize(context, index, kind, look) { disk(context, index, look, kind) }
  const family = parentLinks({ drawn: () => nodesDrawn, relationships: id => network.place.relationships?.(id) })
  function geometry(report) {
    nodesDrawn = nodesOf(report, fit)
    branches.clear()
    for (const edge of selectedNetworkScene(report)?.edges ?? []) {
      branches.set(edge.target, fit.path(container.ownerDocument.defaultView.Path2D, edge.path))
    }
    if (colorByDepth) depth = depthColors(nodesDrawn)
  }
  function present(report) {
    geometry(report)
    view.present(nodesDrawn, nodesDrawn.length + (nodesDrawn.length === 1 ? " node" : " nodes"), {
      series: [{ label: title, fill: nodeFill }],
      records: ruledRecords(network.frame, () => nodesDrawn.map(node => ({ id: node.id, value: node.value,
        category: node.parent ?? undefined, mark: "point", radius: node.r })))
    }, network.source)
  }
  try {
    view = networkCanvasView(container, { name: "tree", nodeLabels, title, description, width, height, semantics, draw, emphasize,
      frame: network.frame, relations: family.relations, links: { read: family.read,
        paint: (context, link, look, cursor) => paintBranch(context, link, nodesDrawn, look, cursorStroke, disk, cursor, branches.get(link.target)) } })
    await network.prepareMotion(container, view, animation, perspective, {
      sample(scene) { geometry({ scene }); view.sample(nodesDrawn) }
    })
    return network.handle(view, present, input => !(Array.isArray(input) && !input.length), { semanticScene: semantics })
  } catch (error) {
    view?.dispose()
    network.dispose()
    throw error
  }
}
