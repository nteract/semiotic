import { contributors, distinct, fields, key, reader, records, rows, sizeReader } from "@semiotic-experiment/host-core/core/author-data.js"
import { networkScene } from "./network-scene.mjs"
import { positions } from "./positions.mjs"
import { encode, loadEngine } from "./engine.mjs"
import { networkFit } from "./network-fit.mjs"
import { relationshipReader, selectedNetworkScene } from "./readings.mjs"

export const networkOptions = ["source", "target", "value", "edgeId", "edgeLabel", "edgeMembers", "edgeWidth",
  "layout", "directed", "nodeLabels", "nodeMark", "edgeMark", "goals", "zoomable", "draggable", "simulation", "pins", "perspective"]

export function graph(batch = {}) {
  fields(batch, ["nodes", "edges"], "data")
  return { nodes: rows(batch.nodes === undefined ? [] : batch.nodes, "nodes"), edges: rows(batch.edges === undefined ? [] : batch.edges, "edges") }
}

function graphRows(data, request) {
  if (request.simulation && (data.nodes.length > 256 || data.edges.length > 2048))
    throw RangeError("Simulation supports up to 256 nodes and 2048 edges")
  const nodes = records(data.nodes, request)
  const byId = new Map(nodes.map(n => [n.id, n]))
  const incident = new Map(nodes.map(n => [n.id, new Set()]))
  const source = reader(request.source, "source", "source")
  const target = reader(request.target, "target", "target")
  const read = name => request[name] === undefined ? undefined : reader(request[name], name)
  const edgeId = read("edgeId"), amount = read("value"), label = read("edgeLabel"), members = read("edgeMembers")
  const seen = new Set()
  const edges = data.edges.map((datum, index) => {
    const from = key(source(datum, index), "source at edge " + index)
    const to = key(target(datum, index), "target at edge " + index)
    const id = edgeId ? edgeId(datum, index) : Object.hasOwn(datum, "id") ? datum.id : JSON.stringify([from, to])
    const name = key(id, "edgeId at edge " + index)
    distinct(seen, name, "edgeId (supply unique IDs for parallel links)")
    for (const endpoint of [from, to]) {
      if (!byId.has(endpoint)) throw RangeError("Unknown endpoint " + endpoint + " on edge " + name)
    }
    const value = amount ? amount(datum, index) : Object.hasOwn(datum, "value") ? datum.value : 1
    if (!Number.isFinite(value)) throw RangeError("Invalid value on edge " + name)
    const ids = members ? contributors(members(datum, index), "edgeMembers") : [id]
    for (const record of ids) {
      incident.get(from).add(record)
      incident.get(to).add(record)
    }
    const text = label ? key(label(datum, index), "edgeLabel") :
      Object.hasOwn(datum, "label") ? key(datum.label, "edgeLabel") : undefined
    return { index, id: name, source: from, target: to, value, datum, members: ids,
      label: (text ? text + " · " : "") + byId.get(from).label + " → " + byId.get(to).label }
  })
  for (const node of nodes) {
    if (request.members === undefined) node.members = [...incident.get(node.id)]
  }
  return { nodes, edges }
}

