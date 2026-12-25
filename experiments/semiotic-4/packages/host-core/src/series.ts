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

const entryStyle = "display:inline-flex;max-width:100%;min-width:0;box-sizing:border-box;white-space:normal;overflow-wrap:anywhere;align-items:center;gap:.45em;padding:4px 8px;font:inherit;color:inherit;background:color-mix(in srgb,currentColor 7%,transparent);border:2px solid transparent;border-radius:4px;cursor:pointer"
const swatchStyle = "flex:none;width:.8em;height:.8em;box-sizing:border-box;border:1px solid currentColor"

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
          button.style.cssText = entryStyle
          const swatch = doc.createElement("span")
          swatch.setAttribute("aria-hidden", "true")
          swatch.style.cssText = swatchStyle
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

/**
 * What a reader has taken out of a drawing, settled against the names there
 * are now. A name that left the data is forgotten, and a drawing is never
 * left with nothing in it: hiding the last series shows them all.
 */
export function settleHidden(hidden: Iterable<string>, names: readonly string[]) {
  const there = new Set(names)
  const kept = new Set<string>()
  for (const name of hidden) if (there.has(name)) kept.add(name)
  return kept.size < there.size ? kept : new Set<string>()
}

/**
 * A category legend that takes series out of the drawing. The mount owns
 * what is hidden and solves again without it. These buttons show that state
 * and ask for a change: one label to turn, or nothing to show every series.
 */
export function seriesFilter(plot: HTMLElement, title: string, ask: (label?: string) => void) {
  const doc = plot.ownerDocument
  const group = doc.createElement("div")
  group.setAttribute("role", "toolbar")
  group.setAttribute("aria-label", "Show or hide a series in " + title)
  group.setAttribute("aria-description", "Enter or Space shows or hides a series. Escape shows every series.")
  const roving = rovingMarks(group, "button", "value")
  group.style.cssText = "display:flex;flex-wrap:wrap;gap:4px;margin-block:4px"
  const buttons = new Map<string, HTMLButtonElement>()
  let hiding = false

  group.onkeydown = event => {
    const intent = navigationIntent(event)
    if (!intent) return
    if (intent.kind === "dismiss") {
      if (!hiding) return
      event.preventDefault()
      ask()
    } else if (roving.move(intent, doc.activeElement)) event.preventDefault()
  }
  return {
    element: group,
    update(series: readonly NamedSeries[], color: (index: number, fallback: string) => string, hidden: ReadonlySet<string>) {
      const names = new Set(series.map(s => s.label))
      hiding = series.some(s => hidden.has(s.label))
      const focused = doc.activeElement
      const hadFocus = group.contains(focused)
      for (const [name, button] of buttons) {
        if (names.has(name)) continue
        button.onclick = null
        button.remove()
        buttons.delete(name)
      }
      series.forEach(({ label, fill }, i) => {
        let button = buttons.get(label)
        if (!button) {
          button = doc.createElement("button")
          button.type = "button"
          button.value = label
          button.style.cssText = entryStyle
          const swatch = doc.createElement("span")
          swatch.setAttribute("aria-hidden", "true")
          swatch.style.cssText = swatchStyle
          const name = doc.createElement("span")
          name.textContent = label
          button.append(swatch, name)
          button.onclick = () => ask(label)
          buttons.set(label, button)
        }
        // A hidden series keeps its place and its name. Its swatch is hollow
        // and its name is struck through, so the state does not rest on color.
        const shown = !hidden.has(label)
        button.setAttribute("aria-pressed", String(shown))
        const swatch = button.firstElementChild as HTMLElement, name = button.lastElementChild as HTMLElement
        swatch.style.backgroundColor = shown ? color(i, fill) : "transparent"
        name.style.textDecorationLine = shown ? "none" : "line-through"
        if (group.children[i] !== button) group.insertBefore(button, group.children[i] ?? null)
      })
      group.style.display = series.length ? "flex" : "none"
      roving.refresh()
      if (!hadFocus || focused === doc.activeElement) return
      // Reordering can take focus from a button that is still there. A button that left hands it on.
      const next = focused instanceof doc.defaultView!.HTMLElement && group.contains(focused) ? focused : group.firstElementChild ?? plot
      if (next instanceof doc.defaultView!.HTMLElement) next.focus({ preventScroll: true })
    },
    dispose() {
      roving.dispose()
      group.onkeydown = null
      for (const button of buttons.values()) button.onclick = null
      buttons.clear()
      group.remove()
    }
  }
}
