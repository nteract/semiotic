import { buttonFocus, buttonHighlights, type ButtonFocus, type RowHighlights } from "./keyed-table.js"
import { navigationIntent, previewOnFocus, rovingMarks } from "./keyboard.js"

/** A series' position in the data can change independently of its palette position. */
export interface NamedSeries {
  label: string
  fill: string
  paletteIndex?: number
}

/**
 * Keep every surviving name's slot. Reserve them all before admitting a new
 * name, even if the new one comes first. The next map contains only live names.
 * If the palette is shorter than the slot range, its colors still cycle.
 */
export function retainSeries(previous: readonly NamedSeries[], incoming: readonly NamedSeries[], color: (slot: number) => string) {
  const prior = new Map(previous.map(s => [s.label, s.paletteIndex]))
  const reserved = new Set(incoming.map(s => prior.get(s.label)))
  let free = 0
  return incoming.map(({ label }) => {
    while (reserved.has(free)) free++
    const paletteIndex = prior.get(label) ?? free++
    return { label, paletteIndex, fill: color(paletteIndex) }
  })
}

export interface LegendControls {
  focus?: ButtonFocus
  state(): { locked: readonly string[]; preview: string | undefined; hovered?: boolean }
  subscribe(listener: () => void): () => void
  highlightRows(marks: RowHighlights, attachment: symbol): void
  clear(): void
  /** Restore surviving labels without moving focus or synthesizing clicks. */
  restoreLocks?(labels: readonly string[]): void
}

