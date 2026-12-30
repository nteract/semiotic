import { interior } from "@semiotic-experiment/host-core/core/interior.js"
import { checkLabels } from "./network-labels.mjs"
import { linkLabel, readingPage, selectedNetworkScene } from "./readings.mjs"
import { networkCanvasView } from "./network-canvas-view.mjs"
import { paintStyled, ruledRecords, splitFrameRequest, strokeEmphasis, traceDisk } from "./chart-frame.mjs"
import { openNetwork } from "./network-mount.mjs"
import { layoutSpace, networkFit, networkPlot } from "./network-fit.mjs"
const nodeFill = "#267582"
const ribbonFill = "#c5d9d6"
const cursorStroke = "#16323d"
// How strongly a theme's category tints the ribbons that leave its group.
const ribbonTint = 0.4

function groupsOf(report, Path, fit, groupWidth) {
  const nodes = selectedNetworkScene(report)?.nodes
  if (!Array.isArray(nodes)) return []
  const groups = []
  for (const node of nodes) {
    const base = { id: node.id, label: node.label ?? node.id, value: node.value }
    if (node.shape === "circle" && Number.isFinite(node.x) && Number.isFinite(node.y) && Number.isFinite(node.r))
      groups.push({ ...base, shape: "circle", x: fit.x(node.x), y: fit.y(node.y), r: fit.length(node.r), path: null })
    else if (node.shape === "arc" && typeof node.path === "string" && Number.isFinite(node.x) && Number.isFinite(node.y))
      groups.push({ ...base, shape: "arc", x: fit.x(node.x), y: fit.y(node.y), r: groupWidth === undefined ? fit.marker(7.5) : fit.length(groupWidth / 2), path: fit.path(Path, node.path),
        startAngle: node.startAngle, endAngle: node.endAngle })
  }
  return groups
}

/** The middle of a ribbon, halfway along the curves that bound it. */
function waist(path, fit) {
  const curves = [...path.matchAll(/([-\d.]+),([-\d.]+)\s*Q([-\d.]+),([-\d.]+)\s+([-\d.]+),([-\d.]+)/g)].map(curve => curve.slice(1).map(Number))
  if (!curves.length) return
  const along = at => curves.reduce((sum, curve) => sum + curve[at] / 4 + curve[at + 2] / 2 + curve[at + 4] / 4, 0) / curves.length
  return { left: fit.x(along(0)), top: fit.y(along(1)), width: 0, height: 0 }
}

function ribbonsOf(report, Path, fit) {
  const edges = selectedNetworkScene(report)?.edges
  if (!Array.isArray(edges)) return []
  return edges.filter(edge => edge.shape === "ribbon" && typeof edge.path === "string")
    .map(edge => ({ id: edge.id, source: edge.source, target: edge.target, value: edge.value,
      direction: edge.direction, path: fit.path(Path, edge.path), box: waist(edge.path, fit),
      // One ribbon carries every link between two groups, in both directions.
      records: new Set((edge.records ?? [edge]).map(record => record.id)) }))
}

function commits(input) {
  if (Array.isArray(input)) return input.length > 0
  if (!input || typeof input !== "object") return false
  if (!Object.keys(input).some(key => key === "nodes" || key === "edges")) return true
  return (input.nodes?.length || 0) + (input.edges?.length || 0) > 0
}

