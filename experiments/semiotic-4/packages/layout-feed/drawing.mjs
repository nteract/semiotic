// The host compiles authored geometry once. Canvas, SVG, picking and the
// highlight layer all read that same set of paths, including composite marks.
import { seriesColor } from "./solver-geometry.mjs"
const defaults = { text: "#18323c", muted: "#566b73", surface: "#ffffff", edge: "#637c88",
  rise: "#24724b", fall: "#ba4128" }

function paint(part, look, row) {
  const style = row && !part.text && look.style(row.index)
  function ink(value) {
    if (value === "none") return value
    if (look.forced) return look.ink(value === "surface" ? "surface" : "text", "#000000")
    if (value === "series") return look.series(row?.series ?? 0, seriesColor(row?.series ?? 0))
    return value.startsWith("#") ? value : look.ink(value, defaults[value])
  }
  const fill = part.line ? "none" : ink(part.fill ?? (part.text ? "text" : "series"))
  const stroke = ink(part.stroke ?? (part.line ? row?.colored ? "series" : "edge" : "none"))
  return {
    fill: !look.forced && !part.line && style?.fill || fill,
    stroke: !look.forced && style?.stroke || stroke,
    width: style?.strokeWidth ?? part.strokeWidth ?? look.sizes.stroke,
    dash: style?.dash ?? part.dash ?? [],
    opacity: (part.opacity ?? 1) * (style?.opacity ?? 1),
    strokeOpacity: style?.strokeOpacity ?? 1, fillOpacity: style?.fillOpacity ?? 1
  }
}

function trace(ctx, part, look, row, factor = 1, emphasis) {
  const { fill, stroke, opacity, dash, width, fillOpacity, strokeOpacity } = paint(part, look, row)
  ctx.save()
  const text = part.text
  if (text) {
    ctx.font = text.size + "px " + look.font("system-ui")
    ctx.textAlign = text.anchor === "middle" ? "center" : text.anchor
    ctx.textBaseline = "middle"
  }
  if (fill !== "none") {
    ctx.globalAlpha = opacity * fillOpacity * factor
    ctx.fillStyle = fill
    if (text) ctx.fillText(text.text, text.x, text.y)
    else ctx.fill(part.path, "evenodd")
  }
  if (stroke !== "none" || emphasis && !text) {
    ctx.globalAlpha = emphasis ? 1 : opacity * strokeOpacity * factor
    ctx.strokeStyle = emphasis ? look.ink(emphasis === "selected" ? "selection" : "cursor", "#162939") : stroke
    ctx.lineWidth = emphasis ? (part.line ? width : 0) + (emphasis === "selected" ? look.selection.strokeWidth : look.sizes.cursor) : width
    ctx.setLineDash(dash)
    if (text) ctx.strokeText(text.text, text.x, text.y)
    else ctx.stroke(part.path)
  }
  ctx.restore()
}

export function emphasize(scene, ctx, index, kind, look) {
  const row = scene.rows[index]
  for (const part of row.parts) trace(ctx, part, look, row, 1, kind)
}

export function draw(scene, ctx, cursor, { look, highlighted }) {
  for (const part of scene.background) trace(ctx, part, look)
  for (const row of scene.rows) {
    const factor = highlighted && !highlighted.has(row.series) ? look.selection.opacity : 1
    for (const part of row.parts) trace(ctx, part, look, row, factor, row.index === cursor && "cursor")
  }
  for (const part of scene.foreground) trace(ctx, part, look)
}

export function pick(scene, ctx, x, y, look) {
  ctx.save()
  try {
    ctx.resetTransform()
    return scene.rows.findLastIndex(row => row.selectable && row.items.some(part => {
      const { fill, stroke, width, dash } = paint(part, look, row)
      const { left, top, width: w, height: h } = part.box
      const half = stroke === "none" ? 0 : width / 2
      if (x < left - half || x > left + w + half || y < top - half || y > top + h + half) return false
      if (fill !== "none" && ctx.isPointInPath(part.path, x, y, "evenodd")) return true
      if (stroke === "none") return false
      ctx.lineWidth = width
      ctx.setLineDash(dash)
      return ctx.isPointInStroke(part.path, x, y)
    }))
  } finally { ctx.restore() }
}

