import { stateSwatch } from "@semiotic-experiment/host-core/core/interior.js"
import { drawNodeLabels } from "./network-labels.mjs"
import { observeSize } from "./observe-size.mjs"
import { plotLayers } from "./plot-layers.mjs"
import { createTooltip } from "@semiotic-experiment/host-core/core/tooltip.js"
import { cursorIndex, navigationIntent } from "@semiotic-experiment/host-core/core/keyboard.js"
import { keyboardTarget } from "@semiotic-experiment/host-core/core/semantic.js"
import { retainSeries, seriesFilter, seriesLegend } from "@semiotic-experiment/host-core/core/series.js"
import { keyedTable } from "@semiotic-experiment/host-core/core/keyed-table.js"
import { admitSvg } from "@semiotic-experiment/host-core/core/svg-admission.js"
import { HostError } from "@semiotic-experiment/host-core/core/errors.js"
import { systemInk, watchDisplay } from "@semiotic-experiment/host-core/core/display.js"
import { bitmapLimits } from "@semiotic-experiment/host-core/core/scatter-canvas.js"
import { plainChartFrame } from "./chart-frame.mjs"
import { linkKeys } from "./link-keys.mjs"

const svgNS = "http://www.w3.org/2000/svg"
// Read by assistive technology, and takes no room on the page.
const unseen = "position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip-path:inset(50%);white-space:nowrap;border:0"
const percent = share => (share * 100) + "%"

/**
 * The Canvas view every solver and network mount draws in. The retained
 * scene uses logical coordinates; only painting uses backing-store pixels.
 *
 * The Canvas is exactly the plot. When the chart's frame places axes, a
 * legend or a backdrop around it, they are one engine-written SVG group on a
 * surface under the Canvas, and both scale together. A chart with nothing
 * around its plot has no SVG at all.
 *
 * `draw(context, cursor, { selected, look })` paints every mark. `emphasize(
 * context, index, kind, look)` paints one mark over the others, for the
 * selection (`"selected"`) and for the cursor above it (`"cursor"`).
 *
 * A frame that is `inline` puts the chart in a line of text: it is one image,
 * named by its title and its summary, with no summary line and no table
 * under it. Unless the frame is also `reading`, nothing answers a pointer or
 * a keyboard and the chart is not a tab stop.
 */
