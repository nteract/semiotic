const ns = "http://www.w3.org/2000/svg"
const palette = ["#00776f", "#985286", "#aa671a", "#3f6797", "#82792a", "#9a503d"]
export const families = { process: "Process Sankey", circular: "Circular Sankey", dag: "Layered DAG" }
export const priorities = {
  crossings: "Fewer crossings",
  groups: "Group alignment",
  clearance: "Clear paths"
}
export const nameOf = (node) => node.label || node.id

function svg(tag, attrs = {}, text) {
  const el = document.createElementNS(ns, tag)
  for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, String(value))
  if (text !== undefined) el.textContent = text
  return el
}

export function graphModel(request) {
  const nodes = new Map(request.nodes.map((node) => [node.id, node]))
  const edges = new Map(request.edges.map((edge) => [edge.id, edge]))
  const names = [...new Set(request.nodes.flatMap((node) => (node.group == null ? [] : [node.group])))]
  const colors = new Map(names.map((name, i) => [name, palette[i % palette.length]]))
  const color = (node) => colors.get(node.group) ?? "#476a75"
  function describe(type, id) {
    if (type === "node") {
      const node = nodes.get(id)
      return [
        nameOf(node),
        node.group != null && "Group · " + node.group,
        request.kind !== "process" && node.layer != null && "Layer · " + node.layer,
        node.incoming != null && "Incoming · " + node.incoming,
        node.outgoing != null && "Outgoing · " + node.outgoing
      ]
        .filter((text) => typeof text === "string")
        .join("\n")
    }
    const edge = edges.get(id)
    const first = nodes.get(edge.source),
      last = nodes.get(edge.target)
    const lines = [
      nameOf(first) + " → " + nameOf(last),
      (request.kind === "dag" ? "Weight · " : "Flow · ") + edge.value,
      "Edge · " + edge.id
    ]
    if (request.kind === "process") lines.push("Time · " + edge.startTime + " to " + edge.endTime)
    if (request.kind === "circular" && last.layer <= first.layer)
      lines.push("Overflow return · " + (request.overflowSide ?? "top"))
    return lines.join("\n")
  }
  return { nodes, edges, colors, color, describe }
}

function mark(model, type, id) {
  return svg("g", {
    class: "network-mark",
    "data-type": type,
    "data-id": id,
    role: "button",
    tabindex: 0,
    "aria-label": model.describe(type, id).replaceAll("\n", ", "),
    "aria-pressed": false
  })
}

function graphRoot(width, height, title) {
  const root = svg("svg", { viewBox: `0 0 ${width} ${height}`, role: "group", "aria-label": title })
  root.append(svg("title", {}, title))
  return root
}

function pathEdge(model, id, path, width, feedback) {
  const edge = model.edges.get(id)
  const color = model.color(model.nodes.get(edge.source))
  const item = mark(model, "edge", id)
  item.dataset.overflow = String(feedback)
  const attrs = { d: path, class: "flow", fill: width === null ? color : "none" }
  if (width !== null)
    Object.assign(attrs, { stroke: color, "stroke-width": width, "stroke-linejoin": "round" })
  const surface = svg("path", attrs)
  item.append(surface)
  if (width !== null && width < 9) {
    item.append(svg("path", { d: path, fill: "none", stroke: "transparent", "stroke-width": 9 }))
  }
  return item
}

const timeLabel = (x, y, value, anchor = "middle") =>
  svg("text", { x, y, "text-anchor": anchor, class: "axis-label" }, value)

function processChart(request, holder, model, title) {
  const geometry = holder.geometry
  const { width, height } = geometry
  const root = graphRoot(width, height + 23, title)
  const temporal = geometry.timeAxis
  if (temporal) {
    const { x0, x1, startTime, endTime } = temporal
    root.append(svg("line", { x1: x0, x2: x1, y1: height + 1, y2: height + 1, class: "grid-line" }))
    const steps = Math.max(1, Math.ceil((endTime - startTime) / 5))
    root.append(
      timeLabel(x0 + 4, height + 17, "Time " + startTime, "start"),
      timeLabel(x1 - 4, height + 17, endTime, "end")
    )
    for (let t = startTime + steps; t < endTime; t += steps) {
      const x = x0 + ((t - startTime) * (x1 - x0)) / (endTime - startTime)
      root.append(
        svg("line", { x1: x, x2: x, y1: height + 1, y2: height + 5, class: "grid-line" }),
        timeLabel(x, height + 17, t)
      )
    }
  } else if (request.edges.length) {
    const from = Math.min(...request.edges.map((edge) => edge.startTime))
    const to = Math.max(...request.edges.map((edge) => edge.endTime))
    root.append(timeLabel(10, height + 17, "Process time " + from + "–" + to, "start"))
  }
  for (const edge of geometry.edges) root.append(pathEdge(model, edge.id, edge.d, null, false))
  for (const node of geometry.nodes) {
    const datum = model.nodes.get(node.id)
    const item = mark(model, "node", node.id)
    item.append(svg("path", { d: node.d, fill: model.color(datum), class: "node-shape" }))
    item.append(
      svg(
        "text",
        {
          x: node.labelX,
          y: node.labelY,
          class: "lane-label",
          "pointer-events": "none",
          "paint-order": "stroke",
          stroke: "#fff",
          "stroke-width": 3,
          "stroke-linejoin": "round"
        },
        nameOf(datum)
      )
    )
    root.append(item)
  }
  return root
}

