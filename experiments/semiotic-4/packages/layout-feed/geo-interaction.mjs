/** All input uses logical plot coordinates, including a CSS-scaled canvas. */
export function navigateMap(canvas, chart, size) {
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
  listen(canvas, "wheel", event => {
    if (event.ctrlKey || event.metaKey || !event.deltaY) return
    event.preventDefault()
    chart.zoomBy(event.deltaY < 0 ? .5 : -.5, point(event))
  })
  listen(canvas, "pointerdown", event => {
    if (!event.isPrimary || event.button !== 0) return
    drag = { id: event.pointerId, start: point(event) }
    moved = false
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
  const help = "Use plus and minus to zoom, Alt and arrow keys to move, and 0 to fit all places."
  plot.setAttribute("aria-description", [plot.getAttribute("aria-description"), help].filter(Boolean).join(" "))
  listen(plot, "keydown", event => {
    if (event.ctrlKey || event.metaKey) return
    const delta = { ArrowRight: [-48, 0], ArrowLeft: [48, 0], ArrowUp: [0, 48], ArrowDown: [0, -48] }[event.key]
    if (event.altKey && delta) chart.pan(...delta)
    else if (event.key === "0") chart.fit()
    else if (["+", "=", "-"].includes(event.key)) chart.zoomBy(event.key === "-" ? -1 : 1)
    else return
    event.preventDefault()
  })
  return () => controller.abort()
}

/** The provider is opt-in. Load one image per XYZ address across world copies.
 * Retire stale requests on pan and never paint into a detached mount. */
export function tileImages(canvas, template, attribution, refresh) {
  if (!template) return
  const doc = canvas.ownerDocument
  const credit = doc.createElement("small")
  credit.textContent = attribution
  canvas.parentElement.after(credit)
  let cache = new Map()
  const key = tile => tile.key.slice(0, 3).join("/")
  return {
    set(tiles) {
      const active = new Map()
      for (const tile of tiles) {
        const id = key(tile)
        if (active.has(id)) continue
        let img = cache.get(id)
        if (!img) {
          img = doc.createElement("img")
          img.referrerPolicy = "no-referrer"
          const [z, x, y] = tile.key
          img.onload = () => { if (cache.get(id) === img) refresh() }
          img.src = template.replaceAll("{z}", z).replaceAll("{x}", x).replaceAll("{y}", y)
        }
        active.set(id, img)
      }
      for (const [id, img] of cache) if (!active.has(id)) {
        img.onload = null
        img.removeAttribute("src")
      }
      cache = active
    },
    get(tile) {
      const img = cache.get(key(tile))
      return img?.complete && img.naturalWidth ? img : null
    },
    dispose() { this.set([]); credit.remove() }
  }
}
