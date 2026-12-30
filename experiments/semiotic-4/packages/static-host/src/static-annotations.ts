import { annotationPainter, type AnnotationSolve, type ProjectedAnnotationFrame } from "./annotation-layer.js"
import { pathDirection } from "./path-direction.js"
import { annotationObstacles, pathInk, type PathInk } from "./annotation-obstacles.js"
import { resolveAnnotations, type ChartAnnotation } from "./annotation-spec.js"
import type { AnswerCallout, StaticScene } from "./types.js"
import { withAnswerNotes } from "./answer-notes.js"

export function staticAnnotations(doc: Document, solve: AnnotationSolve, specs: readonly ChartAnnotation[], direction = false) {
  const painter = annotationPainter(doc, solve)
  const sticky = new Map<string, { x: number; y: number }>()
  let scene: StaticScene | undefined
  let projected: ProjectedAnnotationFrame
  let visible = specs
  let ink: PathInk | undefined
  return {
    readPlaced: painter.readPlaced,
    measure(svg: SVGSVGElement, next: StaticScene) {
      ink = next.chart === "line" ? pathInk(svg, next) : undefined
    },
    setAnswers(notes: readonly AnswerCallout[]) {
      if (!notes.length && visible === specs) return false
      visible = withAnswerNotes(specs, notes)
      scene = undefined
      return true
    },
    paint(plot: SVGSVGElement, next: StaticScene, foreground?: SVGSVGElement) {
      if (scene !== next) {
        const annotations = resolveAnnotations(next, visible, sticky)
        for (const note of annotations) note.color ??= next.theme?.colors.text
        const sizes = ink
        projected = { ...next.plotRect, annotations,
          cue: direction && sizes ? (sx, sy, labels) => pathDirection(next, annotations, sizes, sx, sy, labels) : undefined,
          obstacles: annotations.some(a => a.text || a.widget) ? annotationObstacles(next, sizes) : [] }
        scene = next
      }
      painter.paint(plot, projected, foreground)
    },
    dispose() { painter.dispose(); sticky.clear(); scene = undefined }
  }
}
