import { svgInterior } from "@semiotic-experiment/host-core/core/interior.js"
import { observeSize } from "./observe-size.mjs"
import { nodeLabelWidth } from "./network-labels.mjs"
import { plotLayers } from "./plot-layers.mjs"
import { HostError } from "@semiotic-experiment/host-core/core/errors.js"
import { hasRectFill, hasRectStroke, rectCanvas } from "@semiotic-experiment/host-core/core/rect-canvas.js"
import { cursorIndex, focusControl, navigationIntent, previewOnFocus, readingInput, rovingMarks } from "@semiotic-experiment/host-core/core/keyboard.js"
import { keyedTable } from "@semiotic-experiment/host-core/core/keyed-table.js"
import { keyboardTarget } from "@semiotic-experiment/host-core/core/semantic.js"
import { admitSvg } from "@semiotic-experiment/host-core/core/svg-admission.js"
import { systemInk, watchDisplay } from "@semiotic-experiment/host-core/core/display.js"
import { canvasInk, ThemeError } from "@semiotic-experiment/host-core/core/theme.js"
import { createTooltip } from "@semiotic-experiment/host-core/core/tooltip.js"
import { selectAnimation } from "@semiotic-experiment/host-core/animation-spec.js"
import { loadAnimation } from "./animation.mjs"
import { encode, seatEngine } from "./engine.mjs"

const svgNS = "http://www.w3.org/2000/svg"
const markSelector = "rect[data-source-id]"
const decoder = new TextDecoder()
const unseen = "position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip-path:inset(50%);white-space:nowrap;border:0"
const paintAttributes = [["stroke", "stroke"], ["stroke-width", "strokeWidth"], ["stroke-opacity", "strokeOpacity"],
  ["fill-opacity", "fillOpacity"], ["stroke-dasharray", "dash"], ["data-state", "state"]]

// A heatmap's last cell is the displayed measure, including any units.
function directText(mark) {
  return String(mark.directLabel ?? (mark.bin === undefined ? mark.value : mark.cells.at(-1)))
}

// Rust fits each axis independently. A browser's font metrics and pixel
// rounding can still clip the endpoints or join the two rows at the corner.
function fitRenderedTicks(axes, surface) {
  const across = [], down = []
  let title
  for (const text of axes.children) {
    if (text.localName !== "text") continue
    if (text.dataset.layer === "axis-title") {
      if (!text.hasAttribute("transform")) title = text
      continue
    }
    // Measure from the engine's centered labels, including when widening.
    text.removeAttribute("dx")
    text.removeAttribute("dy")
    const row = text.getAttribute("text-anchor") === "end" ? down : across
    row.push({ text, dx: 0, dy: 0 })
  }
  if (!across.length && !down.length) return
  const outer = surface.getBoundingClientRect()
  const scale = surface.getScreenCTM()
  if (!outer.width || !(scale?.a > 0 && scale.d > 0)) return
  const bottom = title ? title.getBoundingClientRect().top : outer.bottom
  const ticks = across.concat(down)
  for (const tick of ticks) tick.box = tick.text.getBoundingClientRect()
  across.sort((a, b) => a.box.left - b.box.left)
  down.sort((a, b) => a.box.top - b.box.top)

  // Only use space before the adjacent label. Tick positions stay fixed.
  const top = down[0], last = across.at(-1)
  if (top && top.box.top < outer.top) {
    const dy = Math.ceil((outer.top - top.box.top) / scale.d)
    if (top.box.bottom + dy * scale.d <= (down[1]?.box.top ?? bottom)) top.dy = dy
  }
  if (last && last.box.right > outer.right) {
    const dx = Math.ceil((last.box.right - outer.right) / scale.a)
    if (last.box.left - dx * scale.a >= (across.at(-2)?.box.right ?? outer.left)) last.dx = -dx
  }

  if (across.length) fitBottomRow(across, down, scale, bottom, outer.right)
  for (const { text, dx, dy } of ticks) {
    if (dx) text.setAttribute("dx", String(dx))
    if (dy) text.setAttribute("dy", String(dy))
  }
}

function fitBottomRow(across, down, scale, bottom, right) {
  const [first, next] = across
  const box = first.box
  // All bottom labels share a baseline. Leave space for the tallest descender.
  const room = Math.floor((bottom - Math.max(...across.map(tick => tick.box.bottom))) / scale.d)
  const base = Math.min(room, 0)
  let dy = base, inset = 0
  for (const tick of down) {
    const end = tick.box.bottom + tick.dy * scale.d
    if (tick.box.right > box.left && end > box.top + base * scale.d) {
      dy = Math.max(dy, Math.ceil((end - box.top) / scale.d) + 1)
      inset = Math.max(inset, tick.box.right - box.left)
    }
  }
  // If the row cannot move down, use the gap before the next x tick.
  if (dy > room) {
    const limit = next ? next.box.left + next.dx * scale.a : right
    const dx = Math.ceil(inset / scale.a) + 1
    if (box.right + dx * scale.a <= limit) first.dx = dx
    dy = base
  }
  for (const tick of across) tick.dy = dy
}

