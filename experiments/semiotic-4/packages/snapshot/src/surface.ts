import { clippedMark } from "./core/clip-hit.js"
import { markClip, paintCanvas } from "./core/scatter-canvas.js"
import type { SnapshotArtifact } from "./artifact.js"

export type SnapshotRenderer = "svg" | "canvas"
type Variant = SnapshotArtifact["variants"][number]
type Hit = Pick<MouseEvent, "target" | "clientX" | "clientY">

const svgNS = "http://www.w3.org/2000/svg"

function svgSurface(doc: Document, variant: Variant, selected: number | null) {
  const { title, viewport, plotRect: box, axes, legend } = variant.presentation
  function node<K extends keyof SVGElementTagNameMap>(
    tag: K, parent: SVGElement | null, attrs: Record<string, string | number>, text?: string
  ) {
    const el = doc.createElementNS(svgNS, tag)
    for (const [name, val] of Object.entries(attrs)) el.setAttribute(name, String(val))
    if (text !== undefined) el.textContent = text
    parent?.append(el)
    return el
  }
  const svg = node("svg", null, { width: viewport.width, height: viewport.height, "font-family": "sans-serif",
    viewBox: `0 0 ${viewport.width} ${viewport.height}`, role: "img", "aria-label": title })
  node("title", svg, {}, title)
  const translated = node("g", svg, { transform: `translate(${box.x} ${box.y})` })
  const axis = node("g", translated, { "data-layer": "axes", "pointer-events": "none", "font-family": "monospace", "font-size": 11, fill: "#394957" })
  node("path", axis, { d: `M0 0 V${box.height} H${box.width}`, fill: "none", stroke: "#79909e" })
  for (const { pixel, label } of axes.x.ticks) {
    const g = node("g", axis, { "data-axis": "x", transform: `translate(${pixel} ${box.height})` })
    node("path", g, { d: "M0 0v5", stroke: "#79909e" })
    node("text", g, { y: 19, "text-anchor": pixel === 0 ? "start" : pixel === box.width ? "end" : "middle" }, label)
  }
  for (const { pixel, label } of axes.y.ticks) {
    const g = node("g", axis, { "data-axis": "y", transform: `translate(0 ${pixel})` })
    node("path", g, { d: "M0 0h-5", stroke: "#79909e" })
    node("text", g, { x: -8, dy: ".35em", "text-anchor": "end" }, label)
  }
  const clip = markClip(variant.presentation)
  const marks = node("svg", translated, { "data-layer": "marks", "aria-hidden": "true", x: clip.x, y: clip.y, width: clip.width, height: clip.height,
    viewBox: `${clip.x} ${clip.y} ${clip.width} ${clip.height}`, overflow: "hidden", fill: legend.fill })
  const circles = new Map<number, SVGCircleElement>()
  for (const [id, x, y] of variant.marks) {
    circles.set(id, node("circle", marks, { "data-record-id": id, "data-source-id": id, cx: x, cy: y, r: legend.radius }))
  }
  const labels = node("g", translated, { "data-layer": "labels", "pointer-events": "none", fill: "#162936" })
  node("text", labels, { y: -42, "font-size": 18, "font-weight": 600 }, title)
  node("text", labels, { y: -14, "font-size": 12 }, axes.y.label)
  node("text", labels, { y: box.height + 41, "font-size": 12 }, axes.x.label)
  const key = node("g", translated, { "data-layer": "legend", "pointer-events": "none", transform: `translate(0 ${box.height + 64})` })
  node("circle", key, { cx: 3, cy: 0, r: legend.radius, fill: legend.fill })
  node("text", key, { x: 15, dy: ".35em", "font-size": 12, fill: "#394957" }, legend.label)

  let previous: SVGCircleElement | undefined
  function select(id: number | null) {
    previous?.removeAttribute("stroke")
    previous?.removeAttribute("stroke-width")
    previous?.removeAttribute("data-selected")
    previous = id === null ? undefined : circles.get(id)
    if (previous) {
      previous.setAttribute("stroke", "#121d28")
      previous.setAttribute("stroke-width", "2")
      previous.dataset.selected = "true"
    }
  }
  select(selected)
  return { element: svg, select, hit(event: Hit) {
    const target = clippedMark(marks, "[data-record-id]", event.target, event.clientX, event.clientY)
    return target ? Number(target.getAttribute("data-record-id")) : null
  } }
}

function canvasSurface(doc: Document, variant: Variant, initial: number | null) {
  const element = doc.createElement("canvas")
  const { plotRect: box, viewport, legend, title } = variant.presentation
  element.setAttribute("role", "img")
  element.setAttribute("aria-label", title)
  let selected = initial
  function draw() {
    paintCanvas(element, { presentation: { ...variant.presentation, selected }, marks: variant.marks }, doc.defaultView!.devicePixelRatio || 1)
  }
  draw()
  return { element, select(id: number | null) { selected = id; draw() }, hit(event: Hit) {
    if (event.target !== element) return null
    const rect = element.getBoundingClientRect()
    if (!rect.width || !rect.height) return null
    const x = (event.clientX - rect.left) * viewport.width / rect.width - box.x
    const y = (event.clientY - rect.top) * viewport.height / rect.height - box.y
    const clip = markClip(variant.presentation)
    if (x < clip.x || y < clip.y || x > clip.x + clip.width || y > clip.y + clip.height) return null
    // Inverse scale maps the pointer into the compiled clip. Last paint wins ties.
    for (let i = variant.marks.length - 1; i >= 0; --i) {
      const [id, cx, cy] = variant.marks[i]
      const radius = legend.radius + Number(id === selected)
      if ((x - cx) ** 2 + (y - cy) ** 2 <= radius ** 2) return id
    }
    return null
  } }
}

export function snapshotSurface(doc: Document, variant: Variant, renderer: SnapshotRenderer, selected: number | null) {
  const surface = renderer === "canvas" ? canvasSurface(doc, variant, selected) : svgSurface(doc, variant, selected)
  surface.element.style.cssText = "display:block;width:100%;height:auto"
  surface.element.dataset.variantId = variant.id
  const byId = new Map(variant.marks.map(mark => [mark[0], mark]))
  return { ...surface, byId }
}
