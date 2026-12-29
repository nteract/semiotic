import { interior, svgInterior, definition as tileDefinition } from "@semiotic-experiment/host-core/core/interior.js"
// The host compiles authored geometry once. Canvas, SVG, picking and the
// highlight layer all read that same set of paths, including composite marks.
import { seriesColor } from "./solver-geometry.mjs"
const defaults = { text: "#18323c", muted: "#566b73", surface: "#ffffff", edge: "#637c88",
  rise: "#24724b", fall: "#ba4128", caution: "#8f5a00", note: "#2a6294" }

function transparent(color) {
  return color?.startsWith("#") && ((color.length === 5 && color.endsWith("0")) ||
    (color.length === 9 && color.endsWith("00")))
}

function paint(part, look, row) {
  const rule = row && !part.text && look.style(row.index)
  // Shading and guides belong to the view. A rule can fade them, not recolor them.
  const style = rule && part.aside ? { opacity: rule.opacity, fillOpacity: rule.fillOpacity } : rule
  function ink(value) {
    if (value === "none" || transparent(value)) return "none"
    if (look.forced) return look.ink(value === "surface" || part.aside === "shade" ? "surface" : "text", "#000000")
    if (value === "series") return look.series(row?.series ?? 0, seriesColor(row?.series ?? 0))
    return value.startsWith("#") ? value : look.ink(value, defaults[value])
  }
  const fill = part.line ? "none" : ink(part.fill ?? (part.text ? "text" : "series"))
  const stroke = ink(part.stroke ?? (part.line ? row?.colored ? "series" : "edge" : "none"))
  const opacity = (part.opacity ?? 1) * (style?.opacity ?? 1)
  const fillOpacity = style?.fillOpacity ?? 1, strokeOpacity = style?.strokeOpacity ?? 1
  const resolvedFill = !part.line && style?.fill ? (look.forced ? ink("series") : style.fill) : fill
  const resolvedStroke = style?.stroke ? (look.forced ? ink("text") : style.strokeFromMark ? (part.line ? stroke : fill) : style.stroke) : stroke
  return {
    tile: !part.line && style?.tile,
    fill: opacity && (fillOpacity || style?.tile) && !transparent(resolvedFill) ? resolvedFill : "none",
    stroke: opacity * strokeOpacity && !transparent(resolvedStroke) ? resolvedStroke : "none",
    width: style?.strokeWidth ?? part.strokeWidth ?? look.sizes.stroke,
    dash: style?.dash ?? part.dash ?? [],
    opacity, strokeOpacity, fillOpacity
  }
}

// A stroke keeps its width in plot pixels as the camera moves. Clip each
// component before taking the union so disjoint offscreen pieces stay hidden.
export function footprint(row, plot, look) {
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity
  for (const part of row.items) {
    const { box } = part
    const { fill, stroke, width } = paint(part, look, row.separate ? undefined : row)
    if (fill === "none" && stroke === "none") continue
    const pad = stroke === "none" ? 0 : width / 2
    const x = Math.max(0, box.left - pad), y = Math.max(0, box.top - pad)
    const x2 = Math.min(plot.width, box.left + box.width + pad)
    const y2 = Math.min(plot.height, box.top + box.height + pad)
    if (x2 <= x || y2 <= y) continue
    left = Math.min(left, x)
    top = Math.min(top, y)
    right = Math.max(right, x2)
    bottom = Math.max(bottom, y2)
  }
  if (left === Infinity) return { box: { left: 0, top: 0, width: 0, height: 0 }, selectable: false, shape: null }
  const width = right - left, height = bottom - top
  return { box: { left, top, width, height }, selectable: true, shape: { kind: "rect", x: left, y: top, width, height } }
}

