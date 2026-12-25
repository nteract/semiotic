// A reader marks out part of a chart by dragging across it, and the chart
// reports what was marked in the units of its axes. A request turns a brush
// on where it describes the axis. The brush lies over the plot and takes
// nothing from it: a pointer still reads the marks under the brush, and a
// click still selects one.

import { pair, type BrushSetting, type BrushSpan } from "./brush-setting.js"
import { clamp, fit, spanFraction, spanStep, spanValue } from "./span.js"

export { readBrush, type BrushSetting, type BrushSpan } from "./brush-setting.js"
export type BrushDimension = "x" | "y"
/** What is brushed along each axis a brush runs along, or null when nothing is. */
export type BrushExtent = Partial<Record<BrushDimension, BrushSpan>>
/** What a chart reports as brushed: a span for each brushed axis by its key in the request, or by its name. */
export type Brushed = Record<string, BrushSpan>

/**
 * A brushed part of a plot, in the plot's pixels. `zero` is where zero stands
 * along each brushed axis that is not a grid of bins: a bar that starts there
 * is read by its other end.
 */
export interface BrushRegion { x: number; y: number; width: number; height: number; zero: { x?: number; y?: number } }

/** One numeric axis as a chart draws it: its limits in its own units and in the plot's pixels. Bins give a grid. */
export interface BrushedAxis { domain: [number, number]; range: [number, number]; grid?: { start: number; step: number } }

/** What a brush is drawn on and reads. */
export interface BrushGround {
  /** The element a drag begins on. */
  readonly target: HTMLElement
  /** The element whose box is the plot, when the target is more than the plot. */
  readonly frame?: HTMLElement
  /** The element the brush is drawn in, measured in the pixels of `plot`. */
  readonly layer: HTMLElement
  readonly plot: { width: number; height: number }
  /** The numeric axes the chart has whenever it has readings to draw. */
  readonly axes?: readonly BrushDimension[]
  /** Absent while the chart has no readings along it. */
  readonly x?: BrushedAxis
  readonly y?: BrushedAxis
  /** The part of the plot the brush keeps to. */
  readonly region?: { x: number; y: number; width: number; height: number }
  /** The ink the chart marks its selection with. */
  readonly accent: string
  /** Takes the plot for one brush. Returns the function that gives it back. */
  claim(): () => void
  /** Hears each time the plot is drawn again, and when the chart is disposed. Returns the function that stops it. */
  subscribe(place: () => void, close: () => void): () => void
}

/** A stated extent along exactly the axes a brush runs along. */
function stated(extent: unknown, dims: readonly BrushDimension[]): Required<BrushExtent> | BrushExtent {
  if (extent === null || typeof extent !== "object" || Array.isArray(extent)) throw TypeError("Expected an extent as an object, or null")
  const given = extent as Record<string, unknown>
  for (const key of Object.keys(given)) if (!dims.includes(key as BrushDimension)) throw TypeError("Unknown brush extent " + key)
  return Object.fromEntries(dims.map(dim => [dim, pair(given[dim], "extent." + dim)]))
}

const unseen = "position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap"
/**
 * How wide an edge of the brush is to a pointer and to a keyboard's focus, in
 * the pixels of the page: the least a finger can be asked to hit. Most of it
 * lies outside the brush, so the middle of a narrow brush is still the brush's.
 */
const hit = 24
/** How far a pointer travels before it is a drag and not a click, in the pixels of the page. */
const slack = 3
let brushesMade = 0

interface Track { lo: number; hi: number; from: number; to: number; pace?: number; origin: number; bins: boolean; least: number }
type Tracks = Record<BrushDimension, Track>
type Spans = Record<BrushDimension, BrushSpan>
interface Side { low: number; high: number; startLow: boolean }
interface Zone { kind: "draw" | "move" | "size"; cursor: string; x?: "start" | "end"; y?: "start" | "end" }
interface Gesture { pointer: number; mode: Zone; from: Spans | null; start: Spans; x: number; y: number; moved: boolean; anchor: Record<BrushDimension, number> }
interface Seen { clientX: number; clientY: number }

