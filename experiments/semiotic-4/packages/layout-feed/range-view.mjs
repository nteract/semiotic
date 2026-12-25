// A long series is read twice: whole, to find where to look, and close up, to
// read what is there. The overview holds every reading, a control on it sets a
// range in the units of x, and the detail holds the readings inside that range.
// The range is one pair of numbers, so both charts and the application agree.

import { clamp, fit, spanFraction, spanStep, spanValue } from "@semiotic-experiment/host-core/core/span.js"

/** The most readings one range view prepares. */
const MAX_READINGS = 5000
const known = ["data", "x", "y", "series", "id", "label", "range", "minSpan", "step", "largeStep", "snap", "format"]
const controls = ["label", "accent", "surface", "onChange", "onChangeEnd"]
const help = "Arrow keys move an end or the whole range. Shift with an arrow, Page Up and Page Down move further. " +
  "Home and End go to the limits. Plus and minus narrow and widen the range. Escape shows everything."
const unseen = "position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap"
/** How wide an end is to a pointer, in the pixels of the page: the least a finger can be asked to hit. */
const grab = 24
let controlsMade = 0

function named(value, name, index) {
  if (typeof value === "number" && Number.isFinite(value)) return String(value)
  if (typeof value !== "string" || !value.trim()) throw TypeError("Expected a " + name + " in row " + index)
  return value
}
function pair(range, name) {
  if (!Array.isArray(range) || range.length !== 2 || !range.every(Number.isFinite) || !(range[0] <= range[1]))
    throw RangeError("Expected " + name + " as two numbers, the smaller first")
  return range
}
function positive(value, name) {
  if (value !== undefined && !(Number.isFinite(value) && value > 0)) throw RangeError("Expected " + name + " above zero")
  return value
}
/** The first index at or past a value, or the first one past it. */
function reach(xs, value, past) {
  let low = 0, high = xs.length
  while (low < high) {
    const mid = (low + high) >> 1
    if (xs[mid] < value || past && xs[mid] === value) low = mid + 1
    else high = mid
  }
  return low
}

/**
 * An overview of every reading with a range on it, and a detail of the
 * readings in that range. Returns the mount's name, its framework kind and the
 * overview's request, with the detail's request and the control beside them.
 */
