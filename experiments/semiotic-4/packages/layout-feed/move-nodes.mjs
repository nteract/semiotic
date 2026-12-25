import { key } from "@semiotic-experiment/host-core/core/author-data.js"
import { coordinate } from "@semiotic-experiment/host-core/core/author-geometry.js"

/**
 * Where a reader or the application put some nodes, as an immutable value. A
 * place is in plot pixels and remembers the plot it was chosen in, so that a
 * resize carries it along. A pin for a node that is not in the data waits.
 */
export function nodePins(list = [], scales = true, plot) {
  return pins(new Map(), scales).with(list, plot)
}

function pins(held, scales) {
  const at = ({ x, y, plot: from }, plot) => scales ? {
    x: from.width === plot.width ? x : x / from.width * plot.width,
    y: from.height === plot.height ? y : y / from.height * plot.height
  } : { x, y }
  return {
    get: id => held.get(id),
    with(list, plot) {
      if (!Array.isArray(list)) throw TypeError("Expected pins as an array of { id, x, y }")
      const next = new Map(held), seen = new Set()
      for (const pin of list) {
        if (!pin || typeof pin !== "object" || Array.isArray(pin)) throw TypeError("Expected a pin as { id, x, y }")
        const id = key(pin.id, "pin.id")
        if (seen.has(id)) throw RangeError("Duplicate pin for " + id)
        seen.add(id)
        next.set(id, { x: coordinate(pin.x, id), y: coordinate(pin.y, id), plot })
      }
      return pins(next, scales)
    },
    without(ids) {
      if (ids === undefined) return pins(new Map(), scales)
      if (!Array.isArray(ids)) throw TypeError("Expected an array of node ids")
      const next = new Map(held)
      for (const id of ids) next.delete(key(id, "node id"))
      return pins(next, scales)
    },
    /** Put back a pin that `get` returned, or none. */
    replace(id, pin) {
      const next = new Map(held)
      if (pin) next.set(id, pin)
      else next.delete(id)
      return pins(next, scales)
    },
    on: plot => new Map([...held].map(([id, pin]) => [id, at(pin, plot)])),
    list: plot => [...held].map(([id, pin]) => ({ id, ...at(pin, plot) }))
  }
}

const arrows = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] }
/** A finger covers more than a small node does. */
const reach = 22

/**
 * Drag a node with a mouse, pen or finger, or press M and use the arrow keys.
 *
 * `chart` answers for the scene: `node(point, slack)` and `focused()` name a
 * node, `place(id)` gives its center on the surface, `move(id, point)` puts it
 * there, `restore(id, pin)` puts back what `pin(id)` returned, `finish(id,
 * input)` reports a completed move and `say(text)` speaks to a screen reader.
 * All points are logical plot pixels as drawn, so the camera is the chart's.
 */
