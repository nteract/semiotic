import { projectedMarks } from "./geo-camera.mjs"
import { fields } from "./geo-data.mjs"

export function customLayout(layout, config) {
  if (layout === "identity") return
  if (typeof layout === "function") return { layout, config: structuredClone(config) }
  fields(layout, ["nodes"], "geographic layout")
  if (!Array.isArray(layout.nodes) || layout.nodes.length > 65536)
    throw TypeError("Expected a geographic layout function, identity or { nodes }")
  for (const node of layout.nodes) {
    const geometry = node?.shape === "point" ? ["x", "y", "radius"] :
      node?.shape === "path" ? ["points", "stroke"] : ["rings"]
    fields(node, ["id", "shape", ...geometry], "geographic node")
  }
  // Copy once. Fixed pixel layouts do not need a fresh copy of every
  // geographic row and projected vertex for each camera change.
  return { fixed: structuredClone(layout) }
}

// A custom layout owns the ink. Identity, measured values and navigation
// stay with the source. Nothing from a callback is retained by reference.
export function layoutGeo({ layout, config, fixed }, data, marks, dimensions, view, lens) {
  const result = fixed ?? layout({
    ...structuredClone({ ...data, nodes: marks, dimensions, view, config }),
    scales: { project: lens.project, invert: lens.invert }
  })
  if (!Array.isArray(result?.nodes) || result.nodes.length > 65536)
    throw TypeError("Expected a synchronous map layout with up to 65536 nodes")
  const output = projectedMarks(dimensions)
  const ids = new Map()
  for (const layer of ["points", "lines", "areas"]) for (const { id } of data[layer]) ids.set(id, layer)

  let vertices = 0
  function position(p) {
    if (++vertices > 262144) throw RangeError("Too many custom map vertices")
    if (!Array.isArray(p) || p.length !== 2 || ![p[0], p[1]].every(v => Number.isFinite(v) && Math.abs(v) <= 2 ** 32))
      throw RangeError("Expected finite plot coordinates")
    return [p[0], p[1]]
  }
  function path(points, min) {
    if (!Array.isArray(points) || points.length < min || points.length > 262144 - vertices)
      throw RangeError("Invalid custom map path")
    return Array.from(points, position)
  }
  function size(value) {
    if (!Number.isFinite(value) || value <= 0 || value > 16384) throw RangeError("Invalid custom map size")
    return value
  }
  for (const [index, node] of result.nodes.entries()) {
    const { id, shape } = node
    const layer = ids.get(id)
    if (!layer) throw RangeError("Unknown geographic reading for custom layout")
    const base = { id, shape, key: [id, String(index)] }
    if (shape === "point") {
      output.point({ ...base, role: "symbol" }, position([node.x, node.y]), size(node.radius))
    } else if (shape === "path") {
      const role = layer === "lines" ? "route" : "leader"
      output.line({ ...base, role }, path(node.points, 2), size(node.stroke))
    } else if (shape === "polygon") {
      if (!Array.isArray(node.rings) || !node.rings.length || node.rings.length * 3 > 262144 - vertices)
        throw RangeError("Invalid custom map polygon")
      output.polygon({ ...base, role: "region" }, Array.from(node.rings, ring => path(ring, 3)))
    } else throw TypeError("Expected a point, path or polygon for a custom map")
  }
  return output.marks
}
