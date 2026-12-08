import { annotationPainter, type AnnotationSolve, type ProjectedAnnotationFrame } from "./annotation-layer.js"
import { annotationObstacles } from "./annotation-obstacles.js"
import { resolveAnnotations, type ChartAnnotation } from "./annotation-spec.js"
import type { AnswerCallout, StaticScene } from "./types.js"
import { withAnswerNotes } from "./answer-notes.js"

export function staticAnnotations(doc: Document, solve: AnnotationSolve, specs: readonly ChartAnnotation[]) {
  const painter = annotationPainter(doc, solve)
  const sticky = new Map<string, { x: number; y: number }>()
  let scene: StaticScene | undefined
  let projected: ProjectedAnnotationFrame
  let visible = specs
  return {
    readPlaced: painter.readPlaced,
    setAnswers(notes: readonly AnswerCallout[]) {
      if (!notes.length && visible === specs) return false
      visible = withAnswerNotes(specs, notes)
      scene = undefined
      return true
    },
    paint(plot: SVGSVGElement, next: StaticScene, foreground?: SVGSVGElement) {
      if (scene !== next) {
        const annotations = resolveAnnotations(next, visible, sticky)
        projected = { ...next.plotRect, annotations, obstacles: annotations.some(a => a.text || a.widget) ? annotationObstacles(next) : [] }
        scene = next
      }
      painter.paint(plot, projected, foreground)
    },
    dispose() { painter.dispose(); sticky.clear(); scene = undefined }
  }
}
