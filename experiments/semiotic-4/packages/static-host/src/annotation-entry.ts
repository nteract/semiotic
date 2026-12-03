import type { ProjectedAnnotationFrame, MountedAnnotationLayer } from "./annotation-layer.js"
import type { StaticWasmSource } from "./types.js"
import { observePlotResize } from "./resize-paint.js"
import { loadAnnotationSolver } from "./runtime.js"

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