// Rust emits opaque sRGB triplets for heat ramps, and hex colors for themes.
function rgb(fill) {
  fill = canvasInk(fill, "#267582")
  if (fill === "none") return
  if (/^#[0-9a-f]{6}$/i.test(fill)) return fill.slice(1).match(/../g).map(pair => parseInt(pair, 16))
  if (fill.startsWith("rgb(")) {
    const channels = fill.match(/[0-9.]+/g)?.map(Number)
    if (channels?.length === 3 && channels.every(n => Number.isInteger(n) && n <= 255)) return channels
  }
}

function labelInk(fill, fallback) {
  const channels = rgb(fill)
  if (!channels) return fallback
  const [r, g, b] = channels.map(byte => {
    const c = byte / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  const light = 0.2126 * r + 0.7152 * g + 0.0722 * b
  return (light + 0.05) / 0.05 >= 1.05 / (light + 0.05) ? "#000000" : "#ffffff"
}

/** A refusal is a `HostError`. A refused theme or style rule is a `ThemeError` that says which field and why. */
function refusal(diagnostic) {
  const { error, code, path, detail } = diagnostic
  return code === undefined ? new HostError(diagnostic) : new ThemeError(error, code, path, detail)
}

// The animation player and its SVG painter, fetched the first time a rect chart animates.
let player
const usual = { transition: true, changes: true }

/**
 * Fetch the animation player when a rect view given this `animation` plays
 * one. A rect chart animates unless it is told not to. A mount awaits this
 * before `createRectView`.
 */
export async function loadRectAnimation(animation) {
  if (!selectAnimation(animation, usual) || player) return
  const [client, marks] = await Promise.all([loadAnimation(), import("@semiotic-experiment/host-core/svg-marks.js")])
  player = { ...client, ...marks }
}

/**
 * One chart's rect presentation, at its own handle in the instance every
 * chart's view shares. It turns a count or waterfall owner's snapshot and
 * receipts into keyed rectangles, the axis group and reader pages, under the
 * theme and style rules it was opened with.
 */
export async function loadRectPresentation(source = new URL("./dist/rect-view.wasm", import.meta.url), { x, y } = {}) {
  const format = { x, y }
  let formatError = null
  const seat = await seatEngine(source, {
    what: "rect chart",
    lane: "view_close",
    fault: message => new HostError({ error: "engineFault" }, message),
    check(wasm) {
      if (wasm.view_abi?.() !== 2) throw new HostError({ error: "incompatibleWasm" }, "Unsupported rect presentation module")
      if ((x || y) && !wasm.view_format_ticks) throw new HostError({ error: "incompatibleWasm" }, "This rect module lacks tick formatting")
    }
  })
  function call(operation, input, ...numbers) {
    return seat.enter((wasm, handle) => {
      if (input !== undefined) {
        const bytes = encode(input)
        const ptr = wasm.view_input(bytes.length)
        if (!ptr) throw new HostError({ error: "inputTooLarge" }, "Input exceeds the chart limit")
        new Uint8Array(wasm.memory.buffer, ptr, bytes.length).set(bytes)
      }
      const status = wasm[operation](handle, ...numbers)
      const output = JSON.parse(decoder.decode(new Uint8Array(wasm.memory.buffer, wasm.view_output_ptr(), wasm.view_output_len())))
      if (status !== 0) throw refusal(output)
      return output
    })
  }
  const presentation = {
    /**
     * Open on a presentation request and the owner's snapshot. Returns the
     * theme's diagnostics. `furniture` holds what the request asked of the
     * chart's surroundings: `legend: false` for no list of a histogram's
     * categories, `axes: { x, y }` for the axes drawn, and `labels` for
     * their titles.
     */
    open(view, snapshot, furniture = {}) {
      return call("view_open", { view, snapshot, ...furniture, ...(x || y ? { format: [!!x, !!y] } : {}) })
    },
    /** Take a count owner's receipt, or a waterfall owner's new scene. */
    apply(receipt) { return call("view_apply", receipt) },
    get formatError() { return formatError },
    /** Everything that changed since the last presentation, as one packet. */
    present() {
      const packet = call("view_present")
      if (packet.tickValues) {
        try {
          const labels = {}
          for (const [axis, values] of Object.entries(packet.tickValues)) {
            labels[axis] = values.map(value => String(format[axis](value)))
          }
          Object.assign(packet, call("view_format_ticks", labels))
          formatError = null
        } catch (error) {
          Object.assign(packet, call("view_format_ticks", null))
          formatError = error
        }
      }
      return packet
    },
    semantics(offset = 0, limit = 100) {
      if (!Number.isSafeInteger(offset) || offset < 0 || offset > 0xffffffff ||
          !Number.isInteger(limit) || limit < 1 || limit > 512) throw RangeError("Invalid semantic page")
      return call("view_semantics", undefined, offset, limit)
    },
    /** Replace the theme and style rules. The next presentation repaints every mark and the axis group. */
    restyle(look) { return call("view_restyle", look) },
    dispose() { seat.leave() }
  }
  seat.follow(presentation)
  return presentation
}

/**
 * Draw a rect presentation's packets. Rust decides every rectangle, tick and
 * color. Both surfaces expose the retained marks through a tooltip, a keyboard
 * cursor and a paged data table. A click, Enter or Space selects a mark.
 *
 * `options.tooltip` is `false` for no tooltip, or a function that words one
 * from `{ id, cells, columns, text }`. `options.observations` is the store the
 * view reports the hovered, focused and selected mark to.
 *
 * `options.inline` puts the chart in a line of text: one image named by its
 * title and its summary, with no summary line and no table under it. With
 * `options.reading` false nothing answers a pointer or a keyboard and the
 * chart is no tab stop.
 */
export function createRectView(container, options) {
  const doc = container.ownerDocument
  const win = doc.defaultView
  if (!win) throw new TypeError("A browser document is required")
  const wording = options.tooltip
  if (wording !== undefined && wording !== false && typeof wording !== "function") throw new TypeError("Expected tooltip to be false or a function")
  const observations = options.observations
  const inline = options.inline === true, readable = options.reading !== false
  let viewport = options.viewport
  const { width: outerWidth, height: outerHeight, plot: frame } = viewport
  const spec = selectAnimation(options.animation, options.renderer === "svg" ? usual : { ...usual, texture: { when: "pending", periodMs: 1600, amount: .5 } })
  if (spec && !player) throw Error("Await loadRectAnimation before a rect view that animates")
  const listeners = new win.AbortController()
  function svg(tag, attrs) {
    const el = doc.createElementNS(svgNS, tag)
    for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, String(value))
    return el
  }
  // Phrasing elements, so that an inline chart may sit inside a paragraph.
  const block = inline ? "span" : "div"
  const root = doc.createElement(block)
  root.dataset.rectChart = ""
  if (inline) root.style.cssText = "display:inline-block;vertical-align:middle;max-width:100%"
  const plot = doc.createElement(block)
  plot.style.cssText = (inline ? "display:block;" : "") + "position:relative;width:fit-content;max-width:100%"
  const surface = svg("svg", { role: readable ? "group" : "img", "aria-label": options.title,
    width: outerWidth, height: outerHeight, viewBox: [-frame.x, -frame.y, outerWidth, outerHeight].join(" ") })
  surface.style.cssText = "display:block;max-width:100%;height:auto"
  if (options.description) {
    const description = svg("desc", {})
    description.textContent = options.description
    surface.append(description)
  }
  let axes = svg("g", { "aria-hidden": "true" })
  const layer = svg("g", { "data-layer": "marks", fill: "#267582" })
  // Chromium can make a group with focus listeners a sequential tab stop.
  // Only the current rectangle should receive Tab.
  const shapes = svg("g", readable ? { tabindex: -1 } : {})
  const bitmap = options.renderer === "svg" ? undefined : rectCanvas(doc, options.partition ? ownsPoint : undefined)
  if (bitmap) {
    bitmap.setBounds({ x: -frame.x, y: -frame.y, width: outerWidth, height: outerHeight })
    if (readable) plot.tabIndex = 0
    plot.setAttribute("role", readable ? "group" : "img")
    plot.setAttribute("aria-label", options.title)
    if (options.description) plot.setAttribute("aria-description", options.description)
  }
  // A chart that is read as one image names its marks no further.
  if (!readable) shapes.setAttribute("aria-hidden", "true")
  if (!bitmap) layer.append(shapes)
  surface.append(axes, layer)
  const input = readingInput()
  let inspected
  // A chart nobody can point at has no tooltip to build.
  const tooltip = readable ? createTooltip(plot, {
    observations,
    idPrefix: "semiotic-rect-tip-",
    plain: "padding:4px 8px;background:white;color:#16323d;border:1px solid #829da1",
    // Escape with focus elsewhere closed the tooltip.
    onDismiss() { input.useKeyboard(); inspected = undefined; activeId = null; pointer = null; bitmap?.select(null); say(""); announce() }
  }) : { visible: false, show() {}, hide() {}, reposition() {}, setTheme() {}, dispose() {} }
  plot.append(surface)
  if (bitmap) plot.append(bitmap.canvas)
  if (tooltip.element) plot.append(tooltip.element)
  const summary = doc.createElement("p")
  const status = doc.createElement(block)
  status.dataset.animationStatus = ""
  status.setAttribute("role", "status")
  // The reading a keyboard reaches on the bitmap, and every selection, is spoken as well as shown.
  const spoken = doc.createElement(block)
  spoken.setAttribute("role", "status")
  spoken.setAttribute("aria-live", "polite")
  spoken.dataset.reading = ""
  spoken.style.cssText = unseen
  const details = doc.createElement("details")
  const toggle = doc.createElement("summary")
  toggle.textContent = "Chart data"
  const table = inline ? undefined : keyedTable(doc, {
    disclosure: details,
    rowAttribute: "data-source-id",
    onActivate(id) { if (drawnMark(id)) choose(id) }
  })
  if (table) details.append(toggle, table.element)
  // An inline chart has no room for a line or a table under it: its summary is part of its name.
  if (inline) root.append(plot, status)
  else root.append(plot, summary, status, spoken, details)
  if (inline && readable) root.append(spoken)
  container.append(root)
  let spokenId
  function say(text, id) {
    spokenId = id
    if (spoken.textContent !== text) spoken.textContent = text
  }
  /** An inline chart is named by its title and its summary. */
  function name(text) {
    const named = text ? options.title + ". " + text : options.title
    const target = bitmap ? plot : surface
    if (target.getAttribute("aria-label") !== named) target.setAttribute("aria-label", named)
  }

  const data = new Map()
  let nextRevision = 0, presentedRevision = 0
  // What is drawn: each mark's element and the table cells it was last given.
  const nodes = new Map()
  let order = []
  const committed = new Map()
  let activeId = null, pointer = null, keyboardOrigin = null
  let selectedId = null, selectionRing, selectionInk = "currentColor", forced = false
  let corner = 0
  let motionColor = "#162936"
  function showId(id) {
    const previous = activeId
    activeId = id
    if (!pointer && id !== null) keyboardOrigin = id
    bitmap.select(id)
    const mark = committed.get(id), bounds = mark && bitmap.box(id)
    if (!bounds || wording === false) {
      if (tooltip.visible) tooltip.hide()
    } else {
      const text = reading(mark)
      if (previous === id && tooltip.visible && tooltip.element.textContent === text) tooltip.reposition(bounds)
      else tooltip.show(text, bounds, undefined, plot, id)
    }
    // A pointer reads the tooltip it is over; a keyboard is told.
    if (previous !== id || (!pointer && mark && spokenId !== id)) {
      if (!pointer && mark) say(reading(mark), id)
      else say("")
    }
    announce()
  }
  function labelFor(mark) {
    const label = mark.label ?? options.columns.map((name, i) => name + " " + mark.cells[i]).join(", ")
    const state = mark.paint?.state
    return state && !label.endsWith(", " + state) ? label + ", " + state : label
  }
  /** The text a reader gets for a mark: the chart's own, or the host's wording of it. */
  function reading(mark) {
    const text = labelFor(mark)
    if (typeof wording !== "function") return text
    return String(wording({ id: mark.id, cells: mark.cells.map(String), columns: [...options.columns], text }))
  }
  // Incoming packets can be several revisions ahead of the displayed marks.
  const drawnMark = id => id == null ? undefined : bitmap ? committed.get(id) : nodes.get(id)?.mark
  const observed = id => { const mark = drawnMark(id); return mark ? { id: mark.id, cells: mark.cells.map(String) } : null }
  let pendingSource, drawing = false
  // The retained rectangles already carry the displayed order, labels
  // and geometry. Linking needs no keyboard navigation or semantic pages.
  function* linkRows() {
    const count = bitmap ? order.length : shapes.childElementCount
    for (let i = 0; i < count; i++) {
      const id = bitmap ? order[i] : shapes.children[i].getAttribute("data-source-id")
      const mark = drawnMark(id)
      const { x, y, width, height } = mark
      yield { id, rowIndex: mark.sourceIndex ?? i, shape: { kind: "rect", x, y, width, height }, ...options.linkRow(mark) }
    }
  }
  // Only the contributor list lives outside the drawing. Keep one copy
  // before the count owner advances, even if an attachment starts later.
  let heldContributors
  function retainContributors() {
    if (animation?.paused) heldContributors ??= options.contributors?.()
  }
  /** Tell the listeners which mark is hovered, focused and selected, and where the data stands. */
  function announce(source) {
    if (drawing) return
    const id = bitmap ? activeId : inspected?.getAttribute("data-source-id")
    const byPointer = bitmap ? pointer !== null : !input.fromKeyboard
    const mark = observed(id)
    table?.track(selectedId, mark?.id ?? null)
    observations?.update({ ...source, hovered: byPointer ? mark : null, focused: byPointer ? null : mark, selected: observed(selectedId) })
  }
  function paintSelection() {
    if (bitmap) { bitmap.choose(selectedId); return }
    const target = nodes.get(selectedId)?.rect
    if (!target) { selectionRing?.remove(); selectionRing = undefined; return }
    if (!selectionRing) {
      selectionRing = svg("rect", { "data-selection": "", "aria-hidden": "true", "pointer-events": "none", fill: "none", "stroke-width": 3 })
      layer.append(selectionRing)
    }
    for (const key of ["x", "y", "width", "height"]) selectionRing.setAttribute(key, target.getAttribute(key))
    selectionRing.setAttribute("stroke", forced ? "Highlight" : selectionInk)
  }
  /** Select a mark, or clear the selection by choosing the selected mark again. */
  function choose(id) {
    const next = id === selectedId ? null : id
    if (next === selectedId) return
    selectedId = next
    paintSelection()
    const mark = drawnMark(next)
    if (mark) say(reading(mark) + ", selected", mark.id)
    else say("Selection cleared")
    announce()
  }
  // A treemap's shared edge belongs to the cell starting there, independently
  // of paint order. The outer right and bottom edges belong to the last cell.
  function ownsPoint(mark, x, y) {
    // Scene dimensions are published to 1e-9 logical units.
    const inside = (v, start, span, end) => v >= start - 1e-8 &&
      (v < start + span - 1e-8 || (Math.abs(start + span - end) <= 1e-8 && v <= end + 1e-8))
    return inside(x, mark.x, mark.width, options.partition.right) &&
      inside(y, mark.y, mark.height, options.partition.bottom)
  }
  function partitionHit(clientX, clientY) {
    const bounds = surface.getBoundingClientRect()
    if (!bounds.width || !bounds.height) return null
    const x = (clientX - bounds.left) * viewport.width / bounds.width - viewport.plot.x
    const y = (clientY - bounds.top) * viewport.height / bounds.height - viewport.plot.y
    for (const { mark, rect } of nodes.values()) {
      if (!ownsPoint(mark, x, y)) continue
      if (hasRectFill(mark) || (hasRectStroke(mark) && rect.isPointInStroke({ x, y }))) return mark.id
      return null
    }
    return null
  }
  function readPointer() {
    if (keyboardOrigin !== null && !committed.has(keyboardOrigin)) keyboardOrigin = null
    if (pointer) showId(bitmap.hit(pointer.x, pointer.y))
    else if (activeId !== null) showId(committed.has(activeId) ? activeId : null)
  }
  // Once a fill shows the page beneath it, its original color cannot predict
  // the contrast. Outline the digit in the opposite ink on that cell only.
  function needsOutline(mark) {
    return mark.fill === "none" || mark.paint?.fillOpacity < 1
  }
  function drawLabels(ctx, undimmedId = null) {
    if (!showValues) return
    ctx.save()
    ctx.font = "12px sans-serif"
    ctx.textAlign = "center"
    ctx.textBaseline = "middle"
    ctx.lineJoin = "round"
    ctx.lineWidth = 3
    for (const id of order) {
      const mark = committed.get(id), box = bitmap.visible(id, false), text = directText(mark)
      const width = mark.directLabel === undefined ? text.length * 7 : nodeLabelWidth(text, ctx, true)
      if (box && box.width >= width + 8 && box.height >= 20) {
        const ink = labelInk(bitmap.visibleFill(mark), motionColor)
        const x = box.x + box.width / 2, y = box.y + box.height / 2
        if ((undimmedId !== null && id !== undimmedId) || needsOutline(mark)) {
          ctx.strokeStyle = labelInk(ink, "#ffffff")
          ctx.strokeText(text, x, y)
        }
        ctx.fillStyle = ink
        ctx.fillText(text, x, y)
      }
    }
    ctx.restore()
  }
  bitmap?.setDecoration(ctx => options.drawUnderlay?.(ctx, order, committed, id => bitmap.visible(id)), drawLabels)
  const dirty = new Set()
  let labelLayer, showValues = options.showValues === true, refreshLabels = false
  function valueLabel(entry, mark) {
    const text = directText(mark)
    const width = mark.directLabel === undefined ? text.length * 7 : nodeLabelWidth(text, undefined, true)
    if (!showValues || mark.width < width + 8 || mark.height < 20) {
      entry.label?.remove()
      entry.label = undefined
      return
    }
    if (!labelLayer) {
      labelLayer = svg("g", { "data-layer": "values", "aria-hidden": "true", "pointer-events": "none" })
      layer.append(labelLayer)
    }
    if (!entry.label) {
      entry.label = svg("text", { "aria-hidden": "true", "pointer-events": "none", "text-anchor": "middle",
        "dominant-baseline": "middle", "font-size": 12, "font-family": "sans-serif" })
      labelLayer.append(entry.label)
    }
    entry.label.setAttribute("x", String(mark.x + mark.width / 2))
    entry.label.setAttribute("y", String(mark.y + mark.height / 2))
    const ink = labelInk(entry.rect.style.fill || mark.fill, motionColor)
    if (entry.label.getAttribute("fill") !== ink) entry.label.setAttribute("fill", ink)
    if (needsOutline(mark)) {
      entry.label.setAttribute("stroke", labelInk(ink, "#ffffff"))
      entry.label.setAttribute("stroke-width", "3")
      entry.label.setAttribute("stroke-linejoin", "round")
      entry.label.setAttribute("paint-order", "stroke")
    } else {
      for (const name of ["stroke", "stroke-width", "stroke-linejoin", "paint-order"]) entry.label.removeAttribute(name)
    }
    if (entry.label.textContent !== text) entry.label.textContent = text
  }
  function repaintLabels() {
    for (const [id, entry] of nodes) valueLabel(entry, data.get(id))
    refreshLabels = false
  }
  let lastSummary = "", nextChrome, nextOrder, disposed = false
  const painter = spec && !bitmap ? player.animatedSvg(layer, [], spec) : undefined
  // The optional SVG view keeps one roving tab stop among its marks. A chart nobody reads keeps none.
  const roving = readable ? rovingMarks(shapes, markSelector, "data-source-id")
    : { refresh() {}, marks: () => [], move: () => null, dispose() {} }
  const provisional = new Map()
  function tableRow(mark) {
    const cells = mark.cells.map(String)
    if (provisional.size) cells.push(mark.paint?.state ?? "settled")
    return { id: mark.id, cells }
  }
  // Adaptive treemaps keep the source table separate from spatial traversal.
  const rows = {
    caption: options.title + " data",
    get columns() { return provisional.size ? [...options.columns, "Data state"] : options.columns },
    get total() { return bitmap ? order.length : shapes.childElementCount },
    rows(offset, limit) {
      if (options.partition) return [...data.values()].sort((a, b) => a.sourceIndex - b.sourceIndex)
        .slice(offset, offset + limit).map(tableRow)
      if (bitmap) return order.slice(offset, offset + limit).map(id => tableRow(committed.get(id)))
      const page = []
      for (let i = offset; i < Math.min(offset + limit, shapes.childElementCount); i++) {
        const id = shapes.children[i].getAttribute("data-source-id")
        page.push(tableRow(nodes.get(id).mark))
      }
      return page
    }
  }
  function dismiss() {
    tooltip.hide()
    inspected = undefined
    announce()
  }
  function positionTip() {
    if (!inspected) return
    if (inspected.isConnected) tooltip.reposition(inspected.getBoundingClientRect())
    else dismiss()
  }
  function inspect(node) {
    if (!node?.hasAttribute?.("data-source-id")) return
    inspected = node
    const mark = drawnMark(node.getAttribute("data-source-id"))
    if (wording === false) tooltip.hide()
    else tooltip.show(typeof wording === "function" && mark ? reading(mark) : node.getAttribute("aria-label"),
      node.getBoundingClientRect(), undefined, node, node.getAttribute("data-source-id"))
    announce()
  }
  /** The mark a Shift and arrow key reaches, from the engine's reading of the drawn marks. */
  function neighbour(key, id, index) {
    // Never ask a newer grid where an older mark's neighbours are. The
    // caller can still move in the displayed table's order during a pause.
    if (nextRevision !== presentedRevision) return undefined
    try {
      const page = options.semantics?.(drawnMark(id)?.sourceIndex ?? Math.max(0, index), 1)
      const row = page?.table.rows[0]
      if (!row || (id != null && row.id !== id)) return undefined
      const target = keyboardTarget(key, true, page, id == null ? undefined : row)
      if (target == null || target === row.rowIndex) return row.id
      return options.semantics(target, 1).table.rows[0]?.id
    } catch {
      return undefined
    }
  }
  function focusReading(target) {
    input.useKeyboard()
    pointer = null
    if (bitmap) showId(target)
    else inspect(target)
  }
  // A chart nobody reads answers no pointer and no key.
  const on = (target, event, handler) => { if (readable) target.addEventListener(event, handler, { signal: listeners.signal }) }
  const activates = event => (event.key === "Enter" || event.key === " ") && !event.altKey && !event.ctrlKey && !event.metaKey
  if (bitmap) {
    const hover = event => {
      if (!input.acceptsPointer(event)) return
      pointer = { x: event.clientX, y: event.clientY }
      readPointer()
      if (options.partition && event.type === "pointerdown" && activeId === null) event.preventDefault()
    }
    on(bitmap.canvas, "pointerdown", hover)
    on(bitmap.canvas, "pointermove", hover)
    on(bitmap.canvas, "pointerover", hover)
    on(bitmap.canvas, "pointerleave", () => { if (!input.fromKeyboard && pointer) { pointer = null; showId(null) } })
    on(bitmap.canvas, "click", event => {
      const id = bitmap.hit(event.clientX, event.clientY)
      // A click on a mark chooses it; a click on no mark clears the choice.
      if (id !== null) choose(id)
      else if (selectedId !== null) choose(selectedId)
    })
    on(plot, "focus", () => { if (previewOnFocus(plot)) focusReading(activeId ?? order[0] ?? null) })
    on(plot, "blur", () => { keyboardOrigin = pointer = null; showId(null) })
    on(plot, "keydown", event => {
      if (activates(event) && event.target === plot) {
        if (activeId === null || !committed.has(activeId)) return
        event.preventDefault()
        choose(activeId)
        return
      }
      const intent = navigationIntent(event)
      if (!intent || event.target !== plot) return
      event.preventDefault()
      input.useKeyboard()
      pointer = null
      if (intent.kind === "dismiss") { showId(null); return }
      const origin = activeId ?? keyboardOrigin
      const index = order.indexOf(origin)
      let target
      if (intent.kind === "axis") {
        const id = neighbour(intent.key, origin, index)
        if (committed.has(id)) { showId(id); return }
        target = cursorIndex({ kind: ["ArrowDown", "ArrowRight"].includes(intent.key) ? "next" : "previous" }, index, order.length)
      } else target = cursorIndex(intent, index, order.length)
      if (target != null && order[target] !== undefined) showId(order[target])
    })
  }
  const inspectPointer = event => {
    if (!input.acceptsPointer(event)) return
    if (options.partition) pointer = { x: event.clientX, y: event.clientY }
    const target = options.partition ? nodes.get(partitionHit(event.clientX, event.clientY))?.rect : event.target
    if (options.partition && event.type === "pointerdown" && !target) event.preventDefault()
    if (target !== inspected) target ? inspect(target) : dismiss()
  }
  on(shapes, "pointerover", inspectPointer)
  on(shapes, "pointermove", inspectPointer)
  on(shapes, "pointerdown", inspectPointer)
  on(shapes, "pointerout", event => {
    if (options.partition) pointer = null
    if (!input.fromKeyboard && (options.partition || event.target === inspected)) dismiss()
  })
  on(shapes, "focusin", event => { if (previewOnFocus(event.target)) focusReading(event.target) })
  on(shapes, "focusout", event => { if (event.target === inspected) dismiss() })
  on(shapes, "click", event => {
    const id = options.partition && event.detail ? partitionHit(event.clientX, event.clientY)
      : event.target?.closest?.(markSelector)?.getAttribute("data-source-id")
    if (id != null) choose(id)
  })
  on(shapes, "keydown", event => {
    if (activates(event)) {
      const id = event.target?.closest?.(markSelector)?.getAttribute("data-source-id")
      if (id == null) return
      event.preventDefault()
      choose(id)
      return
    }
    const intent = navigationIntent(event)
    if (!intent) return
    input.useKeyboard()
    // Discard hover coordinates before a later redraw can replay them.
    pointer = null
    if (intent.kind === "dismiss") { dismiss(); return }
    const from = event.target?.closest?.(markSelector)
    if (!from) return
    event.preventDefault()
    if (intent.kind !== "axis") { roving.move(intent, from); return }
    const id = neighbour(intent.key, from.getAttribute("data-source-id"), Array.prototype.indexOf.call(shapes.children, from))
    const target = nodes.get(id)?.rect
    if (target) target.focus({ preventScroll: true })
    else roving.move({ kind: intent.key === "ArrowRight" || intent.key === "ArrowDown" ? "next" : "previous" }, from)
  })
  const formatted = options.format?.x || options.format?.y
  let resizeFrame
  function schedulePosition() {
    if ((!bitmap && !inspected && !formatted) || resizeFrame !== undefined) return
    resizeFrame = win.requestAnimationFrame(() => {
      resizeFrame = undefined
      if (formatted) fitRenderedTicks(axes, surface)
      if (bitmap) { bitmap.resize(); readPointer() }
      else positionTip()
    })
  }
  // Position relative to the final plot bounds, after resize delivery.
  const observer = observeSize(plot, schedulePosition)
  if (formatted) doc.fonts?.addEventListener("loadingdone", schedulePosition, { signal: listeners.signal })
  // A bitmap follows its box whether or not it is read.
  if (!observer) win.addEventListener("resize", schedulePosition, { signal: listeners.signal })
  bitmap?.resize()
  // A bitmap follows neither the pixel ratio nor forced colors by itself.
  const display = watchDisplay(win, state => {
    forced = state.forcedColors
    if (bitmap) {
      bitmap.setSystem(forced ? systemInk(plot) : undefined)
      bitmap.resize()
      readPointer()
    } else paintSelection()
  })
  if (display.state().forcedColors) {
    forced = true
    bitmap?.setSystem(systemInk(plot))
  }
  let nextViewport
  // A control an application lays over the plot: an element that is exactly
  // the plot, the layer drawn on it, and who is told when the plot is drawn again.
  let brushFrame, brushLayers, brushed = false
  const placedListeners = new Set(), closedListeners = new Set()
  function placed() {
    if (brushFrame) {
      const { width, height, plot: inner } = viewport, share = (part, all) => part / all * 100 + "%"
      brushFrame.style.cssText = "position:absolute;pointer-events:none;left:" + share(inner.x, width) + ";top:" + share(inner.y, height) +
        ";width:" + share(inner.width, width) + ";height:" + share(inner.height, height)
      brushLayers.update({ width: inner.width, height: inner.height }, { zoom: 0, x: 0, y: 0 })
    }
    for (const listener of placedListeners) listener()
  }
  /** Size the surface for a viewport the engine changed, as a new theme's margins do. */
  function resizeSurface(next) {
    const { width, height, plot: inner } = next
    if (width === viewport.width && height === viewport.height && inner.x === viewport.plot.x && inner.y === viewport.plot.y) return false
    viewport = next
    surface.setAttribute("width", width)
    surface.setAttribute("height", height)
    surface.setAttribute("viewBox", [-inner.x, -inner.y, width, height].join(" "))
    bitmap?.setBounds({ x: -inner.x, y: -inner.y, width, height })
    return true
  }
  // The layer a mount was given to paint its answers with, over the plot.
  const answerLayer = options.annotations?.(doc)
  function annotate() {
    answerLayer?.paint(bitmap ? bitmap.canvas : surface, { viewport,
      // The layer reads the marks only while it has an answer to place.
      get marks() {
        const boxes = []
        // A callout names where its mark comes to rest, not where a transition has it now.
        for (const id of bitmap ? order : nodes.keys()) {
          const box = drawnMark(id)
          if (box && box.width > 0 && box.height > 0) boxes.push({ id, box: { left: box.x, top: box.y, width: box.width, height: box.height } })
        }
        return boxes
      } })
  }
  /** Reordering, removing or refreshing a mark can fire focus and pointer
   * events synchronously. Publish once with the revision of the whole draw. */
  function flush(resuming = false) {
    const focused = bitmap ? (pointer ? null : activeId) : input.fromKeyboard ? inspected?.getAttribute("data-source-id") : null
    const announced = (resuming ? focused : null) ?? spokenId
    const before = drawnMark(announced)
    drawing = true
    try { draw() } finally { drawing = false }
    presentedRevision = nextRevision
    if (selectedId !== null && !drawnMark(selectedId)) selectedId = null
    // Ordinary pushes retire stale text silently. On explicit resume, tell
    // the keyboard reader the changed value once, as the line host does.
    if (before) {
      const after = drawnMark(announced)
      if (!after || (before !== after && labelFor(before) !== labelFor(after))) {
        if (resuming && after && focused === announced) {
          say(reading(after) + (selectedId === announced ? ", selected" : ""), announced)
        } else say("")
      }
    }
    paintSelection()
    annotate()
    const source = pendingSource
    pendingSource = undefined
    heldContributors = undefined
    announce(source)
    if (resuming) observations?.geometryChanged()
    placed()
  }

  function drawAxes(chrome) {
    // The axis group is engine-written SVG, so it passes the allowlist every chart passes.
    const next = admitSvg(doc, '<svg xmlns="' + svgNS + '">' + chrome + "</svg>").firstElementChild
    if (next?.localName !== "g" || next.nextElementSibling) throw new HostError({ error: "unexpectedSvg" }, "Invalid chart axes")
    axes.replaceWith(next)
    axes = next
    if (formatted) fitRenderedTicks(axes, surface)
  }
  function motionMark(mark) {
    const { id, x, y, width, height, value, baseline, group, fingerprint } = mark
    return { id, kind: "rect", x, y, width, height, value, baseline, group, fingerprint,
      ...(options.heatmap && !mark.paint?.tile && { fillRgb: rgb(mark.fill) }),
      ...(mark.paint?.state && { dataState: mark.paint.state }),
      ...(bitmap && mark.paint?.state === "pending" && { textureActive: Boolean(mark.paint.tile) }) }
  }
  function draw() {
    for (const id of dirty) {
      const state = data.get(id)?.paint?.state
      if (state) provisional.set(id, state)
      else provisional.delete(id)
    }
    const resized = nextViewport !== undefined && resizeSurface(nextViewport)
    nextViewport = undefined
    if (nextChrome) { drawAxes(nextChrome); nextChrome = undefined }
    if (summary.textContent !== lastSummary) summary.textContent = lastSummary
    if (inline) name(lastSummary)
    if (bitmap) {
      if (dirty.size || nextOrder || refreshLabels || resized) {
        let membershipChanged = false
        for (const id of dirty) {
          const mark = data.get(id)
          if (mark) {
            if (!committed.has(id)) membershipChanged = true
            const fill = canvasInk(mark.fill, "#267582")
            const stroke = canvasInk(mark.paint?.stroke, "none")
            committed.set(id, fill === mark.fill && (!mark.paint?.stroke || stroke === mark.paint.stroke)
              ? mark : { ...mark, fill, paint: { ...mark.paint, stroke } })
          } else if (committed.delete(id)) membershipChanged = true
        }
        if (nextOrder) order = nextOrder.filter(id => committed.has(id))
        else if (membershipChanged) {
          order = Array.from(committed.keys())
          if (options.compareMarks) order.sort((a, b) => options.compareMarks(committed.get(a), committed.get(b)))
        }
        bitmap.setMarks(order.map(id => committed.get(id)))
        bitmap.resize()
        readPointer()
        refreshLabels = false
        nextOrder = undefined
      }
      dirty.clear()
      table?.prepare(rows)()
      return
    }
    let membership = false
    // Remove old identities before searching the surviving ordered marks.
    for (const id of dirty) {
      const entry = nodes.get(id)
      if (entry && !data.has(id)) {
        if (inspected === entry.rect) dismiss()
        entry.pattern?.remove()
        entry.rect.remove()
        entry.label?.remove()
        painter?.removeTarget(id)
        nodes.delete(id)
        membership = true
      }
    }
    for (const id of dirty) {
      const mark = data.get(id)
      if (!mark) continue
      let entry = nodes.get(id)
      if (!entry) {
        const rect = svg("rect", { tabindex: -1, role: "img", "data-source-id": id })
        let before = null
        if (options.compareMarks) {
          let lo = 0, hi = shapes.childElementCount
          while (lo < hi) {
            const mid = (lo + hi) >>> 1
            const current = data.get(shapes.children[mid].getAttribute("data-source-id"))
            if (options.compareMarks(current, mark) < 0) lo = mid + 1
            else hi = mid
          }
          before = shapes.children[lo] ?? null
        }
        shapes.insertBefore(rect, before)
        entry = { rect }
        nodes.set(id, entry)
        membership = true
      }
      const { rect } = entry
      for (const key of ["x", "y", "width", "height", "fill"]) rect.setAttribute(key, String(mark[key]))
      if (corner) rect.setAttribute("rx", String(Math.min(corner, mark.width / 2, mark.height / 2)))
      else rect.removeAttribute("rx")
      if (mark.paint || entry.painted) {
        for (const [attribute, key] of paintAttributes) {
          const value = mark.paint?.[key]
          if (value === undefined) rect.removeAttribute(attribute)
          else rect.setAttribute(attribute, String(value))
        }
        entry.painted = Boolean(mark.paint)
      }
      entry.pattern?.remove()
      entry.pattern = undefined
      if (mark.paint?.tile && mark.fill !== "none") {
        entry.pattern = svgInterior(rect, mark.paint.tile, mark.fill)
        shapes.before(entry.pattern)
        rect.setAttribute("fill-opacity", String(mark.paint.tileOpacity ?? 1))
      }
      const label = labelFor(mark)
      rect.setAttribute("aria-label", label)
      entry.mark = mark
      if (showValues && !refreshLabels) valueLabel(entry, mark)
      painter?.setTarget(mark, rect)
      if (rect === inspected && !pointer) inspect(rect)
    }
    if (options.partition && pointer) {
      const target = nodes.get(partitionHit(pointer.x, pointer.y))?.rect
      if (target) inspect(target)
      else if (inspected) dismiss()
    }
    if (nextOrder) {
      const focused = doc.activeElement
      let following = null
      for (let i = nextOrder.length - 1; i >= 0; i--) {
        const current = nodes.get(nextOrder[i])?.rect
        if (!current) continue
        if (current.nextElementSibling !== following) shapes.insertBefore(current, following)
        following = current
      }
      if (focused?.isConnected && focused !== doc.activeElement && shapes.contains(focused)) focused.focus({ preventScroll: true })
      nextOrder = undefined
    }
    if (refreshLabels) repaintLabels()
    // A removed tab stop passes to the first mark; a new chart gets its first one.
    if (membership) roving.refresh()
    table?.prepare(rows)()
    options.onDraw?.(shapes, svg)
    dirty.clear()
  }
  const animation = spec && player.attachAnimation(root, spec, {
    source: options.animationSource,
    paint(frame) {
      if (bitmap) bitmap.sample(frame, ctx => player.paintAnimationOverlay(ctx, frame, spec, motionColor),
        frame.texture == null ? 1 : 1 - (spec.texture?.amount ?? .25) + frame.texture)
      else {
        painter.paint(frame)
        if (options.heatmap && showValues && labelLayer) {
          for (const { label, rect, mark } of nodes.values()) {
            if (!label || needsOutline(mark)) continue
            const ink = labelInk(rect.style.fill || mark.fill, motionColor)
            if (label.getAttribute("fill") !== ink) label.setAttribute("fill", ink)
          }
        }
      }
      const content = player.animationStatus(frame, spec)
      if (status.textContent !== content) status.textContent = content
      if (bitmap) readPointer()
      else positionTip()
      options.onAnimation?.(frame)
    },
    onResume() { flush(true); animation.commit(Array.from(data.values(), motionMark), { reset: true, sourceChanged: false }) },
    onError(error) { bitmap?.sample(); options.onAnimationError?.(error) }
  })
  return {
    animation: animation || undefined,
    get states() { return provisional },
    get readingPresentation() { return { geometry: "committed-target", presentedRevision, paused: Boolean(animation?.paused) } },
    get presentationError() { return animation?.error ?? null },
    redrawDecoration() { bitmap?.draw() },
    setShowValues(enabled) {
      if (disposed) throw Error("Chart is disposed")
      if (typeof enabled !== "boolean") throw TypeError("Expected a boolean showValues option")
      if (enabled === showValues) return
      showValues = enabled
      refreshLabels = true
      if (!animation?.paused) {
        if (bitmap) { bitmap.draw(); refreshLabels = false }
        else repaintLabels()
      }
    },
    /** The outer size the chart is drawn at, and the plot's rectangle within it. */
    get viewport() { return viewport },
    /**
     * What a brush is drawn on and reads, as the Canvas view gives it.
     * `axes()` reads the chart's numeric axes as `{ x, y }`, each
     * `{ domain, range, grid }` or absent. A chart that names no axes has
     * nothing to brush along and gives no surface. `named` lists the axes
     * the chart has whenever it has readings to draw.
     */
    brushSurface(axes, named) {
      if (typeof axes !== "function") return
      if (disposed) throw Error("Chart is disposed")
      if (!readable) throw Error("A chart that answers no pointer has no brush")
      function frame() {
        if (!brushFrame) {
          brushFrame = doc.createElement(block)
          brushFrame.setAttribute("aria-hidden", "true");
          (bitmap?.canvas ?? surface).after(brushFrame)
          brushLayers = plotLayers(brushFrame)
          placed()
        }
        return brushFrame
      }
      return {
        target: plot, axes: named,
        get frame() { return frame() },
        get layer() {
          frame()
          return brushLayers.get("foreground")
        },
        get plot() { return { width: viewport.plot.width, height: viewport.plot.height } },
        get x() { return axes().x },
        get y() { return axes().y },
        get accent() { return forced ? "Highlight" : selectionInk },
        claim() {
          if (brushed) throw Error("This chart already has a brush")
          brushed = true
          return () => { brushed = false }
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
    retainContributors,
    highlightSurface() {
      return {
        element: plot, tableFocus: table?.focus, highlightRows: table?.highlightRows,
        markId(active) {
          if (bitmap && active === plot) return keyboardOrigin ?? undefined
          const id = active.getAttribute("data-source-id")
          return nodes.get(id)?.rect === active ? id : undefined
        },
        focusMark(id, preview = true) {
          if (!readable) return
          if (bitmap) {
            if (!committed.has(id)) return
            focusControl(plot, false)
            keyboardOrigin = id
            focusReading(preview ? id : null)
            return
          }
          const target = nodes.get(id)?.rect
          if (target?.matches(":focus") && preview) focusReading(target)
          else if (target) focusControl(target, preview)
        },
        readMarks: () => ({ evidence: { ...viewport, plot: { ...viewport.plot } }, rows: linkRows() }),
        contributorFrame: options.contributors && (() => heldContributors ?? options.contributors()),
      }
    },
    /** The answer layer the mount was given, when it was given one. */
    annotations: answerLayer,
    /** Paint the answer layer again, after its callouts changed. */
    annotate,
    /** Select the mark with this id, or clear the selection with null. Returns whether that mark is drawn. */
    select(id) {
      if (disposed) throw Error("Chart is disposed")
      if (id == null) { if (selectedId !== null) choose(selectedId); return true }
      if (!drawnMark(id)) return false
      if (id !== selectedId) choose(id)
      return true
    },
    /**
     * Take one packet. `replace` says its upserts name every mark, so any other
     * is dropped. `source` is where the data now stands, for the listeners:
     * `{ sourceRevision, generation }`.
     */
    present({ revision, upsert = [], remove = [], summary: caption = lastSummary, chrome, theme, order, replace = false, initial = false,
      sourceChanged = true, viewport: outer, source }) {
      if (disposed) throw Error("Chart is disposed")
      nextRevision = revision
      if (outer) nextViewport = outer
      if (source) pendingSource = { ...pendingSource, ...source }
      // The engine sends its resolved theme when it changes, and null without one.
      if (theme !== undefined) {
        tooltip.setTheme(theme ?? undefined)
        bitmap?.setTheme(theme ?? undefined)
        const nextCorner = theme?.marks.bar.cornerRadius ?? 0
        if (!bitmap && nextCorner !== corner) for (const id of data.keys()) dirty.add(id)
        corner = nextCorner
        motionColor = theme?.colors.text ?? "#162936"
        selectionInk = theme?.selection.color ?? "currentColor"
      }
      if (replace) {
        const named = new Set(upsert.map(mark => mark.id))
        const unnamed = Array.from(data.keys()).filter(id => !named.has(id) && !remove.includes(id))
        if (unnamed.length) remove = remove.concat(unnamed)
      }
      for (const id of remove) { data.delete(id); dirty.add(id) }
      for (const mark of upsert) { data.set(mark.id, mark); dirty.add(mark.id) }
      lastSummary = caption
      if (chrome) nextChrome = chrome
      if (order) nextOrder = order
      if (animation?.paused && !initial) { if (sourceChanged) animation.noteActivity(); return }
      flush()
      if (!animation || (!initial && !sourceChanged && !upsert.length && !remove.length)) return
      if (animation.canPatch && !animation.error && sourceChanged && !initial) {
        try { animation.patch(upsert.map(motionMark), remove) }
        catch (error) { if (animation.error !== error) throw error }
      } else animation.commit(Array.from(data.values(), motionMark), { initial, sourceChanged })
    },
    dispose() {
      for (const listener of [...closedListeners]) listener()
      brushLayers?.dispose()
      disposed = true
      display.dispose()
      observer?.disconnect()
      if (resizeFrame !== undefined) win.cancelAnimationFrame(resizeFrame)
      listeners.abort()
      animation?.dispose?.()
      painter?.dispose()
      roving.dispose()
      answerLayer?.dispose()
      tooltip.dispose()
      table?.dispose()
      data.clear()
      nodes.clear()
      heldContributors = undefined
      committed.clear()
      order = []
      dirty.clear()
      root.remove()
    }
  }
}
