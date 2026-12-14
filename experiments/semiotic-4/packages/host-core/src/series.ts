import { navigationIntent, rovingMarks } from "./keyboard.js"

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

/** A category legend changes emphasis only. The plotted rows, domain and selection stay intact. */
export function seriesLegend(plot: HTMLElement, title: string, repaint: () => void) {
  const doc = plot.ownerDocument
  const group = doc.createElement("div")
  group.setAttribute("role", "toolbar")
  group.setAttribute("aria-description", "Use arrow keys to move between entries. Escape clears the highlight.")
  const roving = rovingMarks(group, "button", "value")
  group.setAttribute("aria-label", "Highlight a series in " + title)
  group.style.cssText = "display:flex;flex-wrap:wrap;gap:4px;margin-block:4px"
  const buttons = new Map<string, HTMLButtonElement>()
  let active: string | undefined
  let entries: readonly NamedSeries[] = []

  function style() {
    for (const [name, button] of buttons) {
      const pressed = active === name
      if (button.getAttribute("aria-pressed") === String(pressed)) continue
      button.setAttribute("aria-pressed", String(pressed))
      button.style.borderColor = pressed ? "currentColor" : "transparent"
      button.style.textDecoration = pressed ? "underline" : ""
    }
  }

  function highlight(name?: string) {
    active = name === active ? undefined : name
    style()
    repaint()
  }

  group.onkeydown = event => {
    const intent = navigationIntent(event)
    if (!intent) return
    if (intent.kind === "dismiss" && active !== undefined) {
      event.preventDefault()
      highlight()
    } else if (roving.move(intent, doc.activeElement)) event.preventDefault()
  }
  return {
    element: group,
    index() { return active === undefined ? -1 : entries.findIndex(s => s.label === active) },
    update(series: readonly NamedSeries[], color: (index: number, fallback: string) => string) {
      entries = series
      const names = new Set(series.map(s => s.label))
      if (active !== undefined && !names.has(active)) active = undefined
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
          button.style.cssText = "display:inline-flex;align-items:center;gap:.45em;padding:4px 8px;font:inherit;color:inherit;background:color-mix(in srgb,currentColor 7%,transparent);border:2px solid transparent;border-radius:4px;cursor:pointer"
          const swatch = doc.createElement("span")
          swatch.setAttribute("aria-hidden", "true")
          swatch.style.cssText = "width:.8em;height:.8em;box-sizing:border-box;border:1px solid currentColor"
          button.append(swatch, label)
          button.onclick = () => highlight(label)
          buttons.set(label, button)
        }
        const swatch = button.firstElementChild as HTMLElement
        swatch.style.backgroundColor = color(i, fill)
        if (group.children[i] !== button) group.insertBefore(button, group.children[i] ?? null)
      })
      group.style.display = series.length ? "flex" : "none"
      roving.refresh()
      style()
      if (hadFocus && focused !== doc.activeElement) {
        const next = focused && group.contains(focused) ? focused : group.firstElementChild ?? plot
        if (next instanceof doc.defaultView!.HTMLElement) next.focus({ preventScroll: true })
      }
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