export function moveNodes(canvas, chart, size, idle = "") {
  const win = canvas.ownerDocument.defaultView
  const plot = canvas.parentElement
  const controller = new win.AbortController()
  const listen = (node, event, fn, options) => node.addEventListener(event, fn, {
    capture: true, passive: false, signal: controller.signal, ...options
  })
  const scale = () => {
    const box = canvas.getBoundingClientRect()
    return { box, x: size().width / box.width, y: size().height / box.height }
  }
  function point(event) {
    const { box, x, y } = scale()
    return [(event.clientX - box.left) * x, (event.clientY - box.top) * y]
  }
  // A node never leaves the visible plot, where nobody could pick it up again.
  const inside = ([x, y]) => {
    const { width, height } = size()
    const edge = Math.min(8, width / 2, height / 2)
    return [Math.min(width - edge, Math.max(edge, x)), Math.min(height - edge, Math.max(edge, y))]
  }

  let drag, frame, suppress = false
  function draw() {
    frame = undefined
    if (!drag?.next) return
    const { id, next } = drag
    drag.next = undefined
    try {
      // A correction can remove a node while it is held.
      if (!chart.place(id)) return release()
      chart.move(id, next)
    } catch (error) {
      release()
      throw error
    }
  }
  function flush() {
    if (frame !== undefined) win.cancelAnimationFrame(frame)
    draw()
  }
  function release() {
    if (frame !== undefined) win.cancelAnimationFrame(frame)
    frame = undefined
    drag = undefined
    plot.style.cursor = idle
  }
  function cancel() {
    const { id, pin, moved } = drag
    release()
    if (moved && chart.place(id)) chart.restore(id, pin)
  }

  listen(canvas, "pointerdown", event => {
    suppress = false
    if (drag || !event.isPrimary || event.button !== 0) return
    const p = point(event)
    const id = chart.node(p, event.pointerType === "touch" ? reach * scale().x : 0)
    if (id === undefined) return
    if (keyed) drop()
    const center = chart.place(id)
    drag = { id, pointer: event.pointerId, input: event.pointerType === "touch" ? "touch" : "pointer",
      start: p, offset: [center[0] - p[0], center[1] - p[1]], pin: chart.pin(id) }
    canvas.setPointerCapture(event.pointerId)
  })
  listen(canvas, "pointermove", event => {
    if (drag?.pointer !== event.pointerId) return
    const p = point(event)
    // Keep a press that trembles a press.
    if (!drag.moved && Math.hypot(p[0] - drag.start[0], p[1] - drag.start[1]) < 3 * scale().x) return
    drag.moved = true
    event.stopImmediatePropagation()
    plot.style.cursor = "grabbing"
    drag.next = inside([p[0] + drag.offset[0], p[1] + drag.offset[1]])
    frame ??= win.requestAnimationFrame(draw)
  })
  listen(canvas, "pointerup", event => {
    if (drag?.pointer !== event.pointerId) return
    if (drag.moved) flush()
    if (!drag) return
    const { id, input, moved } = drag
    suppress = moved === true
    release()
    if (moved) chart.finish(id, input)
  })
  // The browser took the gesture, or another element took the pointer.
  for (const event of ["pointercancel", "lostpointercapture"]) listen(canvas, event, e => {
    if (drag?.pointer === e.pointerId) cancel()
  })
  listen(canvas, "click", event => {
    if (suppress) event.stopImmediatePropagation()
    suppress = false
  })
  // Only a finger on a node holds the page still. Elsewhere it scrolls.
  const hold = event => { if (drag?.input === "touch" && event.cancelable) event.preventDefault() }
  listen(canvas, "touchmove", hold)
  // An SVG path is replaced as it moves, and a touch stays with the old one.
  listen(canvas, "touchstart", event => {
    if (drag && event.target !== canvas) listen(event.target, "touchmove", hold, { capture: false })
  }, { passive: true })
  // This runs after the view has read the mark under the pointer.
  listen(canvas, "pointermove", () => {
    if (!drag) plot.style.cursor = chart.hovered() === undefined ? idle : "move"
  }, { capture: false })

  // Shift and an arrow already follow an axis, and Alt and an arrow pan. A
  // reader picks a node up instead, and the arrows are its own until then.
  let keyed
  function drop() {
    const { id, moved } = keyed
    keyed = undefined
    if (moved) chart.finish(id, "keyboard")
    return id
  }
  function report(id, text = "") {
    const at = chart.place(id, true)
    if (at) chart.say(chart.label(id) + " at " + Math.round(at[0]) + ", " + Math.round(at[1]) + text)
  }
  listen(plot, "keydown", event => {
    if (event.key === "Escape" && drag) {
      event.preventDefault()
      event.stopImmediatePropagation()
      suppress = drag.moved === true
      return cancel()
    }
    if (event.target !== plot || event.altKey || event.ctrlKey || event.metaKey) return
    if (!keyed) {
      if (event.key.toLowerCase() !== "m") return
      const id = chart.focused()
      if (id === undefined) return
      keyed = { id, pin: chart.pin(id) }
      event.preventDefault()
      event.stopImmediatePropagation()
      return chart.say("Moving " + chart.label(id) + ". Use the arrow keys, then Enter to place it or Escape to put it back.")
    }
    // Leave Tab and the browser's own keys alone.
    if (event.key.length > 1 && !/^(Arrow|Home|End|Page|Enter|Escape|Backspace|Delete)/.test(event.key)) return
    event.preventDefault()
    // The tooltip's own Escape listener is on the document.
    event.stopImmediatePropagation()
    const { id, pin } = keyed
    if (!chart.place(id)) { keyed = undefined; return }
    const arrow = arrows[event.key]
    if (arrow) {
      const step = event.shiftKey ? 1 : 10, [x, y] = chart.place(id)
      chart.move(id, inside([x + arrow[0] * step, y + arrow[1] * step]))
      keyed.moved = true
      report(id)
    } else if (event.key === "Backspace" || event.key === "Delete") {
      chart.restore(id, undefined)
      keyed.moved = true
      report(id, ", where the layout put it")
    } else if (event.key === "Escape") {
      const { moved } = keyed
      keyed = undefined
      if (moved) chart.restore(id, pin)
      report(id, ", put back")
    } else if (event.key === "Enter" || event.key === " " || event.key.toLowerCase() === "m") {
      drop()
      report(id, ", placed")
    }
  })
  // Leaving the chart places the node where the reader last saw it.
  listen(plot, "blur", () => { if (keyed) drop() })

  const help = "Press M on a node to move it."
  plot.setAttribute("aria-description", [plot.getAttribute("aria-description"), help].filter(Boolean).join(" "))
  return {
    /** Whether this pointer is holding a node, so the view must not pan. */
    holds: event => drag?.pointer === event.pointerId,
    dispose() {
      release()
      keyed = undefined
      controller.abort()
    }
  }
}