export interface BrushOpening {
  /** The axes the brush runs along: one of them, or both for a rectangle. */
  dims: readonly BrushDimension[]
  /** What the brush is called to a reader who cannot see it. */
  label: string
  settings?: Partial<Record<BrushDimension, BrushSetting>>
  /** How a value along each axis is worded. */
  format?: Partial<Record<BrushDimension, (value: number) => string>>
  /** Hears each change a reader makes, and the end of a drag. `brushing` is true while a drag is under way. */
  onChange(extent: BrushExtent | null, brushing: boolean): void
}

export interface OpenBrush {
  /** What is brushed, in the units of the axes, or null when nothing is. */
  readonly extent: BrushExtent | null
  /** The part of the plot that is brushed, in the plot's pixels, or null when nothing is. */
  region(): BrushRegion | null
  /** Set the brush, or clear it with null. `onChange` does not answer. */
  set(next: BrushExtent | null): void
  /** Validate a change without moving the sliders until every axis has accepted it. */
  prepare(next: BrushExtent | null): () => void
  dispose(): void
}

/**
 * A brush on a chart that has a numeric axis. A drag across the plot draws
 * it, a drag inside it moves it, a drag on an edge resizes it and a
 * double-click clears it. Each end is a slider a keyboard reaches.
 */
