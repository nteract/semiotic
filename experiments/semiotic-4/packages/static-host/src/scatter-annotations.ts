import { annotationPainter, type ProjectedAnnotationFrame } from "./annotation-layer.js"
import { resolveAnnotations, type AnnotationPoint, type ChartAnnotation } from "./annotation-spec.js"
import { observePlotResize } from "./resize-paint.js"
import { loadAnnotationSolver } from "./runtime.js"
import type { StaticWasmSource } from "./types.js"
import type { AnswerCallout } from "@semiotic-experiment/host-core/core/semantic.js"
import { withAnswerNotes } from "./answer-notes.js"

type SourceId = string | number
interface ScatterGeometry {
  xDomain: [number, number] | null
  yDomain: [number, number] | null
  rows: { id: number; x: number | null; y: number | null; radius?: number | null }[]
  sourceMap: [number, SourceId][]
  marks: [number, number, number][]
  selected: number | null
  presentation: {
    viewport: { width: number; height: number }
    plotRect: { x: number; y: number; width: number; height: number }
    legend: { radius: number }
  }
}

type ScatterAnnotation = Exclude<ChartAnnotation, { type: "forecast" | "envelope" | "category-highlight" }>

type Regression = boolean | "linear" | "polynomial" | "loess" | {
  id?: string
  method?: "linear" | "polynomial" | "loess"
  order?: number
  bandwidth?: number
  color?: string
  strokeWidth?: number
  strokeDasharray?: string
  label?: string
}

/** The shorthand uses the existing fitted annotation and its live projection. */
export async function scatterAnnotations(input: readonly ScatterAnnotation[] | {
  regression: Regression
  annotations?: readonly ScatterAnnotation[]
}, options: { source?: StaticWasmSource } = {}) {
  let specs: readonly ScatterAnnotation[]
  if ("regression" in input) {
    const { regression, annotations = [] } = input
    const config = typeof regression === "string" ? { method: regression } :
      typeof regression === "boolean" ? {} : regression
    if (!config || typeof config !== "object" || Array.isArray(config) ||
        !["linear", "polynomial", "loess"].includes(config.method ?? "linear"))
      throw TypeError("Expected a linear, polynomial or loess regression")
    specs = regression ? [{ ...config, type: "trend", layer: "under" }, ...annotations] : annotations
  } else specs = input
  const solve = await loadAnnotationSolver(options.source)
  return (doc: Document) => {
    const painter = annotationPainter(doc, solve)
    const sticky = new Map<string, AnnotationPoint>()
    const ns = "http://www.w3.org/2000/svg"
    const overlay = doc.createElementNS(ns, "svg")
    overlay.setAttribute("data-scatter-annotations", "")
    overlay.style.cssText = "position:absolute;inset:0;width:100%;height:100%;pointer-events:none"
    const plot = doc.createElementNS(ns, "svg")
    plot.setAttribute("overflow", "hidden")
    overlay.append(plot)
    const underlay = overlay.cloneNode(false) as SVGSVGElement
    underlay.removeAttribute("data-scatter-annotations")
    underlay.setAttribute("data-scatter-underlay", "")
    underlay.setAttribute("aria-hidden", "true")
    const underPlot = plot.cloneNode(false) as SVGSVGElement
    underlay.append(underPlot)
    let current: ProjectedAnnotationFrame | undefined
    let visible: readonly ChartAnnotation[] = specs
    let displayedSurface: SVGSVGElement | HTMLCanvasElement | undefined
    let renderedScale = ""
    function pixelScale() {
      const matrix = plot.getScreenCTM()
      return matrix ? Math.hypot(matrix.a, matrix.b) + "/" + Math.hypot(matrix.c, matrix.d) : ""
    }
    function draw(frame: ProjectedAnnotationFrame) {
      painter.paint(plot, frame)
      const below = plot.querySelector('[data-layer="annotation-underlay"]')
      if (below && displayedSurface) {
        underPlot.replaceChildren(below)
        if (displayedSurface.previousElementSibling !== underlay) displayedSurface.before(underlay)
      } else underlay.remove()
      renderedScale = pixelScale()
    }
    const stopResize = observePlotResize(overlay, () => {
      const scale = pixelScale()
      if (current && scale !== renderedScale) draw(current)
    })
    return {
      readPlaced: painter.readPlaced,
      setAnswers(notes: readonly AnswerCallout[]) { visible = withAnswerNotes(specs, notes) },
      paint(surface: SVGSVGElement | HTMLCanvasElement, scene: ScatterGeometry) {
        const { viewport, plotRect, legend } = scene.presentation
        displayedSurface = surface
        surface.style.position = "relative"
        for (const el of [overlay, underlay]) el.setAttribute("viewBox", "0 0 " + viewport.width + " " + viewport.height)
        for (const [key, value] of Object.entries(plotRect)) {
          plot.setAttribute(key, String(value))
          underPlot.setAttribute(key, String(value))
        }
        if (surface.nextElementSibling !== overlay) surface.after(overlay)
        const ids = new Map(scene.sourceMap)
        const points = scene.marks.map(([id, x, y]) => ({ id: ids.get(id)!, x, y }))
        const visibleIds = new Set(scene.marks.map(([id]) => id))
        const drawn = scene.rows.filter(row => visibleIds.has(row.id))
        const radii = new Map(drawn.map(row => [row.id, row.radius]))
        // "latest" follows ingestion order even if the last observation
        // has no mark. Statistical fits only see the drawn observations.
        const last = scene.rows.at(-1)
        const annotations = resolveAnnotations({
          lastRetainedId: last && ids.get(last.id),
          chart: "scatter", plot: plotRect, xDomain: scene.xDomain, yDomain: scene.yDomain,
          points, rows: drawn.map(row => ({ ...row, id: ids.get(row.id)! })), categories: [], bars: []
        }, visible, sticky)
        const obstacles = annotations.some(a => a.text || a.widget) ? scene.marks.map(([id, x, y]) => {
          const r = (radii.get(id) ?? legend.radius) + Number(id === scene.selected)
          const left = Math.max(0, x - r), top = Math.max(0, y - r)
          return { x: left, y: top, width: Math.min(plotRect.width, x + r) - left,
            height: Math.min(plotRect.height, y + r) - top }
        }) : []
        const next = { width: plotRect.width, height: plotRect.height, annotations, obstacles }
        draw(next)
        current = next
      },
      dispose() {
        current = undefined
        stopResize()
        painter.dispose()
        sticky.clear()
        overlay.remove()
        underlay.remove()
      }
    }
  }
}
