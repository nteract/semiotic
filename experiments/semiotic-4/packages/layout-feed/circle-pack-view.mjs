import { readingPage, selectedNetworkScene } from "./readings.mjs"
import { createNetworkChart } from "./index.mjs"
import { networkCanvasView } from "./network-canvas-view.mjs"

const width = 600
const height = 400
const parentFill = "#c5d9d6"
const leafFill = "#267582"
const cursorStroke = "#16323d"

function disksOf(report) {
  const nodes = selectedNetworkScene(report)?.nodes
  if (!Array.isArray(nodes)) return []
  return nodes.filter(node => node.shape === "circle" && Number.isFinite(node.x) && Number.isFinite(node.y) && Number.isFinite(node.r))
    .map(node => ({ id: node.id, label: node.label ?? node.id, value: node.value, parent: node.parent ?? null,
      x: node.x, y: node.y, r: node.r }))
}

export async function mountCirclePack(container, request = {}, options = {}) {
  const { nodes, data, title = "Circle pack", description, animation, ...unknown } = request
  if (Object.keys(unknown).length) throw TypeError("Unknown circle pack option " + Object.keys(unknown)[0])
  if (animation !== undefined && animation !== false) throw TypeError("This mount supports immediate updates only")
  const owner = await createNetworkChart({ kind: "circlepack",
    ...(nodes !== undefined && { nodes }), ...(data !== undefined && { data }) }, { source: options.source })
  let view
  let revision = 0
  let disks = []
  const parents = () => new Set(disks.map(disk => disk.parent))
  function semantics(offset, limit) {
    const rows = disks.map(disk => ({ id: disk.id, cells: [disk.label, disk.value],
      shape: { kind: "point", x: disk.x, y: disk.y, radius: disk.r } }))
    return readingPage({ component: "circlepack", frameType: "network", title, basis: "layout", scope: "node anchors",
      columns: ["Node", "Value"], width, height, revision }, rows, offset, limit)
  }
  function draw(context, cursor) {
    const enclosing = parents()
    for (const [index, disk] of disks.entries()) {
      context.beginPath()
      context.arc(disk.x, disk.y, disk.r, 0, Math.PI * 2)
      context.fillStyle = enclosing.has(disk.id) ? parentFill : leafFill
      context.fill()
      if (index === cursor) {
        context.strokeStyle = cursorStroke
        context.lineWidth = 2
        context.stroke()
      }
    }
  }
  function present(report) {
    disks = disksOf(report)
    view.present(disks, disks.length + (disks.length === 1 ? " disk" : " disks"))
  }
  try {
    view = networkCanvasView(container, { name: "circlePack", title, description, width, height, semantics, draw })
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