export function networkCanvasView(container, { name, nodeLabels, title, description, width, height, semantics, draw, emphasize, contains, pick,
  palette, legendInteraction, drawSvg, onActivate, embedded = false, nestedReadings = false, keyboardAll = false,
  // A legend that takes series out of the drawing: `hidden()` gives the names
  // the mount has left out, and `ask(label)` asks it to turn one, or with no
  // label to show them all. The series the mount presents include the hidden ones.
  filter,
  // What each reading stands for in a graph whose links are readings, and
  // how to bring one that a camera has moved out of sight back into the plot.
  relations, reveal,
  // How a graph whose links are not readings shows one of them, while the
  // cursor waits on a node: `read(link, node, reading)` gives its text and
  // box, or nothing if it is not drawn, and `paint(context, link, look, cursor)`
  // brings it forward.
  links,
  columns = ["Node", "Value"], cells = mark => [mark.label, String(mark.value)],
  // A table can expose more fields than the two cells of the public reading.
  dataTable = { columns, cells },
  tip = mark => mark.label + " · " + mark.value, frame = plainChartFrame(name) }) {
  const doc = container.ownerDocument
  const win = doc.defaultView
  if (!win) throw new TypeError("A browser document is required")
  const { inline, reading: readable } = frame
  // Phrasing elements, so that the chart may sit inside a paragraph.
  const root = doc.createElement(inline ? "span" : "div")
  root.dataset[name] = ""
  if (inline) root.style.cssText = "display:inline-block;vertical-align:middle;max-width:100%"
  const plot = doc.createElement(inline ? "span" : "div")
  if (readable) plot.tabIndex = 0
  plot.setAttribute("role", readable ? "group" : "img")
  plot.setAttribute("aria-label", title)
  if (description) plot.setAttribute("aria-description", description)
  plot.style.cssText = (inline ? "display:block;" : "") + "position:relative;width:fit-content;max-width:100%"
  // SVG views use the same logical-pixel path tests on an unmounted
  // context, so decorative text can never take the reading under it.
  const bitmap = doc.createElement("canvas")
  const canvas = drawSvg ? doc.createElementNS(svgNS, "svg") : bitmap
  canvas.setAttribute("aria-hidden", "true")
  const context = bitmap.getContext("2d")
  if (!context) throw new Error("A Canvas 2D context is required")
  // Even with host-rendered tooltips, the shared controller listens for
  // Escape during hover so linked previews can close with focus elsewhere.
  const tooltip = readable ? createTooltip(plot, {
    observations: frame.observations,
    idPrefix: "semiotic-" + name + "-tip-",
    plain: "padding:4px 8px;background:white;color:#16323d;border:1px solid #829da1",
    onDismiss() { move(-1) }
  }) : { visible: false, show() {}, hide() {}, reposition() {}, setTheme() {}, dispose() {} }
  plot.append(canvas)
  if (tooltip.element && frame.tooltip !== false) plot.append(tooltip.element)
  const legend = legendInteraction === "highlight" && frame.legend && !inline
    ? seriesLegend(plot, title, paint) : undefined
  if (legend) root.append(legend.element)
  const key = legendInteraction === "filter" && filter && frame.legend && !inline
    ? seriesFilter(plot, title, filter.ask) : undefined
  if (key) root.append(key.element)
  root.append(plot)
  // The reading a keyboard reaches is spoken as well as shown.
  let status
  if (readable) {
    status = doc.createElement(inline ? "span" : "div")
    if (!embedded) status.setAttribute("role", "status")
    status.setAttribute("aria-live", "polite")
    status.dataset.reading = ""
    status.style.cssText = unseen
    root.append(status)
  }
  const listeners = new win.AbortController()
  const on = (target, event, handler) => target.addEventListener(event, handler, { signal: listeners.signal })
  let summary, table, tableSource
  if (!inline && !embedded) {
    summary = doc.createElement("p")
    const details = doc.createElement("details")
    details.style.overflowX = "auto"
    const toggle = doc.createElement("summary")
    toggle.textContent = "Chart data"
    table = keyedTable(doc, {
      disclosure: details,
      rowAttribute: "data-source-id",
      onActivate(id) {
        const index = drawnIndex(id)
        if (index >= 0) activate(index, "table")
      }
    })
    // A retained framework view can receive a new formatter while the
    // disclosure is closed. Read the current page again when it opens.
    if (Object.keys(frame.format).length) on(details, "toggle", () => {
      if (details.open && tableSource) table.prepare(tableSource)()
    })
    details.append(toggle, table.element)
    root.append(summary, details)
  }
  // A camera can hide the selected mark. Only a change in the chosen
  // record should replace or clear a pin in a linked view.
  const selections = new win.EventTarget()
  const layer = frame.annotations?.(doc)
  let marks = []
  const drawnIndex = id => id == null ? -1 : marks.findIndex(mark => mark.id === id && mark.selectable !== false)
  // A host with its own camera can reveal a clipped reading on focus.
  // Pointer picking and programmatic selection still require visible ink.
  const keyboardIndex = id => keyboardAll && id != null ? marks.findIndex(m => m.id === id) : drawnIndex(id)
  let cursor = -1
  let selected = -1
  let selectedId
  let pointer = false, pointerPosition
  /** The link the keyboard has stepped to from the node under the cursor. */
  let followed
  let resizeFrame
  let plotWidth = width
  let plotHeight = height
  let surface, chrome = "", themed
  let viewport = { width, height, plot: { x: 0, y: 0, width, height } }
  let look = frame.place({ plot: { width, height } }).look
  let furniture = {}
  let system
  // A control an application lays over the plot: where it is drawn, and who it tells when the plot is drawn again.
  let overlay, closed = false
  /** The axes that hold a brush: false for the plot's own, true for the right-hand one. */
  const brushed = new Set()
  const placedListeners = new Set(), closedListeners = new Set()
  const still = { zoom: 0, x: 0, y: 0 }
  function placed() {
    overlay?.update({ width: plotWidth, height: plotHeight }, still)
    for (const listener of placedListeners) listener()
  }

  /** Put the Canvas over the plot rectangle of the chrome surface, or alone when there is no chrome. */
  function arrange(next) {
    if (!next) {
      surface?.remove()
      surface = undefined
      canvas.style.cssText = "display:block;width:" + plotWidth + "px;max-width:100%;height:auto"
      canvas.style.aspectRatio = plotWidth + " / " + plotHeight
      chrome = next
      return
    }
    const { plot: rect } = viewport
    if (next !== chrome) {
      // The chrome is engine-written SVG, so it passes the allowlist every chart passes.
      const group = admitSvg(doc, '<svg xmlns="' + svgNS + '">' + next + "</svg>").firstElementChild
      if (group?.localName !== "g" || group.nextElementSibling) throw new HostError({ error: "unexpectedSvg" }, "Invalid chart furniture")
      if (!surface) {
        surface = doc.createElementNS(svgNS, "svg")
        surface.setAttribute("aria-hidden", "true")
        surface.dataset.furniture = ""
        surface.style.cssText = "display:block;max-width:100%;height:auto"
        plot.prepend(surface)
      }
      surface.replaceChildren(group)
      chrome = next
    }
    surface.setAttribute("width", String(viewport.width))
    surface.setAttribute("height", String(viewport.height))
    surface.setAttribute("viewBox", [-rect.x, -rect.y, viewport.width, viewport.height].join(" "))
    canvas.style.cssText = "position:absolute;left:" + percent(rect.x / viewport.width) + ";top:" + percent(rect.y / viewport.height) +
      ";width:" + percent(rect.width / viewport.width) + ";height:" + percent(rect.height / viewport.height)
  }

  function place() {
    const placed = frame.place({ plot: { width: plotWidth, height: plotHeight }, ...furniture,
      legend: legend || key ? false : furniture.legend }, system)
    viewport = placed.viewport
    look = placed.look
    // Without a key to show, as for points with no category, the toolbar is empty and hidden.
    legend?.update(furniture.keyless ? [] : furniture.series, look.series)
    key?.update(furniture.keyless ? [] : furniture.series, look.series, filter.hidden())
    // What the legend holds out of the drawing is part of what the reader did, with the mark they chose and the span they brushed.
    if (filter) frame.observations.update({ hidden: [...filter.hidden()] })
    arrange(placed.chrome)
    const theme = look.forced ? undefined : look.theme ?? undefined
    if (theme !== themed) {
      themed = theme
      tooltip.setTheme(theme)
    }
  }

  function ring(mark) {
    const box = localBox(mark)
    context.save()
    context.strokeStyle = look.ink("selection", "#182831")
    context.lineWidth = look.selection.strokeWidth
    context.beginPath()
    context.rect(box.left - 2, box.top - 2, box.width + 4, box.height + 4)
    context.stroke()
    context.restore()
  }

  let floor
  function paint() {
    if (drawSvg) {
      canvas.setAttribute("width", String(plotWidth))
      canvas.setAttribute("height", String(plotHeight))
      canvas.setAttribute("viewBox", "0 0 " + plotWidth + " " + plotHeight)
      return drawSvg(canvas, cursor, { selected, look, highlighted: legend?.indices() })
    }
    const ratio = Math.min(win.devicePixelRatio || 1, bitmapLimits.dimension / Math.max(plotWidth, plotHeight),
      Math.sqrt(bitmapLimits.pixels / (plotWidth * plotHeight)))
    const w = Math.max(1, Math.floor(plotWidth * ratio)), h = Math.max(1, Math.floor(plotHeight * ratio))
    if (canvas.width !== w) canvas.width = w
    if (canvas.height !== h) canvas.height = h
    context.setTransform(w / plotWidth, 0, 0, h / plotHeight, 0, 0)
    context.clearRect(0, 0, plotWidth, plotHeight)
    function content() {
      draw(context, cursor, { selected, look, highlighted: legend?.indices() })
      emphasizeSelected()
      if (followed) links.paint(context, followed.link, look, cursor)
    }
    if (floor) floor.paint(context, look, content)
    else content()
    if (nodeLabels) drawNodeLabels(context, look, floor ? marks.map(floor.label) : marks, name, plotWidth, plotHeight)
  }

  function emphasizeSelected() {
    if (!marks[selected]) return
    if (!emphasize) return ring(marks[selected])
    // Every other mark steps back by the same share, whatever is behind the chart.
    context.save()
    context.globalCompositeOperation = "destination-out"
    context.globalAlpha = 1 - look.selection.opacity
    context.fillRect(0, 0, plotWidth, plotHeight)
    context.restore()
    emphasize(context, selected, "selected", look)
    if (cursor >= 0 && cursor !== selected) emphasize(context, cursor, "cursor", look)
  }

  function localBox(mark) {
    return mark.box ?? { left: mark.x - mark.r, top: mark.y - mark.r, width: 2 * mark.r, height: 2 * mark.r }
  }

  function projectedBox(mark) {
    const box = localBox(mark)
    return floor ? floor.bounds(box) : box
  }
  function clientBox(mark) {
    const box = canvas.getBoundingClientRect()
    const sx = box.width / plotWidth, sy = box.height / plotHeight
    // A geographic row may span the entire plot or include several
    // disconnected shapes. Anchor to the piece under the pointer.
    const local = pointer && mark.anchorAtPointer && pointerPosition ? pointerPosition : projectedBox(mark)
    return { left: box.left + local.left * sx, top: box.top + local.top * sy,
      width: local.width * sx, bottom: box.top + (local.top + local.height) * sy }
  }

  const strings = mark => cells(mark).map(String)
  /** The text a reader gets for a mark: the chart's own, or the host's wording of it. */
  function reading(mark) {
    const state = look.states.get(mark.id)
    const text = (mark.tipAtPointer && pointer ? tip(mark, pointerPosition) : tip(mark)) + (state ? " · " + state : "")
    if (typeof frame.tooltip !== "function") return text
    return String(frame.tooltip({ id: mark.id, cells: strings(mark), columns: [...(typeof columns === "function" ? columns() : columns)], text }))
  }

  /** What the tooltip stands beside: the mark under the cursor, or the link followed from it. */
  const anchor = () => clientBox(followed ?? marks[cursor])
  function show() {
    const mark = marks[cursor]
    if (followed && frame.tooltip !== false) tooltip.show(followed.text, anchor(), undefined, plot, mark.id)
    else if (mark && mark.selectable !== false && frame.tooltip !== false) tooltip.show(reading(mark), clientBox(mark), undefined, plot, mark.id)
    else tooltip.hide()
  }

  const observed = index => marks[index] ? { id: marks[index].id, cells: strings(marks[index]) } : null
  function announce(source) {
    table?.track(marks[selected]?.id ?? null, marks[cursor]?.id ?? null)
    frame.observations.update({ ...source, hovered: pointer ? observed(cursor) : null, focused: pointer ? null : observed(cursor),
      selected: observed(selected) })
  }
  function say(text) { if (status && status.textContent !== text) status.textContent = text }

  function move(index, byPointer = false, travelled = false) {
    // A stationary cursor can change from hover to a spoken keyboard reading,
    // or come back from a link to the node it was read from.
    if (cursor === index && (index < 0 || pointer === byPointer) && !followed) return
    if (!travelled) travel?.left()
    followed = undefined
    pointer = byPointer
    if (!pointer) pointerPosition = undefined
    cursor = index
    show()
    paint()
    // A pointer reads the tooltip it is over; a keyboard is told.
    say(!pointer && marks[cursor] ? reading(marks[cursor]) : "")
    announce()
  }

  // Activating the same mark twice is two user actions, even though the
  // second clears selection. A programmatic select or redraw is neither.
  function activate(index, input) {
    const target = onActivate && observed(index)
    choose(index)
    onActivate?.(target, input)
  }

  function choose(index) {
    const next = index === selected ? -1 : index
    if (next === selected && selectedId === undefined) return
    selected = next
    selectedId = marks[next]?.id
    selections.dispatchEvent(new win.CustomEvent("change", { detail: selectedId ?? null }))
    paint()
    say(marks[selected] ? reading(marks[selected]) + ", selected" : "Selection cleared")
    announce()
  }

  function hit(event) {
    const box = canvas.getBoundingClientRect()
    const x = (event.clientX - box.left) / box.width * plotWidth
    const y = (event.clientY - box.top) / box.height * plotHeight
    if (floor) {
      const [u, v] = floor.unproject(x, y)
      pointerPosition = { left: u, top: v, width: 0, height: 0 }
      const face = markAt(u, v)
      if (face >= 0) return face
      const center = floor.nearby(marks, u, v, plotWidth / box.width)
      if (center >= 0) return center
      // Side walls extend vertically below the top surface.
      const steps = Math.min(12, Math.ceil(floor.drop))
      for (let i = 1; i <= steps; i++) {
        const edge = markAt(...floor.unproject(x, y - floor.drop * i / steps))
        if (edge >= 0) return edge
      }
      return -1
    }
    pointerPosition = { left: x, top: y, width: 0, height: 0 }
    return markAt(x, y)
  }
  function markAt(x, y) {
    return pick ? pick(context, x, y) : marks.findLastIndex(mark => mark.opacity !== 0 && (contains
      ? contains(context, mark, x, y)
      : (x - mark.x) ** 2 + (y - mark.y) ** 2 <= mark.r ** 2))
  }
  function point(event) {
    const index = hit(event)
    if (index < 0 && links?.hit) {
      const found = links.hit(context, pointerPosition)
      if (found) {
        travel?.left()
        pointer = true
        cursor = marks.findIndex(mark => mark.id === found.node)
        followed = found
        show()
        paint()
        say("")
        announce()
        return
      }
    }
    if (pointer && index === cursor && marks[index]?.tipAtPointer) show()
    else if (pointer && index === cursor && marks[index]?.anchorAtPointer && tooltip.visible) tooltip.reposition(clientBox(marks[index]))
    else move(index, true)
  }
  if (readable) {
    on(canvas, "pointermove", point)
    let downType
    on(canvas, "pointerdown", event => {
      downType = event.pointerType
      point(event)
    })
    on(canvas, "pointercancel", () => { downType = undefined })
    on(canvas, "pointerleave", () => { if (pointer) move(-1) })
    on(canvas, "click", event => {
      pointer = true
      const type = event.pointerType || downType
      downType = undefined
      activate(hit(event), type === "touch" ? "touch" : "pointer")
    })
    on(plot, "blur", () => { if (!pointer) move(-1) })
    on(plot, "keydown", keyed)
  }
  // Only multi-reading network scenes can declare a keyboard hierarchy.
  // Promote visible children when the camera clips their owner.
  let nested
  function groups(rows) {
    if (!nestedReadings || !rows.some(row => row.navParent !== undefined)) return
    const reachable = new Set(rows.filter(r => keyboardAll || r.selectable !== false).map(r => r.id))
    const children = new Map()
    for (const [index, row] of rows.entries()) {
      if (!reachable.has(row.id)) continue
      const parent = reachable.has(row.navParent) ? row.navParent : undefined
      if (!children.has(parent)) children.set(parent, [])
      children.get(parent).push(index)
    }
    return { children, reachable }
  }
  const travel = relations && readable ? linkKeys({
    relations, say, readings: () => marks, name: mark => String(cells(mark)[0]),
    reach(id) {
      let index = keyboardIndex(id)
      if (index < 0 && reveal?.(id)) index = keyboardIndex(id)
      return index
    },
    go(index, text) {
      move(index, false, true)
      if (text) say(reading(marks[index]) + ". " + text)
    },
    followed: () => followed?.link,
    ...(links && { follow(link, node, text) {
      const found = links.read(link, node, reading)
      if (!found) return false
      followed = { ...found, link, node }
      show()
      paint()
      say(found.text + ". " + text)
      return true
    } })
  }) : undefined
  if (travel) plot.setAttribute("aria-description", [description,
    "Press L to step through the links of a node, and N to go to the node at the other end."].filter(Boolean).join(" "))
  function keyed(event) {
    if (event.target !== plot) return
    if (travel?.press(event, marks[cursor])) return event.preventDefault()
    if ((event.key === "Enter" || event.key === " ") && !event.altKey && !event.ctrlKey && !event.metaKey) {
      if (cursor < 0) return
      event.preventDefault()
      if (event.key === "Enter" && nested) {
        const child = nested.children.get(marks[cursor].id)?.[0]
        if (child !== undefined) return move(child)
      }
      activate(cursor, "keyboard")
      return
    }
    const intent = navigationIntent(event)
    if (!intent) return
    event.preventDefault()
    if (intent.kind === "dismiss") {
      const owner = nested ? keyboardIndex(marks[cursor]?.navParent) : -1
      // A first Escape steps out of a part. Let the document-level tooltip
      // dismissal handle only the Escape that leaves the chart.
      if (owner >= 0) event.stopPropagation()
      return move(owner)
    }
    if (intent.kind === "axis") {
      const page = semantics(Math.max(cursor, 0), 1)
      const row = cursor < 0 ? undefined : page.table.rows[0]
      const index = keyboardTarget(intent.key, true, page, row)
      if (index != null) move(index)
      return
    }
    if (nested) {
      const parent = marks[cursor]?.navParent
      const top = intent.kind === "first" || intent.kind === "last" || !nested.reachable.has(parent)
      const siblings = nested.children.get(top ? undefined : parent) ?? []
      const next = cursorIndex(intent, siblings.indexOf(cursor), siblings.length)
      if (next !== null) move(siblings[next])
      return
    }
    let index = cursorIndex(intent, cursor, marks.length)
    if (index === null) return
    // An empty sector has a table reading but no ink for the cursor to highlight.
    const step = ["first", "next", "pageNext"].includes(intent.kind) ? 1 : -1
    while (!keyboardAll && marks[index]?.selectable === false) index += step
    if (marks[index]) move(index)
  }

  function schedulePosition() {
    if (!tooltip.visible || resizeFrame !== undefined) return
    resizeFrame = win.requestAnimationFrame(() => {
      resizeFrame = undefined
      if (tooltip.visible && marks[cursor]) tooltip.reposition(anchor())
    })
  }
  const observer = readable ? observeSize(canvas, schedulePosition) : undefined
  if (readable && !observer) on(win, "resize", schedulePosition)
  arrange("")
  container.append(root)

  function annotate() {
    // The layer reads the marks only while it has an answer to place.
    layer?.paint(canvas, { viewport, get marks() { return marks.map(mark => ({ id: mark.id, box: projectedBox(mark) })) } })
  }
  /** Place the furniture again and repaint, after the look or the screen changed. */
  function refresh() {
    place()
    paint()
    annotate()
    if (tooltip.visible) show()
    placed()
  }
  // A bitmap follows neither the pixel ratio nor forced colors by itself.
  const display = watchDisplay(win, state => {
    system = state.forcedColors ? systemInk(plot) : undefined
    refresh()
  })
  if (display.state().forcedColors) system = systemInk(plot)

  return {
    /** The answer layer the mount was given, when it was given one. */
    annotations: layer,
    canvas,
    repaint: paint,
    get plotSize() { return { width: plotWidth, height: plotHeight } },
    get floor() { return floor },
    setFloor(next, initial = false) {
      if (pointer) move(-1)
      floor = next
      if (initial) return
      paint()
      if (tooltip.visible && marks[cursor]) tooltip.reposition(anchor())
      annotate()
    },
    /** A motion sample changes hit regions and anchors, leaving the table,
     * source revision and keyboard position on the accepted frame. */
    sample(next) {
      marks = next
      if (pointer && pointerPosition && cursor >= 0 && markAt(pointerPosition.left, pointerPosition.top) !== cursor) {
        move(-1)
      } else {
        paint()
        if (tooltip.visible && marks[cursor]) tooltip.reposition(anchor())
      }
      annotate()
    },
    /** A camera move can put a different place under a stationary pointer. */
    dismissPointer(stillOver) {
      if (pointer && !(pointerPosition && marks[cursor] &&
        stillOver?.(context, pointerPosition.left, pointerPosition.top, marks[cursor].id))) move(-1)
    },
    /** The mark whose painted region holds this plot point, or -1. */
    markAt,
    /** Tell a screen reader what a control on the chart just did. */
    say,
    /** Paint the answer layer again, after its callouts changed. */
    annotate,
    /** The outer size the chart is drawn at, and the plot's rectangle within it. */
    get viewport() { return viewport },
    highlightSurface() {
      // Preserve sector, chord, route and polygon geometry. A vertex on a
      // multi-reading path gets just its own point, never the whole series.
      let byId
      const key = legend && {
        controls: legend,
        series(row) {
          const mark = marks[row.rowIndex]
          if (furniture.keyless) return
          if (mark?.id !== row.id) throw Error("Legend reading changed during projection")
          // Every solver reading retains its painted item's series. Radar
          // uses one polygon per row. Both follow the current palette order.
          return furniture.series[mark.series ?? mark.item?.series ?? row.rowIndex]?.label
        }
      }
      function focusMark(id) {
        const index = drawnIndex(id)
        if (!readable || index < 0) return
        plot.focus({ preventScroll: true })
        move(index)
      }
      function subscribeSelection(listener) {
        const changed = event => listener(event.detail)
        on(selections, "change", changed)
        return () => selections.removeEventListener("change", changed)
      }
      return { element: plot, legend: key, focusMark, subscribeSelection, tableFocus: table?.focus, highlightRows: table?.highlightRows, paths(id) {
        byId ??= new Map(marks.map(mark => [mark.id, mark]))
        const mark = byId.get(id)
        if (!mark || mark.point) return
        if (mark.kind === "link" && [mark.x1, mark.y1, mark.x2, mark.y2].every(Number.isFinite)) {
          const path = new win.Path2D()
          path.moveTo(mark.x1, mark.y1)
          path.lineTo(mark.x2, mark.y2)
          return [path]
        }
        if (mark.items?.length) return mark.items.map(item => item.path)
        if (mark.role === "series" && mark.points?.length) {
          const shape = new win.Path2D()
          for (const [x, y] of mark.points) shape.lineTo(x, y)
          shape.closePath()
          return [shape]
        }
        if (mark.item?.mark.shape === "point") return
        const path = mark.item?.path ?? mark.path
        if (path instanceof win.Path2D) return [path]
      } }
    },
    /** The look the chart is painted with now. */
    get look() { return look },
    get states() { return look.states },
    /**
     * What a brush is drawn on and reads. `layer` lies over the plot and is
     * measured in the plot's own pixels, `target` is the element a drag begins
     * on, and `x` and `y` are the numeric axes as `{ domain, range }`, absent
     * where the chart has none. `claim()` takes the plot for one brush and
     * returns the function that gives it back. `subscribe(place, close)` hears
     * each time the plot is drawn again and when the chart is disposed.
     * `second` asks for the right-hand axis of a chart that has two, as the
     * surface's `y`. A chart without one gives nothing.
     */
    brushSurface(second = false) {
      if (closed) throw Error("Chart is disposed")
      if (!readable) throw Error("A chart that answers no pointer has no brush")
      const linear = dimension => furniture.axes?.find(axis => axis.scale === "linear" && axis.dimension === dimension)
      const numeric = dimension => {
        const found = second ? dimension === "y" && linear("y2") : furniture.spans?.[dimension] ?? linear(dimension)
        // A host words a brush's values the way it words the axis's ticks.
        return found ? { domain: [...found.domain], range: [...found.range], format: found.format } : undefined
      }
      if (second && !numeric("y")) return undefined
      return {
        target: canvas,
        get layer() {
          overlay ??= plotLayers(canvas)
          overlay.update({ width: plotWidth, height: plotHeight }, still)
          return overlay.get("foreground")
        },
        get plot() { return { width: plotWidth, height: plotHeight } },
        get x() { return numeric("x") },
        get y() { return numeric("y") },
        /** The ink the chart marks its selection with, which stands out from whatever is behind it. */
        get accent() { return look.ink("selection", "#182831") },
        claim() {
          if (brushed.has(second)) throw Error("This chart already has a brush")
          brushed.add(second)
          return () => { brushed.delete(second) }
        },
        subscribe(place, close) {
          placedListeners.add(place)
          closedListeners.add(close)
          return () => {
            placedListeners.delete(place)
            closedListeners.delete(close)
          }
        }
      }
    },
    /**
     * Draw a frame: its marks, its summary line, the furniture around its
     * plot, and where the data now stands (`{ sourceRevision, generation }`).
     */
    present(next, text, around = {}, source, tableRows = next) {
      const id = marks[cursor]?.id, chosen = selectedId
      marks = next
      travel?.changed()
      nested = groups(next)
      furniture = palette && !around.keyless
        ? { ...around, series: retainSeries(furniture.series ?? [], around.series, palette) }
        : around
      cursor = pointer ? drawnIndex(id) : keyboardIndex(id)
      selected = drawnIndex(chosen)
      if (followed) {
        // Read the link again as the new data has it, or go back to its node.
        const { node, link: { id: way } } = followed
        const link = marks[cursor]?.id === node && relations(node)?.links.find(link => link.id === way)
        const found = link && links.read(link, node, reading)
        followed = found ? { ...found, link, node } : undefined
      }
      // Keep a selection outside the camera while its record is still in the table.
      if (selected < 0 && chosen !== undefined && !tableRows.some(r => r.id === chosen)) selectedId = undefined
      place()
      const { states } = look
      const keyParts = []
      if (states.size) {
        const counts = { pending: 0, projected: 0 }
        for (const state of states.values()) counts[state]++
        for (const [name, count] of Object.entries(counts)) if (count) {
          const swatch = frame.legend && summary && stateSwatch(doc, look.patterns, name)
          if (swatch) keyParts.push(" · ", swatch, " " + count + " " + name)
          else keyParts.push(" · " + count + " " + name)
        }
      }
      if (inline || embedded) {
        // The one line under a chart is part of the name of a chart that has no room for it.
        text += keyParts.join("")
        const named = text ? title + ". " + text : title
        if (plot.getAttribute("aria-label") !== named) plot.setAttribute("aria-label", named)
      } else {
        if (keyParts.length || summary.textContent !== text) summary.replaceChildren(text, ...keyParts)
        const names = typeof dataTable.columns === "function" ? dataTable.columns() : dataTable.columns
        tableSource = { caption: title + " data", columns: states.size ? [...names, "Data state"] : names, total: tableRows.length,
          rows: (offset, limit) => tableRows.slice(offset, offset + limit).map(mark => ({
            id: mark.id, cells: [...dataTable.cells(mark).map(String), ...(states.size ? [states.get(mark.id) ?? "settled"] : [])],
            selectable: mark.selectable !== false && (tableRows === next || Boolean(mark.shape))
          })) }
        table.prepare(tableSource)()
      }
      paint()
      annotate()
      if (tooltip.visible || keyboardAll && !pointer && cursor >= 0) show()
      announce(source)
      placed()
    },
    refresh,
    /** Select the mark with this id, or clear the selection with null. Returns whether that mark is drawn. */
    select(id) {
      const index = drawnIndex(id)
      if (id != null && index < 0) return false
      if (index !== selected || id == null) choose(index)
      return true
    },
    resize(nextWidth, nextHeight) {
      if (floor && (plotWidth !== nextWidth || plotHeight !== nextHeight)) floor = floor.fit({ width: nextWidth, height: nextHeight })
      plotWidth = nextWidth
      plotHeight = nextHeight
      if (!surface) arrange("")
    },
    dispose() {
      closed = true
      for (const listener of [...closedListeners]) listener()
      overlay?.dispose()
      display.dispose()
      observer?.disconnect()
      if (resizeFrame !== undefined) win.cancelAnimationFrame(resizeFrame)
      listeners.abort()
      layer?.dispose()
      legend?.dispose()
      key?.dispose()
      tableSource = undefined
      table?.dispose()
      tooltip.dispose()
      root.remove()
    }
  }
}