export function openBrush(ground: BrushGround, opening: BrushOpening): OpenBrush {
  const { label, onChange } = opening
  const have = ground.axes ?? (["x", "y"] as const).filter(dim => ground[dim])
  const dims = [...opening.dims]
  if (!dims.length) throw TypeError("This chart has no numeric axis to brush")
  for (const dim of dims) if (!have.includes(dim)) throw TypeError("This chart has no numeric " + dim + " axis to brush")
  const both = dims.length === 2
  const set = (dim: BrushDimension) => opening.settings?.[dim] ?? {}
  // An axis of bins has edges of its own to keep the ends on. Any other needs a step.
  for (const dim of dims) if (set(dim).snap && set(dim).step === undefined && !ground[dim]?.grid)
    throw TypeError("Expected snap as true with a step, or false")
  const word = (dim: BrushDimension, value: number) => (opening.format?.[dim] ?? (number => String(+number.toFixed(2))))(value)
  /** The place an end is kept on: the nearest, or with `way` the one below or above. */
  const near = (k: Track, value: number, way = 0) => k.pace === undefined ? value :
    k.origin + (way < 0 ? Math.floor : way > 0 ? Math.ceil : Math.round)((value - k.origin) / k.pace) * k.pace
  const { target } = ground, doc = target.ownerDocument, win = doc.defaultView!

  /** One axis as the chart draws it now: its limits in its own units and in the plot's pixels. */
  function track(dim: BrushDimension): Track | undefined {
    const axis = ground[dim]
    if (!axis) return undefined
    let [lo, hi] = axis.domain, [from, to] = axis.range
    if (lo > hi) [lo, hi, from, to] = [hi, lo, to, from]
    if (![lo, hi, from, to].every(Number.isFinite) || !(lo < hi) || from === to) return undefined
    // Ends keep to the edges of an axis's bins unless the brush was told not to, and to a stated step when it was told to.
    const kept = set(dim).snap ?? Boolean(axis.grid), pace = kept ? axis.grid?.step ?? set(dim).step : undefined
    // Never narrower than a pixel of the plot, so an end can always be picked up, nor than a step that ends are kept on.
    return { lo, hi, from, to, pace, origin: kept && axis.grid ? axis.grid.start : 0, bins: kept && Boolean(axis.grid),
      least: Math.min(hi - lo, Math.max(set(dim).minSpan ?? 0, pace ?? 0, spanStep(lo, hi, Math.abs(to - from)))) }
  }
  /** Every axis the brush runs along, or nothing while the chart has lost one of them. */
  function tracks(): Tracks | undefined {
    const found = {} as Tracks
    for (const dim of dims) {
      const k = track(dim)
      if (!k) return undefined
      found[dim] = k
    }
    return found
  }
  const at = (k: Track, value: number) => k.from + (k.to - k.from) * spanFraction(value, k.lo, k.hi)
  const valueAt = (k: Track, pixel: number) => spanValue(k.lo, k.hi, (pixel - k.from) / (k.to - k.from))
  const spans = (make: (dim: BrushDimension) => BrushSpan) => Object.fromEntries(dims.map(dim => [dim, make(dim)])) as Spans
  const copy = (span: Spans | null) => span && spans(dim => [span[dim][0], span[dim][1]])
  const same = (a: Spans | null, b: Spans | null) => a === b || Boolean(a && b) && dims.every(dim => a![dim][0] === b![dim][0] && a![dim][1] === b![dim][1])
  const whole = (span: Spans, t: Tracks) => dims.every(dim => span[dim][0] <= t[dim].lo && span[dim][1] >= t[dim].hi)
  /** A stated extent, brought inside the axes. One that misses an axis altogether is refused. */
  function admit(given: Spans): Spans | null {
    const t = tracks()
    if (!t) return given
    const next = spans(dim => {
      const { lo, hi, least } = t[dim], [a, b] = given[dim]
      if (b < lo || a > hi) throw RangeError("Expected an extent that reaches the chart's " + dim + " axis")
      return a >= lo && b <= hi && b - a >= least ? [a, b] : fit([Math.max(a, lo), Math.min(b, hi)], lo, hi, least)
    })
    return whole(next, t) ? null : next
  }
  const first = dims.filter(dim => set(dim).extent)
  if (first.length && first.length !== dims.length) throw TypeError("Expected a first extent on both brushed axes, or on neither")
  const release = ground.claim()
  let current: Spans | null
  try {
    current = first.length ? admit(spans(dim => set(dim).extent!)) : null
  } catch (error) {
    release()
    throw error
  }
  /** The chart hears its pointer on more than the plot: its axes and its title lie around it, or its other panels. */
  const roomy = Boolean(ground.frame) || ground.region !== undefined

  const make = (part: string, role: string, orientation: string) => {
    const node = doc.createElement("div")
    node.dataset.brushPart = part
    node.style.cssText = "position:absolute;box-sizing:border-box"
    if (role) {
      node.setAttribute("role", "slider")
      node.setAttribute("aria-orientation", orientation)
      node.setAttribute("aria-label", label + role)
      node.tabIndex = 0
    } else node.setAttribute("aria-hidden", "true")
    return node
  }
  const group = doc.createElement("div"), note = doc.createElement("span")
  note.id = "brush-help-" + ++brushesMade
  note.textContent = "Arrow keys move an end" + (both ? "" : " or the whole brush") + ". Shift with an arrow, Page Up and Page Down move further. " +
    "Home and End go to the limits. " + (both ? "" : "Plus and minus narrow and widen the brush. ") + "Escape clears the brush."
  note.style.cssText = unseen
  group.dataset.chartBrush = dims.join("")
  group.setAttribute("role", "group")
  group.setAttribute("aria-label", label)
  group.setAttribute("aria-describedby", note.id)
  group.style.cssText = "position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none;touch-action:none;" +
    "user-select:none;-webkit-user-select:none"
  // Along one axis the brush itself is a slider that moves both ends. Along two, its four ends are.
  const box = make("range", both ? "" : ", both ends", dims[0] === "y" ? "vertical" : "horizontal")
  const ends = dims.flatMap(dim => (["start", "end"] as const).map(side => {
    const end = make(dim + "-" + side, (both ? " " + dim : "") + " " + side, dim === "y" ? "vertical" : "horizontal")
    const pill = doc.createElement("div")
    pill.style.cssText = "position:absolute;transform:translate(-50%,-50%);box-sizing:border-box;border-radius:3px;" +
      (dim === "x" ? "top:50%;width:6px;height:min(28px,60%)" : "left:50%;width:min(28px,60%);height:6px")
    end.append(pill)
    return { dim, side, node: end, pill }
  }))
  // Tab reaches the start, the whole brush and the end, in that order.
  if (both) group.append(box, ...ends.map(end => end.node), note)
  else group.append(ends[0].node, box, ends[1].node, note)
  ground.layer.append(group)

  let gesture: Gesture | undefined, swallow: ((click: Event) => void) | undefined, focused: Element | undefined
  let hovering = roomy ? "" : "crosshair", disposed = false
  /** Where a pointer was last seen over the plot. The plot can be drawn again under it. */
  let over: Seen | undefined
  const shown = (t: Tracks) => current ?? spans(dim => [t[dim].lo, t[dim].hi])
  /** Where the brush is drawn: along each axis its two sides in the plot's pixels, and which of them is its start. */
  function drawn(t: Tracks): Record<BrushDimension, Side> {
    const all = shown(t), { width, height } = ground.plot
    const side = (dim: BrushDimension): Side => {
      const k = t[dim], p = at(k, clamp(all[dim][0], k.lo, k.hi)), q = at(k, clamp(all[dim][1], k.lo, k.hi))
      return { low: Math.min(p, q), high: Math.max(p, q), startLow: p <= q }
    }
    return { x: dims.includes("x") ? side("x") : { low: 0, high: width, startLow: true },
      y: dims.includes("y") ? side("y") : { low: 0, high: height, startLow: true } }
  }
  const say = (node: HTMLElement, low: number, high: number, now: number, text: string) => {
    const most = Math.max(low, high)
    for (const [key, value] of [["min", low], ["max", most], ["now", clamp(now, low, most)], ["text", text]] as const)
      node.setAttribute("aria-value" + key, String(value))
  }
  /** How many pixels of the page one pixel of the plot takes. A chart can be drawn smaller than its plot. */
  function pageScale() {
    const { width } = (ground.frame ?? target).getBoundingClientRect()
    return width > 0 ? width / ground.plot.width : 1
  }
  /** How much of an edge lies inside a brush this long, and how much outside it, in the plot's pixels. */
  function edges(length: number, scale: number) {
    const inner = Math.min(hit / 4 / scale, length / 4)
    return { inner, outer: hit / scale - inner }
  }
  /** The chart writes its Canvas's styles again each time it is drawn. Put the brush's back. */
  function dress() {
    target.style.touchAction = both ? "none" : dims[0] === "x" ? "pan-y" : "pan-x"
    target.style.userSelect = target.style.webkitUserSelect = "none"
    // Another brush on the same chart may be the one under the pointer.
    if (hovering) target.style.cursor = hovering
  }
  function place() {
    if (disposed) return
    const t = tracks()
    group.style.display = t ? "" : "none"
    if (!gesture) aim()
    if (!t) return
    dress()
    const sides = drawn(t), { x, y } = sides, color = ground.accent, all = shown(t), scale = pageScale()
    group.dataset.brushed = String(current !== null)
    Object.assign(box.style, { left: x.low + "px", top: y.low + "px", width: Math.max(1, x.high - x.low) + "px",
      height: Math.max(1, y.high - y.low) + "px", border: "1px solid " + (current ? color : "transparent"),
      background: current ? "color-mix(in srgb," + color + " 14%,transparent)" : "transparent" })
    for (const { dim, side, node, pill } of ends) {
      const k = t[dim], a = clamp(all[dim][0], k.lo, k.hi), b = clamp(all[dim][1], k.lo, k.hi), pixel = at(k, side === "start" ? a : b)
      const along = sides[dim], across = sides[dim === "x" ? "y" : "x"], { inner, outer } = edges(along.high - along.low, scale)
      // An end reaches from outside the brush to just inside it, and runs the length of its edge.
      const from = pixel - ((side === "start") === along.startLow ? outer : inner), thick = inner + outer
      const length = Math.max(thick, across.high - across.low), start = (across.low + across.high - length) / 2
      Object.assign(node.style, dim === "x"
        ? { left: from + "px", top: start + "px", width: thick + "px", height: length + "px" }
        : { left: start + "px", top: from + "px", width: length + "px", height: thick + "px" })
      pill.style[dim === "x" ? "left" : "top"] = pixel - from + "px"
      // Ends show while there is a brush, and while a keyboard stands on one.
      node.style.opacity = current || focused === node ? "1" : "0"
      pill.style.background = color
      if (side === "start") say(node, k.lo, b - k.least, a, word(dim, a))
      else say(node, a + k.least, k.hi, b, word(dim, b))
    }
    if (!both) {
      const dim = dims[0], k = t[dim], a = clamp(all[dim][0], k.lo, k.hi), b = clamp(all[dim][1], k.lo, k.hi)
      say(box, k.lo, Number.isFinite(b - a) ? k.hi - (b - a) : a + (k.hi - b), a, (current ? "" : "Everything, ") + word(dim, a) + " to " + word(dim, b))
    }
  }
  /** Take a new extent from a reader. Says whether it differs from the last one. */
  function change(next: Spans | null, t: Tracks) {
    const value = next === null || whole(next, t) ? null : next
    if (same(value, current)) return false
    current = value
    place()
    onChange(copy(current), Boolean(gesture?.moved))
    return true
  }
  /** Where a pointer is, in the plot's pixels, and how many pixels of the page one of them takes. */
  function point(event: Seen) {
    const rect = (ground.frame ?? target).getBoundingClientRect(), { width, height } = ground.plot
    if (!(rect.width > 0 && rect.height > 0)) return undefined
    const x = (event.clientX - rect.left) / rect.width * width, y = (event.clientY - rect.top) / rect.height * height
    // A brush on one part of a plot keeps to that part.
    const { x: left, y: top, width: wide, height: tall } = ground.region ?? { x: 0, y: 0, width, height }
    return { x, y, scale: rect.width / width, inside: x >= left && x <= left + wide && y >= top && y <= top + tall }
  }
  type Point = NonNullable<ReturnType<typeof point>>
  /**
   * What a press here would do: draw a new brush, move the one there is, or
   * take one or two of its edges. Nothing, around the plot and out of reach of the brush.
   */
  function zone(p: Point, t: Tracks): Zone | undefined {
    const draw: Zone | undefined = !roomy || p.inside ? { kind: "draw", cursor: "crosshair" } : undefined
    if (!current) return draw
    const { x, y } = drawn(t), wide = edges(x.high - x.low, p.scale), tall = edges(y.high - y.low, p.scale)
    const beyond = (pixel: number, side: Side, dim: BrushDimension, reach: { outer: number }) => dims.includes(dim)
      ? pixel < side.low - reach.outer || pixel > side.high + reach.outer : pixel < side.low || pixel > side.high
    if (beyond(p.x, x, "x", wide) || beyond(p.y, y, "y", tall)) return draw
    const edge = (pixel: number, side: Side, dim: BrushDimension, reach: { inner: number }) => {
      if (!dims.includes(dim)) return undefined
      if (pixel < side.low + reach.inner) return { held: side.startLow ? "start" as const : "end" as const, low: true }
      if (pixel > side.high - reach.inner) return { held: side.startLow ? "end" as const : "start" as const, low: false }
      return undefined
    }
    const ex = edge(p.x, x, "x", wide), ey = edge(p.y, y, "y", tall)
    if (!ex && !ey) return { kind: "move", cursor: "move" }
    return { kind: "size", x: ex?.held, y: ey?.held,
      cursor: ex && ey ? (ex.low === ey.low ? "nwse-resize" : "nesw-resize") : ex ? "ew-resize" : "ns-resize" }
  }
  /** Show what a press would do where the pointer now is. A chart that cannot be brushed keeps its own cursor. */
  function aim() {
    const t = tracks(), p = t && over && point(over)
    const cursor = !t ? "" : p ? zone(p, t)?.cursor ?? "" : roomy ? "" : "crosshair"
    if (cursor !== hovering) target.style.cursor = hovering = cursor
  }
  function hover(event: PointerEvent) {
    over = event.type === "pointerleave" ? undefined : { clientX: event.clientX, clientY: event.clientY }
    aim()
  }
  const anchored = (t: Tracks, p: Point) => Object.fromEntries(dims.map(dim => [dim, valueAt(t[dim], p[dim])])) as Record<BrushDimension, number>
  const whileDown: [string, (event: PointerEvent) => void][] = [["pointermove", move], ["pointerup", up], ["pointercancel", cancel]]
  function down(event: PointerEvent) {
    if (event.button !== 0 || event.isPrimary === false || gesture) return
    const t = tracks(), p = t && point(event), mode = t && p && zone(p, t)
    if (!t || !p || !mode) return
    gesture = { pointer: event.pointerId, mode, from: current, start: shown(t), x: event.clientX, y: event.clientY, moved: false,
      anchor: anchored(t, p) }
    // The pointer may be let go anywhere, so the rest of the gesture is heard from the window.
    for (const [type, listener] of whileDown) win.addEventListener(type, listener as EventListener, true)
  }
  /** A drag has begun: the chart stops reading the marks under the pointer until it ends. */
  function seize(held: Gesture, event: PointerEvent) {
    held.moved = true
    group.style.pointerEvents = "auto"
    group.style.cursor = held.mode.cursor
    try { group.setPointerCapture(event.pointerId) } catch { /* A pointer that is already gone cannot be held. */ }
    // The click that ends a drag is not a click on the mark it ends over.
    swallow = click => {
      click.stopPropagation()
      click.preventDefault()
    }
    doc.addEventListener("click", swallow, { capture: true, once: true })
  }
  function move(event: PointerEvent) {
    if (!gesture || event.pointerId !== gesture.pointer) return
    if (!gesture.moved) {
      if (Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) < slack) return
      seize(gesture, event)
    }
    const t = tracks(), p = t && point(event)
    if (!t || !p) return
    const { mode, anchor, start } = gesture
    change(spans(dim => {
      const k = t[dim], { lo, hi, least } = k, value = valueAt(k, p[dim]), [a, b] = start[dim], by = value - anchor[dim]
      // A brush drawn over bins takes every bin it touches.
      const out = k.bins ? 1 : 0
      if (mode.kind === "draw") return value >= anchor[dim]
        ? fit([near(k, anchor[dim], -out), near(k, value, out)], lo, hi, least, "end")
        : fit([near(k, value, -out), near(k, anchor[dim], out)], lo, hi, least, "start")
      if (mode.kind === "move") return fit([near(k, a + by), near(k, a + by) + (b - a)], lo, hi, least)
      if (mode[dim] === "start") return fit([near(k, a + by), b], lo, hi, least, "start")
      if (mode[dim] === "end") return fit([a, near(k, b + by)], lo, hi, least, "end")
      return [a, b]
    }), t)
  }
  /** The gesture is over, however it ended. Returns the brush it began with and whether it was a drag. */
  function settle(held: Gesture) {
    const { pointer, from, moved } = held
    gesture = undefined
    for (const [type, listener] of whileDown) win.removeEventListener(type, listener as EventListener, true)
    group.style.pointerEvents = "none"
    group.style.cursor = ""
    if (group.hasPointerCapture?.(pointer)) group.releasePointerCapture(pointer)
    if (swallow) {
      const late = swallow
      swallow = undefined
      // A drag let go outside the chart ends in no click. Do not take the reader's next one.
      win.setTimeout(() => doc.removeEventListener("click", late, { capture: true }), 0)
    }
    return { from, moved }
  }
  function up(event: PointerEvent) {
    if (!gesture || event.pointerId !== gesture.pointer) return
    const { moved } = settle(gesture)
    // The drag is over: whoever waited for the brush to settle hears where it came to rest.
    if (moved) onChange(copy(current), false)
    if (!disposed) hover(event)
  }
  /** A gesture the browser took away leaves the brush where it began. */
  function cancel(event: PointerEvent) {
    if (!gesture || event.pointerId !== gesture.pointer) return
    const { from, moved } = settle(gesture)
    if (!same(from, current)) {
      current = from
      place()
    }
    if (moved) onChange(copy(current), false)
  }
  /** A double-click on the plot or on the brush clears it. One on the chart's title or axes does not. */
  function clear(event: MouseEvent) {
    const t = tracks(), p = t && point(event)
    if (t && p && zone(p, t)) change(null, t)
  }
  function pressed(event: KeyboardEvent) {
    const node = event.target as HTMLElement, part = node.dataset?.brushPart, t = tracks()
    if (!t || !part || node.getAttribute("role") !== "slider" || event.altKey || event.ctrlKey || event.metaKey) return
    const [dim, side] = (part === "range" ? [dims[0], "range"] : part.split("-")) as [BrushDimension, "start" | "end" | "range"]
    const k = t[dim], { lo, hi, least } = k, all = shown(t), a = clamp(all[dim][0], lo, hi), b = clamp(all[dim][1], lo, hi)
    const width = b - a, middle = a / 2 + b / 2
    const small = set(dim).step ?? k.pace ?? spanStep(lo, hi, 20), large = set(dim).largeStep ?? spanStep(lo, hi, 5)
    const way = ({ ArrowLeft: -1, ArrowDown: -1, PageDown: -1, ArrowRight: 1, ArrowUp: 1, PageUp: 1 } as Record<string, number>)[event.key]
    const by = way * (event.shiftKey || event.key.startsWith("Page") ? large : small)
    const sized = (size: number) => fit([near(k, middle - size / 2), near(k, middle - size / 2) + size], lo, hi, least)
    let span: BrushSpan | null
    if (event.key === "Escape") span = null
    else if (way) span = side === "start" ? fit([near(k, a + by), b], lo, hi, least, "start") :
      side === "end" ? fit([a, near(k, b + by)], lo, hi, least, "end") : fit([near(k, a + by), near(k, a + by) + width], lo, hi, least)
    else if (event.key === "Home") span = side === "start" ? [lo, b] : side === "end" ? fit([a, a], lo, hi, least, "end") : [lo, lo + width]
    else if (event.key === "End") span = side === "start" ? fit([b, b], lo, hi, least, "start") : side === "end" ? [a, hi] : [hi - width, hi]
    else if (side === "range" && (event.key === "+" || event.key === "=")) span = sized(Math.max(least, width - 2 * small))
    else if (side === "range" && (event.key === "-" || event.key === "_")) span = sized(Math.min(hi - lo, width + 2 * small))
    else return
    const changed = change(span && { ...all, [dim]: span }, t)
    // Escape that changes nothing is left for whatever encloses the chart. Any other key was the brush's, and moves no mark in the chart around it.
    if (changed || event.key !== "Escape") {
      event.preventDefault()
      event.stopPropagation()
    }
  }
  const ring = (event: FocusEvent) => {
    const node = event.target as HTMLElement
    if (node.getAttribute?.("role") !== "slider") return
    const on = event.type === "focusin" && node.matches?.(":focus-visible")
    focused = on ? node : undefined
    node.style.outline = on ? "2px solid " + ground.accent : ""
    node.style.outlineOffset = on ? "-2px" : ""
    place()
  }
  const seen = (event: PointerEvent) => { if (!gesture) hover(event) }
  const onTarget = [["pointerdown", down], ["pointermove", seen], ["pointerleave", seen], ["dblclick", clear]] as [string, EventListener][]
  const onGroup = [["keydown", pressed], ["focusin", ring], ["focusout", ring], ["lostpointercapture", cancel]] as [string, EventListener][]
  for (const [type, listener] of onTarget) target.addEventListener(type, listener)
  for (const [type, listener] of onGroup) group.addEventListener(type, listener)

  function dispose() {
    if (disposed) return
    if (gesture) settle(gesture)
    disposed = true
    stop()
    for (const [type, listener] of onTarget) target.removeEventListener(type, listener)
    for (const [type, listener] of onGroup) group.removeEventListener(type, listener)
    for (const property of ["touchAction", "userSelect", "webkitUserSelect", "cursor"] as const) target.style[property] = ""
    group.remove()
    // Given back last: a chart with other brushes has them put their styles on it again.
    release()
  }
  // The chart draws itself again after new data, a new size or a new look, and the brush follows its axes.
  const stop = ground.subscribe(place, dispose)
  place()

  function prepare(next: BrushExtent | null) {
    if (disposed) throw Error("Chart is disposed")
    const accepted = next === null ? null : admit(stated(next, dims) as Spans)
    return () => {
      current = accepted
      place()
    }
  }

  return {
    get extent() { return copy(current) },
    region() {
      const t = current && tracks()
      if (!t) return null
      const { x, y } = drawn(t), zero: BrushRegion["zero"] = {}
      for (const dim of dims) if (!ground[dim]?.grid) zero[dim] = at(t[dim], 0)
      return { x: x.low, y: y.low, width: x.high - x.low, height: y.high - y.low, zero }
    },
    prepare,
    set(next) { prepare(next)() },
    dispose
  }
}

