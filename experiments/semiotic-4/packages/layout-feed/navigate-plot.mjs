/** All input uses logical plot coordinates, including a CSS-scaled canvas. */
export function navigatePlot(canvas, chart, size, subject, held) {
  const win = canvas.ownerDocument.defaultView
  const controller = new win.AbortController()
  const listen = (node, event, fn) => node.addEventListener(event, fn, {
    capture: true, passive: false, signal: controller.signal
  })
  function point(event) {
    const box = canvas.getBoundingClientRect()
    return [(event.clientX - box.left) * size().width / box.width,
      (event.clientY - box.top) * size().height / box.height]
  }
  const plot = canvas.parentElement
  plot.style.touchAction = "none"
  plot.style.cursor = "grab"
  let drag, moved = false
  let frame, pending = 0, anchor
  function stopZoom() {
    if (frame !== undefined) win.cancelAnimationFrame(frame)
    frame = undefined
    pending = 0
  }
  function zoom() {
    frame = undefined
    const step = Math.abs(pending) < .002 ? pending : pending * .32
    pending -= step
    chart.zoomBy(step, anchor)
    if (pending) frame = win.requestAnimationFrame(zoom)
  }
  listen(canvas, "wheel", event => {
    if (event.ctrlKey || event.metaKey || !event.deltaY) return
    event.preventDefault()
    if (subject !== "nodes") return chart.zoomBy(event.deltaY < 0 ? .5 : -.5, point(event))
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? size().height : 1
    const delta = Math.max(-.24, Math.min(.24, -event.deltaY * unit / 500))
    anchor = point(event)
    if (win.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      stopZoom()
      return chart.zoomBy(delta, anchor)
    }
    if (pending * delta < 0) stopZoom()
    pending = Math.max(-.6, Math.min(.6, pending + delta))
    if (frame === undefined) frame = win.requestAnimationFrame(zoom)
  })
  listen(canvas, "pointerdown", event => {
    if (!event.isPrimary || event.button !== 0) return
    stopZoom()
    // A pan by touch ends without a click, so the next press starts afresh.
    moved = false
    // A pointer that picked up a node moves the node, not the view.
    if (held?.(event)) return
    drag = { id: event.pointerId, start: point(event) }
    canvas.setPointerCapture(event.pointerId)
    plot.style.cursor = "grabbing"
  })
  listen(canvas, "pointermove", event => {
    if (!drag || drag.id !== event.pointerId) return
    const p = point(event)
    const dx = p[0] - drag.start[0], dy = p[1] - drag.start[1]
    if (!moved && Math.hypot(dx, dy) < 3) return
    moved = true
    drag.start = p
    event.stopImmediatePropagation()
    chart.pan(dx, dy)
  })
  for (const event of ["pointerup", "pointercancel", "lostpointercapture"]) listen(canvas, event, e => {
    if (e.pointerId === drag?.id) {
      drag = undefined
      plot.style.cursor = "grab"
    }
  })
  listen(canvas, "click", event => {
    if (moved) event.stopImmediatePropagation()
    moved = false
  })
  const help = "Use plus and minus to zoom, Alt and arrow keys to move, and 0 to fit all " + subject + "."
  plot.setAttribute("aria-description", [plot.getAttribute("aria-description"), help].filter(Boolean).join(" "))
  listen(plot, "keydown", event => {
    if (event.target !== plot || event.ctrlKey || event.metaKey) return
    stopZoom()
    const delta = { ArrowRight: [-48, 0], ArrowLeft: [48, 0], ArrowUp: [0, 48], ArrowDown: [0, -48] }[event.key]
    if (event.altKey && delta) chart.pan(...delta)
    else if (event.key === "0") chart.fit()
    else if (["+", "=", "-"].includes(event.key)) chart.zoomBy(event.key === "-" ? -1 : 1)
    else return
    event.preventDefault()
  })
  return () => { stopZoom(); controller.abort() }
}