function escape(value) {
  return String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;")
}

// Only the checked vocabulary is written. Both targets take their element
// geometry and paint attributes from here, including text and zoom.
function attributes(part, look, row, factor = 1, emphasis) {
  const { fill, stroke, opacity, width, dash, fillOpacity, strokeOpacity } = paint(part, look, row)
  const focus = emphasis && !part.text
  return { fill, stroke: focus ? look.ink(emphasis === "selected" ? "selection" : "cursor", "#162939") : stroke,
    "stroke-width": focus ? (part.line ? width : 0) + (emphasis === "selected" ? look.selection.strokeWidth : look.sizes.cursor) : width,
    opacity: factor, "fill-opacity": opacity * fillOpacity, "stroke-opacity": focus ? 1 : opacity * strokeOpacity,
    "stroke-dasharray": dash.length ? dash.join(" ") : "none" }
}

function geometry(part) {
  const t = part.text
  if (t) return { x: t.x, y: t.y, "font-size": t.size, "text-anchor": t.anchor, "dominant-baseline": "central" }
  return { d: part.d, "fill-rule": "evenodd",
    ...(part.transform && { transform: part.transform, "vector-effect": "non-scaling-stroke" }) }
}

function set(element, values) {
  for (const [name, value] of Object.entries(values)) {
    if (element.getAttribute(name) !== String(value)) element.setAttribute(name, value)
  }
}

export function svgPainter() {
  let prior, groups, decorations
  return (scene, graphic, cursor, { selected, look, highlighted }) => {
    if (prior !== scene) {
      const append = (parent, name) => {
        const element = graphic.ownerDocument.createElementNS("http://www.w3.org/2000/svg", name)
        parent.append(element)
        return element
      }
      const layer = (parent, parts) => parts.map(part => {
        const element = append(parent, part.text ? "text" : "path")
        set(element, geometry(part))
        if (part.text) element.textContent = part.text.text
        return { part, element }
      })
      graphic.replaceChildren()
      decorations = layer(graphic, scene.background)
      groups = scene.rows.map(row => {
        const group = append(graphic, "g")
        group.dataset.sourceId = row.id
        return { group, items: layer(group, row.parts) }
      })
      decorations.push(...layer(graphic, scene.foreground))
      prior = scene
    }
    set(graphic, { "font-family": look.font("system-ui") })
    for (const { element, part } of decorations) set(element, attributes(part, look))
    for (const row of scene.rows) {
      const { group, items } = groups[row.index]
      const kind = row.index === selected ? "selected" : row.index === cursor ? "cursor" : undefined
      const dim = !kind && (selected >= 0 || highlighted && !highlighted.has(row.series))
      set(group, { opacity: dim ? look.selection.opacity : 1, "data-selected": row.index === selected })
      for (const { element, part } of items) set(element, attributes(part, look, row, 1, kind))
    }
  }
}

export function svg(scene, placed, title, description, text) {
  const { look, viewport, chrome } = placed
  const { width, height, plot } = viewport
  function element(part, row) {
    const attrs = { ...geometry(part), ...attributes(part, look, row) }
    const content = Object.entries(attrs).map(([key, value]) => ' ' + key + '="' + escape(value) + '"').join("")
    if (part.text) return "<text" + content + ">" + escape(part.text.text) + "</text>"
    return "<path" + content + "/>"
  }
  const layer = pieces => pieces.map(part => element(part)).join("")
  const body = scene.rows.map(row => '<g data-source-id="' + escape(row.id) + '"><title>' +
    escape(text(row)) + '</title>' + row.parts.map(part => element(part, row)).join("") + '</g>').join("")
  return '<svg xmlns="http://www.w3.org/2000/svg" role="img" width="' + width + '" height="' + height +
    '" viewBox="' + [-plot.x, -plot.y, width, height].join(" ") + '" font-family="' + escape(look.font("system-ui")) +
    '"><title>' + escape(title) + '</title>' + (description ? '<desc>' + escape(description) + '</desc>' : "") +
    chrome + '<svg width="' + plot.width + '" height="' + plot.height + '" overflow="hidden">' +
    layer(scene.background) + body + layer(scene.foreground) + '</svg></svg>'
}
