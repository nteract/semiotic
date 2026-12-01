const NS = "http://www.w3.org/2000/svg"
const palette = ["#3a799b", "#da8947", "#58968c", "#a36a91", "#8d92b4", "#8b9354", "#b56c5c", "#6492af"]

export const bodyColor = (index) => palette[index % palette.length]

export function svg(tag, attrs = {}, text) {
  const node = document.createElementNS(NS, tag)
  for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value)
  if (text != null) node.textContent = text
  return node
}

export function scores(bodies, positions) {
  let overlaps = 0,
    penetration = 0,
    displacement = 0
  for (const [i, body] of bodies.entries()) {
    const p = positions[i]
    displacement += (p.x - body.target.x) ** 2 + (p.y - body.target.y) ** 2
    for (let j = 0; j < i; j++) {
      const q = positions[j]
      const debt = (body.radius + bodies[j].radius) ** 2 - (p.x - q.x) ** 2 - (p.y - q.y) ** 2
      if (debt > 0) {
        overlaps++
        penetration += debt
      }
    }
  }
  return { overlaps, penetration, displacement }
}

export function nameOf(context, body) {
  return context.bodyLabels?.[body.id] || body.id
}

function guides(layer, context, unit) {
  const lineStyle = { stroke: "#93aaad", "stroke-width": 1, "vector-effect": "non-scaling-stroke" }
  const label = (x, y, text, anchor = "start") =>
    layer.append(
      svg(
        "text",
        {
          x,
          y,
          "font-size": unit * 3,
          "text-anchor": anchor,
          fill: "#445b63",
          "paint-order": "stroke",
          stroke: "#fcfcf6",
          "stroke-width": unit * 0.65
        },
        text
      )
    )
  for (const [i, z] of (context.zones ?? []).entries()) {
    layer.append(
      svg("rect", {
        x: z.left,
        y: z.top,
        width: z.right - z.left,
        height: z.bottom - z.top,
        fill: i % 2 ? "#e9f0ed" : "#f0eedf",
        ...lineStyle,
        "stroke-dasharray": "3 3"
      })
    )
    if (z.label) label(z.left + unit * 1.5, z.top + unit * 3.7, z.label)
  }
  for (const path of context.paths ?? []) {
    if (!path.points?.length) continue
    layer.append(
      svg("polyline", {
        points: path.points.map((p) => p.x + "," + p.y).join(" "),
        fill: "none",
        ...lineStyle,
        "stroke-width": 2.2
      })
    )
    if (path.label) {
      const p = path.points[Math.floor((path.points.length - 1) / 2)]
      label(p.x, p.y - unit * 2, path.label)
    }
  }
  for (const pin of context.pins ?? []) {
    layer.append(svg("circle", { cx: pin.x, cy: pin.y, r: pin.radius, fill: "#8b9fa5" }))
    if (pin.label) label(pin.x, pin.y + pin.radius + unit * 3.4, pin.label, "middle")
  }
  for (const entry of context.labels ?? []) label(entry.x, entry.y, entry.text, entry.anchor ?? "start")
}