/** One brush of a chart: what it is drawn on, and the key each of its axes is reported under. */
export interface BrushPlan {
  ground: BrushGround
  /** The key in `brushed` of each axis the brush runs along: `x`, `y`, `y2`, or the axis's name. */
  keys: Partial<Record<BrushDimension, string>>
  label: string
  settings?: Partial<Record<BrushDimension, BrushSetting>>
  format?: Partial<Record<BrushDimension, (value: number) => string>>
}

/**
 * The brushes a request asked of one chart, and the one report of what they
 * hold. `publish` hears each change with everything brushed, keyed as the
 * plans say, and whether a drag is still under way.
 */
export function chartBrushes(plans: readonly BrushPlan[], publish: (brushed: Brushed | null, brushing: boolean) => void) {
  const opened: { plan: BrushPlan; brush: OpenBrush; dims: BrushDimension[] }[] = []
  const owners = new Map<string, number>()
  let dragging = 0
  function read(): Brushed | null {
    const all: [string, BrushSpan][] = []
    for (const { plan, brush, dims } of opened) {
      const extent = brush.extent
      if (extent) for (const dim of dims) all.push([plan.keys[dim]!, extent[dim]!])
    }
    return all.length ? Object.fromEntries(all) : null
  }
  try {
    plans.forEach((plan, index) => {
      const dims = (["x", "y"] as const).filter(dim => plan.keys[dim] !== undefined)
      for (const dim of dims) {
        const key = plan.keys[dim]!
        if (owners.has(key)) throw TypeError("Two brushes report as " + key)
        owners.set(key, index)
      }
      let held = false
      const brush = openBrush(plan.ground, { dims, label: plan.label, settings: plan.settings, format: plan.format,
        onChange(_, brushing) {
          if (brushing !== held) {
            held = brushing
            dragging += brushing ? 1 : -1
          }
          publish(read(), dragging > 0)
        } })
      opened.push({ plan, brush, dims })
    })
  } catch (error) {
    for (const { brush } of opened) brush.dispose()
    throw error
  }
  // A request can say what is brushed at first. The chart reports it as it reports a reader's brush.
  if (read()) publish(read(), false)
  return {
    /** How many brushes the chart has. */
    size: opened.length,
    /** Everything brushed, or null when nothing is. */
    brushed: read,
    /** Each brushed part of the plot, in the plot's pixels. A chart whose brushes hold nothing has none. */
    regions(): BrushRegion[] { return opened.flatMap(({ brush }) => brush.region() ?? []) },
    /** Make the chart's brushes hold exactly this, or nothing with null. Tells `publish` when that changed anything. */
    set(next: Brushed | null) {
      if (next !== null && (typeof next !== "object" || Array.isArray(next))) throw TypeError("Expected what to brush as an object, or null")
      for (const key of Object.keys(next ?? {})) if (!owners.has(key)) throw TypeError("This chart has no brush on " + key)
      const before = JSON.stringify(read())
      const changes = opened.map(({ plan, brush, dims }) => {
        const stated = dims.filter(dim => next && Object.hasOwn(next, plan.keys[dim]!) && next[plan.keys[dim]!] !== undefined)
        if (stated.length && stated.length !== dims.length)
          throw TypeError("Expected " + dims.map(dim => plan.keys[dim]).join(" and ") + " together")
        return brush.prepare(stated.length ? Object.fromEntries(dims.map(dim => [dim, next![plan.keys[dim]!]])) : null)
      })
      for (const apply of changes) apply()
      if (JSON.stringify(read()) !== before) publish(read(), dragging > 0)
    },
    dispose() {
      for (const { brush } of opened) brush.dispose()
      opened.length = 0
    }
  }
}

export type ChartBrushes = ReturnType<typeof chartBrushes>
