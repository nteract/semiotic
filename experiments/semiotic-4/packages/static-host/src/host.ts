import { staticTable } from "./presentation.js"
import { loadStaticRenderer } from "./runtime.js"
import type { StaticFrame, StaticRequest, StaticWasmSource } from "./types.js"

const namespace = "http://www.w3.org/2000/svg"
const elements = new Set(["svg", "g", "path", "rect", "line", "circle", "text", "title", "desc"])
const attributes = new Set([
  "viewBox", "width", "height", "x", "y", "x1", "x2", "y1", "y2", "cx", "cy", "r", "d", "dx", "dy",
  "transform", "overflow", "font-size", "font-weight", "font-family", "text-anchor", "dominant-baseline",
  "stroke-width", "stroke-linecap", "stroke-linejoin", "opacity", "role", "aria-label", "tabindex",
  "data-layer", "data-axis", "data-source-id", "data-value"
])

// Copy the native engine's SVG vocabulary. This also keeps links, listeners,
// URL paint servers and executable elements out of the live document.
function copySvg(doc: Document, element: Element): SVGElement {
  if (element.namespaceURI !== namespace || !elements.has(element.localName)) throw new Error("Unexpected static chart SVG element")
  const copy = doc.createElementNS(namespace, element.localName)
  for (const attr of Array.from(element.attributes)) {
    if (attributes.has(attr.name) || (["stroke", "fill"].includes(attr.name) && /^(?:#[a-f\d]{3,8}|[a-z]+)$/i.test(attr.value))) {
      copy.setAttribute(attr.name, attr.value)
    }
  }
  for (const child of Array.from(element.childNodes)) {
    if (child.nodeType === 1) copy.append(copySvg(doc, child as Element))
    else if (child.nodeType === 3) copy.append(child.textContent ?? "")
  }
  return copy
}

function dataTable(doc: Document, data: ReturnType<typeof staticTable>) {
  const table = doc.createElement("table")
  table.createCaption().textContent = data.caption
  const header = table.createTHead().insertRow()
  for (const label of data.columns) {
    const cell = doc.createElement("th")
    cell.scope = "col"
    cell.textContent = label
    header.append(cell)
  }
  const body = table.createTBody()
  for (const row of data.rows) {
    const tr = body.insertRow()
    for (const value of row.cells) tr.insertCell().textContent = value
  }
  return table
}

let tooltipId = 0

function display(element: HTMLElement, frame: StaticFrame) {
  const doc = element.ownerDocument
  const view = doc.defaultView!
  const parsed = new view.DOMParser().parseFromString(frame.svg, "image/svg+xml").documentElement
  if (parsed.localName !== "svg") throw new Error("Invalid static chart SVG")
  const svg = copySvg(doc, parsed)
  svg.style.cssText = "display:block;max-width:100%;height:auto"
  // Label individual marks for keyboard users as well as the enclosing plot.
  svg.setAttribute("role", "group")
  svg.setAttribute("aria-label", frame.scene.labels.title)
  // A one-pixel baseline or small point can shrink below a CSS pixel when the
  // SVG is scaled. Keep its ink and coordinates, and enlarge its pointer target.
  for (const mark of svg.querySelectorAll<SVGElement>("[data-source-id]")) {
    mark.style.stroke = "transparent"
    mark.style.strokeWidth = "6px"
    mark.style.vectorEffect = "non-scaling-stroke"
  }
  const data = staticTable(frame.scene)
  const texts = new Map(data.rows.map(row => [row.id, row.tooltip]))
  const plot = doc.createElement("div")
  plot.style.position = "relative"
  const tooltip = doc.createElement("div")
  tooltip.id = "semiotic-static-tooltip-" + ++tooltipId
  tooltip.setAttribute("role", "tooltip")
  tooltip.style.cssText = "position:absolute;z-index:1;pointer-events:none;background:#17212b;color:white;padding:4px 8px;border-radius:3px;max-width:100%;box-sizing:border-box;overflow-wrap:anywhere"
  tooltip.hidden = true
  plot.append(svg, tooltip)
  const table = dataTable(doc, data)
  element.append(plot, table)

  let mark: Element | null = null
  let anchor = { x: 0.5, y: 0.5 }
  function hide() {
    mark?.removeAttribute("aria-describedby")
    mark = null
    tooltip.hidden = true
  }
  function position() {
    if (!mark) return
    const box = mark.getBoundingClientRect()
    const bounds = plot.getBoundingClientRect()
    const x = box.left + box.width * anchor.x - bounds.left
    const y = box.top + box.height * anchor.y - bounds.top
    const tip = tooltip.getBoundingClientRect()
    tooltip.style.left = Math.max(0, Math.min(x + 8, bounds.width - tip.width)) + "px"
    tooltip.style.top = Math.max(0, y >= tip.height + 8 ? y - tip.height - 8 : y + 8) + "px"
  }
  function show(event: Event) {
    const target = event.target instanceof view.Element ? event.target.closest("[data-source-id]") : null
    const text = target && texts.get(target.getAttribute("data-source-id")!)
    if (!target || !text) { hide(); return }
    if (mark !== target) hide()
    mark = target
    const box = mark.getBoundingClientRect()
    anchor = event instanceof view.MouseEvent
      ? { x: (event.clientX - box.left) / (box.width || 1), y: (event.clientY - box.top) / (box.height || 1) }
      : { x: 0.5, y: 0.5 }
    tooltip.textContent = text
    tooltip.hidden = false
    mark.setAttribute("aria-describedby", tooltip.id)
    position()
  }
  svg.addEventListener("pointerover", show)
  svg.addEventListener("pointermove", show)
  svg.addEventListener("focusin", show)
  svg.addEventListener("pointerout", hide)
  svg.addEventListener("focusout", hide)
  svg.addEventListener("keydown", event => { if (event.key === "Escape") hide() })
  const observer = new view.ResizeObserver(position)
  observer.observe(svg)
  return () => {
    observer.disconnect()
    plot.remove()
    table.remove()
  }
}

/** Attach after hydration. Disposing during a download prevents a late mount. */
export function attachStaticChart(element: HTMLElement, request: StaticRequest, options: {
  source?: StaticWasmSource
  fallbackElement?: HTMLElement
} = {}): () => void {
  let active = true
  let clear: (() => void) | undefined
  const fallback = options.fallbackElement
  const status = element.ownerDocument.createElement("p")
  status.setAttribute("role", "status")
  status.textContent = "Loading interactive chart…"
  element.append(status)
  async function start() {
    try {
      const render = await loadStaticRenderer(options.source)
      if (!active) return
      clear = display(element, render(request))
      if (fallback) fallback.hidden = true
      status.remove()
    } catch (error) {
      if (!active) return
      status.setAttribute("role", "alert")
      status.textContent = "Interactive chart unavailable. " + (error instanceof Error ? error.message : String(error))
    }
  }
  void start()
  return () => {
    active = false
    clear?.()
    status.remove()
    if (fallback) fallback.hidden = false
  }
}
