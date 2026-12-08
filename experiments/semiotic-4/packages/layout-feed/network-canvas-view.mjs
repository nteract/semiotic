import { createTooltip } from "./dist/tooltip.js"
import { cursorIndex, navigationIntent } from "./dist/keyboard.js"
import { keyboardTarget } from "./dist/semantic.js"
import { keyedTable } from "./dist/keyed-table.js"

import { bitmapLimits } from "./dist/scatter-canvas.js"

// The retained scene uses logical coordinates. Only painting uses backing-store pixels.
export function networkCanvasView(container, { name, title, description, width, height, semantics, draw, contains, pick,
  columns = ["Node", "Value"], cells = mark => [mark.label, String(mark.value)],
  tip = mark => mark.label + " · " + mark.value }) {
  const doc = container.ownerDocument
  const win = doc.defaultView
  if (!win) throw new TypeError("A browser document is required")
  const root = doc.createElement("div")
  root.dataset[name] = ""
  const plot = doc.createElement("div")
  plot.tabIndex = 0
  plot.setAttribute("role", "group")
  plot.setAttribute("aria-label", title)
  if (description) plot.setAttribute("aria-description", description)
  plot.style.cssText = "position:relative;width:fit-content;max-width:100%"
  const canvas = doc.createElement("canvas")
  canvas.setAttribute("aria-hidden", "true")
  canvas.style.cssText = "display:block;width:" + width + "px;max-width:100%;height:auto"
  canvas.style.aspectRatio = width + " / " + height
  const context = canvas.getContext("2d")
  if (!context) throw new Error("A Canvas 2D context is required")
  const tooltip = createTooltip(plot, {
    idPrefix: "semiotic-" + name + "-tip-",
    plain: "padding:4px 8px;background:white;color:#16323d;border:1px solid #829da1",
    onDismiss() { select(-1) }
  })
  plot.append(canvas, tooltip.element)
  const summary = doc.createElement("p")
  const table = keyedTable(doc, { rowAttribute: "data-source-id" })
  root.append(plot, summary, table.element)
  const listeners = new win.AbortController()
  const on = (target, event, handler) => target.addEventListener(event, handler, { signal: listeners.signal })
  let marks = []
  let cursor = -1
  let pointer = false
  let resizeFrame
  let plotWidth = width
  let plotHeight = height

  function paint() {
    const ratio = Math.min(win.devicePixelRatio || 1, bitmapLimits.dimension / Math.max(plotWidth, plotHeight),
      Math.sqrt(bitmapLimits.pixels / (plotWidth * plotHeight)))
    const w = Math.max(1, Math.floor(plotWidth * ratio)), h = Math.max(1, Math.floor(plotHeight * ratio))
    if (canvas.width !== w) canvas.width = w
    if (canvas.height !== h) canvas.height = h
    context.setTransform(w / plotWidth, 0, 0, h / plotHeight, 0, 0)
    context.clearRect(0, 0, plotWidth, plotHeight)
    draw(context, cursor)
  }

  function clientBox(mark) {
    const box = canvas.getBoundingClientRect()
    const sx = box.width / plotWidth, sy = box.height / plotHeight
    const local = mark.box ?? { left: mark.x - mark.r, top: mark.y - mark.r, width: 2 * mark.r, height: 2 * mark.r }
    return { left: box.left + local.left * sx, top: box.top + local.top * sy,
      width: local.width * sx, bottom: box.top + (local.top + local.height) * sy }
  }

  function show() {
    const mark = marks[cursor]
    if (mark) tooltip.show(tip(mark), clientBox(mark))
    else tooltip.hide()
  }

  function select(index) {
    if (cursor === index) return
    cursor = index
    show()
    paint()
  }

  function point(event) {
    pointer = true
    const box = canvas.getBoundingClientRect()
    const x = (event.clientX - box.left) / box.width * plotWidth
    const y = (event.clientY - box.top) / box.height * plotHeight
    const index = pick ? pick(context, x, y) : marks.findLastIndex(mark => contains
      ? contains(context, mark, x, y)
      : (x - mark.x) ** 2 + (y - mark.y) ** 2 <= mark.r ** 2)
    select(index)
  }
  on(canvas, "pointermove", point)
  on(canvas, "pointerdown", point)
  on(canvas, "pointerleave", () => { if (pointer) select(-1) })
  on(plot, "blur", () => { if (!pointer) select(-1) })
  on(plot, "keydown", event => {
    const intent = navigationIntent(event)
    if (!intent) return
    event.preventDefault()
    pointer = false
    if (intent.kind === "dismiss") return select(-1)
    if (intent.kind === "axis") {
      const page = semantics(Math.max(cursor, 0), 1)
      const row = cursor < 0 ? undefined : page.table.rows[0]
      const index = keyboardTarget(intent.key, true, page, row)
      if (index != null) select(index)
      return
    }
    const index = cursorIndex(intent, cursor, marks.length)
    if (index !== null) select(index)
  })

  function schedulePosition() {
    if (!tooltip.visible || resizeFrame !== undefined) return
    resizeFrame = win.requestAnimationFrame(() => {
      resizeFrame = undefined
      if (tooltip.visible && marks[cursor]) tooltip.reposition(clientBox(marks[cursor]))
    })
  }
  const observer = win.ResizeObserver && new win.ResizeObserver(schedulePosition)
  if (observer) observer.observe(canvas)
  else on(win, "resize", schedulePosition)
  container.append(root)

  return {
    present(next, text) {
      const id = marks[cursor]?.id
      marks = next
      cursor = id === undefined ? -1 : marks.findIndex(mark => mark.id === id)
      if (summary.textContent !== text) summary.textContent = text
      table.prepare({ caption: title + " data", columns, total: marks.length,
        rows: (offset, limit) => marks.slice(offset, offset + limit).map(mark => ({ id: mark.id, cells: cells(mark) })) })()
      paint()
      if (tooltip.visible) show()
    },
    resize(nextWidth, nextHeight) {
      plotWidth = nextWidth
      plotHeight = nextHeight
      canvas.style.width = nextWidth + "px"
      canvas.style.aspectRatio = nextWidth + " / " + nextHeight
    },
    dispose() {
      observer?.disconnect()
      if (resizeFrame !== undefined) win.cancelAnimationFrame(resizeFrame)
      listeners.abort()
      tooltip.dispose()
      root.remove()
    }
  }
}
