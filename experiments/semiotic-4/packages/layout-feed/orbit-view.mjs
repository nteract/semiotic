import { readingPage, selectedNetworkScene } from "./readings.mjs"
import { createNetworkChart } from "./index.mjs"
import { networkCanvasView } from "./network-canvas-view.mjs"

const width = 600
const height = 400
const nodeFill = "#267582"
const edgeStroke = "#829da1"
const cursorStroke = "#16323d"
const linePath = /^M(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?) L(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/

function nodesOf(report) {
  const nodes = selectedNetworkScene(report)?.nodes
  if (!Array.isArray(nodes)) return []
  return nodes.filter(node => node.shape === "circle" && Number.isFinite(node.x) && Number.isFinite(node.y) && Number.isFinite(node.r))
    .map(node => ({ id: node.id, label: node.label ?? node.id, value: node.value, parent: node.parent ?? null,
      x: node.x, y: node.y, r: node.r }))
}

function edgesOf(report) {
  const edges = selectedNetworkScene(report)?.edges
  if (!Array.isArray(edges)) return []
  const lines = []
  for (const edge of edges) {
    const match = typeof edge.path === "string" ? linePath.exec(edge.path) : null
    if (!match || edge.shape !== "line") continue
    lines.push({ id: edge.id, source: edge.source, target: edge.target,
      x1: Number(match[1]), y1: Number(match[2]), x2: Number(match[3]), y2: Number(match[4]) })
  }
  return lines
}

function ringsOf(report) {
  const guides = selectedNetworkScene(report)?.guides
  if (!Array.isArray(guides)) return []
  return guides.filter(guide => guide.kind === "ring" && Number.isFinite(guide.x) && Number.isFinite(guide.y) && Number.isFinite(guide.r))
    .map(guide => ({ parent: guide.parent ?? null, x: guide.x, y: guide.y, r: guide.r }))
}

export async function mountOrbit(container, request = {}, options = {}) {
  const { nodes, data, title = "Orbit", description, animation, ...unknown } = request
  if (Object.keys(unknown).length) throw TypeError("Unknown orbit option " + Object.keys(unknown)[0])
  if (animation !== undefined && animation !== false) throw TypeError("This mount supports immediate updates only")
  const owner = await createNetworkChart({ kind: "orbit",
    ...(nodes !== undefined && { nodes }), ...(data !== undefined && { data }) }, { source: options.source })
  let view
  let revision = 0
  let nodesDrawn = []
  let edges = []
  let rings = []
  function semantics(offset, limit) {
    const rows = nodesDrawn.map(node => ({ id: node.id, cells: [node.label, node.value],
      shape: { kind: "point", x: node.x, y: node.y, radius: node.r } }))
    return readingPage({ component: "orbit", frameType: "network", title, basis: "layout", scope: "node anchors",
      columns: ["Node", "Value"], width, height, revision }, rows, offset, limit)
  }
  function draw(context, cursor) {
    context.strokeStyle = edgeStroke
    context.lineWidth = 2
    for (const ring of rings) {
      context.beginPath()
      context.arc(ring.x, ring.y, ring.r, 0, Math.PI * 2)
      context.stroke()
    }
    for (const edge of edges) {
      context.beginPath()
      context.moveTo(edge.x1, edge.y1)
      context.lineTo(edge.x2, edge.y2)
      context.stroke()
    }
    for (const [index, node] of nodesDrawn.entries()) {
      context.beginPath()
      context.arc(node.x, node.y, node.r, 0, Math.PI * 2)
      context.fillStyle = nodeFill
      context.fill()
      if (index === cursor) {
        context.strokeStyle = cursorStroke
        context.lineWidth = 2
        context.stroke()
        context.strokeStyle = edgeStroke
        context.lineWidth = 2
      }
    }
  }
  function present(report) {
    nodesDrawn = nodesOf(report)
    edges = edgesOf(report)
    rings = ringsOf(report)
    view.present(nodesDrawn, nodesDrawn.length + (nodesDrawn.length === 1 ? " node" : " nodes"))
  }
  try {
    view = networkCanvasView(container, { name: "orbit", title, description, width, height, semantics, draw })
    present(owner.snapshot())
    return {
      semanticScene: semantics,
      push(input) {
        const report = owner.push(input)
        if (Array.isArray(input) && !input.length) return report
        revision++
        present(report)
        return report
      },
      snapshot: owner.snapshot,
      dispose() {
        view.dispose()
        owner.dispose()
      }
    }
  } catch (error) {
    view?.dispose()
    owner.dispose()
    throw error
  }
}
