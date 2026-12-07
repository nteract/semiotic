import { readingPage, readRelations, selectedNetworkScene } from "./readings.mjs"
import { createNetworkChart } from "./index.mjs"
import { networkCanvasView } from "./network-canvas-view.mjs"

const width = 600
const height = 400
const nodeFill = "#267582"
const ribbonFill = "#c5d9d6"
const cursorStroke = "#16323d"

function groupsOf(report, Path) {
  const nodes = selectedNetworkScene(report)?.nodes
  if (!Array.isArray(nodes)) return []
  const groups = []
  for (const node of nodes) {
    const base = { id: node.id, label: node.label ?? node.id, value: node.value }
    if (node.shape === "circle" && Number.isFinite(node.x) && Number.isFinite(node.y) && Number.isFinite(node.r))
      groups.push({ ...base, shape: "circle", x: node.x, y: node.y, r: node.r, path: null })
    else if (node.shape === "arc" && typeof node.path === "string" && Number.isFinite(node.x) && Number.isFinite(node.y))
      groups.push({ ...base, shape: "arc", x: node.x, y: node.y, r: 7.5, path: new Path(node.path),
        startAngle: node.startAngle, endAngle: node.endAngle })
  }
  return groups
}

function ribbonsOf(report, Path) {
  const edges = selectedNetworkScene(report)?.edges
  if (!Array.isArray(edges)) return []
  return edges.filter(edge => edge.shape === "ribbon" && typeof edge.path === "string")
    .map(edge => ({ id: edge.id, source: edge.source, target: edge.target, value: edge.value,
      direction: edge.direction, path: new Path(edge.path) }))
}

function commits(input) {
  if (Array.isArray(input)) return input.length > 0
  if (!input || typeof input !== "object") return false
  if (!Object.keys(input).some(key => key === "nodes" || key === "edges")) return true
  return (input.nodes?.length || 0) + (input.edges?.length || 0) > 0
}

export async function mountChord(container, request = {}, options = {}) {
  const { nodes, edges, data, title = "Chord", description, animation, ...unknown } = request
  if (Object.keys(unknown).length) throw TypeError("Unknown chord option " + Object.keys(unknown)[0])
  if (animation !== undefined && animation !== false) throw TypeError("This mount supports immediate updates only")
  const owner = await createNetworkChart({ kind: "chord",
    ...(nodes !== undefined && { nodes }), ...(edges !== undefined && { edges }),
    ...(data !== undefined && { data }) }, { source: options.source })
  let view
  let revision = 0
  let groups = []
  let ribbons = []
  function semantics(offset, limit) {
    const rows = groups.map(group => ({ id: group.id, cells: [group.label, group.value],
      shape: { kind: "point", x: group.x, y: group.y, radius: group.r } }))
    return readingPage({ component: "chord", frameType: "network", title, basis: "layout", scope: "node anchors",
      columns: ["Node", "Value"], width, height, revision }, rows, offset, limit)
  }
  function contains(context, group, x, y) {
    if (group.shape === "circle") return (x - group.x) ** 2 + (y - group.y) ** 2 <= group.r ** 2
    const transform = context.getTransform()
    return context.isPointInPath(group.path, x * transform.a, y * transform.d)
  }
  function draw(context, cursor) {
    context.fillStyle = ribbonFill
    for (const ribbon of ribbons) context.fill(ribbon.path)
    for (const [index, group] of groups.entries()) {
      context.beginPath()
      context.fillStyle = nodeFill
      if (group.shape === "circle") {
        context.arc(group.x, group.y, group.r, 0, Math.PI * 2)
        context.fill()
      } else context.fill(group.path)
      if (index === cursor) {
        context.strokeStyle = cursorStroke
        context.lineWidth = 2
        if (group.shape === "circle") context.stroke()
        else context.stroke(group.path)
      }
    }
  }
  function present(report) {
    groups = groupsOf(report, container.ownerDocument.defaultView.Path2D)
    ribbons = ribbonsOf(report, container.ownerDocument.defaultView.Path2D)
    view.present(groups, groups.length + (groups.length === 1 ? " node" : " nodes"))
  }
  try {
    view = networkCanvasView(container, { name: "chord", title, description, width, height, semantics, draw, contains })
    present(owner.snapshot())
    return {
      semanticScene: semantics,
      relations(id) { return readRelations(owner.snapshot(), id, revision) },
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
    owner.dispose()
    throw error
  }
}
