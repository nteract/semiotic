// A chart that is on its way, has nothing to show or could not be drawn still
// owes its reader a statement. The placeholder holds the chart's room on the
// page and says which of the three it is, in ink and to assistive technology.
// It takes its color and type from the page, so it needs no theme of its own.

/** The most characters of a failure's reason a placeholder shows. */
const MAX_REASON = 240
const known = ["title", "size", "state", "words"]
const starts = ["loading", "empty", "hidden"]
const usual = { loading: "Loading", empty: "No data", failed: "Could not be shown" }
const unseen = "position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap"
const lines = { name: "font-weight:600", words: "", reason: "font-size:12px;max-width:48ch;overflow-wrap:anywhere" }

function text(value, name) {
  if (typeof value !== "string" || !value.trim()) throw TypeError("Expected " + name + " as text")
  return value
}

/**
 * Stands in a chart's container until the chart does. It starts by saying the
 * chart is loading, unless `state` says otherwise.
 */
export function chartPlaceholder(container, options) {
  for (const key of Object.keys(options ?? {})) if (!known.includes(key)) throw TypeError("Unknown placeholder option " + key)
  const doc = container?.ownerDocument, win = doc?.defaultView
  if (!doc || typeof container.append !== "function") throw TypeError("Expected a container element")
  const title = text(options?.title, "title"), { size = { width: 600, height: 400 }, state: first = "loading" } = options
  for (const side of ["width", "height"])
    if (!(Number.isFinite(size?.[side]) && size[side] > 0 && size[side] <= 16384)) throw RangeError("Expected a size with a width and height above zero")
  if (!starts.includes(first)) throw TypeError("Expected state as loading, empty or hidden")
  for (const key of Object.keys(options.words ?? {})) if (!Object.hasOwn(usual, key)) throw TypeError("Unknown placeholder words." + key)
  const words = { ...usual, ...options.words }
  for (const key of Object.keys(usual)) text(words[key], "words." + key)

  const { width, height } = size
  // A box too small for words still says them to assistive technology.
  const worded = width >= 120 && height >= 48, roomy = worded && height >= 120
  const make = (part, style) => {
    const node = doc.createElement("div")
    node.dataset.placeholderPart = part
    node.style.cssText = style
    return node
  }
  const box = doc.createElement("div")
  const seen = "box-sizing:border-box;position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;" +
    "width:" + width + "px;max-width:100%;aspect-ratio:" + width + " / " + height + ";padding:" + (worded ? 12 : 0) + "px;border-radius:4px;" +
    "border:1px solid color-mix(in srgb,currentColor 30%,transparent);color:inherit;font:inherit;font-size:13px;line-height:1.4;text-align:center"
  // Out of sight it takes no room, and its regions stay where assistive technology
  // already listens, so the next statement is heard and not only shown.
  const place = (on, dashed) => { box.style.cssText = on ? seen + ";border-style:" + (dashed ? "dashed" : "solid") : unseen }
  const bars = make("bars", "width:min(60%,220px);margin-bottom:10px")
  bars.setAttribute("aria-hidden", "true")
  for (const share of [100, 72, 46]) {
    const bar = doc.createElement("div")
    bar.style.cssText = "height:8px;margin:6px 0;border-radius:2px;background:currentColor;opacity:.16;width:" + share + "%"
    bars.append(bar)
  }
  // Two regions, so that what failed interrupts and what is only pending does not.
  const said = make("status", worded ? "" : unseen), alarm = make("alert", worded ? "" : unseen)
  said.setAttribute("role", "status")
  alarm.setAttribute("role", "alert")
  box.append(bars, said, alarm)
  container.append(box)

  let state = "hidden", disposed = false, turn = 0, watch, pulse
  const write = (region, entries) => region.replaceChildren(...entries.map(([kind, value]) => {
    const line = doc.createElement("div")
    line.dataset.placeholderLine = kind
    line.style.cssText = lines[kind]
    line.textContent = value
    return line
  }))
  function show(next, entries = []) {
    // A fetch or a framework event can outlive the placeholder. It has nothing left to say.
    if (disposed) return
    // Whatever was waiting on an earlier state no longer decides this one.
    turn++
    watch?.disconnect()
    watch = undefined
    state = next
    box.dataset.chartPlaceholder = next
    place(next !== "hidden", next !== "loading")
    bars.style.display = next === "loading" && roomy ? "" : "none"
    pulse?.cancel()
    pulse = undefined
    // The bars breathe to show the wait is alive, unless the reader asked for stillness.
    if (next === "loading" && roomy && typeof bars.animate === "function" && !win?.matchMedia?.("(prefers-reduced-motion: reduce)").matches)
      pulse = bars.animate([{ opacity: 1 }, { opacity: 0.4 }], { duration: 900, direction: "alternate", iterations: Infinity, easing: "ease-in-out" })
    write(said, next === "error" ? [] : entries)
    write(alarm, next === "error" ? entries : [])
  }
  const named = (kind, given) => [["name", title], ["words", given === undefined ? words[kind] : text(given, "words")]]
  const loading = given => show("loading", named("loading", given))
  const empty = given => show("empty", named("empty", given))
  function failed(error) {
    const told = typeof error === "string" ? error : typeof error?.message === "string" ? error.message : ""
    const letters = [...told.trim()]
    const reason = letters.length > MAX_REASON ? letters.slice(0, MAX_REASON - 1).join("") + "…" : letters.join("")
    show("error", reason ? [...named("failed"), ["reason", reason]] : named("failed"))
  }
  if (first === "loading") loading()
  else if (first === "empty") empty()
  else show("hidden")

  return {
    get state() { return state },
    loading, empty, failed,
    hide: () => show("hidden"),
    /**
     * Say loading until the work settles. A chart takes the placeholder's
     * place, null leaves the empty statement, and a failure is shown and thrown on.
     */
    until(work) {
      loading()
      const mine = turn
      // The chart's own elements can arrive a moment before its promise does. Make room at once.
      if (!disposed && win?.MutationObserver) {
        watch = new win.MutationObserver(records => {
          if (records.some(record => Array.from(record.addedNodes).some(node => node.nodeType === 1 && node !== box && !box.contains(node))))
            place(false)
        })
        watch.observe(container, { childList: true, subtree: true })
      }
      let pending
      try { pending = typeof work === "function" ? work() : work } catch (error) { pending = Promise.reject(error) }
      return Promise.resolve(pending).then(result => {
        if (mine === turn && !disposed) {
          // Only a stated null is empty. Work that returns nothing has usually mounted its chart.
          if (result === null) empty()
          else show("hidden")
        }
        return result
      }, error => {
        if (mine === turn && !disposed) failed(error)
        throw error
      })
    },
    dispose() {
      if (disposed) return
      disposed = true
      state = "hidden"
      turn++
      watch?.disconnect()
      pulse?.cancel()
      box.remove()
    }
  }
}
