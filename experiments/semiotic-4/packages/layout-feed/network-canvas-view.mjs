import { createTooltip } from "./dist/tooltip.js"
import { cursorIndex, navigationIntent } from "./dist/keyboard.js"
import { keyboardTarget } from "./dist/semantic.js"
import { keyedTable } from "./dist/keyed-table.js"

// The retained scene uses logical coordinates. Only painting uses backing-store pixels.
export function networkCanvasView(container, { name, title, description, width, height, semantics, draw, contains, columns = ["Node", "Value"], cells, tip }) {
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

  function paint() {
    const ratio = win.devicePixelRatio || 1
    const w = Math.round(width * ratio), h = Math.round(height * ratio)
    if (canvas.width !== w) canvas.width = w
    if (canvas.height !== h) canvas.height = h
    context.setTransform(w / width, 0, 0, h / height, 0, 0)
    context.clearRect(0, 0, width, height)
    draw(context, cursor)
  }

  function clientBox(mark) {
    const box = canvas.getBoundingClientRect()
    const sx = box.width / width, sy = box.height / height
    if (Number.isFinite(mark.width) && Number.isFinite(mark.height))
      return { left: box.left + mark.x * sx, top: box.top + mark.y * sy,
        width: mark.width * sx, bottom: box.top + (mark.y + mark.height) * sy }
    return { left: box.left + (mark.x - mark.r) * sx, top: box.top + (mark.y - mark.r) * sy,
      width: 2 * mark.r * sx, bottom: box.top + (mark.y + mark.r) * sy }
  }

  function show() {
    const mark = marks[cursor]
    if (mark) tooltip.show((tip ?? (item => item.label + " · " + item.value))(mark), clientBox(mark))
    else tooltip.hide()
  }

  function select(index) {
    if (cursor === index) return
    cursor = index
    show()
    paint()
  }

  on(canvas, "pointermove", event => {
    pointer = true
    const box = canvas.getBoundingClientRect()
    const x = (event.clientX - box.left) / box.width * width
    const y = (event.clientY - box.top) / box.height * height
    const index = marks.findLastIndex(mark => contains
      ? contains(context, mark, x, y)
      : (x - mark.x) ** 2 + (y - mark.y) ** 2 <= mark.r ** 2)
    select(index)
  })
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
        rows: (offset, limit) => marks.slice(offset, offset + limit).map(mark => ({ id: mark.id, cells: (cells ?? (item => [item.label, String(item.value)]))(mark) })) })()
      paint()
      if (tooltip.visible) show()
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