/** A category legend changes emphasis only. The plotted rows, domain and selection stay intact. */
export function seriesLegend(plot: HTMLElement, title: string, repaint: () => void) {
  const doc = plot.ownerDocument
  const group = doc.createElement("div")
  group.setAttribute("role", "toolbar")
  group.setAttribute("aria-description", "Use arrows to preview. Enter or Space toggles each highlight. Escape clears this legend.")
  const roving = rovingMarks(group, "button", "value")
  group.setAttribute("aria-label", "Highlight a series in " + title)
  group.style.cssText = "display:flex;flex-wrap:wrap;gap:4px;margin-block:4px"
  const buttons = new Map<string, HTMLButtonElement>()
  const linked = buttonHighlights(buttons)
  const listeners = new Set<() => void>()
  const locked = new Set<string>()
  let preview: string | undefined
  let keyboard: string | undefined
  let pointer: string | undefined
  let dismissed: string | undefined
  let entries: readonly NamedSeries[] = []
  const indices = new Set<number>()
  let updating = false

  function style() {
    indices.clear()
    entries.forEach(({ label }, i) => {
      const button = buttons.get(label)!
      const pressed = locked.has(label)
      const inspecting = preview === label
      if (pressed || inspecting) indices.add(i)
      if (button.getAttribute("aria-pressed") !== String(pressed)) {
        button.setAttribute("aria-pressed", String(pressed))
        button.style.borderColor = pressed ? "currentColor" : "transparent"
      }
      button.toggleAttribute("data-preview", inspecting)
      button.style.textDecorationLine = pressed || inspecting || button.hasAttribute("data-link-relation") ? "underline" : "none"
    })
  }

  function changed() {
    style()
    repaint()
    for (const listener of listeners) listener()
  }

  function inspect(label?: string) {
    if (updating || preview === label) return
    preview = label
    changed()
  }

  // Dismissing a preview must also clear both possible fallback sources.
  // Ignore further motion within the same button until the pointer leaves.
  function dismissPreview() {
    dismissed = pointer ?? dismissed
    pointer = keyboard = preview = undefined
  }

  function clear() {
    if (!locked.size && preview === undefined) return
    locked.clear()
    dismissPreview()
    changed()
  }

  function disconnect(button: HTMLButtonElement) {
    button.onclick = button.onpointermove = button.onpointerleave = button.onpointercancel = null
    button.onfocus = button.onblur = null
  }

  group.onkeydown = event => {
    const intent = navigationIntent(event)
    if (!intent) return
    if (intent.kind === "dismiss" && (locked.size || preview !== undefined)) {
      event.preventDefault()
      clear()
    } else if (roving.move(intent, doc.activeElement)) event.preventDefault()
  }
  return {
    element: group, focus: buttonFocus(buttons),
    clear,
    restoreLocks(labels: readonly string[]) {
      locked.clear()
      for (const label of labels) if (buttons.has(label)) locked.add(label)
      dismissPreview()
      changed()
    },
    state: () => ({ locked: [...locked], preview, ...(pointer !== undefined && pointer === preview && { hovered: true }) }),
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    highlightRows(marks: RowHighlights, attachment: symbol) {
      linked.highlightRows(marks, attachment)
      style()
    },
    index() { return indices.values().next().value ?? -1 },
    indices() { return indices.size ? indices : undefined },
    update(series: readonly NamedSeries[], color: (index: number, fallback: string) => string) {
      entries = series
      const names = new Set(series.map(s => s.label))
      updating = true
      for (const name of locked) if (!names.has(name)) locked.delete(name)
      if (pointer !== undefined && !names.has(pointer)) pointer = undefined
      if (keyboard !== undefined && !names.has(keyboard)) keyboard = undefined
      if (dismissed !== undefined && !names.has(dismissed)) dismissed = undefined
      if (preview !== undefined && !names.has(preview)) preview = pointer ?? keyboard
      const focused = doc.activeElement
      const hadFocus = group.contains(focused)
      for (const [name, button] of buttons) {
        if (names.has(name)) continue
        disconnect(button)
        button.remove()
        buttons.delete(name)
      }
      series.forEach(({ label, fill }, i) => {
        let button = buttons.get(label)
        if (!button) {
          button = doc.createElement("button")
          button.type = "button"
          button.value = label
          button.style.cssText = "display:inline-flex;max-width:100%;min-width:0;box-sizing:border-box;white-space:normal;overflow-wrap:anywhere;align-items:center;gap:.45em;padding:4px 8px;font:inherit;color:inherit;background:color-mix(in srgb,currentColor 7%,transparent);border:2px solid transparent;border-radius:4px;cursor:pointer"
          const swatch = doc.createElement("span")
          swatch.setAttribute("aria-hidden", "true")
          swatch.style.cssText = "flex:none;width:.8em;height:.8em;box-sizing:border-box;border:1px solid currentColor"
          button.append(swatch, label)
          // A redraw under a stationary pointer also fires pointerenter.
          // Wait for real motion, and let a click dismiss the preview until exit.
          button.onpointermove = event => {
            if (event.pointerType === "touch" || dismissed === label) return
            dismissed = undefined
            pointer = label
            inspect(label)
          }
          button.onfocus = event => {
            if (updating || !previewOnFocus(event.currentTarget)) return
            keyboard = label
            inspect(label)
          }
          button.onblur = () => {
            if (updating || keyboard !== label) return
            keyboard = undefined
            if (preview === label) inspect(pointer)
          }
          button.onpointerleave = button.onpointercancel = () => {
            if (dismissed === label) dismissed = undefined
            if (pointer !== label) return
            pointer = undefined
            if (preview === label) inspect(keyboard)
          }
          button.onclick = () => {
            dismissPreview()
            if (!locked.delete(label)) locked.add(label)
            changed()
          }
          buttons.set(label, button)
        }
        const swatch = button.firstElementChild as HTMLElement
        swatch.style.backgroundColor = color(i, fill)
        if (group.children[i] !== button) group.insertBefore(button, group.children[i] ?? null)
      })
      group.style.display = series.length ? "flex" : "none"
      roving.refresh()
      style()
      // Reordering a surviving button must not restart a dismissed preview.
      // A replacement button, however, receives a new keyboard preview.
      const restore = hadFocus && focused !== doc.activeElement
      const retained = focused instanceof doc.defaultView!.HTMLElement && group.contains(focused)
      if (restore && retained) focused.focus({ preventScroll: true })
      updating = false
      if (restore && !retained) {
        const next = group.firstElementChild ?? plot
        if (next instanceof doc.defaultView!.HTMLElement) next.focus({ preventScroll: true })
      }
    },
    dispose() {
      roving.dispose()
      group.onkeydown = null
      for (const button of buttons.values()) disconnect(button)
      listeners.clear()
      linked.layers.clear()
      entries = []
      locked.clear()
      indices.clear()
      dismissed = pointer = keyboard = preview = undefined
      buttons.clear()
      group.remove()
    }
  }
}
