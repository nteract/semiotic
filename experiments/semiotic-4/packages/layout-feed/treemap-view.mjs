import { selectedNetworkScene } from "./readings.mjs"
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
  let prior = new Set()
  function present(report, initial = false) {
    const drawn = leaves(report)
    if (report) revision = owner.measure("leaf-value").semanticScene().sourceRevision
    const ids = drawn.map(node => node.id)
    const seen = new Set(ids)
    const remove = [...prior].filter(id => !seen.has(id))
    prior = seen
    view.present({ revision, remove, order: ids, initial,
      upsert: drawn.map(node => ({ id: node.id, x: node.left, y: node.top, width: node.width, height: node.height,
        value: node.value, cells: [node.label ?? node.id, node.value],
        label: (node.label ?? node.id) + " · " + node.value })),
      summary: drawn.length + (drawn.length === 1 ? " leaf" : " leaves") })
  }
  try {
    view = createRectView(container, { title, description, animation, ...options, plot,
      columns: ["Node", "Leaf weight"] })
    present(owner.snapshot(), true)
    await view.animation?.ready
    return {
      get animation() { return view.animation },
      get presentationError() { return view.presentationError },
      semanticScene(offset, limit) { return owner.measure("leaf-value").semanticScene(offset, limit) },
      push(input) {
        const report = owner.push(input)
        const next = report ? owner.measure("leaf-value").semanticScene().sourceRevision : revision
        if (next === revision) view.present({ revision, sourceChanged: false })
        else present(report)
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