export async function mountChord(container, request = {}, options = {}) {
  const [shared, own] = splitFrameRequest(request)
  const { nodes, edges, data, plot: stated, title = "Chord", description, animation, perspective,
    nodeLabels = options.nodeLabel !== undefined, padAngle, groupWidth, ...unknown } = own
  checkLabels(nodeLabels)
  if (Object.keys(unknown).length) throw TypeError("Unknown chord option " + Object.keys(unknown)[0])
  if (padAngle !== undefined && !(Number.isFinite(padAngle) && padAngle > 0 && padAngle < 2 * Math.PI))
    throw TypeError("Invalid chord padAngle")
  if (groupWidth !== undefined && !(Number.isFinite(groupWidth) && groupWidth > 0 && groupWidth < 165))
    throw TypeError("Invalid chord groupWidth")
  const { plot } = networkPlot(shared, stated)
  const { width, height } = plot
  const network = await openNetwork("chord", { kind: "chord", ...(padAngle !== undefined && { padAngle }),
    ...(groupWidth !== undefined && { groupWidth }) }, { nodes, edges, data }, shared, { ...options, animation: options.animation ?? animation }, plot)
  // A chord is a circle, so the layout keeps its shape and is centred.
  const fit = networkFit(layoutSpace, plot, "contain", network.frame.sizes(plot).point)
  let view
  let groups = []
  let ribbons = []
  function semantics(offset, limit) {
    const rows = groups.map(group => ({ id: group.id, cells: [group.label, group.value],
      shape: { kind: "point", x: group.x, y: group.y, radius: group.r } }))
    return readingPage({ component: "chord", frameType: "network", title, basis: "layout", scope: "node anchors",
      columns: ["Node", "Value"], width, height, revision: network.revision, ...network.place }, rows, offset, limit)
  }
  function contains(context, group, x, y) {
    if (group.shape === "circle") return (x - group.x) ** 2 + (y - group.y) ** 2 <= group.r ** 2
    const transform = context.getTransform()
    return context.isPointInPath(group.path, x * transform.a, y * transform.d)
  }
  function arc(context, index, look, emphasis) {
    const group = groups[index], style = look.style(index)
    const fill = style?.fill ?? look.series(index, nodeFill)
    interior(context, fill, style, style?.opacity ?? 1, 1, { top: 0, height })
    context.beginPath()
    if (group.shape === "circle") {
      if (traceDisk(context, group.x, group.y, group.r)) context.fill()
    } else context.fill(group.path)
    context.globalAlpha = 1
    if (!emphasis && style?.stroke && style.stroke !== "none") {
      context.save()
      context.strokeStyle = style.strokeFromMark ? look.series(index, nodeFill) : style.stroke
      context.globalAlpha = (style.opacity ?? 1) * (style.strokeOpacity ?? 1)
      context.lineWidth = style.strokeWidth ?? 1
      if (style.dash) context.setLineDash(style.dash)
      if (group.shape === "circle") context.stroke()
      else context.stroke(group.path)
      context.restore()
    }
    if (!emphasis) return
    context.strokeStyle = look.ink(emphasis === "selected" ? "selection" : "cursor", cursorStroke)
    context.lineWidth = emphasis === "selected" ? look.selection.strokeWidth : look.sizes.cursor
    if (group.shape === "circle") context.stroke()
    else context.stroke(group.path)
  }
  function ribbon(context, band, look, places) {
    // Under a theme a ribbon takes the color of the group it leaves.
    context.globalAlpha = look.themed ? ribbonTint : 1
    context.fillStyle = look.themed ? look.series(places.get(band.source) ?? 0, ribbonFill) : ribbonFill
    context.fill(band.path)
    context.globalAlpha = 1
  }
  function draw(context, cursor, { look }) {
    const places = new Map(groups.map((group, index) => [group.id, index]))
    for (const band of ribbons) ribbon(context, band, look, places)
    network.flow(context, look)
    for (const index of groups.keys()) arc(context, index, look, index === cursor && "cursor")
  }
  function emphasize(context, index, kind, look) {
    // The ribbons that touch the group come forward with it.
    const places = new Map(groups.map((group, place) => [group.id, place]))
    const id = groups[index].id
    for (const band of ribbons) if (band.source === id || band.target === id) ribbon(context, band, look, places)
    arc(context, index, look, kind)
  }
  const links = {
    hit(context, box) {
      const transform = context.getTransform()
      const band = ribbons.findLast(item => context.isPointInPath(item.path, box.left * transform.a, box.top * transform.d))
      if (!band) return
      const records = network.place.relationships(band.source).links.filter(link => band.records.has(link.id))
      if (!records.length) return
      const name = id => groups.find(group => group.id === id)?.label ?? id
      return { link: records[0], node: band.source, box,
        text: records.map(link => linkLabel(link, name) + " · " + link.value).join(" / ") }
    },
    read(link) {
      const box = ribbons.find(band => band.records.has(link.id))?.box
      const name = id => groups.find(group => group.id === id)?.label ?? id
      return box && { text: linkLabel(link, name) + " · " + link.value, box }
    },
    paint(context, link, look, cursor) {
      const band = ribbons.find(band => band.records.has(link.id))
      if (!band) return
      ribbon(context, band, look, new Map(groups.map((group, index) => [group.id, index])))
      context.strokeStyle = look.ink("cursor", cursorStroke)
      context.lineWidth = look.sizes.cursor
      context.stroke(band.path)
      if (groups[cursor]) arc(context, cursor, look, "cursor")
    }
  }
  function geometry(report) {
    groups = groupsOf(report, container.ownerDocument.defaultView.Path2D, fit, groupWidth)
    ribbons = ribbonsOf(report, container.ownerDocument.defaultView.Path2D, fit)
  }
  function present(report) {
    geometry(report)
    view.present(groups, groups.length + (groups.length === 1 ? " node" : " nodes"), {
      series: groups.map(group => ({ label: String(group.label), fill: nodeFill })),
      records: ruledRecords(network.frame, () => groups.map(group => ({ id: group.id, value: group.value,
        category: group.id, mark: "fill" })))
    }, network.source)
  }
  try {
    view = networkCanvasView(container, { name: "chord", nodeLabels, title, description, width, height, semantics, draw, emphasize,
      contains, frame: network.frame, relations: id => network.place.relationships?.(id), links })
    await network.prepareMotion(container, view, animation, perspective, {
      project: ([x, y]) => [fit.x(x), fit.y(y)],
      sample(scene) { geometry({ scene }); view.sample(groups) }
    })
    return network.handle(view, present, commits, {
      semanticScene: semantics, contributorFrame: () => network.transferFrame(groups),
      relations(id) { return network.owner.relations(id) }
    })
  } catch (error) {
    view?.dispose()
    network.dispose()
    throw error
  }
}
