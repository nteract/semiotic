import { readingPage, selectedNetworkScene } from "./readings.mjs"
import { createNetworkChart } from "./index.mjs"
import { networkCanvasView } from "./network-canvas-view.mjs"

const nodeFill = "#267582"
const linkStroke = "#829da1"
const cursorStroke = "#16323d"
const linePath = /^M (-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?) L (-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)$/

function sceneOf(report) {
  return selectedNetworkScene(report)
}

function nodesOf(scene) {
  if (!Array.isArray(scene?.nodes)) return []
  return scene.nodes.filter(node => node.shape === "rect" && [node.left, node.top, node.width, node.height].every(Number.isFinite))
    .map(node => ({
      id: "node:" + node.id, label: node.label ?? node.id, value: node.value, kind: "node",
      x: node.left + node.width / 2, y: node.top + node.height / 2,
      box: { left: node.left, top: node.top, width: node.width, height: node.height }
    }))
}

function linksOf(scene) {
  if (!Array.isArray(scene?.edges)) return []
  const links = []
  for (const edge of scene.edges) {
    if (edge.shape !== "line" || edge.side != null || edge.fade != null || edge.part != null) continue
    const match = typeof edge.path === "string" ? linePath.exec(edge.path) : null
    if (!match || !Number.isFinite(edge.width)) continue
    const x1 = Number(match[1]), y1 = Number(match[2]), x2 = Number(match[3]), y2 = Number(match[4])
    const half = edge.width / 2
    const x = (x1 + x2) / 2, y = (y1 + y2) / 2
    links.push({
      id: "link:" + edge.id, source: edge.source, target: edge.target, value: edge.value, kind: "link", width: edge.width,
      label: edge.id + " · " + edge.source + " → " + edge.target,
      x1, y1, x2, y2, x, y,
      box: { left: x - half, top: y - half, width: edge.width, height: edge.width }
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
  const { nodes, edges, data, title = "Sankey", description, animation, ...unknown } = request
  if (Object.keys(unknown).length) throw TypeError("Unknown sankey option " + Object.keys(unknown)[0])
  if (animation !== undefined && animation !== false) throw TypeError("This mount supports immediate updates only")
  let owner
  let view
  let revision = 0
  let width = 600
  let height = 400
  let drawn = []
  function semantics(offset, limit) {
    const rows = drawn.map(mark => ({ id: mark.id, cells: [mark.label, mark.value],
      shape: { kind: "rect", x: mark.box.left, y: mark.box.top, width: mark.box.width, height: mark.box.height } }))
    return readingPage({ component: "sankey", frameType: "network", title, basis: "layout", scope: "forward flows",
      columns: ["Mark", "Value"], width, height, revision }, rows, offset, limit)
  }
  function contains(_context, mark, x, y) {
    if (mark.kind === "node") {
      const box = mark.box
      return x >= box.left && x <= box.left + box.width && y >= box.top && y <= box.top + box.height
    }
    return distance(x, y, mark.x1, mark.y1, mark.x2, mark.y2) <= mark.width / 2
  }
  function draw(context, cursor) {
    context.lineCap = "butt"
    for (const [index, mark] of drawn.entries()) {
      if (mark.kind !== "link") continue
      context.beginPath()
      context.moveTo(mark.x1, mark.y1)
      context.lineTo(mark.x2, mark.y2)
      context.strokeStyle = index === cursor ? cursorStroke : linkStroke
      context.lineWidth = mark.width
      context.stroke()
    }
    for (const [index, mark] of drawn.entries()) {
      if (mark.kind !== "node") continue
      context.fillStyle = nodeFill
      context.fillRect(mark.box.left, mark.box.top, mark.box.width, mark.box.height)
      if (index === cursor) {
        context.strokeStyle = cursorStroke
        context.lineWidth = 2
        context.strokeRect(mark.box.left, mark.box.top, mark.box.width, mark.box.height)
      }
    }
  }
  function present(report) {
    const scene = sceneOf(report)
    if (Number.isFinite(scene?.width)) width = scene.width
    if (Number.isFinite(scene?.height)) height = scene.height
    view?.resize(width, height)
    const nodesDrawn = nodesOf(scene)
    const links = linksOf(scene)
    drawn = [...links, ...nodesDrawn]
    const nodeText = nodesDrawn.length + (nodesDrawn.length === 1 ? " node" : " nodes")
    const linkText = links.length + (links.length === 1 ? " link" : " links")
    view.present(drawn, nodeText + ", " + linkText)
  }
  try {
    owner = await createNetworkChart({ kind: "sankey",
      ...(nodes !== undefined && { nodes }), ...(edges !== undefined && { edges }),
      ...(data !== undefined && { data }) }, { source: options.source })
    const scene = sceneOf(owner.snapshot())
    if (Number.isFinite(scene?.width)) width = scene.width
    if (Number.isFinite(scene?.height)) height = scene.height
    view = networkCanvasView(container, {
      name: "sankey", title, description, width, height, semantics, draw, contains, columns: ["Mark", "Value"]
    })
    present(owner.snapshot())
    return {
      semanticScene: semantics,
      push(input) {
        const report = owner.push(input)
        if (!commits(input)) return report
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
    owner?.dispose()
    throw error
  }
}