function trace(ctx, part, look, row, factor = 1, focus, outlineOnly = false) {
  const emphasis = part.aside ? undefined : focus
  const { fill, stroke, opacity, dash, width, fillOpacity, strokeOpacity, tile } = paint(part, look, row)
  ctx.save()
  const text = part.text
  if (text) {
    ctx.font = text.size + "px " + look.font("system-ui")
    ctx.textAlign = text.anchor === "middle" ? "center" : text.anchor
    ctx.textBaseline = "middle"
  }
  if (!outlineOnly && fill !== "none") {
    interior(ctx, fill, { tile, fillOpacity }, opacity * factor, 1, part.box)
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
  if (row.proxy) for (const part of row.items) trace(ctx, part, look, undefined, 1, kind, true)
}

export function draw(scene, ctx, cursor, { look, highlighted }) {
  for (const part of scene.background) trace(ctx, part, look)
  for (const row of scene.paintOrder) {
    const factor = highlighted && !highlighted.has(row.series) ? look.selection.opacity : 1
    if (row.index === cursor) emphasize(scene, ctx, cursor, "cursor", look)
    else for (const part of row.parts) trace(ctx, part, look, row, factor)
  }
  for (const part of scene.foreground) trace(ctx, part, look)
}

export function pick(scene, ctx, x, y, look) {
  ctx.save()
  try {
    ctx.resetTransform()
    return scene.paintOrder.findLast(row => row.pointer && row.selectable && row.items.some(part => {
      const { fill, stroke, width, dash } = paint(part, look, row.separate ? undefined : row)
      const { left, top, width: w, height: h } = part.box
      const half = stroke === "none" ? 0 : width / 2
      if (x < left - half || x > left + w + half || y < top - half || y > top + h + half) return false
      if (fill !== "none" && ctx.isPointInPath(part.path, x, y, "evenodd")) return true
      if (stroke === "none") return false
      ctx.lineWidth = width
      ctx.setLineDash(dash)
      return ctx.isPointInStroke(part.path, x, y)
    }))?.index ?? -1
  } finally { ctx.restore() }
}

function escape(value) {
  return String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;")
}

// Only the checked vocabulary is written. Both targets take their element
// geometry and paint attributes from here, including text and zoom.
function attributes(part, look, row, factor = 1, emphasis) {
  const { fill, stroke, opacity, width, dash, fillOpacity, strokeOpacity } = paint(part, look, row)
  const focus = emphasis && !part.text && !part.aside
  // Offset only the camera transform. The SVG viewBox still scales pen
  // widths and dashes with its container, as Canvas and picking do.
  const scale = part.scale ?? 1
  const pen = focus ? (part.line ? width : 0) + (emphasis === "selected" ? look.selection.strokeWidth : look.sizes.cursor) : width
  return { fill, stroke: focus ? look.ink(emphasis === "selected" ? "selection" : "cursor", "#162939") : stroke,
    "stroke-width": pen / scale,
    opacity: factor, "fill-opacity": opacity * fillOpacity, "stroke-opacity": focus ? 1 : opacity * strokeOpacity,
    "stroke-dasharray": dash.length ? dash.map(n => n / scale).join(" ") : "none" }
}

function geometry(part) {
  const t = part.text
  if (t) return { x: t.x, y: t.y, "font-size": t.size, "text-anchor": t.anchor, "dominant-baseline": "central" }
  return { d: part.d, "fill-rule": "evenodd",
    ...(part.transform && { transform: part.transform }) }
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
      groups = []
      for (const row of scene.paintOrder) {
        const group = append(graphic, "g")
        group.dataset.sourceId = row.id
        groups[row.index] = { group, items: layer(group, row.parts), proxy: row.proxy && layer(group, row.items) }
      }
      decorations.push(...layer(graphic, scene.foreground))
      prior = scene
    }
    set(graphic, { "font-family": look.font("system-ui") })
    for (const { element, part } of decorations) set(element, attributes(part, look))
    for (const row of scene.rows) {
      const { group, items, proxy } = groups[row.index]
      const kind = row.index === selected ? "selected" : row.index === cursor ? "cursor" : undefined
      const dim = !kind && (selected >= 0 || highlighted && !highlighted.has(row.series))
      set(group, { opacity: dim ? look.selection.opacity : 1, "data-selected": row.index === selected })
      for (const item of items) {
        const { element, part } = item
        const attrs = attributes(part, look, row, 1, kind)
        const rule = look.style(row.index)
        const tile = !part.aside && !part.text && attrs.fill !== "none" && rule?.tile
        if (tile !== item.tile || attrs.fill !== item.color) {
          item.pattern?.remove()
          item.tile = tile
          item.color = attrs.fill
          item.pattern = tile && svgInterior(element, tile, attrs.fill, part.box)
        }
        if (item.pattern) {
          attrs.fill = "url(#" + item.pattern.id + ")"
          attrs["fill-opacity"] = (part.opacity ?? 1) * (rule.opacity ?? 1) * (tile.pulse ?? 1)
        }
        set(element, attrs)
      }
      if (proxy) for (const { element, part } of proxy) set(element, kind
        ? { ...attributes(part, look, undefined, 1, kind), fill: "none", visibility: "visible" }
        : { visibility: "hidden" })
    }
  }
}

export function svg(scene, placed, title, description, text) {
  const { look, viewport, chrome } = placed
  const { width, height, plot } = viewport
  let patternIndex = 0
  function element(part, row) {
    const attrs = { ...geometry(part), ...attributes(part, look, row) }
    const attributesOf = values => Object.entries(values).map(([key, value]) => ' ' + key + '="' + escape(value) + '"').join("")
    const rule = row && !part.aside && !part.text && look.style(row.index)
    let definition = ""
    if (rule?.tile && attrs.fill !== "none") {
      const tile = tileDefinition(rule.tile, attrs.fill, part.box, patternIndex++)
      const write = ({ tag, attrs, children }) => "<" + tag + attributesOf(attrs) + ">" + children.map(write).join("") + "</" + tag + ">"
      definition = "<defs>" + write(tile) + "</defs>"
      attrs.fill = "url(#" + tile.attrs.id + ")"
      attrs["fill-opacity"] = (part.opacity ?? 1) * (rule.opacity ?? 1)
    }
    if (rule?.state) attrs["data-state"] = rule.state
    const content = attributesOf(attrs)
    if (part.text) return "<text" + content + ">" + escape(part.text.text) + "</text>"
    return definition + "<path" + content + "/>"
  }
  const layer = pieces => pieces.map(part => element(part)).join("")
  const body = scene.paintOrder.map(row => '<g data-source-id="' + escape(row.id) + '"><title>' +
    escape(text(row) + (look.states.has(row.id) ? " · " + look.states.get(row.id) : "")) + '</title>' + row.parts.map(part => element(part, row)).join("") + '</g>').join("")
  return '<svg xmlns="http://www.w3.org/2000/svg" role="img" width="' + width + '" height="' + height +
    '" viewBox="' + [-plot.x, -plot.y, width, height].join(" ") + '" font-family="' + escape(look.font("system-ui")) +
    '"><title>' + escape(title) + '</title>' + (description ? '<desc>' + escape(description) + '</desc>' : "") +
    chrome + '<svg width="' + plot.width + '" height="' + plot.height + '" overflow="hidden">' +
    layer(scene.background) + body + layer(scene.foreground) + '</svg></svg>'
}
