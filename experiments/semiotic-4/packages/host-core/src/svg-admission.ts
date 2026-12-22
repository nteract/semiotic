import { HostError } from "./errors.js"

const namespace = "http://www.w3.org/2000/svg"
const elements = new Set(["svg", "g", "path", "rect", "line", "circle", "text", "title", "desc"])
const attributes = new Set([
  "viewBox", "width", "height", "x", "y", "x1", "x2", "y1", "y2", "cx", "cy", "r", "d", "dx", "dy",
  "transform", "overflow", "font-size", "font-weight", "font-family", "text-anchor", "dominant-baseline",
  "stroke-width", "stroke-linecap", "stroke-linejoin", "opacity", "role", "aria-label", "tabindex",
  "data-layer", "data-axis", "data-source-id", "data-value", "data-bar-trace", "data-record-id", "data-selected", "data-source-revision",
  "fill-opacity", "stroke-opacity", "stroke-dasharray", "rx", "data-state", "data-size", "data-coincident", "aria-hidden"
])
// The three paint forms the engines write: a color, a design system's own
// property with a color fallback, and a theme role over either. Nothing else
// is admitted, so no `url()` or arbitrary CSS reaches the page.
const color = "#[a-f\\d]{3,8}"
const external = `var\\(--[\\w-]{1,64}, ${color}\\)`
const paint = new RegExp(`^(?:${color}|[a-z]+|${external}|var\\(--semiotic-[a-z\\d-]{1,48}, (?:${color}|${external})\\))$`, "i")

function copy(doc: Document, element: Element): SVGElement {
  if (element.namespaceURI !== namespace || !elements.has(element.localName)) {
    throw new HostError({ error: "unexpectedSvg", element: element.localName }, "Unexpected chart SVG element")
  }
  const admitted = doc.createElementNS(namespace, element.localName)
  for (const attr of Array.from(element.attributes)) {
    if ((attr.name === "pointer-events" && attr.value === "none") ||
        attributes.has(attr.name) || (["stroke", "fill"].includes(attr.name) && paint.test(attr.value))) {
      admitted.setAttribute(attr.name, attr.value)
    }
  }
  for (const child of Array.from(element.childNodes)) {
    if (child.nodeType === 1) admitted.append(copy(doc, child as Element))
    else if (child.nodeType === 3) admitted.append(child.textContent ?? "")
  }
  return admitted
}

/**
 * Admit an engine's SVG into the page. The markup is parsed in its own
 * document and rebuilt element by element from a fixed vocabulary: nine
 * element names, the attributes the engines write, and three paint forms.
 * Links, listeners, `style`, `id`, URL paint servers and executable elements
 * are never copied, whatever the string contains. Every host uses this, so a
 * chart drawn by any engine reaches the page through one gate.
 */
export function admitSvg(doc: Document, source: string): SVGSVGElement {
  const view = doc.defaultView
  if (!view) throw new TypeError("A browser document is required")
  const parsed = new view.DOMParser().parseFromString(source, "image/svg+xml").documentElement
  if (parsed.localName !== "svg" || parsed.namespaceURI !== namespace) {
    throw new HostError({ error: "unexpectedSvg", element: parsed.localName }, "Invalid chart SVG")
  }
  const admitted = copy(doc, parsed)
  // The namespace declaration is restated so that the admitted chart
  // serializes as the standalone SVG the engine wrote.
  admitted.setAttributeNS("http://www.w3.org/2000/xmlns/", "xmlns", namespace)
  return admitted as SVGSVGElement
}
