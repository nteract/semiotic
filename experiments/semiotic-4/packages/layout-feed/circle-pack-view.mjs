import { checkLabels, depthColors } from "./network-labels.mjs"
import { readingPage, selectedNetworkScene } from "./readings.mjs"
import { networkCanvasView } from "./network-canvas-view.mjs"
import { paintStyled, ruledRecords, splitFrameRequest, strokeEmphasis, traceDisk } from "./chart-frame.mjs"
import { openNetwork } from "./network-mount.mjs"
import { layoutSpace, networkFit, networkPlot } from "./network-fit.mjs"
import { parentLinks } from "./parent-links.mjs"
const parentFill = "#c5d9d6"
const leafFill = "#267582"
const cursorStroke = "#16323d"

function disksOf(report, fit) {
  const nodes = selectedNetworkScene(report)?.nodes
  if (!Array.isArray(nodes)) return []
  // A packed disk's radius is part of the packing, so it scales with the layout and has no floor.
  return nodes.filter(node => node.shape === "circle" && Number.isFinite(node.x) && Number.isFinite(node.y) && Number.isFinite(node.r))
    .map(node => ({ id: node.id, label: node.label ?? node.id, value: node.value, parent: node.parent ?? null,
      x: fit.x(node.x), y: fit.y(node.y), r: fit.length(node.r) }))
}

export async function mountCirclePack(container, request = {}, options = {}) {
  const [shared, own] = splitFrameRequest(request)
  const { nodes, data, plot: stated, title = "Circle pack", description, animation, perspective,
    nodeLabels = options.nodeLabel !== undefined, colorByDepth = false, ...unknown } = own
  checkLabels(nodeLabels, colorByDepth)
  if (Object.keys(unknown).length) throw TypeError("Unknown circle pack option " + Object.keys(unknown)[0])
  const { plot } = networkPlot(shared, stated)
  const { width, height } = plot
  const network = await openNetwork("circle-pack", { kind: "circlepack" }, { nodes, data }, shared, options, plot)
  const fit = networkFit(layoutSpace, plot, "contain", network.frame.sizes(plot).point)
  let view, depth
  let disks = []
  const parents = () => new Set(disks.map(disk => disk.parent))
  function semantics(offset, limit) {
    const rows = disks.map(disk => ({ id: disk.id, cells: [disk.label, disk.value],
      shape: { kind: "point", x: disk.x, y: disk.y, radius: disk.r } }))
    return readingPage({ component: "circlepack", frameType: "network", title, basis: "layout", scope: "node anchors",
      columns: ["Node", "Value"], width, height, revision: network.revision, ...network.place }, rows, offset, limit)
  }
  function paint(context, index, look, enclosing, emphasis) {
    const disk = disks[index]
    context.beginPath()
    if (!traceDisk(context, disk.x, disk.y, disk.r)) return
    // A disk that holds others steps back behind the leaves it holds.
    paintStyled(context, depth?.(disk.id, look) ?? (enclosing.has(disk.id) ? look.ink("grid", parentFill) : look.series(0, leafFill)), look.style(index), { top: disk.y - disk.r, height: 2 * disk.r })
    if (emphasis) strokeEmphasis(context, look, emphasis, cursorStroke)
  }
  function draw(context, cursor, { look }) {
    const enclosing = parents()
    for (const index of disks.keys()) paint(context, index, look, enclosing, index === cursor && "cursor")
  }
  function outline(context, index, look) {
    const disk = disks[index]
    context.beginPath()
    if (traceDisk(context, disk.x, disk.y, disk.r)) strokeEmphasis(context, look, "cursor", cursorStroke)
  }
  function emphasize(context, index, kind, look) {
    const enclosing = parents()
    // Filling the disk under the cursor would hide a selected one inside it.
    if (kind === "cursor" && enclosing.has(disks[index].id)) return outline(context, index, look)
    paint(context, index, look, enclosing, kind)
    // The disks inside the one emphasized stay in front of it.
    const inside = new Set([disks[index].id])
    for (const [later, disk] of disks.entries()) {
      if (later <= index || !inside.has(disk.parent)) continue
      inside.add(disk.id)
      paint(context, later, look, enclosing, false)
    }
  }
  const family = parentLinks({ drawn: () => disks, relationships: id => network.place.relationships?.(id) })
  function present(report) {
    disks = disksOf(report, fit)
    if (colorByDepth) depth = depthColors(disks)
    view.present(disks, disks.length + (disks.length === 1 ? " disk" : " disks"), {
      series: [{ label: title, fill: leafFill }],
      records: ruledRecords(network.frame, () => disks.map(disk => ({ id: disk.id, value: disk.value,
        category: disk.parent ?? undefined, mark: "fill" })))
    }, network.source)
  }
  try {
    view = networkCanvasView(container, { name: "circlePack", nodeLabels, title, description, width, height, semantics, draw, emphasize,
      frame: network.frame, relations: family.relations, links: { read: family.read, paint(context, link, look, cursor) {
        // The two disks are one inside the other. Outline the one the cursor is not on.
        const other = disks.findIndex(disk => disk.id === (disks[cursor]?.id === link.source ? link.target : link.source))
        if (other >= 0) outline(context, other, look)
      } } })
    await network.prepareMotion(container, view, animation, perspective)
    return network.handle(view, present, input => !(Array.isArray(input) && !input.length), { semanticScene: semantics })
  } catch (error) {
    view?.dispose()
    network.dispose()
    throw error
  }
}
