const ns = "http://www.w3.org/2000/svg"
const palette = [
  "#167d75",
  "#a36035",
  "#75518a",
  "#477497",
  "#83832e",
  "#ad5b75",
  "#587d56",
  "#776240"
]
const neutral = "#55756c"

function svg(tag, attrs, value) {
  const item = document.createElementNS(ns, tag)
  for (const [key, v] of Object.entries(attrs))
    if (v != null) item.setAttribute(key, String(v))
  if (value != null) item.textContent = value
  return item
}

function interactive(type, id, description, part) {
  const item = svg("g", {
    class: "mark",
    role: "button",
    tabindex: 0,
    "aria-pressed": false,
    "data-type": type,
    "data-id": id,
    "data-part": part,
    "aria-label": description.replaceAll("\n", ". ")
  })
  item.dataset.info = description
  return item
}

export function buildDrawing(scene, input, routing, title, colorNode, colorEdge) {
  const root = svg("svg", {
    viewBox: [0, 0, scene.width, scene.height].join(" "),
    role: "group",
    "aria-label": title
  })
  root.append(svg("title", {}, title))
  const defs = svg("defs", {})
  root.append(defs)
  const records = input.nodes ?? scene.nodes
  const dataNodes = new Map(records.map((n) => [n.id, n]))
  const dataEdges = new Map((input.edges ?? []).map((e) => [e.id, e]))
  const returns = new Map((routing?.returns ?? []).map((e) => [e.id, e]))
  const nodeName = (id) => dataNodes.get(id)?.label ?? id
  const groups = new Map()
  for (const n of records)
    if (n.group != null && !groups.has(n.group))
      groups.set(n.group, palette[groups.size % palette.length])
  const nodeColor = colorNode ?? ((n) => groups.get(n?.group) ?? neutral)
  const nodeLayer = svg("g", { class: "nodes" }),
    edgeLayer = svg("g", { class: "edges" })
  const parents = new Set(
    records.map((n) => n.parent).filter((id) => id != null)
  )
  const labels = svg("g", {
    class: "labels",
    "aria-hidden": "true",
    "pointer-events": "none"
  })

  const guides = svg("g", { "aria-hidden": "true", "pointer-events": "none" })
  for (const g of scene.guides ?? []) {
    if (g.kind === "ring")
      guides.append(
        svg("circle", {
          cx: g.x,
          cy: g.y,
          r: g.r,
          fill: "none",
          stroke: "#b9cabd",
          "stroke-dasharray": "3 3"
        })
      )
    if (g.kind === "column")
      guides.append(
        svg(
          "text",
          {
            x: g.x,
            y: g.y,
            "text-anchor": "start",
            class: "axis-text",
            transform: "rotate(-36 " + g.x + " " + g.y + ")"
          },
          g.label
        )
      )
  }
  if (input.kind === "process" && input.edges.length) {
    const start = Math.min(...input.edges.map((e) => e.startTime)),
      end = Math.max(...input.edges.map((e) => e.endTime))
    const left = Math.min(...scene.nodes.map((n) => n.left)),
      right = Math.max(...scene.nodes.map((n) => n.left + n.width))
    const baseline = scene.height - 21,
      steps = Math.min(4, end - start)
    guides.append(
      svg("line", {
        x1: left,
        x2: right,
        y1: baseline,
        y2: baseline,
        stroke: "#bdcabb"
      })
    )
    for (let i = 0; i <= steps; i++) {
      const time = Math.round(start + ((end - start) * i) / steps),
        x = left + ((right - left) * (time - start)) / (end - start)
      guides.append(
        svg(
          "text",
          {
            x,
            y: baseline + 13,
            "text-anchor": i === 0 ? "start" : i === steps ? "end" : "middle",
            class: "axis-text"
          },
          i === 0 ? "Time " + time : time
        )
      )
    }
  }
  root.append(guides)

  for (const n of scene.nodes) {
    const datum = dataNodes.get(n.id) ?? n
    const info = [n.label ?? nodeName(n.id), "Node · " + n.id]
    if (datum.group != null) info.push("Group · " + datum.group)
    if (datum.parent != null) info.push("Parent · " + nodeName(datum.parent))
    if (n.incoming != null) info.push("Incoming · " + n.incoming)
    if (n.outgoing != null) info.push("Outgoing · " + n.outgoing)
    if (input.kind === "chord") {
      if (n.nodeValue != null) info.push("Authored node value · " + n.nodeValue)
    } else if (n.value != null) info.push("Value · " + n.value)
    if (datum.layer != null) info.push("Column · " + (datum.layer + 1))
    const item = interactive("node", n.id, info.join("\n"))
    const color = nodeColor(datum)
    const attrs = {
      fill: color,
      stroke: color,
      "stroke-width": n.strokeWidth ?? 1.25,
      class: "surface node-shape"
    }
    if (input.kind === "process") attrs["fill-opacity"] = 0.24
    if (
      parents.has(n.id) &&
      ["circlepack", "treemap", "partition"].includes(input.kind)
    )
      attrs["fill-opacity"] = 0.14
    let shape
    switch (n.shape) {
      case "circle":
        shape = svg("circle", { ...attrs, cx: n.x, cy: n.y, r: n.r })
        break
      case "rect":
        shape = svg("rect", {
          ...attrs,
          ...(n.localRect ?? {
            x: n.left,
            y: n.top,
            width: n.width,
            height: n.height
          }),
          transform: n.transform,
          "vector-effect": n.transform ? "non-scaling-stroke" : undefined
        })
        break
      case "arc":
        shape = svg("path", { ...attrs, d: n.path })
        break
      default:
        throw Error("Unknown node shape " + n.shape)
    }
    item.append(shape)
    nodeLayer.append(item)
    const label = n.label ?? nodeName(n.id)
    const inside = n.shape === "rect" && n.width > label.length * 6 + 5
    const outerCircle = n.shape === "circle" && n.r < 24
    const contains =
      parents.has(n.id) && ["circlepack", "treemap"].includes(input.kind)
    if (contains && input.kind === "circlepack" && n.r < 26) continue
    let x = n.labelX ?? (input.kind === "process" ? n.left + 4 : n.x)
    let y =
      n.labelY ??
      (contains
        ? n.shape === "circle"
          ? n.y - n.r + 10
          : n.top + 9
        : outerCircle
          ? n.y + n.r + 11
          : n.y + 3)
    let align = n.labelAnchor ?? (input.kind === "process" ? "start" : "middle")
    if (
      n.labelX == null &&
      ["matrix", "dependencyMatrix"].includes(input.kind)
    ) {
      x = n.x - (n.r ?? 5) - 5
      y = n.y + 3
      align = "end"
    }
    if (
      n.labelX == null &&
      n.shape === "rect" &&
      !inside &&
      ["dag", "sankey", "circular"].includes(input.kind)
    ) {
      const right = n.left + n.width + 4,
        left = n.left - 4
      const toRight = right + label.length * 6 < scene.width
      x = toRight ? right : left
      align = toRight ? "start" : "end"
    }
    labels.append(
      svg(
        "text",
        {
          x,
          y,
          "text-anchor": align,
          class: "node-label",
          "data-small": String(contains)
        },
        label
      )
    )
  }

  const maxCellValue = Math.max(
    1,
    ...scene.edges.filter((e) => e.shape === "cell").map((e) => e.value ?? 0)
  )
  for (const [i, e] of scene.edges.entries()) {
    const datum = dataEdges.get(e.id) ?? e
    const route = returns.get(e.id)
    const both = e.direction === "both" || e.direction === "symmetric"
    const info = [
      nodeName(e.source) + (both ? " ↔ " : " → ") + nodeName(e.target),
      (e.shape === "cell" ? "Cell · " : "Link · ") + e.id
    ]
    if (e.direction === "symmetric") info.push("Mirrored pair on both axes")
    if (e.direction === "both") info.push("Flows in both directions")
    if (e.value != null) info.push("Value · " + e.value)
    if (datum.startTime != null)
      info.push("Time · " + datum.startTime + " to " + datum.endTime)
    if (e.records?.length && (e.shape === "cell" || e.records.length > 1))
      info.push(
        ...e.records.map(
          (record) =>
            record.id +
            " · " +
            nodeName(record.source) +
            " → " +
            nodeName(record.target) +
            " · " +
            record.value
        )
      )
    else if (e.contributors?.length)
      info.push("Source links · " + e.contributors.join(", "))
    if (route) {
      info.push(
        (route.side === "top" ? "Above" : "Below") +
          " · " +
          (route.mode === "fade" ? "Paired endpoints" : "Full return")
      )
      if (e.part) info.push(e.part === "out" ? "Outgoing end" : "Incoming end")
    }
    const item = interactive("edge", e.id, info.join("\n"), e.part)
    item.dataset.mode = route?.mode ?? "link"
    if (route) item.dataset.side = route.side
    const color = colorEdge ? colorEdge(e) : nodeColor(dataNodes.get(e.source))
    const solid = e.shape === "ribbon" || e.shape === "cell"
    let paint = color
    if (e.fade) {
      const gradient = svg("linearGradient", {
        id: "fade-" + i,
        gradientUnits: "userSpaceOnUse",
        ...e.fade
      })
      gradient.append(
        svg("stop", { offset: "0%", "stop-color": color }),
        svg("stop", { offset: "100%", "stop-color": color, "stop-opacity": 0 })
      )
      defs.append(gradient)
      paint = "url(#fade-" + i + ")"
    }
    const attrs = {
      d: e.path,
      transform: e.transform,
      class: "surface link-shape",
      fill: solid ? paint : "none",
      stroke: solid ? "none" : paint,
      "stroke-width": solid ? 0 : (e.width ?? 2),
      "stroke-linejoin": "round",
      "stroke-linecap": "round",
      opacity: solid
        ? e.shape === "cell"
          ? 0.25 + (0.7 * (e.value ?? 0)) / maxCellValue
          : 0.67
        : route?.mode === "full"
          ? 0.93
          : 0.82
    }
    item.append(svg("path", attrs))
    // Keep small painted links reachable by keyboard, touch and a real pointer.
    if (!solid && (e.width ?? 2) < 10)
      item.append(
        svg("path", {
          d: e.path,
          transform: e.transform,
          "vector-effect": e.transform ? "non-scaling-stroke" : undefined,
          fill: "none",
          stroke: "transparent",
          "stroke-width": 10,
          "stroke-linejoin": "round"
        })
      )
    edgeLayer.append(item)
  }
  if (input.kind === "process") root.append(nodeLayer, edgeLayer)
  else root.append(edgeLayer, nodeLayer)
  root.append(labels)
  return { root, groups }
}
