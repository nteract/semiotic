import { selectedNetworkScene } from "./readings.mjs"
import { measurePage, treemapLeafMeasure } from "./measures.mjs"
import { createNetworkChart } from "./index.mjs"
import { createRectView } from "./rect-view.mjs"

const plot = { width: 600, height: 400 }

function leaves(report) {
  const nodes = selectedNetworkScene(report)?.nodes
  if (!Array.isArray(nodes)) return []
  const parents = new Set(nodes.map(node => node.parent))
  return nodes.filter(node => !parents.has(node.id))
}

export async function mountTreemap(container, request = {}, options = {}) {
  const { nodes, data, title = "Treemap", description, animation, ...unknown } = request
  if (Object.keys(unknown).length) throw TypeError("Unknown treemap option " + Object.keys(unknown)[0])
  const owner = await createNetworkChart({ kind: "treemap",
    ...(nodes !== undefined && { nodes }), ...(data !== undefined && { data }) }, { source: options.source })
  let view
  let revision = 0
  const reading = { kind: "treemap", ...plot }
  function semantics(offset, limit) {
    return measurePage(owner.snapshot(), reading, treemapLeafMeasure, revision, offset, limit)
  }
  let prior = new Set()
  function present(report, initial = false) {
    const drawn = leaves(report)
    const ids = drawn.map(node => node.id)
    const seen = new Set(ids)
    const remove = [...prior].filter(id => !seen.has(id))
    prior = seen
    view.present({ revision, remove, order: ids, initial,
      upsert: drawn.map(node => ({ id: node.id, x: node.left, y: node.top, width: node.width, height: node.height,
        fill: "#267582", value: node.value, cells: [node.label ?? node.id, node.value],
        label: (node.label ?? node.id) + " · " + node.value })),
      summary: drawn.length + (drawn.length === 1 ? " leaf" : " leaves") })
  }
  try {
    view = createRectView(container, { title, description, animation, ...options, semantics, viewport: { ...plot, plot: { x: 0, y: 0, ...plot } },
      columns: ["Node", "Leaf weight"] })
    present(owner.snapshot(), true)
    await view.animation?.ready
    return {
      get animation() { return view.animation },
      get presentationError() { return view.presentationError },
      semanticScene: semantics,
      push(input) {
        const report = owner.push(input)
        if (Array.isArray(input) && !input.length) view.present({ revision, sourceChanged: false })
        else { revision++; present(report) }
        return report
      },
      snapshot: owner.snapshot,
      dispose() { view.dispose(); owner.dispose() }
    }
  } catch (error) {
    view?.dispose()
    owner.dispose()
    throw error
  }
}
