import { contributors, distinct, fields, key, rows } from "@semiotic-experiment/host-core/core/author-data.js"
import { relationshipReader } from "./readings.mjs"

function checkParents(marks) {
  const byId = new Map(marks.map(m => [m.id, m]))
  const checked = new Set()
  for (const child of marks) {
    if (child.parent === undefined || checked.has(child)) continue
    const path = new Set()
    let at = child
    while (at.parent !== undefined && !checked.has(at)) {
      if (path.has(at)) throw RangeError("Cyclic mark parent for " + child.id)
      path.add(at)
      at = byId.get(at.parent)
      if (!at) throw RangeError("Unknown mark parent for " + child.id)
    }
    for (const item of path) checked.add(item)
  }
}

// A layout can split one record across ports or fold several into a region.
// Scene identity is separate from source identity. Linked charts always use
// the source members, never the order or the synthetic ID of a part.
export function networkScene(result, graph, request) {
  fields(result, ["marks", "background", "foreground"], "layout")
  for (const k of ["nodeMark", "edgeMark", "background", "foreground", "radius", "edgeWidth"]) {
    if (request[k] !== undefined) throw TypeError("A layout returning marks owns " + k)
  }
  const nodes = new Map(graph.nodes.map(n => [n.id, n]))
  const edges = new Map(graph.edges.map(e => [e.id, e]))
  const read = relationshipReader(graph, "network", true)
  const degrees = new Map()
  for (const { source, target } of graph.edges) {
    degrees.set(source, (degrees.get(source) ?? 0) + 1)
    if (target !== source) degrees.set(target, (degrees.get(target) ?? 0) + 1)
  }
  const sources = new Map(), seen = new Set()
  const marks = rows(result.marks, "layout.marks").map(m => {
    fields(m, ["id", "node", "edge", "label", "value", "members", "mark", "zIndex", "parent"], "layout.mark")
    const id = key(m.id, "mark.id")
    distinct(seen, id, "mark.id")
    if (m.node !== undefined && m.edge !== undefined) throw TypeError("Choose a node or edge for " + id)
    const kind = m.node !== undefined ? "node" : m.edge !== undefined ? "link" : "mark"
    const source = kind === "node" ? nodes.get(key(m.node, "mark.node")) :
      kind === "link" ? edges.get(key(m.edge, "mark.edge")) : undefined
    if (!source && kind !== "mark") throw RangeError("Unknown source for " + id)
    const label = m.label === undefined ? source?.label ?? id : key(m.label, "mark.label")
    const members = m.members === undefined ? source?.members ?? [] : contributors(m.members, "mark.members")
    const group = kind === "link" ? nodes.get(source.source).group : source?.group
    if (source) sources.set(id, kind + ":" + source.id)
    const degree = kind === "node" ? degrees.get(source.id) ?? 0 : null
    if (m.value !== undefined && !Number.isFinite(m.value)) throw RangeError("Invalid mark value for " + id)
    if (m.zIndex !== undefined && !Number.isSafeInteger(m.zIndex)) throw RangeError("Invalid zIndex for " + id)
    const value = m.value ?? source?.value ?? null
    const parent = m.parent === undefined ? undefined : key(m.parent, "mark.parent")
    return { id, kind, record: source, members, group, parent, zIndex: m.zIndex ?? 0, value: value ?? degree, cells: [label, value, degree], drawing: m.mark }
  })
  if (marks.some(m => m.parent !== undefined)) checkParents(marks)
  return {
    marks, columns: ["Reading", "Value", "Incident links"], axes: [],
    layers: result, relationships: id => sources.has(id) ? read(sources.get(id)) : undefined
  }
}
