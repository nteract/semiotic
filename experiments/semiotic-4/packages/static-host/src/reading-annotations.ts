import { annotationPainter, type ProjectedAnnotationFrame } from "./annotation-layer.js"
import { resolveAnnotations, type AnnotationPoint } from "./annotation-spec.js"
import { observePlotResize } from "./resize-paint.js"
import { loadAnnotationSolver } from "./runtime.js"
import type { StaticWasmSource } from "./types.js"
import type { AnswerCallout } from "@semiotic-experiment/host-core/core/semantic.js"
import { withAnswerNotes } from "./answer-notes.js"

/** What a chart tells the layer about the frame it drew. */
export interface ReadingScene {
  /** The chart's outer size and the plot's rectangle within it. */
  viewport: { width: number; height: number; plot: { x: number; y: number; width: number; height: number } }
  /** Each reading's source ID and the box of its mark, in the plot's own coordinates. */
  marks: readonly { id: string; box: { left: number; top: number; width: number; height: number } }[]
}

// A callout steers clear of at most this many marks, nearest its anchor first.
const maxObstacles = 512

/**
 * The layer a chart paints its answers with. Give the result to a
 * chart mount as `options.annotations`; `setAnswerAnnotations` on the chart's
 * handle then places up to two callouts beside the readings they name, with
 * the placement solver every other chart's annotations use.
 *
 * The layer is an SVG over the chart. The marks underneath retain their styles and event targets.
 */
export async function readingAnnotations(options: { source?: StaticWasmSource } = {}) {
  const solve = await loadAnnotationSolver(options.source)
  return (doc: Document) => {
    const painter = annotationPainter(doc, solve)
    const sticky = new Map<string, AnnotationPoint>()
    const ns = "http://www.w3.org/2000/svg"
    const overlay = doc.createElementNS(ns, "svg")
    overlay.setAttribute("data-reading-annotations", "")
    overlay.style.cssText = "position:absolute;inset:0;width:100%;height:100%;pointer-events:none"
    const plot = doc.createElementNS(ns, "svg")
    plot.setAttribute("overflow", "visible")
    overlay.append(plot)
    let current: ProjectedAnnotationFrame | undefined
    let notes: readonly AnswerCallout[] = []
    let renderedScale = ""
    function pixelScale() {
      const matrix = plot.getScreenCTM()
      return matrix ? Math.hypot(matrix.a, matrix.b) + "/" + Math.hypot(matrix.c, matrix.d) : ""
    }
    function draw(frame: ProjectedAnnotationFrame) {
      painter.paint(plot, frame)
      renderedScale = pixelScale()
    }
    const stopResize = observePlotResize(overlay, () => {
      const scale = pixelScale()
      if (current && scale !== renderedScale) draw(current)
    })
    return {
      readPlaced: painter.readPlaced,
      setAnswers(next: readonly AnswerCallout[]) { notes = next },
      paint(surface: HTMLCanvasElement | SVGSVGElement, scene: ReadingScene) {
        const { viewport } = scene
        const { x, y, width, height } = viewport.plot
        overlay.setAttribute("viewBox", "0 0 " + viewport.width + " " + viewport.height)
        for (const [key, value] of Object.entries({ x, y, width, height })) plot.setAttribute(key, String(value))
        // The chart's plot group is the positioned box; the layer lies over all of it.
        if (overlay.parentNode !== surface.parentNode) surface.parentNode?.append(overlay)
        // A chart with no answer to show is not asked for its marks.
        const marks = notes.length ? scene.marks : []
        const named = new Set(notes.map(note => note.pointId))
        const points = []
        for (const mark of marks) {
          if (named.has(mark.id)) points.push({ id: mark.id, x: mark.box.left + mark.box.width / 2, y: mark.box.top + mark.box.height / 2 })
        }
        const annotations = resolveAnnotations({
          chart: "scatter", plot: viewport.plot, xDomain: null, yDomain: null, points, rows: [], categories: [], bars: []
        }, withAnswerNotes([], notes), sticky)
        const obstacles = annotations.length ? nearest(marks, annotations, width, height) : []
        const next = { width, height, annotations, obstacles }
        draw(next)
        current = next
      },
      dispose() {
        current = undefined
        stopResize()
        painter.dispose()
        sticky.clear()
        overlay.remove()
      }
    }
  }
}

/** The marks a callout must not cover: those nearest the anchors, clipped to the plot. */
function nearest(marks: ReadingScene["marks"], anchors: readonly AnnotationPoint[], width: number, height: number) {
  const distance = (box: ReadingScene["marks"][number]["box"]) => {
    const cx = box.left + box.width / 2, cy = box.top + box.height / 2
    return Math.min(...anchors.map(anchor => (anchor.x - cx) ** 2 + (anchor.y - cy) ** 2))
  }
  const ranked = marks.length <= maxObstacles ? marks
    : marks.map(mark => ({ mark, far: distance(mark.box) })).sort((a, b) => a.far - b.far).slice(0, maxObstacles).map(entry => entry.mark)
  const obstacles = []
  for (const { box } of ranked) {
    const left = Math.max(0, box.left), top = Math.max(0, box.top)
    const right = Math.min(width, box.left + box.width), bottom = Math.min(height, box.top + box.height)
    if (right > left && bottom > top) obstacles.push({ x: left, y: top, width: right - left, height: bottom - top })
  }
  return obstacles
}
