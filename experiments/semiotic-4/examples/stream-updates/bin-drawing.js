import { svg } from "./board.js"

const ranges = (axis) =>
  Array.from({ length: axis.bins }, (_, i) => [
    axis.start + i * axis.step,
    axis.start + (i + 1) * axis.step
  ])
const interval = ([lo, hi], tail) =>
  tail ? lo + " or more" : lo + " to under " + hi

export function binDrawing(scene, title) {
  const heat = scene.chart === "heatmap",
    left = 53,
    top = 16,
    width = 352,
    height = 137
  const root = svg("svg", {
    viewBox: "0 0 430 202",
    role: "group",
    "aria-label": title
  })
  root.append(svg("title", {}, title))
  // Capacity is a common upper bound for every bin over this chart's lifetime.
  // Keeping the display scale fixed makes each change independent of its neighbors.
  const x = ranges(scene.x),
    y = heat ? ranges(scene.y) : [],
    peak = scene.capacity
  const bw = width / x.length,
    bh = heat ? height / y.length : height
  const label = (x, y, text, anchor = "middle") =>
    root.append(
      svg(
        "text",
        { x, y, "text-anchor": anchor, "font-size": 10, fill: "#344a42" },
        text
      )
    )
  label(left + width / 2, 195, "Delay (minutes)")
  label(left, 10, heat ? "Load (units)" : "Shipments", "start")
  x.forEach((range, i) =>
    label(
      left + (i + 0.5) * bw,
      173,
      heat && i === x.length - 1 ? range[0] + "+" : range.join("–")
    )
  )
  if (heat)
    y.forEach((range, i) =>
      label(
        left - 8,
        top + height - (i + 0.5) * bh + 3,
        i === y.length - 1 ? range[0] + "+" : range.join("–"),
        "end"
      )
    )
  else
    for (const n of new Set([0, Math.round(peak / 2), peak])) {
      const cy = top + height - (n / peak) * height
      root.append(
        svg("line", {
          x1: left,
          y1: cy,
          x2: left + width,
          y2: cy,
          stroke: "#d8dfd7"
        })
      )
      label(left - 8, cy + 3, n, "end")
    }
  const cells = scene.counts.map((_, key) => {
    const col = key % x.length,
      row = Math.floor(key / x.length)
    const x0 = left + col * bw + 1,
      y0 = top + height - (row + 1) * bh + 1
    const description = [
      "Delay " + interval(x[col], heat && col === x.length - 1) + " minutes"
    ]
    if (heat)
      description.push(
        "Load " + interval(y[row], row === y.length - 1) + " units"
      )
    const group = svg("g", {
      class: "mark",
      tabindex: 0,
      role: "img",
      "data-key": key
    })
    const rect = svg("rect", {
      x: x0,
      y: y0,
      width: bw - 2,
      height: bh - 2,
      rx: 2,
      fill: "#49836b"
    })
    group.append(rect)
    const value = heat
      ? svg("text", {
          x: x0 + (bw - 2) / 2,
          y: y0 + (bh - 2) / 2 + 4,
          "text-anchor": "middle",
          "font-size": 12,
          "pointer-events": "none"
        })
      : null
    if (value) group.append(value)
    root.append(group)
    return { group, rect, value, description }
  })
  function update(changes) {
    for (const [key, count] of changes) {
      const { group, rect, value, description } = cells[key]
      const info = [
        ...description,
        count + " shipment" + (count === 1 ? "" : "s")
      ]
      group.dataset.count = String(count)
      group.dataset.info = info.join("\n")
      group.setAttribute("aria-label", info.join(". "))
      if (heat) {
        const intensity = Math.sqrt(count / peak)
        rect.setAttribute("fill", "hsl(162 34% " + (95 - 57 * intensity) + "%)")
        value.setAttribute("fill", intensity > 0.65 ? "white" : "#243f35")
        value.textContent = String(count)
      } else {
        const heightPx = (count / peak) * height
        rect.setAttribute("y", String(top + height - heightPx))
        rect.setAttribute("height", String(heightPx))
      }
    }
  }
  update(scene.counts.entries())
  const children = [...root.children]
  return { root, update, prepare() { root.replaceChildren(...children) } }
}