// The ordinary path takes positions. A recipe that owns all geometry
// can supply its own readings after the same accessor and membership pass.
export async function networkPlacement(request, source) {
  const { layout = "force", x, y, goals } = request
  const native = ["force", "radial", "arc"].includes(layout)
  if (request.directed !== undefined && typeof request.directed !== "boolean") throw TypeError("Expected directed to be a boolean")
  if (request.directed && (!native || request.edgeMark)) throw TypeError("directed requires built-in network links")
  if (request.nodeLabels !== undefined && typeof request.nodeLabels !== "boolean") throw TypeError("Expected nodeLabels to be a boolean")
  if (request.nodeLabels && (!native || request.nodeMark)) throw TypeError("nodeLabels requires the built-in force, radial or arc marks")
  if (!native && layout !== "positioned" && typeof layout !== "function")
    throw TypeError("Expected force, radial, arc, positioned or a layout function")
  if (layout !== "positioned" && (x !== undefined || y !== undefined)) throw TypeError("x and y require layout: positioned")
  if (!native && goals !== undefined) throw TypeError("Only a native network layout accepts goals")
  const radius = sizeReader(request.radius, "radius"), width = sizeReader(request.edgeWidth, "edgeWidth")
  // Each layout opens its whole graph, so the engine keeps nothing a placement needs later.
  // Request numeric control points directly from the solver for arc layouts.
  const engine = native ? await loadEngine(source ?? new URL("./dist/network-author.wasm", import.meta.url),
    { motionRoutes: layout === "arc", renews: true }) : undefined
  return {
    dispose() { engine?.dispose() },
    // The layout runs once for a set of data and a plot. The function it
    // returns draws that layout with the given nodes moved elsewhere.
    place(data, plot, sizes) {
      const graph = graphRows(data, request)
      const curves = new Map()
      let points
      if (engine) {
        const nodes = graph.nodes.map(({ id, group, datum }) => {
          const cluster = group ?? (Object.hasOwn(datum, "group") ? key(datum.group, "group") : undefined)
          return cluster === undefined ? { id } : { id, group: cluster }
        })
        const edges = graph.edges.map(({ id, source, target, value }) => ({ id, source, target, value }))
        const input = encode({ kind: layout, nodes, edges, ...(goals !== undefined && { goals }) })
        // Reopening on a proposed source isolates failed geometry from the
        // last accepted batch. No mutable solver state is used for appends.
        const scene = selectedNetworkScene(JSON.parse(engine.call("feed_open", input)))
        const fit = networkFit(scene, plot, "contain", sizes.point)
        points = (scene?.nodes ?? []).map(({ id, x, y }) => ({ id, x: fit.x(x), y: fit.y(y) }))
        if (request.directed && layout === "force" && points.length > 1) {
          const xs = points.map(p => p.x), ys = points.map(p => p.y)
          const left = Math.min(...xs), top = Math.min(...ys)
          const w = Math.max(...xs) - left, h = Math.max(...ys) - top
          const scale = .78 * Math.min(plot.width / Math.max(1,w), plot.height / Math.max(1,h))
          points = points.map(({ id, x, y }) => ({ id, x: plot.width / 2 + scale * (x-left-w/2), y: plot.height / 2 + scale * (y-top-h/2) }))
        }
        if (layout === "arc") for (const edge of scene?.edges ?? []) {
          if (edge.motionCurve !== "quadratic") continue
          const [cx, cy] = edge.motionPath[1]
          curves.set(edge.id, [fit.x(cx), fit.y(cy)])
        }
      } else if (layout === "positioned") {
        const getX = reader(x, "x", "x"), getY = reader(y, "y", "y")
        points = graph.nodes.map(({ datum, index, id }) => ({ id, x: getX(datum, index), y: getY(datum, index) }))
      } else points = layout({ ...structuredClone(graph), plot: { ...plot } })
      if (points && !Array.isArray(points) && Object.hasOwn(points, "marks")) {
        if (request.draggable || request.simulation) throw TypeError("Moving a node needs a layout that returns positions")
        const drawn = networkScene(points, graph, request)
        return moved => {
          if (moved?.size) throw TypeError("Moving a node needs a layout that returns positions")
          return drawn
        }
      }
      const laid = positions(points, graph.nodes)
      const relationships = relationshipReader(graph, "network", true)
      const from = new Map(laid.map(n => [n.id, n]))
      return moved => draw(moved?.size ? laid.map(n => moved.has(n.id) ? Object.freeze({ ...n, ...moved.get(n.id) }) : n) : laid)

      function draw(nodes) {
        const lookup = new Map(nodes.map(n => [n.id, n]))
        // An arc's control point comes from the layout. Carry it along with its ends.
        const curve = ({ id, source, target }) => {
          const control = curves.get(id)
          if (!control) return
          const a = from.get(source.id), b = from.get(target.id)
          return [control[0] + (source.x - a.x + target.x - b.x) / 2, control[1] + (source.y - a.y + target.y - b.y) / 2]
        }
        const edges = graph.edges.map(edge => Object.freeze({ ...edge, source: lookup.get(edge.source), target: lookup.get(edge.target) }))
        const context = { nodes: Object.freeze(nodes), edges: Object.freeze(edges), plot }
        const byId = new Map(edges.map(e => [e.id, e]))
        const counts = new Map()
        for (const edge of edges) {
          const pair = JSON.stringify([edge.source.id, edge.target.id].sort())
          if (!counts.has(pair)) counts.set(pair, [])
          counts.get(pair).push(edge)
        }
        const routes = new Map()
        for (const group of counts.values()) group.forEach((edge, i) => {
          const { source: a, target: b } = edge
          const start = [a.x, a.y], end = [b.x, b.y]
          const dx = b.x - a.x, dy = b.y - a.y, length = Math.hypot(dx, dy)
          const strokeWidth = width?.(edge.datum, edge.index) ?? Math.min(request.directed ? 10 : sizes.mark, Math.max(request.directed ? 1.5 : sizes.edge, (request.directed ? 1.5 : 1) * Math.sqrt(Math.abs(edge.value))))
          const route = { shape: "path", points: [start, end], strokeWidth }
          if (request.directed) {
            const r = radius?.(b.datum, b.index) ?? sizes.mark * .6
            routes.set(edge.id, directedLink(route, layout, i, group.length, plot, r))
            return
          }
          if (!length) {
            const r = (a.y > plot.height / 2 ? -1 : 1) * sizes.mark * (2 + i)
            route.curve = "cubic"
            route.points = [start, [a.x + r, a.y + r * 2], [a.x - r, a.y + r * 2], end]
          } else if (curves.has(edge.id) || group.length > 1) {
            const [cx, cy] = curve(edge) ?? [(a.x + b.x) / 2, (a.y + b.y) / 2]
            const bend = (a.id < b.id ? 1 : -1) * (i - (group.length - 1) / 2) * sizes.mark * 2
            route.curve = "quadratic"
            route.points = [start, [cx - dy / length * bend, cy + dx / length * bend], end]
          }
          routes.set(edge.id, route)
        })
        const links = edges.map(e => {
          const base = routes.get(e.id)
          return { ...e, id: "link:" + e.id, record: e, group: e.source.group, kind: "link", cells: [e.label, e.value, null],
            drawing: request.edgeMark ? request.edgeMark(e.datum, { ...context, ...e, base }) : base }
        })
        // Labels are decoration. Keep the disk as the sole hit target.
        const labels = []
        function labeled(n, base) {
          const half = [...n.label].length * 4
          const y = n.y >= plot.height / 2 ? n.y + base.radius + 15 : n.y - base.radius - 5
          if (n.x < half || n.x + half > plot.width || y < 12 || y + 3 > plot.height ||
              labels.some(label => Math.abs(n.x - label.x) < half + label.half + 4 && Math.abs(y - label.y) < 16)) return base
          labels.push({ x: n.x, y, half })
          return [base, { shape: "text", x: n.x, y: y - 4, text: n.label, fill: "text", fontSize: 12 }]
        }
        const vertices = nodes.map(n => {
          const base = { shape: "point", x: n.x, y: n.y, radius: radius?.(n.datum, n.index) ?? sizes.mark * .6 }
          const incident = relationships("node:" + n.id).links.map(link => byId.get(link.id))
          const value = incident.length
          return { ...n, id: "node:" + n.id, record: n, kind: "node", value, cells: [n.label, null, value],
            drawing: request.nodeMark ? request.nodeMark(n.datum, { ...context, ...n, incident, base }) : request.nodeLabels ? labeled(n, base) : base }
        })
        return { context, relationships, marks: [...links, ...vertices], axes: [], columns: ["Reading", "Weight", "Incident links"] }
      }
    }
  }
}