function layeredChart(request, holder, model, title) {
  const order = holder.order
  const cols = new Map(order.flatMap((ids, col) => ids.map((id) => [id, col])))
  const nodes = new Map([...model.nodes.keys()].map((id) => [id, { incoming: [], outgoing: [] }]))
  for (const edge of request.edges) {
    nodes.get(edge.source).outgoing.push(edge)
    nodes.get(edge.target).incoming.push(edge)
  }
  const sum = (edges) => edges.reduce((weight, edge) => weight + edge.value, 0)
  const load = (item) => Math.max(1, sum(item.incoming), sum(item.outgoing))
  const unit = 32 / Math.max(1, ...[...nodes.values()].map(load))
  const width = 560,
    margin = 56,
    nodeWidth = 12,
    rowHeight = 70
  const feedback = request.edges.filter((edge) => cols.get(edge.source) >= cols.get(edge.target))
  const gap = request.overflowGap ?? 12,
    top = (request.overflowSide ?? "top") === "top"
  const reserve = feedback.length ? feedback.reduce((h, edge) => h + edge.value * unit + gap, 10) : 0
  const firstY = 42 + (top ? reserve : 0)
  const maxRows = Math.max(1, ...order.map((column) => column.length))
  const lastY = firstY + (maxRows - 1) * rowHeight
  const height = lastY + 40 + (top ? 0 : reserve)
  const root = graphRoot(width, height, title)
  for (const [col, ids] of order.entries()) {
    const x =
      margin +
      (order.length === 1 ? (width - 2 * margin) / 2 : (col * (width - 2 * margin)) / (order.length - 1))
    root.append(timeLabel(x, height - 7, "Layer " + col))
    ids.forEach((id, row) => Object.assign(nodes.get(id), { x, y: firstY + row * rowHeight, row }))
  }
  const ports = new Map(request.edges.map((edge) => [edge.id, {}]))
  const dag = request.kind === "dag"
  if (!dag)
    for (const node of nodes.values()) {
      for (const [direction, other, endpoint] of [
        ["outgoing", "target", "start"],
        ["incoming", "source", "end"]
      ]) {
        const flows = [...node[direction]].sort((a, b) => nodes.get(a[other]).row - nodes.get(b[other]).row)
        let cursor = node.y - (sum(flows) * unit) / 2
        for (const edge of flows) {
          const stroke = edge.value * unit
          ports.get(edge.id)[endpoint] = cursor + stroke / 2
          cursor += stroke
        }
      }
    }

  let rail = top ? firstY - 26 : lastY + 20
  const maxValue = Math.max(1, ...request.edges.map((edge) => edge.value))
  const layerSpan = (edge) => cols.get(edge.target) - cols.get(edge.source)
  const edges = dag ? [...request.edges].sort((a, b) => layerSpan(a) - layerSpan(b)) : request.edges
  for (const edge of edges) {
    const source = nodes.get(edge.source),
      target = nodes.get(edge.target)
    if (dag) {
      const path = `M${source.x},${source.y} L${target.x},${target.y}`
      const mark = pathEdge(model, edge.id, path, 1.5 + (3 * edge.value) / maxValue, false)
      if (layerSpan(edge) > 1) mark.dataset.longDependency = "true"
      root.append(mark)
      continue
    }
    const x0 = source.x + nodeWidth / 2,
      x1 = target.x - nodeWidth / 2
    const { start: y0, end: y1 } = ports.get(edge.id)
    const stroke = edge.value * unit,
      returns = cols.get(edge.source) >= cols.get(edge.target)
    let path
    if (returns) {
      const direction = top ? -1 : 1
      const y = rail + direction * (gap + stroke / 2)
      const turn = 12 + stroke / 2
      path = `M${x0},${y0} Q${x0 + turn},${y0} ${x0 + turn},${y0 + direction * turn} L${x0 + turn},${y} L${x1 - turn},${y} L${x1 - turn},${y1 + direction * turn} Q${x1 - turn},${y1} ${x1},${y1}`
      rail = y + (direction * stroke) / 2
    } else {
      const mid = (x0 + x1) / 2
      path = `M${x0},${y0} C${mid},${y0} ${mid},${y1} ${x1},${y1}`
    }
    root.append(pathEdge(model, edge.id, path, stroke, returns))
  }
  for (const [id, node] of nodes) {
    const datum = model.nodes.get(id),
      item = mark(model, "node", id)
    const nodeHeight = Math.max(7, load(node) * unit)
    item.append(
      svg("rect", {
        x: node.x - nodeWidth / 2,
        y: node.y - nodeHeight / 2,
        width: nodeWidth,
        height: nodeHeight,
        rx: 2,
        fill: model.color(datum),
        class: "node-shape"
      })
    )
    const nearStart = cols.get(id) === 0,
      nearEnd = cols.get(id) === order.length - 1
    item.append(
      svg(
        "text",
        {
          x: node.x + (nearStart ? -6 : nearEnd ? 6 : 0),
          y: node.y - nodeHeight / 2 - 5,
          "text-anchor": nearStart ? "start" : nearEnd ? "end" : "middle",
          class: "lane-label",
          "paint-order": "stroke",
          stroke: "#fff",
          "stroke-width": 3,
          "stroke-linejoin": "round"
        },
        nameOf(datum)
      )
    )
    root.append(item)
  }
  return root
}

export function chart(request, holder, model, title) {
  return request.kind === "process"
    ? processChart(request, holder, model, title)
    : layeredChart(request, holder, model, title)
}
