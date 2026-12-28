import { checkLabels } from "./network-labels.mjs"
import { linkLabel, readingPage, selectedNetworkScene } from "./readings.mjs"
import { networkCanvasView } from "./network-canvas-view.mjs"
import { paintStyled, ruledRecords, splitFrameRequest, strokeEmphasis } from "./chart-frame.mjs"
import { openNetwork } from "./network-mount.mjs"
import { networkFit, networkPlot } from "./network-fit.mjs"

const nodeFill = "#267582"
const linkStroke = "#829da1"
const cursorStroke = "#16323d"
// How strongly the chosen endpoint tints a themed link.
const linkTint = 0.45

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

// A return can be one rail or two tapered stubs. Both pieces own the
// same transfer and share its tooltip, keyboard stop and table row.
function linksOf(scene, fit, Path) {
  const links = new Map()
  for (const edge of scene?.edges ?? []) {
    const p = edge.path.split(/\s+/).map(Number).filter(Number.isFinite)
    const [x1, y1] = [fit.x(p[0]), fit.y(p[1])]
    // A full return finishes with V y H x. Lines and overflow curves end in x y.
    const rail = edge.side && !edge.part
    const x2 = fit.x(p.at(rail ? -1 : -2)), y2 = fit.y(p.at(rail ? -2 : -1))
    const x = (x1 + x2) / 2, y = rail ? fit.y(p[3]) : (y1 + y2) / 2
    const width = edge.width * fit.sy
    if (!links.has(edge.id)) links.set(edge.id, {
      id: "link:" + edge.id, source: edge.source, target: edge.target, value: edge.value, kind: "link", width,
      label: linkLabel(edge) + (edge.part ? " (overflow)" : edge.side ? " (return)" : ""),
      x, y, path: new Path(), overflow: !!edge.part, anchorAtPointer: !!edge.side,
      box: { left: x - width / 2, top: y - width / 2, width, height: width }
    })
    const { path } = links.get(edge.id)
    path.moveTo(x1, y1)
    if (edge.part) {
      const mark = links.get(edge.id)
      mark.fade ??= {}
      mark.fade[edge.part] = { x1, x2 }
      path.quadraticCurveTo(x2, y1, x2, y2)
    }
    else if (edge.side) {
      path.lineTo(fit.x(p[2]), y1)
      path.lineTo(fit.x(p[2]), y)
      path.lineTo(fit.x(p[4]), y)
      path.lineTo(fit.x(p[4]), y2)
      path.lineTo(x2, y2)
    } else path.bezierCurveTo(x, y1, x, y2, x2, y2)
  }
  return [...links.values()]
}

function commits(input) {
  if (Array.isArray(input)) return input.length > 0
  if (!input || typeof input !== "object") return false
  if (!Object.keys(input).some(key => key === "nodes" || key === "edges")) return true
  return (input.nodes?.length || 0) + (input.edges?.length || 0) > 0
}