export function rangeView(options) {
  for (const key of Object.keys(options ?? {})) if (!known.includes(key)) throw TypeError("Unknown range option " + key)
  const { data, x, y, series, id, label, range, snap = false, format = value => String(+value.toFixed(2)) } = options ?? {}
  if (!Array.isArray(data)) throw TypeError("Expected data as a list")
  if (data.length > MAX_READINGS) throw RangeError("Range reading limit exceeded")
  for (const [name, field, needed] of [["x", x, true], ["y", y, true], ["series", series], ["id", id], ["label", label]]) {
    if (typeof field !== "string" && (needed || field !== undefined)) throw TypeError("Expected the name of the " + name + " field")
  }
  const minSpan = options?.minSpan ?? 0
  if (!(Number.isFinite(minSpan) && minSpan >= 0)) throw RangeError("Expected minSpan of zero or more")
  const step = positive(options?.step, "step"), largeStep = positive(options?.largeStep, "largeStep")
  if (typeof snap !== "boolean" || snap && step === undefined) throw TypeError("Expected snap as true with a step, or false")
  if (typeof format !== "function") throw TypeError("Expected format as a function")
  const near = value => snap ? Math.round(value / step) * step : value

  const seen = new Set()
  const read = data.map((row, index) => {
    if (!row || typeof row !== "object") throw TypeError("Expected row " + index + " as an object")
    const at = row[x], value = row[y]
    if (!Number.isFinite(at)) throw TypeError("Expected a finite " + x + " in row " + index)
    if (value !== null && value !== undefined && !Number.isFinite(value)) throw TypeError("Expected a finite " + y + " in row " + index)
    const line = series === undefined ? undefined : named(row[series], series, index)
    const key = id === undefined ? "reading-" + (index + 1) : named(row[id], id, index)
    if (seen.has(key)) throw TypeError("Expected a distinct " + id + " in row " + index)
    seen.add(key)
    const words = label !== undefined ? named(row[label], label, index) : line ?? "Reading " + (index + 1)
    return { id: key, label: words, x: at, y: value ?? null, ...(line === undefined ? {} : { series: line }) }
  }).sort((a, b) => a.x - b.x)
  // A reading that was not taken is not a point, and no line is drawn across it.
  const open = new Set(), rows = []
  for (const row of read) {
    if (row.y === null) open.add(row.series)
    else rows.push(open.delete(row.series) ? { ...row, broken: true } : row)
  }
  const xs = rows.map(row => row.x)
  const extent = rows.length ? [xs[0], xs.at(-1)] : null
  /** A stated range, brought inside the readings. One that misses them all is refused. */
  function within(stated, lo, hi, least) {
    const [a, b] = pair(stated, "range")
    if (b < lo || a > hi) throw RangeError("Expected a range that reaches the readings")
    return fit([Math.max(a, lo), Math.min(b, hi)], lo, hi, Math.min(least, hi - lo))
  }
  const whole = ([a, b], lo, hi) => a <= lo && b >= hi
  let start = null
  if (range !== undefined && range !== null) {
    if (!extent) pair(range, "range")
    else {
      const stated = within(range, ...extent, minSpan)
      if (!whole(stated, ...extent)) start = stated
    }
  }
  const inside = stated => {
    if (stated === undefined) stated = start
    if (stated === null || !extent) return rows.slice()
    const [a, b] = pair(stated, "range")
    return rows.slice(reach(xs, a, false), reach(xs, b, true))
  }

  // Lines join each reading to the one before it in its series, among the readings present.
  const joins = new WeakMap()
  function joined(placed) {
    let held = joins.get(placed)
    if (!held) {
      const last = new Map(), before = new Map(), after = new Set(), counts = new Map()
      for (const row of placed) {
        const line = row.datum.series
        counts.set(line, (counts.get(line) ?? 0) + 1)
        if (last.has(line) && !row.datum.broken) {
          before.set(row.id, last.get(line))
          after.add(last.get(line).id)
        }
        last.set(line, row)
      }
      joins.set(placed, held = { before, after, most: Math.max(0, ...counts.values()) })
    }
    return held
  }
  /** The scales of the mounted overview, read each time it is laid out. */
  let scene, attached
  function request(detail) {
    const width = detail ? 2 : 1.25
    return {
      data: detail ? inside() : rows.slice(), x: "x", y: "y", label: "label", ...(series === undefined ? {} : { colorBy: "series" }),
      plot: { width: 600, height: detail ? 280 : 64 },
      axes: { x: { label: x }, y: { label: y, draw: detail } }, ...(detail ? {} : { legend: false }),
      mark(_, { rows: placed, id: key, x: px, y: py, plot }) {
        const { before, after, most } = joined(placed), from = before.get(key)
        // Dots mark the readings where there is room to tell them apart.
        const alone = !from && !after.has(key), spaced = detail && plot.width / most >= 8
        const dot = { shape: "point", x: px, y: py, radius: alone ? (detail ? 2.5 : 1.5) : spaced ? 2.5 : width / 2, fill: "series" }
        const drawing = from ? [{ shape: "path", points: [[from.x, from.y], [px, py]], stroke: "series", strokeWidth: width }, dot] : dot
        return detail ? { drawing, hitArea: { shape: "point", x: px, y: py, radius: 8 } } : drawing
      },
      background(context) {
        if (!detail) {
          scene = { ...context, xs: undefined }
          attached?.()
        }
        return detail && !context.rows.length ? { shape: "text", x: context.plot.width / 2, y: context.plot.height / 2,
          text: "No readings in this range", anchor: "middle", fontSize: 13, fill: "muted" } : []
      }
    }
  }

  /** The part of the overview a range can cover, in its units and its pixels. */
  function track() {
    if (!scene || scene.scales.x.bandwidth || !scene.rows.length) return
    const [lo, hi] = scene.scales.x.domain
    if (!(lo < hi)) return
    scene.xs ??= scene.rows.map(row => row.xValue).sort((a, b) => a - b)
    const from = scene.scales.x(lo), to = scene.scales.x(hi)
    // Never narrower than a pixel of the overview, so an end can always be picked up, nor than a step that ends are kept on.
    return { lo, hi, from, to, xs: scene.xs, plot: scene.plot,
      least: Math.min(hi - lo, Math.max(minSpan, snap ? step : 0, spanStep(lo, hi, to - from))) }
  }

  function control(chart, given = {}) {
    for (const key of Object.keys(given ?? {})) if (!controls.includes(key)) throw TypeError("Unknown range control option " + key)
    const { label: name = "Range shown", accent = "#2a6294", surface = "#ffffff", onChange, onChangeEnd } = given ?? {}
    for (const [key, value] of [["label", name], ["accent", accent], ["surface", surface]])
      if (typeof value !== "string" || !value.trim()) throw TypeError("Expected " + key + " as text")
    for (const [key, value] of [["onChange", onChange], ["onChangeEnd", onChangeEnd]])
      if (value !== undefined && typeof value !== "function") throw TypeError("Expected " + key + " as a function")
    if (typeof chart?.layer !== "function") throw TypeError("Expected the mounted overview")
    if (!scene) throw Error("Mount this view's request before its control")
    if (attached) throw Error("This view already has a control")
    const layer = chart.layer(), doc = layer.ownerDocument, win = doc.defaultView
    // The colors are written into styles, so each has to be a color and nothing more.
    for (const [key, value] of [["accent", accent], ["surface", surface]])
      if (win?.CSS?.supports && !win.CSS.supports("color", value)) throw TypeError("Expected " + key + " as a CSS color")
    const make = (part, style, role) => {
      const node = doc.createElement("div")
      node.dataset.rangePart = part
      node.style.cssText = "position:absolute;top:0;height:100%;" + style
      if (role) {
        node.setAttribute("role", "slider")
        node.setAttribute("aria-orientation", "horizontal")
        node.setAttribute("aria-label", name + role)
        node.tabIndex = 0
      } else node.setAttribute("aria-hidden", "true")
      return node
    }
    const group = doc.createElement("div"), note = doc.createElement("span")
    note.id = "range-help-" + ++controlsMade
    note.textContent = help
    note.style.cssText = unseen
    group.dataset.rangeControl = ""
    group.setAttribute("role", "group")
    group.setAttribute("aria-label", name)
    group.setAttribute("aria-describedby", note.id)
    group.style.cssText = "position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:auto;touch-action:pan-y;" +
      "user-select:none;-webkit-user-select:none;cursor:crosshair"
    const veil = "background:" + surface + ";opacity:.6"
    const before = make("mask", veil), after = make("mask", veil)
    const box = make("range", "box-sizing:border-box;border:1px solid " + accent + ";background:color-mix(in srgb," + accent +
      " 14%,transparent);cursor:grab;outline-offset:-3px", ", both ends")
    const ends = ["start", "end"].map(side => make(side, "z-index:1;cursor:ew-resize;outline-offset:-2px", " " + side))
    for (const end of ends) {
      const grip = doc.createElement("div")
      grip.style.cssText = "position:absolute;top:50%;width:6px;height:min(28px,60%);transform:translate(-50%,-50%);" +
        "box-sizing:border-box;border-radius:3px;border:1px solid " + accent + ";background:" + surface
      end.append(grip)
    }
    // Tab reaches the start, the whole range and the end, in that order.
    group.append(before, after, ends[0], box, ends[1], note)
    layer.append(group)

    let current = start, gesture, disposed = false
    const shown = t => current ?? [t.lo, t.hi]
    const say = (node, low, high, now, text) => {
      for (const [key, value] of [["min", low], ["max", high], ["now", now], ["text", text]]) node.setAttribute("aria-value" + key, value)
    }
    function place() {
      if (disposed) return
      const t = track()
      group.style.display = t ? "" : "none"
      if (!t) return
      // A range the readings have left behind moves to where they still are.
      if (current) {
        current = current[1] < t.lo || current[0] > t.hi ? null : fit([Math.max(current[0], t.lo), Math.min(current[1], t.hi)], t.lo, t.hi, t.least)
        if (current && whole(current, t.lo, t.hi)) current = null
      }
      const [a, b] = shown(t), at = value => t.from + (t.to - t.from) * spanFraction(value, t.lo, t.hi)
      const left = at(a), right = at(b), wide = Math.max(1, right - left)
      // The overview can be drawn smaller than its plot. An end stays as wide to a finger.
      const scale = parseFloat(layer.parentElement?.style.width) / t.plot.width
      // Most of an end lies outside the range, and the middle of a narrow range is still the range's to drag.
      const zone = grab / (scale > 0 ? scale : 1), inner = Math.min(zone / 4, wide / 4), outer = zone - inner
      before.style.left = "0"
      before.style.width = Math.max(0, left) + "px"
      after.style.left = right + "px"
      after.style.width = Math.max(0, t.plot.width - right) + "px"
      box.style.left = left + "px"
      box.style.width = wide + "px"
      ends[0].style.left = left - outer + "px"
      ends[1].style.left = right - inner + "px"
      ends[0].firstChild.style.left = outer + "px"
      ends[1].firstChild.style.left = inner + "px"
      for (const end of ends) end.style.width = outer + inner + "px"
      const count = reach(t.xs, b, true) - reach(t.xs, a, false)
      const words = (current ? "" : "Everything, ") + format(a) + " to " + format(b) + ", " + count + (count === 1 ? " reading" : " readings")
      say(ends[0], t.lo, b - t.least, a, format(a))
      say(ends[1], a + t.least, t.hi, b, format(b))
      say(box, t.lo, Number.isFinite(b - a) ? t.hi - (b - a) : a + (t.hi - b), a, words)
    }
    const meta = (source, t) => {
      const [a, b] = shown(t)
      return { source, whole: current === null, atStart: a <= t.lo, atEnd: b >= t.hi }
    }
    /** Take a new range from a reader. Says whether it differs from the last one. */
    function change(next, source, t) {
      const value = whole(next, t.lo, t.hi) ? null : next
      if (value === current || value && current && value[0] === current[0] && value[1] === current[1]) return false
      current = value
      place()
      onChange?.([...shown(t)], meta(source, t))
      return true
    }
    const valueAt = (event, t) => {
      const rect = group.getBoundingClientRect()
      const px = rect.width > 0 ? (event.clientX - rect.left) / rect.width * t.plot.width : t.from
      return clamp(spanValue(t.lo, t.hi, (px - t.from) / (t.to - t.from)), t.lo, t.hi)
    }
    function down(event) {
      const t = track()
      if (event.button !== 0 || gesture || !t) return
      const part = event.target.closest?.("[data-range-part]")?.dataset.rangePart
      const mode = { start: "start", end: "end", range: "move" }[part] ?? "draw", value = valueAt(event, t), [a, b] = shown(t)
      gesture = { pointer: event.pointerId, mode, from: current, anchor: value, x: event.clientX, moved: false,
        offset: value - (mode === "end" ? b : a) }
      try { group.setPointerCapture(event.pointerId) } catch { /* A pointer that is already gone cannot be held. */ }
    }
    function move(event) {
      const t = track()
      if (!gesture || event.pointerId !== gesture.pointer || !t) return
      if (!gesture.moved && Math.abs(event.clientX - gesture.x) < 3) return
      gesture.moved = true
      const { mode, anchor, offset } = gesture, value = valueAt(event, t), [a, b] = shown(t)
      const held = near(value - offset)
      change(mode === "start" ? fit([held, b], t.lo, t.hi, t.least, "start") :
        mode === "end" ? fit([a, held], t.lo, t.hi, t.least, "end") :
        mode === "move" ? fit([held, held + (b - a)], t.lo, t.hi, t.least) :
        value >= anchor ? fit([near(anchor), near(value)], t.lo, t.hi, t.least, "end") :
        fit([near(value), near(anchor)], t.lo, t.hi, t.least, "start"), "pointer", t)
    }
    const differs = from => from !== current && !(from && current && from[0] === current[0] && from[1] === current[1])
    function up(event) {
      const t = track()
      if (!gesture || event.pointerId !== gesture.pointer) return
      const { mode, moved, anchor, from } = gesture
      gesture = undefined
      if (group.hasPointerCapture?.(event.pointerId)) group.releasePointerCapture(event.pointerId)
      if (!t) return
      // A click beside the range brings the range to it.
      if (!moved && mode === "draw" && current) {
        const width = current[1] - current[0], left = near(anchor - width / 2)
        change(fit([left, left + width], t.lo, t.hi, t.least), "pointer", t)
      }
      if (differs(from)) onChangeEnd?.([...shown(t)], meta("pointer", t))
    }
    /** A gesture the browser took away leaves the range where it began. */
    function cancel(event) {
      const t = track()
      if (!gesture || event.pointerId !== gesture.pointer) return
      const { from } = gesture
      gesture = undefined
      if (t && differs(from)) change(from ?? [t.lo, t.hi], "pointer", t)
    }
    function clear() {
      const t = track()
      if (t && change([t.lo, t.hi], "pointer", t)) onChangeEnd?.([...shown(t)], meta("pointer", t))
    }
    function pressed(event) {
      const part = event.target.dataset?.rangePart, t = track()
      if (!t || !["start", "range", "end"].includes(part) || event.altKey || event.ctrlKey || event.metaKey) return
      const [a, b] = shown(t), { lo, hi, least } = t, width = b - a, middle = a / 2 + b / 2
      const small = step ?? spanStep(lo, hi, 20), large = largeStep ?? spanStep(lo, hi, 5)
      const way = { ArrowLeft: -1, ArrowDown: -1, PageDown: -1, ArrowRight: 1, ArrowUp: 1, PageUp: 1 }[event.key]
      const by = way * (event.shiftKey || event.key.startsWith("Page") ? large : small)
      const sized = size => fit([near(middle - size / 2), near(middle - size / 2) + size], lo, hi, least)
      let next
      if (event.key === "Escape") next = [lo, hi]
      else if (way) next = part === "start" ? fit([near(a + by), b], lo, hi, least, "start") :
        part === "end" ? fit([a, near(b + by)], lo, hi, least, "end") : fit([near(a + by), near(a + by) + width], lo, hi, least)
      else if (event.key === "Home") next = part === "start" ? [lo, b] : part === "end" ? fit([a, a], lo, hi, least, "end") : [lo, lo + width]
      else if (event.key === "End") next = part === "start" ? fit([b, b], lo, hi, least, "start") : part === "end" ? [a, hi] : [hi - width, hi]
      else if (part === "range" && (event.key === "+" || event.key === "=")) next = sized(Math.max(least, width - 2 * small))
      else if (part === "range" && (event.key === "-" || event.key === "_")) next = sized(Math.min(hi - lo, width + 2 * small))
      else return
      const changed = change(next, "keyboard", t)
      // Escape that changes nothing is left for whatever encloses the chart.
      if (changed || event.key !== "Escape") event.preventDefault()
      if (changed) onChangeEnd?.([...shown(t)], meta("keyboard", t))
    }
    const ring = event => {
      const on = event.type === "focusin" && event.target.matches?.(":focus-visible")
      if (event.target.getAttribute?.("role") === "slider") event.target.style.outline = on ? "2px solid " + accent : ""
    }
    const events = [["pointerdown", down], ["pointermove", move], ["pointerup", up], ["pointercancel", cancel],
      ["lostpointercapture", cancel], ["dblclick", clear], ["keydown", pressed], ["focusin", ring], ["focusout", ring]]
    for (const [type, listener] of events) group.addEventListener(type, listener)
    // plotLayers sets the clip's inline width while handling a surface resize.
    // A second ResizeObserver on that sibling would miss the same delivery.
    const watch = win?.MutationObserver && layer.parentElement ? new win.MutationObserver(place) : undefined
    watch?.observe(layer.parentElement, { attributes: true, attributeFilter: ["style"] })
    // The overview is laid out before it is drawn at its new size. Place the ends again once it has been.
    attached = () => {
      place()
      queueMicrotask(place)
    }
    place()

    return {
      get range() {
        const t = track()
        return current ? [...current] : t ? [t.lo, t.hi] : null
      },
      /** Set the range from the application. No callback answers. */
      set(next) {
        if (disposed) throw Error("Range control is disposed")
        const t = track()
        if (next === null || next === undefined || !t) {
          if (next !== null && next !== undefined) pair(next, "range")
          current = null
        } else {
          const stated = within(next, t.lo, t.hi, t.least)
          current = whole(stated, t.lo, t.hi) ? null : stated
        }
        place()
      },
      dispose() {
        if (disposed) return
        disposed = true
        attached = undefined
        watch?.disconnect()
        for (const [type, listener] of events) group.removeEventListener(type, listener)
        group.remove()
      }
    }
  }

  return { mount: "mountPlot", kind: "plot", request: request(false), detail: request(true), extent: extent && [...extent],
    range: start ? [...start] : extent && [...extent], rows: inside, control }
}
