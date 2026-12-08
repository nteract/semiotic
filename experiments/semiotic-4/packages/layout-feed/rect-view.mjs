import { HostError } from "./dist/errors.js"
import { rectCanvas } from "./dist/rect-canvas.js"
import { cursorIndex, navigationIntent, readingInput, rovingMarks } from "./dist/keyboard.js"
import { keyedTable } from "./dist/keyed-table.js"
import { keyboardTarget } from "./dist/semantic.js"
import { admitSvg } from "./dist/svg-admission.js"
import { canvasInk, ThemeError } from "./dist/theme.js"
import { createTooltip } from "./dist/tooltip.js"
import { attachAnimation, paintAnimationOverlay, selectAnimation } from "./dist/animation.js"
import { animatedSvg, animationStatus } from "./dist/svg-marks.js"
import { compileEngine, encode } from "./engine.mjs"

const svgNS = "http://www.w3.org/2000/svg"
const markSelector = "rect[data-source-id]"
const decoder = new TextDecoder()
const paintAttributes = [["stroke", "stroke"], ["stroke-width", "strokeWidth"], ["stroke-opacity", "strokeOpacity"],
  ["fill-opacity", "fillOpacity"], ["stroke-dasharray", "dash"], ["data-state", "state"]]

// Rust emits opaque sRGB triplets for heat ramps, and hex colors for themes.
function labelInk(fill, fallback) {
  fill = canvasInk(fill, "#267582")
  if (fill === "none") return fallback
  const channels = fill.startsWith("#")
    ? fill.slice(1).match(/../g).map(pair => parseInt(pair, 16))
    : fill.match(/[0-9.]+/g).map(Number)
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

/**
 * One Rust rect presentation with its own state and memory. It turns a count
 * or waterfall owner's snapshot and receipts into keyed rectangles, the axis
 * group and reader pages, under the theme and style rules it was opened with.
 */
export async function loadRectPresentation(source = new URL("./dist/rect-view.wasm", import.meta.url)) {
  let wasm = (await WebAssembly.instantiate(await compileEngine(source))).exports
  if (wasm.view_abi?.() !== 1) throw new HostError({ error: "incompatibleWasm" }, "Unsupported rect presentation module")
  function call(operation, input, ...numbers) {
    if (!wasm) throw Error("Chart is disposed")
    if (input !== undefined) {
      const bytes = encode(input)
      const ptr = wasm.view_input(bytes.length)
      if (!ptr) throw new HostError({ error: "inputTooLarge" }, "Input exceeds the chart limit")
      new Uint8Array(wasm.memory.buffer, ptr, bytes.length).set(bytes)
    }
    const status = wasm[operation](...numbers)
    const output = JSON.parse(decoder.decode(new Uint8Array(wasm.memory.buffer, wasm.view_output_ptr(), wasm.view_output_len())))
    if (status !== 0) throw refusal(output)
    return output
  }
  return {
    /** Open on a presentation request and the owner's snapshot. Returns the theme's diagnostics. */
    open(view, snapshot) { return call("view_open", { view, snapshot }) },
    /** Take a count owner's receipt, or a waterfall owner's new scene. */
    apply(receipt) { return call("view_apply", receipt) },
    /** Everything that changed since the last presentation, as one packet. */
    present() { return call("view_present") },
    semantics(offset = 0, limit = 100) {
      if (!Number.isSafeInteger(offset) || offset < 0 || offset > 0xffffffff ||
          !Number.isInteger(limit) || limit < 1 || limit > 512) throw RangeError("Invalid semantic page")
      return call("view_semantics", undefined, offset, limit)
    },
    /** Replace the theme and style rules. The next presentation repaints every mark and the axis group. */
    restyle(look) { return call("view_restyle", look) },
    dispose() { wasm = null }
  }
}

/**
 * Draw a rect presentation's packets. Rust decides every rectangle, tick and
 * color. Both surfaces expose the retained marks through a tooltip, a keyboard
 * cursor and a paged data table.
 */
export function createRectView(container, options) {
  const doc = container.ownerDocument
  const win = doc.defaultView
  if (!win) throw new TypeError("A browser document is required")
  const { width: outerWidth, height: outerHeight, plot: frame } = options.viewport
  const spec = selectAnimation(options.animation, { transition: true, changes: true })
  const listeners = new win.AbortController()
  function svg(tag, attrs) {
    const el = doc.createElementNS(svgNS, tag)
    for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, String(value))
    return el
  }
  const root = doc.createElement("div")
  root.dataset.rectChart = ""
  const plot = doc.createElement("div")
  plot.style.cssText = "position:relative;width:fit-content;max-width:100%"
  const surface = svg("svg", { role: "group", "aria-label": options.title,
    width: outerWidth, height: outerHeight, viewBox: [-frame.x, -frame.y, outerWidth, outerHeight].join(" ") })
  surface.style.cssText = "display:block;max-width:100%;height:auto"
  if (options.description) {
    const description = svg("desc", {})
    description.textContent = options.description
    surface.append(description)
  }
  let axes = svg("g", { "aria-hidden": "true" })
  const layer = svg("g", { "data-layer": "marks", fill: "#267582" })
  const shapes = svg("g", {})
  const bitmap = options.renderer === "svg" ? undefined : rectCanvas(doc)
  if (bitmap) {
    bitmap.setBounds({ x: -frame.x, y: -frame.y, width: outerWidth, height: outerHeight })
    plot.tabIndex = 0
    plot.setAttribute("role", "group")
    plot.setAttribute("aria-label", options.title)
    if (options.description) plot.setAttribute("aria-description", options.description)
  }
  if (!bitmap) layer.append(shapes)
  surface.append(axes, layer)
  const input = readingInput()
  let inspected
  const tooltip = createTooltip(plot, {
    idPrefix: "semiotic-rect-tip-",
    plain: "padding:4px 8px;background:white;color:#16323d;border:1px solid #829da1",
    // Escape with focus elsewhere closed the tooltip.
    onDismiss() { input.useKeyboard(); inspected = undefined; activeId = null; pointer = null; bitmap?.select(null) }
  })
  plot.append(surface)
  if (bitmap) plot.append(bitmap.canvas)
  plot.append(tooltip.element)
  const summary = doc.createElement("p")
  const status = doc.createElement("div")
  status.dataset.animationStatus = ""
  status.setAttribute("role", "status")
  const details = doc.createElement("details")
  const toggle = doc.createElement("summary")
  toggle.textContent = "Chart data"
  const table = keyedTable(doc, { rowAttribute: "data-source-id" })
  details.append(toggle, table.element)
  root.append(plot, summary, status, details)
  container.append(root)

  const data = new Map()
  let nextRevision = 0, presentedRevision = 0
  // What is drawn: each mark's element and the table cells it was last given.
  const nodes = new Map()
  let order = []
  const committed = new Map()
  let activeId = null, pointer = null
  let motionColor = "#162936"
  function showId(id) {
    const previous = activeId
    activeId = id
    bitmap.select(id)
    const mark = committed.get(id), bounds = mark && bitmap.box(id)
    if (!bounds) {
      if (tooltip.visible) tooltip.hide()
      return
    }
    const text = labelFor(mark)
    if (previous === id && tooltip.visible && tooltip.element.textContent === text) tooltip.reposition(bounds)
    else tooltip.show(text, bounds)
  }
  function labelFor(mark) {
    return mark.label ?? options.columns.map((name, i) => name + " " + mark.cells[i]).join(", ")
  }
  function readPointer() {
    if (pointer) showId(bitmap.hit(pointer.x, pointer.y))
    else if (activeId !== null) showId(committed.has(activeId) ? activeId : null)
  }
  function drawLabels(ctx) {
    if (!showValues) return
    ctx.font = "12px sans-serif"
    ctx.textAlign = "center"
    ctx.textBaseline = "middle"
    for (const id of order) {
      const mark = committed.get(id), box = bitmap.visible(id), text = String(mark.value)
      if (box && box.width >= text.length * 7 + 8 && box.height >= 20) {
        ctx.fillStyle = labelInk(mark.fill, motionColor)
        ctx.fillText(text, box.x + box.width / 2, box.y + box.height / 2)
      }
    }
  }
  bitmap?.setDecoration(ctx => options.drawUnderlay?.(ctx, order, committed, id => bitmap.visible(id)), drawLabels)
  const dirty = new Set()
  let labelLayer, showValues = options.showValues === true, refreshLabels = false
  function valueLabel(entry, mark) {
    const text = String(mark.value)
    if (!showValues || mark.width < text.length * 7 + 8 || mark.height < 20) {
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
        "dominant-baseline": "middle", "font-size": 12 })
      labelLayer.append(entry.label)
    }
    entry.label.setAttribute("x", String(mark.x + mark.width / 2))
    entry.label.setAttribute("y", String(mark.y + mark.height / 2))
    entry.label.setAttribute("fill", labelInk(mark.fill, motionColor))
    if (entry.label.textContent !== text) entry.label.textContent = text
  }
  function repaintLabels() {
    for (const [id, entry] of nodes) valueLabel(entry, data.get(id))
    refreshLabels = false
  }
  let lastSummary = "", nextChrome, nextOrder, disposed = false
  const painter = spec && !bitmap ? animatedSvg(layer, [], spec) : undefined
  // The optional SVG view keeps one roving tab stop among its marks.
  const roving = rovingMarks(shapes, markSelector, "data-source-id")
  // The table shows the drawn marks in their drawn order, a page at a time.
  const rows = {
    caption: options.title + " data",
    columns: options.columns,
    get total() { return bitmap ? order.length : shapes.childElementCount },
    rows(offset, limit) {
      if (bitmap) return order.slice(offset, offset + limit).map(id => ({ id, cells: committed.get(id).cells.map(String) }))
      const page = []
      for (let i = offset; i < Math.min(offset + limit, shapes.childElementCount); i++) {
        const id = shapes.children[i].getAttribute("data-source-id")
        page.push({ id, cells: nodes.get(id).cells })
      }
      return page
    }
  }
  function dismiss() {
    tooltip.hide()
    inspected = undefined
  }
  function positionTip() {
    if (!inspected) return
    if (inspected.isConnected) tooltip.reposition(inspected.getBoundingClientRect())
    else dismiss()
  }
  function inspect(node) {
    if (!node?.hasAttribute?.("data-source-id")) return
    inspected = node
    tooltip.show(node.getAttribute("aria-label"), node.getBoundingClientRect(), undefined, node)
  }
  /** The mark a Shift and arrow key reaches, from the engine's reading of the drawn marks. */
  function neighbour(key, id, index) {
    try {
      const page = options.semantics?.(data.get(id)?.sourceIndex ?? Math.max(0, index), 1)
      const row = page?.table.rows[0]
      // While a paused animation holds the drawing back, the engine is ahead of it.
      if (!row || (id != null && row.id !== id)) return undefined
      const target = keyboardTarget(key, true, page, id == null ? undefined : row)
      if (target == null || target === row.rowIndex) return row.id
      return options.semantics(target, 1).table.rows[0]?.id
    } catch {
      return undefined
    }
  }
  const on = (target, event, handler) => target.addEventListener(event, handler, { signal: listeners.signal })
  if (bitmap) {
    const hover = event => {
      if (!input.acceptsPointer(event)) return
      pointer = { x: event.clientX, y: event.clientY }
      readPointer()
    }
    on(bitmap.canvas, "pointerdown", hover)
    on(bitmap.canvas, "pointermove", hover)
    on(bitmap.canvas, "pointerover", hover)
    on(bitmap.canvas, "pointerleave", () => { if (!input.fromKeyboard && pointer) { pointer = null; showId(null) } })
    on(plot, "focus", () => { input.useKeyboard(); pointer = null; showId(activeId ?? order[0] ?? null) })
    on(plot, "blur", () => { pointer = null; showId(null) })
    on(plot, "keydown", event => {
      const intent = navigationIntent(event)
      if (!intent || event.target !== plot) return
      event.preventDefault()
      input.useKeyboard()
      pointer = null
      if (intent.kind === "dismiss") { showId(null); return }
      const index = order.indexOf(activeId)
      let target
      if (intent.kind === "axis") {
        const id = neighbour(intent.key, activeId, index)
        if (committed.has(id)) { showId(id); return }
        target = cursorIndex({ kind: ["ArrowDown", "ArrowRight"].includes(intent.key) ? "next" : "previous" }, index, order.length)
      } else target = cursorIndex(intent, index, order.length)
      if (target != null && order[target] !== undefined) showId(order[target])
    })
  }
  const inspectPointer = event => {
    if (input.acceptsPointer(event) && event.target !== inspected) inspect(event.target)
  }
  on(shapes, "pointerover", inspectPointer)
  on(shapes, "pointermove", inspectPointer)
  on(shapes, "pointerdown", inspectPointer)
  on(shapes, "pointerout", event => { if (!input.fromKeyboard && event.target === inspected) dismiss() })
  on(shapes, "focusin", event => { input.useKeyboard(); inspect(event.target) })
  on(shapes, "focusout", event => { if (event.target === inspected) dismiss() })
  on(shapes, "keydown", event => {
    const intent = navigationIntent(event)
    if (!intent) return
    input.useKeyboard()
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
  let resizeFrame
  function schedulePosition() {
    if ((!bitmap && !inspected) || resizeFrame !== undefined) return
    resizeFrame = win.requestAnimationFrame(() => {
      resizeFrame = undefined
      if (bitmap) { bitmap.resize(); readPointer() }
      else positionTip()
    })
  }
  // Position relative to the final plot bounds, after resize delivery.
  const observer = win.ResizeObserver && new win.ResizeObserver(schedulePosition)
  if (!observer) on(win, "resize", schedulePosition)
  observer?.observe(plot)
  bitmap?.resize()

  function drawAxes(chrome) {
    // The axis group is engine-written SVG, so it passes the allowlist every chart passes.
    const next = admitSvg(doc, '<svg xmlns="' + svgNS + '">' + chrome + "</svg>").firstElementChild
    if (next?.localName !== "g" || next.nextElementSibling) throw new HostError({ error: "unexpectedSvg" }, "Invalid chart axes")
    axes.replaceWith(next)
    axes = next
  }
  function motionMark(mark) {
    const { id, x, y, width, height, value, baseline, group, fingerprint } = mark
    return { id, kind: "rect", x, y, width, height, value, baseline, group, fingerprint }
  }
  function flush() {
    if (nextChrome) { drawAxes(nextChrome); nextChrome = undefined }
    if (summary.textContent !== lastSummary) summary.textContent = lastSummary
    if (bitmap) {
      if (dirty.size || nextOrder || refreshLabels) {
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
      table.prepare(rows)()
      presentedRevision = nextRevision
      return
    }
    let membership = false
    // Remove old identities before searching the surviving ordered marks.
    for (const id of dirty) {
      const entry = nodes.get(id)
      if (entry && !data.has(id)) {
        if (inspected === entry.rect) dismiss()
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
      if (mark.paint || entry.painted) {
        for (const [attribute, key] of paintAttributes) {
          const value = mark.paint?.[key]
          if (value === undefined) rect.removeAttribute(attribute)
          else rect.setAttribute(attribute, String(value))
        }
        entry.painted = Boolean(mark.paint)
      }
      const label = labelFor(mark)
      rect.setAttribute("aria-label", label)
      entry.cells = mark.cells.map(String)
      if (showValues && !refreshLabels) valueLabel(entry, mark)
      painter?.setTarget(mark, rect)
      if (rect === inspected) inspect(rect)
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
    table.prepare(rows)()
    options.onDraw?.(shapes, svg)
    dirty.clear()
    presentedRevision = nextRevision
  }
  const animation = spec && attachAnimation(root, spec, {
    source: options.animationSource,
    paint(frame) {
      if (bitmap) bitmap.sample(frame, ctx => paintAnimationOverlay(ctx, frame, spec, motionColor))
      else painter.paint(frame)
      const content = animationStatus(frame, spec)
      if (status.textContent !== content) status.textContent = content
      if (bitmap) readPointer()
      else positionTip()
      options.onAnimation?.(frame)
    },
    onResume() { flush(); animation.commit(Array.from(data.values(), motionMark), { reset: true, sourceChanged: false }) },
    onError(error) { bitmap?.sample(); options.onAnimationError?.(error) }
  })
  return {
    animation: animation || undefined,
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
    /** Take one packet. `replace` says its upserts name every mark, so any other is dropped. */
    present({ revision, upsert = [], remove = [], summary: caption = lastSummary, chrome, theme, order, replace = false, initial = false, sourceChanged = true }) {
      if (disposed) throw Error("Chart is disposed")
      nextRevision = revision
      // The engine sends its resolved theme when it changes, and null without one.
      if (theme !== undefined) {
        tooltip.setTheme(theme ?? undefined)
        bitmap?.setTheme(theme ?? undefined)
        motionColor = theme?.colors.text ?? "#162936"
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
      disposed = true
      observer?.disconnect()
      if (resizeFrame !== undefined) win.cancelAnimationFrame(resizeFrame)
      listeners.abort()
      animation?.dispose?.()
      painter?.dispose()
      roving.dispose()
      tooltip.dispose()
      table.dispose()
      data.clear()
      nodes.clear()
      committed.clear()
      order = []
      dirty.clear()
      root.remove()
    }
  }
}
