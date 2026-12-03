import type { ProjectedAnnotationFrame, MountedAnnotationLayer } from "./annotation-layer.js"
import type { StaticWasmSource } from "./types.js"
import { loadAnnotationSolver } from "./runtime.js"

/** Mount on a zero-origin plot SVG; annotations and obstacles share its viewBox coordinates. */
export async function mountAnnotationLayer(plot: SVGSVGElement, initial: ProjectedAnnotationFrame,
  options: { source?: StaticWasmSource } = {}): Promise<MountedAnnotationLayer> {
  const [module, solve] = await Promise.all([import("./annotation-layer.js"), loadAnnotationSolver(options.source)])
  const painter = module.annotationPainter(plot.ownerDocument, solve)
  let current = initial
  let disposed = false
  painter.paint(plot, initial)
  const observer = new plot.ownerDocument.defaultView!.ResizeObserver(() => painter.paint(plot, current))
  observer.observe(plot)
  return {
    update(frame) {
      if (disposed) throw new Error("Annotation layer disposed")
      painter.paint(plot, frame)
      current = frame
    },
    dispose() { disposed = true; observer.disconnect(); painter.dispose() }
  }
}
