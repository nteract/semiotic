// Each plotted reading owns one focus target, even when the matrix
// repeats it across the diagonal or several records coincide.
export function drawRecords(svg, kind, schema, marks) {
  const { sets, dimensions, stages } = schema
  const intersections = kind === "intersections", network = kind === "weighted-network"
  const parallel = kind === "parallel-coordinates", matrix = kind === "weighted-matrix"
  const axes = parallel ? dimensions : stages
  const n = sets.length
  const width = Math.max(416, matrix ? 100 + 76 * n : intersections ? n * 72 + 155 : network ? n * 65 : axes.length * 108)
  const height = matrix ? 46 + n * 52 : intersections ? 52 + Math.max(5, marks.length) * 37
    : network ? Math.max(282, width * .7) : parallel ? 276 : Math.max(276, ...stages.map(s => s.categories.length * 50 + 80))
  svg.setAttribute("viewBox", [0, 0, width, height].join(" "))
  const ink = "var(--record-ink)", guide = "var(--record-guide)"
  function add(parent, tag, attrs) {
    const el = svg.ownerDocument.createElementNS(svg.namespaceURI, tag)
    for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value)
    parent.appendChild(el)
    return el
  }
  function label(parent, x, y, text, max = 70) {
    const el = add(parent, "text", { x, y, "text-anchor": "middle", fill: ink, "font-size": 14, "pointer-events": "none" })
    el.textContent = text
    if (String(text).length * 8 > max) {
      el.setAttribute("lengthAdjust", "spacingAndGlyphs")
      el.setAttribute("textLength", max)
    }
  }
  function point(x, y, radius = 5) { return { kind: "point", x, y, radius } }
  // Keep repeated display text out of the single accessible button name.
  const mirrorLabels = add(svg, "g", { "aria-hidden": "true" })
  const maximum = marks.reduce((v, m) => Math.max(v, m.value), 1)
  const anchors = sets.map((name, i) => {
    const a = i * 2 * Math.PI / n - Math.PI / 2
    const x = width / 2 + (width / 2 - 60) * Math.cos(a)
    const y = height / 2 + (height / 2 - 44) * Math.sin(a)
    if (intersections) label(svg, 36 + i * 72, 23, name, 65)
    if (matrix) {
      label(svg, 128 + i * 76, 24, name)
      label(svg, 44, 66 + i * 52, name, 81)
      for (let j = 0; j < n; j++) {
        add(svg, "rect", { x: 92 + j * 76, y: 37 + i * 52, width: 72, height: 48, fill: "var(--record-tint)" })
        label(svg, 128 + j * 76, 66 + i * 52, i === j ? "—" : 0)
      }
    }
    return { x, y }
  })
  const axisX = i => 54 + (width - 108) * i / (axes.length - 1)
  const axisY = (i, v) => {
    const { categories, domain } = axes[i]
    const fraction = parallel ? 1 - (v - domain[0]) / (domain[1] - domain[0])
      : (categories.indexOf(v) + .5) / categories.length
    return 54 + (height - 88) * fraction
  }
  if (parallel || kind === "trajectories") axes.forEach(({ name, domain, categories }, i) => {
    const x = axisX(i)
    add(svg, "line", { x1: x, x2: x, y1: 54, y2: height - 34, stroke: guide, "stroke-width": 2 })
    label(svg, x, 21, name, 100)
    for (const v of domain ?? categories) label(svg, x, axisY(i, v) + (parallel && v === domain[0] ? 21 : -10), v, 100)
  })
  // Wide targets make a thin path easier to reach. Paint them all
  // beneath the actual ink so a later target cannot steal a visible line.
  const hitLayer = add(svg, "g", { "aria-hidden": "true", cursor: "pointer" })
  const hits = []
  function draw(g, { key, value }, index) {
    if (intersections) {
      const y = 51 + index * 37
      const start = n * 72 + 9
      const length = (width - start - 51) * value / maximum
      add(g, "rect", { x: 2, y: y - 16, width: width - 4, height: 32, fill: index % 2 ? "var(--record-tint)" : "transparent" })
      if (key.length > 1) add(g, "line", { x1: 36 + sets.indexOf(key[0]) * 72, x2: 36 + sets.indexOf(key.at(-1)) * 72,
        y1: y, y2: y, stroke: "currentColor", "stroke-width": 3 })
      sets.forEach((s, i) => add(g, "circle", { cx: 36 + i * 72, cy: y, r: 7,
        stroke: "currentColor", fill: key.includes(s) ? "currentColor" : "var(--record-paper)" }))
      add(g, "rect", { "data-bar": "", x: start, y: y - 10, width: length, height: 20, fill: "currentColor" })
      label(g, start + length + 24, y + 5, value, 41)
      return { kind: "rect", x: start, y: y - 10, width: length, height: 20 }
    }
    if (matrix || network) {
      const [i, j] = key.map(k => sets.indexOf(k))
      if (matrix) {
        function cell(row, column) {
          const x = 92 + column * 76, y = 37 + row * 52
          add(g, "rect", { "data-cell": "", x, y, width: 72, height: 48, fill: "var(--record-paper)" })
          add(g, "rect", { x, y, width: 72, height: 48, fill: "currentColor", opacity: .09 + .26 * value / maximum })
          add(g, "rect", { x, y: y + 41, width: 72 * value / maximum, height: 7, fill: "currentColor" })
          label(row < column ? g : mirrorLabels, x + 36, y + 26, value, 65)
          return { kind: "rect", x, y, width: 72, height: 48 }
        }
        cell(j, i)
        return cell(i, j)
      }
      const [a, b] = [anchors[i], anchors[j]]
      const line = { x1: a.x, y1: a.y, x2: b.x, y2: b.y }
      hits[index] = add(hitLayer, "line", { ...line, stroke: "transparent", "stroke-width": 18 })
      add(g, "line", { ...line, stroke: "currentColor", "stroke-width": 1 + 11 * value / maximum })
      return point((a.x + b.x) / 2, (a.y + b.y) / 2)
    }
    const points = key.map((v, i) => [axisX(i), axisY(i, v)])
    const coords = points.map(p => p.join(",")).join(" ")
    hits[index] = add(hitLayer, "polyline", { points: coords, fill: "none", stroke: "transparent", "stroke-width": 13 })
    add(g, "polyline", { points: coords, fill: "none", stroke: "currentColor", "stroke-width": 2.5 })
    points.forEach(([cx, cy]) => add(g, "circle", { cx, cy, r: 4, fill: "currentColor" }))
    return point(...points[0])
  }
  const rows = marks.map((mark, i) => {
    const g = add(svg, "g", { role: "button", tabindex: i ? -1 : 0, "data-record-mark": i, "aria-label": mark.label })
    g.style.cursor = "pointer"
    const shape = draw(g, mark, i)
    return { g, shape, hit: hits[i] }
  })
  svg.appendChild(mirrorLabels)
  if (network) anchors.forEach(({ x, y }, i) => {
    add(svg, "circle", { cx: x, cy: y, r: 10, fill: ink, "pointer-events": "none" })
    label(svg, x, y + (y > height / 2 ? 28 : -18), sets[i], 90)
  })
  if (!marks.length && !matrix && !network) label(svg, width / 2, height / 2, "No records", width)
  // The numeric axes a brush can run along, each with the box a reader drags in.
  const numeric = parallel ? dimensions.map(({ name, domain }, i) =>
    ({ name, dimension: "y", domain, box: { x: axisX(i) - 24, y: 54, width: 48, height: height - 88 } }))
    : intersections && marks.length ? [{ name: "Count", dimension: "x", domain: [0, maximum],
      box: { x: n * 72 + 9, y: 35, width: width - n * 72 - 60, height: marks.length * 37 - 5 } }] : []
  return { width, height, rows, axes: numeric }
}