export async function mountSankey(container, request = {}, options = {}) {
  const [shared, own] = splitFrameRequest(request)
  const { nodes, edges, data, routing, plot: given, title = "Sankey", description, animation, perspective,
    nodeLabels = false, orientation = "horizontal", edgeColorBy = "source", ...unknown } = own
  checkLabels(nodeLabels)
  if (!["vertical", "horizontal"].includes(orientation)) throw TypeError("Invalid sankey orientation")
  if (!["source", "target"].includes(edgeColorBy)) throw TypeError("Invalid sankey edgeColorBy")
  const vertical = orientation === "vertical"
  if (Object.keys(unknown).length) throw TypeError("Unknown sankey option " + Object.keys(unknown)[0])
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
    return readingPage({ component: "sankey", frameType: "network", title, basis: "layout", scope: routing ? "flows and returns" : "forward flows",
      columns: ["Mark", "Value"], width, height, revision: network.revision, ...network.place }, rows, offset, limit)
  }
  function contains(ctx, mark, x, y) {
    if (mark.kind === "node") {
      const box = mark.box
      return x >= box.left && x <= box.left + box.width && y >= box.top && y <= box.top + box.height
    }
    ctx.save()
    ctx.resetTransform()
    ctx.lineWidth = Math.max(5, mark.width)
    const hit = ctx.isPointInStroke(mark.path, x, y)
    ctx.restore()
    return hit
  }
  // Each node's place among the nodes, which is the series a theme colors it as.
  let places = new Map()
  function link(context, index, look, emphasis) {
    const mark = drawn[index], style = look.style(index)
    if (!(mark.width > 0)) return
    context.save()
    context.lineCap = "butt"
    context.lineJoin = "round"
    const own = look.themed ? look.series(places.get(mark[edgeColorBy]) ?? 0, linkStroke) : linkStroke
    context.globalAlpha = emphasis ? 1 : (style?.opacity ?? 1) * (style?.strokeOpacity ?? (look.themed ? linkTint : 1))
    context.strokeStyle = emphasis ? look.ink(emphasis === "selected" ? "selection" : "cursor", cursorStroke) : style?.stroke ?? own
    if (mark.fade) {
      const { in: incoming, out } = mark.fade
      const span = out.x2 - incoming.x2
      const gradient = vertical ? context.createLinearGradient(0, incoming.x2, 0, out.x2) : context.createLinearGradient(incoming.x2, 0, out.x2, 0)
      gradient.addColorStop(0, "transparent")
      gradient.addColorStop((incoming.x1 - incoming.x2) / span, context.strokeStyle)
      gradient.addColorStop((out.x1 - incoming.x2) / span, context.strokeStyle)
      gradient.addColorStop(1, "transparent")
      context.strokeStyle = gradient
    }
    context.lineWidth = mark.width
    context.stroke(mark.path)
    context.restore()
  }
  function node(context, index, look, emphasis) {
    const mark = drawn[index]
    context.beginPath()
    const corner = look.theme?.marks.bar.cornerRadius
    if (corner) context.roundRect(mark.box.left, mark.box.top, mark.box.width, mark.box.height, corner)
    else context.rect(mark.box.left, mark.box.top, mark.box.width, mark.box.height)
    paintStyled(context, look.series(places.get(mark.node) ?? 0, nodeFill), look.style(index), mark.box)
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
      if (Number.isFinite(space.width) && Number.isFinite(space.height)) {
        width = vertical ? space.height : space.width
        height = vertical ? space.width : space.height
      }
    }
    fit = networkFit(space, vertical ? { width: height, height: width } : { width, height }, "stretch", network.frame.sizes({ width, height }).point)
  }
  function present(report) {
    const scene = sceneOf(report)
    place(scene)
    view?.resize(width, height)
    const nodesDrawn = nodesOf(scene, fit)
    const links = linksOf(scene, fit, container.ownerDocument.defaultView.Path2D)
    drawn = [...links, ...nodesDrawn]
    // Transpose the fitted paths themselves so hit testing, cursor anchors
    // and the semantic page share the exact same vertical geometry.
    if (vertical) for (const mark of drawn) {
      const { left, top, width, height } = mark.box
      mark.box = { left: top, top: left, width: height, height: width }
      const x = mark.x
      mark.x = mark.y
      mark.y = x
      if (mark.path) {
        const path = new container.ownerDocument.defaultView.Path2D()
        path.addPath(mark.path, { a: 0, b: 1, c: 1, d: 0, e: 0, f: 0 })
        mark.path = path
      }
    }
    places = new Map(nodesDrawn.map((mark, index) => [mark.node, index]))
    const nodeText = nodesDrawn.length + (nodesDrawn.length === 1 ? " node" : " nodes")
    const linkText = links.length + (links.length === 1 ? " link" : " links")
    view.present(drawn, nodeText + ", " + linkText, {
      series: nodesDrawn.map(mark => ({ label: String(mark.label), fill: nodeFill })),
      records: ruledRecords(network.frame, () => drawn.map(mark => ({ id: mark.id, value: mark.value,
        category: mark.kind, mark: mark.kind === "node" ? "fill" : "line" })))
    }, network.source)
  }
  let layout = { kind: "sankey" }
  if (routing !== undefined) {
    if (!routing || typeof routing !== "object" || Array.isArray(routing)) throw TypeError("Expected a Sankey routing object")
    const { maxFullLinks = 4, ...options } = routing
    layout = { kind: "circular", routing: { maxFullLinks, ...options } }
  }
  network = await openNetwork("sankey", layout, { nodes, edges, data }, shared, options, stated ? plot : undefined)
  try {
    place(sceneOf(network.owner.snapshot()))
    view = networkCanvasView(container, {
      name: "sankey", nodeLabels, title, description, width, height, semantics, draw, emphasize, contains, columns: ["Mark", "Value"],
      frame: network.frame, relations: id => network.place.relationships?.(id)
    })
    await network.prepareMotion(container, view, animation, perspective)
    return network.handle(view, present, commits, {
      semanticScene: semantics, contributorFrame: () => network.transferFrame(drawn)
    })
  } catch (error) {
    view?.dispose()
    network.dispose()
    throw error
  }
}
