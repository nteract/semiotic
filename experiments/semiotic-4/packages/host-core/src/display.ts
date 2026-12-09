/** What a Canvas chart must follow about the screen it is drawn on. */
export interface DisplayState {
  /** Device pixels per CSS pixel. It changes when a window moves between screens or the page is zoomed. */
  ratio: number
  /** The reader's system replaces the page's colors with its own. */
  forcedColors: boolean
  /** The reader asked for more contrast. */
  moreContrast: boolean
}

/** The system colors a Canvas draws its own ink in while colors are forced. */
export interface SystemInk { text: string, background: string, highlight: string }

const query = (win: Window, text: string) => typeof win.matchMedia === "function" ? win.matchMedia(text) : undefined

/**
 * Watch the screen for a Canvas chart. SVG and text follow the pixel ratio
 * and forced colors without help; a bitmap does neither, so its host is told
 * and repaints. `changed` is called after any of the three values changes.
 */
export function watchDisplay(win: Window, changed: (state: DisplayState) => void) {
  const forced = query(win, "(forced-colors: active)")
  const contrast = query(win, "(prefers-contrast: more)")
  let resolution: MediaQueryList | undefined
  let disposed = false
  const state = (): DisplayState => ({
    ratio: win.devicePixelRatio || 1,
    forcedColors: Boolean(forced?.matches),
    moreContrast: Boolean(contrast?.matches)
  })
  const notify = () => { if (!disposed) changed(state()) }
  // A resolution query matches one ratio, so it is asked again after each change.
  function onResolution() {
    watchResolution()
    notify()
  }
  function watchResolution() {
    resolution?.removeEventListener("change", onResolution)
    resolution = disposed ? undefined : query(win, "(resolution: " + (win.devicePixelRatio || 1) + "dppx)")
    resolution?.addEventListener("change", onResolution)
  }
  forced?.addEventListener("change", notify)
  contrast?.addEventListener("change", notify)
  watchResolution()
  return {
    state,
    dispose() {
      disposed = true
      forced?.removeEventListener("change", notify)
      contrast?.removeEventListener("change", notify)
      watchResolution()
    }
  }
}

/**
 * The system's text, page and highlight colors as a Canvas can paint them.
 * They are read from a probe inside `host`, because a Canvas cannot use a
 * system color keyword that the reader's settings may redefine.
 */
export function systemInk(host: Element): SystemInk {
  const doc = host.ownerDocument
  const view = doc.defaultView
  const fallback = { text: "#000000", background: "#ffffff", highlight: "#0000ff" }
  if (!view) return fallback
  const probe = doc.createElement("span")
  probe.style.cssText = "position:absolute;width:0;height:0;overflow:hidden;color:CanvasText;background-color:Canvas;outline-color:Highlight"
  host.append(probe)
  const style = view.getComputedStyle(probe)
  // A document without system colors reports the keyword or nothing at all.
  const read = (value: string, otherwise: string) => /^(rgb|#)/.test(value) ? value : otherwise
  const ink = {
    text: read(style.color, fallback.text),
    background: read(style.backgroundColor, fallback.background),
    highlight: read(style.outlineColor, fallback.highlight)
  }
  probe.remove()
  return ink
}
