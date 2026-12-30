import { arrowPath } from "@semiotic-experiment/host-core/core/marks.js"
import type { AnnotationRect } from "./annotation-obstacles.js"
import type { AnnotationShape, ProjectedAnnotation } from "./annotation-spec.js"
import type { PlacedAnnotation } from "@semiotic-experiment/host-core/core/semantic.js"

type Slot = "ne" | "nw" | "se" | "sw" | "e" | "w" | "n" | "s"
interface Label {
  id: string
  x: number
  y: number
  width: number
  height: number
  priority?: number
  allowedDataOverlap?: number
  preferred?: Slot
  previous?: Slot
}
interface Placement { id: string; slot: Slot; rect: AnnotationRect }
export type AnnotationSolve = (request: { bounds: AnnotationRect; obstacles: AnnotationRect[];
  reservedLabels?: AnnotationRect[]; labels: Label[] }) => Placement[]
export interface ProjectedAnnotationFrame {
  width: number
  height: number
  annotations: readonly ProjectedAnnotation[]
  obstacles: readonly AnnotationRect[]
  /** Optional final mark, admitted only after the text solver has placed its labels in CSS pixels. */
  cue?: (sx: number, sy: number, labels: Map<string, AnnotationRect>) => ProjectedAnnotation | undefined
}
export interface MountedAnnotationLayer {
  update(frame: ProjectedAnnotationFrame): void
  dispose(): void
}

const ns = "http://www.w3.org/2000/svg"
const font = "12px sans-serif"
const padding = 4, lineHeight = 16
const safeColor = (value: string | undefined, fallback: string) =>
  value && /^(?:#[a-f\d]{3,8}|[a-z]+|(?:rgb|hsl)a?\([\d.,%\s/+\-]+\))$/i.test(value) ? value : fallback

function drawLeader(doc: Document, group: SVGGElement, a: ProjectedAnnotation, rect: AnnotationRect, color: string, sx: number, sy: number) {
  let ax = a.x * sx, ay = a.y * sy
  const x = Math.min(rect.x + rect.width, Math.max(rect.x, ax))
  const y = Math.min(rect.y + rect.height, Math.max(rect.y, ay))
  // Stop at a callout ring. Extending to the center paints over the very
  // data point the reader needs to see. Measure in the subject's coordinates.
  const ring = a.shapes?.[0]
  if ((a.kind === "callout" || a.kind === "callout-circle") && ring?.kind === "circle") {
    const length = Math.hypot((x - ax) / sx, (y - ay) / sy)
    if (length <= ring.r) return
    ax += (x - ax) * ring.r / length
    ay += (y - ay) * ring.r / length
  }
  const dx = ax - x, dy = ay - y, distance = Math.hypot(dx, dy)
  if (!distance) return
  const bend = a.leader?.type === "curve" ? Math.min(12, distance / 4) : 0
  const cx = (x + ax) / 2 - dy / distance * bend, cy = (y + ay) / 2 + dx / distance * bend
  group.append(bend
    ? svg(doc, "path", { "data-annotation-leader": "", stroke: color, fill: "none", d: `M${x} ${y}Q${cx} ${cy} ${ax} ${ay}` })
    : svg(doc, "line", { "data-annotation-leader": "", stroke: color, x1: x, y1: y, x2: ax, y2: ay }))
  if (a.leader?.end !== "arrow") return
  const tail = Math.hypot(ax - cx, ay - cy)
  const ux = (ax - cx) / tail, uy = (ay - cy) / tail
  const length = Math.min(6, distance * 0.8), wing = length * 0.55
  const bx = ax - ux * length, by = ay - uy * length
  group.append(svg(doc, "path", { "data-annotation-arrow": "", fill: color,
    d: `M${ax} ${ay}L${bx - uy * wing} ${by + ux * wing}L${bx + uy * wing} ${by - ux * wing}Z` }))
}

function svg<K extends keyof SVGElementTagNameMap>(doc: Document, tag: K, attributes: Record<string, string | number> = {}) {
  const node = doc.createElementNS(ns, tag)
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, String(value))
  return node
}

function subject(doc: Document, shape: AnnotationShape, color: string) {
  let node: SVGElement
  switch (shape.kind) {
    case "arrow": node = svg(doc, "path", { d: arrowPath(shape) }); break
    case "line": node = svg(doc, "line", { x1: shape.x1, y1: shape.y1, x2: shape.x2, y2: shape.y2 }); break
    case "rect": node = svg(doc, "rect", { x: shape.x, y: shape.y, width: shape.width, height: shape.height }); break
    case "circle": node = svg(doc, "circle", { cx: shape.cx, cy: shape.cy, r: shape.r }); break
    case "path": node = svg(doc, "path", { d: shape.d }); break
  }
  node.setAttribute("fill", safeColor(shape.fill, "none"))
  node.setAttribute("stroke", safeColor(shape.stroke, color))
  node.setAttribute("stroke-width", String(shape.strokeWidth ?? 1.5))
  if (shape.strokeDasharray) node.setAttribute("stroke-dasharray", shape.strokeDasharray)
  node.setAttribute("fill-opacity", String(shape.fillOpacity ?? 1))
  node.setAttribute("data-annotation-subject", "")
  return node
}

