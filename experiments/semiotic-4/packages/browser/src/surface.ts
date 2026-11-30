import type { ScatterFrame } from "./types.js"
import { paintCanvas } from "./canvas.js"

export type ScatterRenderer = "svg" | "canvas"
interface Bounds { left: number, width: number, top: number, bottom: number }
export interface ScatterSurface {
  element: SVGSVGElement | HTMLCanvasElement
  hit(event: MouseEvent): number | null
  bounds(id: number): Bounds | null
}

export function scatterSurface(doc: Document, frame: ScatterFrame, renderer: ScatterRenderer): ScatterSurface {
  const { scene, svg } = frame
  const win = doc.defaultView!
  if (renderer === "svg") {
    const parsed = new win.DOMParser().parseFromString(svg, "image/svg+xml").documentElement
    const element = doc.importNode(parsed, true)
    if (!(element instanceof win.SVGSVGElement) ||
        element.getAttribute("data-source-revision") !== String(scene.sceneRevision)) {
      throw new Error("The SVG and semantic scene must describe the committed revision")
    }
    element.style.cssText = "display:block;max-width:100%;height:auto"
    const marks = '[data-layer="marks"] circle[data-record-id]'
    return {
      element,
      hit(event) {
        const mark = event.target instanceof win.Element ? event.target.closest(marks) : null
        return mark && element.contains(mark) ? Number(mark.getAttribute("data-record-id")) : null
      },
      bounds(id) {
        return element.querySelector(marks + '[data-record-id="' + id + '"]')?.getBoundingClientRect() ?? null
      }
    }
  }
  if (renderer !== "canvas") throw new TypeError("Unsupported scatter renderer")
  const element = doc.createElement("canvas")
  const { viewport, plotRect, legend, title, evidence } = scene.presentation
  element.style.cssText = "display:block;max-width:100%;height:auto"
  element.style.width = viewport.width + "px"
  element.setAttribute("role", "img")
  element.setAttribute("aria-label", title + ". " + evidence.drawn + " of " + evidence.retained + " records plotted. " + evidence.omitted + " omitted.")
  element.dataset.sourceRevision = String(scene.sceneRevision)
  paintCanvas(element, scene, win.devicePixelRatio || 1)
  const byId = new Map(scene.marks.map(mark => [mark[0], mark]))
  return {
    element,
    hit(event) {
      if (event.target !== element) return null
      const box = element.getBoundingClientRect()
      if (!box.width || !box.height) return null
      const x = (event.clientX - box.left) / box.width * viewport.width - plotRect.x
      const y = (event.clientY - box.top) / box.height * viewport.height - plotRect.y
      if (x < 0 || x > plotRect.width || y < 0 || y > plotRect.height) return null
      // Later marks paint over earlier marks, including coincident records.
      for (let i = scene.marks.length - 1; i >= 0; --i) {
        const [id, cx, cy] = scene.marks[i]
        const radius = legend.radius + Number(id === scene.selected)
        if ((x - cx) ** 2 + (y - cy) ** 2 <= radius ** 2) return id
      }
      return null
    },
    bounds(id) {
      const mark = byId.get(id)
      if (!mark) return null
      const box = element.getBoundingClientRect()
      const sx = box.width / viewport.width
      const sy = box.height / viewport.height
      const cx = plotRect.x + mark[1]
      const cy = plotRect.y + mark[2]
      return {
        left: box.left + (cx - legend.radius) * sx,
        width: legend.radius * 2 * sx,
        top: box.top + (cy - legend.radius) * sy,
        bottom: box.top + (cy + legend.radius) * sy
      }
    }
  }
}