// Like the native delivery path, keep the solver's anchors and route in plot
// units. The arrow meets the target disk along the final tangent.
function directedLink(route, layout, i, count, plot, radius) {
  const [[x, y], [u, v]] = route.points
  const dx = u - x, dy = v - y, d = Math.hypot(dx, dy)
  if (!d) {
    const r = Math.max(radius + 6, 15) + 7 * i
    const sign = y < plot.height / 2 ? 1 : -1
    route.points = Array.from({ length: 33 }, (_, j) => {
      const angle = Math.PI * j / 16
      return [x + r * Math.sin(angle), y + sign * r * (1 - Math.cos(angle))]
    })
  } else if (layout === "arc" || count > 1) {
    const bend = (i - (count - 1) / 2) * 32 * (dx < 0 || !dx && dy < 0 ? -1 : 1)
    const mid = (y + v) / 2
    const lift = dx > 0 ? -Math.min(d * .55, 1.8 * mid) : Math.min(d * .55, 1.8 * (plot.height - mid))
    route.curve = "quadratic"
    route.points.splice(1, 0, [(x + u) / 2 - dy / d * bend, mid + dx / d * bend + (layout === "arc" ? lift : 0)])
  }
  const w = route.strokeWidth
  const length = Math.max(10, w * 3.6)
  const [a, b] = route.points.at(-2)
  const theta = Math.atan2(v - b, u - a)
  const head = (back, side) => [u - back * Math.cos(theta) - side * Math.sin(theta), v - back * Math.sin(theta) + side * Math.cos(theta)]
  const tip = head(radius, 0)
  const arrow = { shape: "path", closed: true, fill: "edge",
    points: [tip, head(radius + length, length * .5), head(radius + length, -length * .5)] }
  return { drawing: [route, arrow], hitArea: [{ ...route, strokeWidth: Math.max(w, 8) }, arrow] }
}