// Native disks keep their actual region, radius and integer center in SVG user units.
export function board(request, positions, context, options) {
  const { width, height, bodies } = request
  const unit = Math.min(width / 130, height / 68)
  const pad = 3 * unit
  const root = svg("svg", {
    viewBox: [-pad, -pad, width + 2 * pad, height + 2 * pad].join(" "),
    role: "group",
    "aria-label": options.title
  })
  root.append(
    svg("title", {}, options.title),
    svg("rect", {
      x: 0,
      y: 0,
      width,
      height,
      rx: unit,
      fill: "#fbfaf4",
      stroke: "#a6b4b2",
      "stroke-width": 1,
      "vector-effect": "non-scaling-stroke"
    })
  )
  const underlay = svg("g", { class: "guide", "aria-hidden": true })
  root.append(underlay)
  guides(underlay, context, unit)
  const marks = new Map()
  const stacks = new Map()
  for (const [i, body] of bodies.entries()) {
    const p = positions[i],
      color = bodyColor(i),
      active = options.selection === body.id
    if (!p) continue
    const key = p.x + "," + p.y
    const stack = stacks.get(key) ?? { ...p, count: 0 }
    stack.count++
    stacks.set(key, stack)
    if (options.trace) {
      const path = options.trace
        .map((frame) => frame[i])
        .map((v) => v.x + "," + v.y)
        .join(" ")
      underlay.append(
        svg("polyline", {
          points: path,
          fill: "none",
          stroke: color,
          "stroke-width": 1.75,
          opacity: 0.6,
          "vector-effect": "non-scaling-stroke"
        })
      )
    }
    if (options.targets && (active || options.selection === null)) {
      const t = body.target,
        arm = 2.4 * unit
      underlay.append(
        svg("line", {
          x1: p.x,
          y1: p.y,
          x2: t.x,
          y2: t.y,
          stroke: color,
          opacity: 0.62,
          "stroke-dasharray": "3 2",
          "stroke-width": 1,
          "vector-effect": "non-scaling-stroke"
        })
      )
      underlay.append(
        svg("path", {
          class: "target",
          d: `M ${t.x - arm} ${t.y} h ${2 * arm} M ${t.x} ${t.y - arm} v ${2 * arm}`,
          fill: "none",
          stroke: color,
          "stroke-width": 1.7,
          "vector-effect": "non-scaling-stroke"
        })
      )
    }
    if (options.candidates && (active || options.selection === null)) {
      const choices = new Map(
        [options.terminal[i], ...body.alternatives].map((p) => [p.x + "," + p.y, p])
      )
      for (const candidate of choices.values())
        underlay.append(
          svg("circle", {
            class: "candidate",
            cx: candidate.x,
            cy: candidate.y,
            r: Math.max(body.radius * 0.62, unit),
            fill: "none",
            stroke: color,
            "stroke-dasharray": "2 2",
            "stroke-width": 1.25,
            "vector-effect": "non-scaling-stroke"
          })
        )
    }
    if (active && body.region) {
      const r = body.region
      underlay.append(
        svg("rect", {
          x: r.left,
          y: r.top,
          width: r.right - r.left,
          height: r.bottom - r.top,
          fill: "none",
          stroke: color,
          "stroke-width": 1.5,
          "stroke-dasharray": "5 3",
          "vector-effect": "non-scaling-stroke"
        })
      )
    }
    const name = nameOf(context, body)
    const mark = svg("g", {
      class: "body-mark" + (body.fixed ? " fixed" : ""),
      tabindex: i === 0 ? 0 : -1,
      role: "button",
      "aria-pressed": String(active),
      "aria-label": name + ", center " + p.x + ", " + p.y + ", radius " + body.radius,
      "data-id": body.id
    })
    mark.append(
      svg("circle", {
        class: "dot",
        cx: p.x,
        cy: p.y,
        r: body.radius,
        fill: color,
        "fill-opacity": active ? 1 : 0.82
      })
    )
    if (body.fixed) {
      const k = body.radius * 0.42
      mark.append(
        svg("path", {
          d: `M ${p.x - k} ${p.y} h ${2 * k}`,
          stroke: "#fff",
          "stroke-width": 1.2,
          "pointer-events": "none",
          "vector-effect": "non-scaling-stroke"
        })
      )
    }
    if (active) {
      mark.append(svg("circle", { class: "halo", cx: p.x, cy: p.y, r: body.radius + 1.4 * unit }))
    }
    marks.set(body.id, mark)
    root.append(mark)
  }
  // A selected coincident body stays pointer-accessible while it is being inspected.
  if (marks.has(options.selection)) root.append(marks.get(options.selection))
  for (const { x, y, count } of stacks.values()) {
    if (count > 1)
      root.append(
        svg(
          "text",
          {
            class: "stack-count",
            x,
            y,
            "aria-hidden": true,
            "pointer-events": "none",
            "text-anchor": "middle",
            "dominant-baseline": "central",
            "font-size": 3.2 * unit,
            "font-weight": 700,
            fill: "#fff",
            "paint-order": "stroke",
            stroke: "#243d4d",
            "stroke-width": unit
          },
          "×" + count
        )
      )
  }
  return root
}
