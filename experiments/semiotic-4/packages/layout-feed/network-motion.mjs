import { networkMarks } from "./animation.mjs"

// Only M, L, C, H, V and Q paths from the network solver use this
// interpolator. Chord arcs have flags and move in angle space instead.
const coordinate = /-?(?:\d*\.)?\d+(?:e[+-]?\d+)?/gi
const lerp = (a, b, t) => a + (b - a) * t
const polar = (r, angle) => [300 + r * Math.cos(angle), 200 + r * Math.sin(angle)]
const arc = (r, a, b, clockwise) =>
  "A" + r + "," + r + " 0 " + Number(Math.abs(b - a) > Math.PI) + " " + clockwise + " " + polar(r, b)

function group(a, b, t, inner) {
  const startAngle = lerp(a.startAngle, b.startAngle, t)
  const endAngle = lerp(a.endAngle, b.endAngle, t)
  const radius = Math.hypot(b.x - 300, b.y - 200)
  const [x, y] = polar(radius, (startAngle + endAngle) / 2)
  const path = "M" + polar(165, startAngle) + " " + arc(165, startAngle, endAngle, 1) +
    " L" + polar(inner, endAngle) + " " + arc(inner, endAngle, startAngle, 0) + " Z"
  return { ...b, x, y, startAngle, endAngle, path }
}

function ribbon(a, b, t) {
  const ports = b.ports.map((v, i) => lerp(a.ports[i], v, t))
  const [u, v, w, z] = ports, r = b.innerRadius
  let path = "M" + polar(r, u) + " " + arc(r, u, v, 1) + " Q300,200 " + polar(r, w)
  if (b.source !== b.target) path += " " + arc(r, w, z, 1) + " Q300,200 " + polar(r, u)
  return { ...b, ports, path: path + " Z" }
}

function paired(before, after, key) {
  if (before.length !== after.length) return
  const byId = new Map(before.map(item => [key(item), item]))
  const result = after.map(item => byId.get(key(item)))
  if (byId.size === before.length && result.every(Boolean)) return result
}

// A coherent frame has the destination's order, record identities and
// topology. Move every control and port with the same scalar as its nodes.
function transition(a, b, chart) {
  if (!a || !b) return
  const nodes = paired(a.nodes, b.nodes, n => JSON.stringify([n.id, n.parent, n.shape]))
  const edges = paired(a.edges, b.edges, e => JSON.stringify([e.source, e.target, e.part,
    // Hierarchy IDs include transient row indices. Parent and child
    // uniquely identify a tree branch even after a sibling reorder.
    chart === "tree" ? null : [e.id, e.records?.map(r => [r.id, r.source, r.target])],
    e.ports ? "arc" : e.path.replace(coordinate, "_")]))
  if (!nodes || !edges) return
  if (chart === "chord" && (edges.some(e => !e.ports) || nodes.some((n, i) => n.id !== a.nodes[i].id))) return
  const controls = edges.map(e => e.path.match(coordinate).map(Number))
  const inner = edges[0]?.innerRadius
  return t => {
    if (t >= 1) return b
    const mix = (old, next, fields) => {
      const out = { ...next }
      for (const key of fields) if (typeof next[key] === "number") out[key] = lerp(old[key], next[key], t)
      return out
    }
    return {
      ...mix(a, b, ["width", "height"]),
      nodes: b.nodes.map((node, i) => node.shape === "arc" ? group(nodes[i], node, t, inner)
        : mix(nodes[i], node, ["x", "y", "r", "left", "top", "width", "height"])),
      edges: b.edges.map((edge, i) => {
        if (edge.ports) return ribbon(edges[i], edge, t)
        let k = 0
        const path = edge.path.replace(coordinate, v => String(lerp(controls[i][k++], Number(v), t)))
        return { ...mix(edges[i], edge, ["width"]), path }
      })
    }
  }
}

function paths(scene, chart, project) {
  if (!scene) return []
  // Process links follow inventory ports, not the legacy lane centers.
  if (chart === "process") scene = { ...scene, edges: scene.edges.map((edge, i) => {
    const { left, right, from, to } = scene.inventory.links[i]
    const dx = (right - left) / 3
    return { ...edge, motionCurve: "cubic", motionPath: [[left, from], [left + dx, from], [right - dx, to], [right, to]] }
  }) }
  return networkMarks({ scene }).filter(m => m.kind === "path").map(mark => {
    let path = mark.path.map(project)
    if (chart === "sankey" && path.length === 2) {
      const [[x, y], [u, v]] = mark.path, mid = (x + u) / 2
      path = [path[0], project([mid, y]), project([mid, v]), path[1]]
      mark.pathCurve = "cubic"
    }
    return { ...mark, x: path[0][0], y: path[0][1], path }
  })
}

export function networkMotion(chart, read, { sample, project }, spec) {
  let current
  return {
    flow: !!project,
    capture() { return current },
    commit(before) {
      current = read()
      const at = before && sample && transition(before, current, chart)
      if (at) return t => sample(current = at(t))
    },
    paths() { return spec.flow && project ? paths(current, chart, project) : [] }
  }
}