function preferred(dx = 0, dy = 0): Slot | undefined {
  if (!dx && !dy) return undefined
  const vertical = dy < 0 ? "n" : dy > 0 ? "s" : ""
  const horizontal = dx < 0 ? "w" : dx > 0 ? "e" : ""
  return (vertical + horizontal) as Slot
}

function cover(rect: AnnotationRect, sx: number, sy: number): AnnotationRect {
  const x = Math.floor(rect.x * sx), y = Math.floor(rect.y * sy)
  return { x, y, width: Math.ceil((rect.x + rect.width) * sx) - x, height: Math.ceil((rect.y + rect.height) * sy) - y }
}

function wrap(ctx: CanvasRenderingContext2D, lines: readonly string[], width: number) {
  const result: string[] = []
  const measure = (text: string) => ctx.measureText(text).width
  for (const source of lines) {
    let line = ""
    for (const word of source.split(/\s+/u).filter(Boolean)) {
      if (line && measure(line + " " + word) <= width) { line += " " + word; continue }
      if (line) { result.push(line); line = "" }
      if (measure(word) <= width) { line = word; continue }
      for (const ch of word) {
        if (line && measure(line + ch) > width) { result.push(line); line = "" }
        line += ch
      }
    }
    result.push(line)
  }
  return result
}

function measureRow(ctx: CanvasRenderingContext2D, text: string) {
  const m = ctx.measureText(text)
  const left = Math.max(0, m.actualBoundingBoxLeft)
  const baseline = Math.max(12, Math.ceil(m.actualBoundingBoxAscent))
  return { text, left, width: left + Math.max(m.width, m.actualBoundingBoxRight), baseline,
    height: Math.max(lineHeight, baseline + Math.ceil(m.actualBoundingBoxDescent) + 2) }
}

interface TextLayout {
  key: string
  rows: ReturnType<typeof measureRow>[]
  width: number
  height: number
}

