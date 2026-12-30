import { interior } from "@semiotic-experiment/host-core/core/interior.js"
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

function direction(value, name) {
  if (!["none", "source", "target", "either"].includes(value))
    throw TypeError("Expected sankey " + name + " to be none, source, target or either")
  return value
}

function edgeStyles(value) {
  if (typeof value === "string") {
    const both = direction(value, "edgeStyleBy")
    return { pending: both, projected: both }
  }
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      Object.keys(value).some(key => key !== "pending" && key !== "projected"))
    throw TypeError("Expected sankey edgeStyleBy to choose endpoints for pending or projected nodes")
  const { pending = "none", projected = "none" } = value
  return { pending: direction(pending, "edgeStyleBy.pending"), projected: direction(projected, "edgeStyleBy.projected") }
}

function fadeGradient(ctx, fade, vertical, color, target = color) {
  const { in: incoming, out } = fade
  const span = out.x2 - incoming.x2
  const gradient = vertical ? ctx.createLinearGradient(0, incoming.x2, 0, out.x2) : ctx.createLinearGradient(incoming.x2, 0, out.x2, 0)
  gradient.addColorStop(0, "transparent")
  gradient.addColorStop((incoming.x1 - incoming.x2) / span, target)
  gradient.addColorStop((out.x1 - incoming.x2) / span, color)
  gradient.addColorStop(1, "transparent")
  return gradient
}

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
      x, y, start: x1, end: x2, path: new Path(), overflow: !!edge.part, anchorAtPointer: !!edge.side,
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
  const { nodes, edges, data, routing, plot: given, title = "Sankey", description, animation, perspective, nodeAlign,
    nodeLabels = options.nodeLabel !== undefined, orientation = "horizontal", edgeColorBy = "source",
    edgeStyleBy = "none", edgePulseBy = "none", ...unknown } = own
  checkLabels(nodeLabels)
  let follow = direction(edgePulseBy, "edgePulseBy")
  let styles = edgeStyles(edgeStyleBy)
  if (!["vertical", "horizontal"].includes(orientation)) throw TypeError("Invalid sankey orientation")
  if (!["source", "target", "gradient"].includes(edgeColorBy)) throw TypeError("Invalid sankey edgeColorBy")
  if (edgeColorBy === "gradient" && shared.theme === undefined) shared.theme = "light"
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
  let firstNode = 0
  function inherited(look, mark, end) {
    if (styles.pending === "none" && styles.projected === "none") return
    const place = places.get(mark[end])
    if (place === undefined) return
    const style = look.style(firstNode + place)
    const by = styles[style?.state]
    if (by === end || by === "either") return { style, place }
  }
  function pulse(look, id) {
    const place = places.get(id)
    if (place === undefined) return 1
    const style = look.style(firstNode + place)
    return style?.fill === "none" || style?.opacity === 0 ? 1 : style?.tile?.pulse ?? 1
  }
  function linkPulse(look, mark) {
    if (follow === "none") return 1
    // Both endpoints sample the same clock. Apply its fade only once.
    if (follow === "either") return Math.min(pulse(look, mark.source), pulse(look, mark.target))
    return pulse(look, mark[follow])
  }
  // Ink the same centerline used for hit testing. A hollow outline or
  // fading return needs an isolated layer so its cutout cannot erase a
  // neighboring flow. Reuse one bitmap, including during animation.
  let layer
  function band(context, mark, look, { style, place }, rule) {
    const fill = rule?.stroke ?? style.fill ?? look.series(place, nodeFill)
    const outline = style.strokeFromMark ? fill : style.stroke
    const border = outline && outline !== "none" ? style.strokeWidth ?? 1 : 0
    const alpha = (rule?.opacity ?? 1) * (rule?.strokeOpacity ?? 1) * (style.opacity ?? 1)
    let ctx = context
    if (border || mark.fade) {
      const { canvas } = context
      layer ??= canvas.ownerDocument.createElement("canvas")
      if (layer.width !== canvas.width) layer.width = canvas.width
      if (layer.height !== canvas.height) layer.height = canvas.height
      ctx = layer.getContext("2d")
      ctx.clearRect(0, 0, layer.width, layer.height)
      ctx.save()
      ctx.setTransform(context.getTransform())
      ctx.lineJoin = "round"
    }
    ctx.lineWidth = mark.width
    if (border) {
      ctx.globalAlpha = alpha * (style.strokeOpacity ?? 1)
      ctx.strokeStyle = outline
      if (style.dash) ctx.setLineDash(style.dash)
      ctx.stroke(mark.path)
      ctx.setLineDash([])
      if (mark.width > 2 * border) {
        ctx.globalCompositeOperation = "destination-out"
        ctx.globalAlpha = 1
        ctx.lineWidth = mark.width - 2 * border
        ctx.stroke(mark.path)
      }
      ctx.globalCompositeOperation = "destination-over"
      ctx.lineWidth = mark.width
    }
    if (fill !== "none") {
      const pulse = style.tile?.pulse === undefined ? linkPulse(look, mark) : 1
      interior(ctx, fill, style, alpha * pulse, 1, mark.box)
      ctx.strokeStyle = ctx.fillStyle
      ctx.stroke(mark.path)
    }
    if (ctx !== context) {
      if (mark.fade) {
        ctx.globalAlpha = 1
        ctx.globalCompositeOperation = "destination-in"
        ctx.fillStyle = fadeGradient(ctx, mark.fade, vertical, "#000")
        ctx.fillRect(0, 0, width, height)
      }
      ctx.restore()
      context.resetTransform()
      context.drawImage(layer, 0, 0)
    }
  }
  function endpointColor(look, id) {
    const place = places.get(id)
    const color = look.style(firstNode + place)?.fill ?? look.series(place, nodeFill)
    return color === "none" ? "transparent" : color
  }
  function link(context, index, look, emphasis) {
    const mark = drawn[index], style = look.style(index)
    if (!(mark.width > 0)) return
    context.save()
    context.lineCap = "butt"
    context.lineJoin = "round"
    const endpoint = !emphasis && !style?.state &&
      (inherited(look, mark, "source") ?? inherited(look, mark, "target"))
    if (endpoint) band(context, mark, look, endpoint, style)
    else {
      const own = look.themed ? look.series(places.get(mark[edgeColorBy]) ?? 0, linkStroke) : linkStroke
      context.globalAlpha = emphasis ? 1 : (style?.opacity ?? 1) *
        (style?.strokeOpacity ?? (look.themed ? linkTint : 1)) * linkPulse(look, mark)
      context.strokeStyle = emphasis ? look.ink(emphasis === "selected" ? "selection" : "cursor", cursorStroke) : style?.stroke ?? own
      if (!emphasis && !style?.stroke && edgeColorBy === "gradient") {
        const start = endpointColor(look, mark.source), end = endpointColor(look, mark.target)
        if (mark.fade) context.strokeStyle = fadeGradient(context, mark.fade, vertical, start, end)
        else {
          const gradient = vertical ? context.createLinearGradient(0, mark.start, 0, mark.end)
            : context.createLinearGradient(mark.start, 0, mark.end, 0)
          gradient.addColorStop(0, start)
          gradient.addColorStop(1, end)
          context.strokeStyle = gradient
        }
      } else if (mark.fade) context.strokeStyle = fadeGradient(context, mark.fade, vertical, context.strokeStyle)
      context.lineWidth = mark.width
      context.stroke(mark.path)
    }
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
    network.flow(context, look)
    for (const [index, mark] of drawn.entries()) if (mark.kind === "node") node(context, index, look, index === cursor && "cursor")
  }
  function emphasize(context, index, kind, look) {
    if (drawn[index].kind === "node") return node(context, index, look, kind)
    link(context, index, look, kind)
    // The nodes at a link's two ends stay in front of it.
    for (const [other, mark] of drawn.entries()) if (mark.kind === "node") node(context, other, look, false)
  }
  /** Where the layout of one report is drawn. */
  function place(scene, resize = true) {
    const space = { width: scene?.width, height: scene?.height }
    if (resize && !stated) {
      if (Number.isFinite(space.width) && Number.isFinite(space.height)) {
        width = vertical ? space.height : space.width
        height = vertical ? space.width : space.height
      }
    }
    fit = networkFit(space, vertical ? { width: height, height: width } : { width, height }, "stretch", network.frame.sizes({ width, height }).point)
  }
  function geometry(scene, resize) {
    place(scene, resize)
    const nodesDrawn = nodesOf(scene, fit)
    const links = linksOf(scene, fit, container.ownerDocument.defaultView.Path2D)
    drawn = [...links, ...nodesDrawn]
    firstNode = links.length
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
    return { nodesDrawn, links }
  }
  function present(report) {
    const { nodesDrawn, links } = geometry(sceneOf(report))
    view.resize(width, height)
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
  if (nodeAlign !== undefined) layout.nodeAlign = nodeAlign
  network = await openNetwork("sankey", layout, { nodes, edges, data }, shared, { ...options, animation: options.animation ?? animation }, stated ? plot : undefined)
  try {
    place(sceneOf(network.owner.snapshot()))
    view = networkCanvasView(container, {
      name: "sankey", nodeLabels, title, description, width, height, semantics, draw, emphasize, contains, columns: ["Mark", "Value"],
      frame: network.frame, relations: id => network.place.relationships?.(id)
    })
    await network.prepareMotion(container, view, animation, perspective, {
      project: ([x, y]) => vertical ? [fit.y(y), fit.x(x)] : [fit.x(x), fit.y(y)],
      sample(scene) { geometry(scene, false); view.sample(drawn) }
    })
    return network.handle(view, present, commits, {
      setEdgeStyleBy(value) {
        network.active()
        styles = edgeStyles(value)
        view.repaint()
      },
      setEdgePulseBy(value) {
        network.active()
        follow = direction(value, "edgePulseBy")
        view.repaint()
      },
      semanticScene: semantics, contributorFrame: () => network.transferFrame(drawn)
    })
  } catch (error) {
    view?.dispose()
    network.dispose()
    throw error
  }
}
