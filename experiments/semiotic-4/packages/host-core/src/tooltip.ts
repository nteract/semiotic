import type { ChartObservations } from "./observations.js"
import { positionBeside } from "./beside.js"
import { hoverRunTracker } from "./hover-run.js"
import { tooltipStyle, type ResolvedTheme } from "./theme.js"

/** A mark's box in client pixels, as `getBoundingClientRect` reports it. */
export interface MarkBox { left: number, top: number, width: number, bottom: number }

export interface TooltipOptions {
  /** The start of the element's id. A number is appended to make it unique in the document. */
  idPrefix: string
  /** Inline CSS a chart without a theme wears. */
  plain: string
  /** Inline CSS on top of the shared layout, such as `white-space:pre-line`. */
  layout?: string
  /** Keep `plain` under a theme, which then overrides only what it sets. */
  plainUnderTheme?: boolean
  /** Hover may drive a linked preview even with no tooltip text. */
  observations?: Pick<ChartObservations, "subscribe">
  /** Escape dismissed an inspection while focus was outside the chart. */
  onDismiss?(): void
  /** A monotonic clock in milliseconds, for the run of hovers. The page's own by default. */
  now?(): number
}

const layout = "position:absolute;pointer-events:none;box-sizing:border-box;width:max-content;max-width:min(100%,var(--semiotic-tooltip-fit,100%));overflow-wrap:anywhere;"
let sequence = 0

/**
 * The one tooltip every host shows: a `role="tooltip"` element inside the
 * plot, placed beside the mark it describes and named by `aria-describedby`.
 *
 * WCAG 1.4.13 asks that content shown on hover can be dismissed without
 * moving the pointer. While the tooltip is showing, Escape anywhere in the
 * document hides it, whether or not the chart has focus. The key is left for
 * other handlers, so a dialog around the chart still closes.
 *
 * While it shows, `data-semiotic-hover-run` is `first` on the reading that
 * started a run of hovers and `continuing` on each reading after it, so a
 * stylesheet can animate the tooltip in once and leave the rest still.
 */
export function createTooltip(plot: HTMLElement, options: TooltipOptions) {
  const doc = plot.ownerDocument
  const element = doc.createElement("div")
  do { element.id = options.idPrefix + ++sequence } while (doc.getElementById(element.id))
  element.setAttribute("role", "tooltip")
  element.hidden = true
  let described: Element | undefined
  let listening = false
  let hovering = false
  const hovers = hoverRunTracker(options.now ?? (() => doc.defaultView?.performance.now() ?? Date.now()))

  function onKey(event: KeyboardEvent) {
    if (event.key !== "Escape" || !listening) return
    hide()
    options.onDismiss?.()
  }
  function listen(on: boolean) {
    if (on === listening) return
    listening = on
    if (on) doc.addEventListener("keydown", onKey)
    else doc.removeEventListener("keydown", onKey)
  }
  function setTheme(theme?: ResolvedTheme) {
    element.style.cssText = layout + (options.layout ?? "") + (theme && !options.plainUnderTheme ? "" : options.plain)
    if (theme) Object.assign(element.style, tooltipStyle(theme))
  }
  function hide() {
    described?.removeAttribute("aria-describedby")
    described = undefined
    element.hidden = true
    element.textContent = ""
    element.removeAttribute("data-semiotic-hover-run")
    hovers.leave()
    listen(hovering)
  }
  const stop = options.observations?.subscribe(state => {
    hovering = state.hovered !== null
    listen(hovering || !element.hidden)
  })
  setTheme()
  return {
    element,
    get visible() { return !element.hidden },
    setTheme,
    /** Show `text` beside `mark`. `owner` is the element the tooltip describes; the plot by default. */
    show(text: string, mark: MarkBox, anchor?: { x: number, y: number }, owner: Element = plot, sourceId?: string | number) {
      if (!text) return hide()
      if (described !== owner) described?.removeAttribute("aria-describedby")
      described = owner
      // A redraw shows the same reading again; only another reading continues the run.
      const run = hovers.enter(sourceId ?? (owner === plot ? text : owner))
      if (element.getAttribute("data-semiotic-hover-run") !== run) element.setAttribute("data-semiotic-hover-run", run)
      element.textContent = text
      element.hidden = false
      owner.setAttribute("aria-describedby", element.id)
      positionBeside(plot, element, mark, anchor)
      listen(true)
    },
    /** Move a showing tooltip after its mark moved or the plot resized. */
    reposition(mark: MarkBox, anchor?: { x: number, y: number }) {
      if (!element.hidden) positionBeside(plot, element, mark, anchor)
    },
    hide,
    dispose() {
      stop?.()
      hovering = false
      hide()
      element.remove()
    }
  }
}

export type Tooltip = ReturnType<typeof createTooltip>