export function annotationPainter(doc: Document, solve: AnnotationSolve) {
  const ctx = doc.createElement("canvas").getContext("2d")
  if (!ctx) throw new Error("Annotation text measurement is unavailable")
  ctx.font = font
  let previous = new Map<string, Slot>()
  let measurements = new Map<string, TextLayout>()
  let widgets = new Map<string, { render: (doc: Document) => Element; node: Element }>()
  let layer: SVGGElement | undefined
  let underlay: SVGGElement | undefined
  let readPlaced: () => PlacedAnnotation[] = () => []
  return {
    readPlaced: () => readPlaced(),
    paint(plot: SVGSVGElement, frame: ProjectedAnnotationFrame, foreground = plot) {
      const transform = plot.getScreenCTM()
      const sx = transform ? Math.hypot(transform.a, transform.b) || 1 : 1
      const sy = transform ? Math.hypot(transform.c, transform.d) || 1 : 1
      const width = Math.max(1, Math.floor(frame.width * sx))
      const height = Math.max(1, Math.floor(frame.height * sy))
      const labels: Label[] = []
      const fixed = new Map<string, { slot: "fixed"; rect: AnnotationRect }>()
      const layouts = new Map<string, TextLayout>()
      const seen = new Set<string>()
      for (const annotation of frame.annotations) {
        if (!annotation.id || seen.has(annotation.id)) throw new Error("Annotations require unique nonempty IDs")
        seen.add(annotation.id)
        if (!annotation.text && !annotation.widget) continue
        let size: { width: number; height: number } | undefined = annotation.widget
        if (!size) {
          const authored = annotation.lines ?? [annotation.text]
          const limit = Math.max(1, Math.min(annotation.wrap ?? width, width - padding * 2))
          const key = JSON.stringify([authored, limit, Boolean(annotation.noWrap)])
          let layout = measurements.get(annotation.id)
          if (layout?.key !== key) {
            const paragraphs = authored.flatMap(s => s.split("\n"))
            const rows = (annotation.noWrap ? paragraphs : wrap(ctx, paragraphs, limit)).map(row => measureRow(ctx, row))
            layout = { key, rows, width: rows.reduce((maximum, row) => Math.max(maximum, row.width), 0) + padding * 2,
              height: rows.reduce((total, row) => total + row.height, padding * 2) }
          }
          layouts.set(annotation.id, layout)
          size = layout
        }
        const label: Label = { id: annotation.id, x: Math.round(annotation.x * sx), y: Math.round(annotation.y * sy),
          width: Math.max(1, Math.ceil(size.width)), height: Math.max(1, Math.ceil(size.height)) }
        if (annotation.fixed) {
          const { horizontal, vertical } = annotation.fixed
          const ax = annotation.x * sx + (annotation.dx ?? 0), ay = annotation.y * sy + (annotation.dy ?? 0)
          const x = ax - (horizontal === "end" ? label.width : horizontal === "middle" ? label.width / 2 : 0)
          const y = ay - (vertical === "bottom" ? label.height : vertical === "middle" ? label.height / 2 : 0)
          fixed.set(label.id, { slot: "fixed", rect: { x, y, width: label.width, height: label.height } })
          continue
        }
        const side = preferred(annotation.dx, annotation.dy)
        if (side) label.preferred = side
        if (annotation.priority !== undefined) label.priority = annotation.priority
        if (annotation.allowedDataOverlap !== undefined) label.allowedDataOverlap = annotation.allowedDataOverlap
        if (previous.has(label.id)) label.previous = previous.get(label.id)
        labels.push(label)
      }
      const placements = labels.length ? solve({ bounds: { x: 0, y: 0, width, height }, labels,
        obstacles: frame.obstacles.map(r => cover(r, sx, sy)), reservedLabels: Array.from(fixed.values(), p => cover(p.rect, 1, 1)) }) : []
      const byId = new Map(placements.map(p => [p.id, p]))
      const cue = frame.cue?.(sx, sy, new Map([...fixed, ...byId].map(([id, p]) => [id, p.rect])))
      const published = cue ? [...frame.annotations, cue] : frame.annotations
      const next = svg(doc, "g", { "data-layer": "annotations", role: "group", "aria-label": "Annotations" })
      next.style.pointerEvents = "none"
      const below = svg(doc, "g", { "data-layer": "annotation-underlay", "aria-hidden": "true" })
      below.style.pointerEvents = "none"
      const nextWidgets = new Map<string, { render: (doc: Document) => Element; node: Element }>()
      const focused = doc.activeElement
      for (const a of published) {
        const color = safeColor(a.color, "#31445a")
        const placed = fixed.get(a.id) ?? byId.get(a.id)
        const name = (a.lines ?? a.text.split("\n")).filter(Boolean).join(". ")
        const group = svg(doc, "g", { "data-annotation-id": a.id, role: a.widget ? "group" : "img",
          "aria-label": [name, a.description === name ? undefined : a.description].filter(Boolean).join(". ") || a.id })
        for (const shape of a.shapes ?? []) {
          const node = subject(doc, shape, color)
          if (a.layer === "under") { node.setAttribute("data-annotation-owner", a.id); below.append(node) }
          else group.append(node)
        }
        if (placed) {
          group.setAttribute("data-annotation-side", placed.slot)
          const pixel = svg(doc, "g", { transform: "scale(" + 1 / sx + " " + 1 / sy + ")" })
          const { x, y, width: w, height: h } = placed.rect
          if (a.connector !== false) drawLeader(doc, pixel, a, placed.rect, color, sx, sy)
          pixel.append(svg(doc, "rect", { "data-annotation-label": "", fill: "white", stroke: color, rx: 3,
            x: x + 0.5, y: y + 0.5, width: Math.max(0, w - 1), height: Math.max(0, h - 1) }))
          if (a.widget) {
            const content = svg(doc, "foreignObject", { x, y, width: w, height: h })
            content.style.pointerEvents = "auto"
            const cached = widgets.get(a.id)
            const child = cached?.render === a.widget.render ? cached : { render: a.widget.render, node: a.widget.render(doc) }
            nextWidgets.set(a.id, child)
            content.append(child.node)
            pixel.append(content)
          } else {
            const text = svg(doc, "text", { "data-annotation-text": "", fill: "#17212b" })
            text.style.font = font
            let top = y + padding
            for (const row of layouts.get(a.id)!.rows) {
              const span = svg(doc, "tspan", { x: x + padding + row.left, y: top + row.baseline })
              span.textContent = row.text
              text.append(span)
              top += row.height
            }
            pixel.append(text)
          }
          group.append(pixel)
        }
        next.append(group)
      }
      layer?.remove()
      underlay?.remove()
      if (below.childElementCount) plot.prepend(below)
      foreground.append(next)
      layer = next
      underlay = below
      previous = new Map(placements.map(p => [p.id, p.slot]))
      measurements = layouts
      widgets = nextWidgets
      readPlaced = () => published.flatMap((a, index) => {
        const placed = fixed.get(a.id) ?? byId.get(a.id)
        if (!placed && !a.shapes?.length) return []
        const rect = placed?.rect
        return [{ id: a.id, kind: a.kind ?? "annotation", origin: a.origin ?? "unknown",
          text: next.children[index].getAttribute("aria-label")!, anchor: { x: a.x, y: a.y },
          ...(a.pointId === undefined ? {} : { pointId: a.pointId }),
          placement: placed && rect ? { side: placed.slot, x: rect.x / sx, y: rect.y / sy,
            width: rect.width / sx, height: rect.height / sy } : null }]
      })
      if (focused && next.contains(focused) && doc.activeElement !== focused && "focus" in focused) {
        (focused as HTMLElement).focus({ preventScroll: true })
      }
    },
    dispose() { readPlaced = () => []; layer?.remove(); underlay?.remove(); widgets.clear(); previous.clear(); measurements.clear() }
  }
}
