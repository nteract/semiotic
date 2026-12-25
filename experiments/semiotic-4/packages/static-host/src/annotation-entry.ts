import type { ProjectedAnnotationFrame, MountedAnnotationLayer } from "./annotation-layer.js"
import type { StaticWasmSource } from "./types.js"
import { observePlotResize } from "./resize-paint.js"
import { loadAnnotationSolver } from "./runtime.js"
import type { ProjectedMark } from "@semiotic-experiment/host-core/core/marks.js"
import type { ProjectedAnnotation } from "./annotation-spec.js"

/** Use the same projected subject in a note. Keep its source evidence on the
 * projection and leave the label solver free to move just the label. */
export function annotateMark(mark: ProjectedMark, text: string = mark.label): ProjectedAnnotation & { evidence: ProjectedMark } {
  const { shape } = mark
  const anchor = shape.kind === "rect" ? { x: shape.x + shape.width / 2, y: shape.y + shape.height / 2 }
    : shape.kind === "circle" ? { x: shape.cx, y: shape.cy } : { x: shape.x2, y: shape.y2 }
  return { id: mark.id, kind: shape.kind, origin: "authored", ...anchor, text, shapes: [shape],
    description: mark.label + " · " + mark.value, evidence: mark }
}

/** Mount on a zero-origin plot SVG; annotations and obstacles share its viewBox coordinates. */
export async function mountAnnotationLayer(plot: SVGSVGElement, initial: ProjectedAnnotationFrame,
  options: { source?: StaticWasmSource } = {}): Promise<MountedAnnotationLayer> {
  const [module, solve] = await Promise.all([import("./annotation-layer.js"), loadAnnotationSolver(options.source)])
  const painter = module.annotationPainter(plot.ownerDocument, solve)
  let current = initial
  let disposed = false
  painter.paint(plot, initial)
  const stopResize = observePlotResize(plot, () => painter.paint(plot, current))
  return {
    update(frame) {
      if (disposed) throw new Error("Annotation layer disposed")
      painter.paint(plot, frame)
      current = frame
    },
    dispose() { disposed = true; stopResize(); painter.dispose() }
  }
}
