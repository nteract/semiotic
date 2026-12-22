/** What a key asks a chart to do. Every host maps the same keys to the same intents. */
export type NavigationIntent =
  | { kind: "dismiss" }
  | { kind: "first" | "last" | "next" | "previous" | "pageNext" | "pagePrevious" }
  /** Shift and an arrow follow a plot axis instead of the reading order. */
  | { kind: "axis", key: "ArrowLeft" | "ArrowRight" | "ArrowUp" | "ArrowDown" }

/** Keep a keyboard reading when layout changes send pointer events under a stationary cursor. */
export function readingInput() {
  let keyboard = false
  return {
    useKeyboard() { keyboard = true },
    get fromKeyboard() { return keyboard },
    acceptsPointer(event: PointerEvent) {
      if (keyboard && event.type !== "pointermove" && event.type !== "pointerdown") return false
      keyboard = false
      return true
    }
  }
}

/** A redraw can generate boundary events at a stationary pointer. WebKit can
 * report zero movementX/Y even on the first real move into a plot. */
export function pointerMoved(event: PointerEvent, previous?: { x: number, y: number }) {
  return event.type === "pointermove" &&
    (!previous || previous.x !== event.clientX || previous.y !== event.clientY)
}

// A replacement moves real DOM focus, including the roving tab stop. Escape
// may already have dismissed the reading on the corresponding old control.
const quiet = new WeakSet<EventTarget>()

export function focusControl(target: HTMLElement | SVGElement, preview = true) {
  if (!preview) quiet.add(target)
  try { target.focus({ preventScroll: true }) }
  finally { if (!preview) quiet.delete(target) }
}

export function previewOnFocus(target: EventTarget | null) {
  return target !== null && !quiet.has(target)
}

/** How many marks PageUp and PageDown move. */
export const PAGE_STEP = 10

type Key = Pick<KeyboardEvent, "key" | "shiftKey" | "altKey" | "ctrlKey" | "metaKey">

/**
 * Read a chart key. Escape dismisses; Home and End go to the first and last
 * mark; arrows move one mark in reading order; PageUp and PageDown move
 * `PAGE_STEP`; Shift and an arrow follow an axis. A key with Alt, Control or
 * Meta belongs to the browser or assistive technology and is not a chart key.
 */
export function navigationIntent(event: Key): NavigationIntent | null {
  if (event.altKey || event.ctrlKey || event.metaKey) return null
  switch (event.key) {
    case "Escape": return { kind: "dismiss" }
    case "Home": return { kind: "first" }
    case "End": return { kind: "last" }
    case "PageDown": return { kind: "pageNext" }
    case "PageUp": return { kind: "pagePrevious" }
    case "ArrowRight": case "ArrowDown": case "ArrowLeft": case "ArrowUp":
      if (event.shiftKey) return { kind: "axis", key: event.key }
      return { kind: event.key === "ArrowRight" || event.key === "ArrowDown" ? "next" : "previous" }
    default: return null
  }
}

/**
 * Where a cursor over `count` marks in reading order lands. `current` is -1
 * when nothing is selected: a forward key then starts at the first mark and a
 * backward key at the last. Movement stops at either end. Returns null for an
 * intent that is not a move in reading order, or when there are no marks.
 */
export function cursorIndex(intent: NavigationIntent, current: number, count: number): number | null {
  if (count <= 0) return null
  const last = count - 1
  switch (intent.kind) {
    case "first": return 0
    case "last": return last
    case "next": return Math.min(current + 1, last)
    case "pageNext": return Math.min(current + PAGE_STEP, last)
    case "previous": return current < 0 ? last : Math.max(0, current - 1)
    case "pagePrevious": return current < 0 ? last : Math.max(0, current - PAGE_STEP)
    default: return null
  }
}

/**
 * One tab stop for a set of focusable marks. The engine writes every mark
 * focusable; this demotes all but one, so Tab enters the chart once and
 * leaves it once, and the arrow keys move inside it. The stop follows focus
 * and survives a redraw by the mark's key.
 */
export function rovingMarks(root: Element, selector: string, keyAttribute: string) {
  let key: string | null = null
  function marks() { return Array.from(root.querySelectorAll<SVGElement | HTMLElement>(selector)) }
  function refresh(preferred: string | null = key) {
    const all = marks()
    const stop = all.find(mark => mark.getAttribute(keyAttribute) === preferred) ?? all[0]
    for (const mark of all) mark.setAttribute("tabindex", mark === stop ? "0" : "-1")
    key = stop?.getAttribute(keyAttribute) ?? null
  }
  function onFocus(event: Event) {
    // Not `instanceof Element`: a chart in a frame belongs to another window's classes.
    const target = event.target as Partial<Element> | null
    const mark = typeof target?.closest === "function" ? target.closest(selector) : null
    if (!mark || !root.contains(mark) || mark.getAttribute(keyAttribute) === key) return
    refresh(mark.getAttribute(keyAttribute))
  }
  root.addEventListener("focusin", onFocus)
  return {
    /** Call after the marks are created or replaced. */
    refresh,
    /** The marks in document order, which is the engine's reading order. */
    marks,
    /** Move focus by an intent in reading order. Returns the newly focused mark, if any. */
    move(intent: NavigationIntent, from: Element | null) {
      const all = marks()
      const index = cursorIndex(intent, from ? all.indexOf(from as SVGElement) : -1, all.length)
      const target = index === null ? undefined : all[index]
      target?.focus({ preventScroll: true })
      return target ?? null
    },
    dispose() { root.removeEventListener("focusin", onFocus) }
  }
}
