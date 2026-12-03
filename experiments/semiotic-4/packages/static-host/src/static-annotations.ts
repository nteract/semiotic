import { annotationPainter, type AnnotationSolve, type ProjectedAnnotationFrame } from "./annotation-layer.js"
import { annotationObstacles } from "./annotation-obstacles.js"
import { resolveAnnotations, type ChartAnnotation } from "./annotation-spec.js"
import type { StaticScene } from "./types.js"

export function staticAnnotations(doc: Document, solve: AnnotationSolve, specs: readonly ChartAnnotation[]) {
  const painter = annotationPainter(doc, solve)
  const sticky = new Map<string, { x: number; y: number }>()
  let scene: StaticScene | undefined
  let projected: ProjectedAnnotationFrame
  return {
    paint(plot: SVGSVGElement, next: StaticScene) {
      if (scene !== next) {
        const annotations = resolveAnnotations(next, specs, sticky)
        projected = { ...next.plotRect, annotations, obstacles: annotations.some(a => a.text || a.widget) ? annotationObstacles(next) : [] }
        scene = next
      }
      painter.paint(plot, projected)
    },
    dispose() { painter.dispose(); sticky.clear(); scene = undefined }
  }
}
