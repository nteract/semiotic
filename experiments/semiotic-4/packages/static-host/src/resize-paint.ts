// A tooltip or annotation can change the bounds of another observed plot.
// Coalesce paints after resize delivery so every observer sees a stable layout.
export function observePlotResize(plot: Element, paint: () => void) {
  const view = plot.ownerDocument.defaultView!
  let frame: number | undefined
  const observer = new view.ResizeObserver(() => {
    if (frame !== undefined) return
    frame = view.requestAnimationFrame(() => {
      frame = undefined
      paint()
    })
  })
  observer.observe(plot)
  return () => {
    observer.disconnect()
    if (frame !== undefined) view.cancelAnimationFrame(frame)
  }
}
