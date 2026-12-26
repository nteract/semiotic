import { hoverRunTracker, type HoverRun } from "./hover-run.js"

/** A mark as a chart reports it to a listener: its identity and its table cells. */
export interface ObservedMark { id: string, sourceId?: string | number, cells: string[] }

/**
 * What a reader is doing with a mounted chart. `generation` changes when the
 * chart's data is replaced whole, so a reader paging through the marks can
 * tell that the chart under it is another one. `presentationRevision` counts
 * the changes announced since the chart was mounted.
 */
export interface ChartState {
  generation: number
  sourceRevision: number
  presentationRevision: number
  /** The mark under the pointer. */
  hovered: ObservedMark | null
  /**
   * The hovered mark's place in its run of hovers: `"first"` for the hover
   * that started the run, `"continuing"` for each later mark and for a hover
   * that resumes within 300 ms of the last. Null while nothing is hovered.
   */
  hoverRun: HoverRun | null
  /** The mark the keyboard cursor is on. */
  focused: ObservedMark | null
  /** The mark a click, Enter, Space or `select` chose. It stays until it is chosen again or cleared. */
  selected: ObservedMark | null
  /**
   * What the reader brushed, or `brush` set: a span in the units of each
   * brushed axis, under the axis's key in the request (`x`, `y`, `y2`) or
   * its name on a chart whose axes are named. Null when nothing is brushed.
   */
  brushed: Readonly<Record<string, readonly [number, number]>> | null
  /** True while a drag on a brush is under way, so a listener that wants where the brush came to rest can wait. */
  brushing: boolean
  /** The legend entries the reader, or `hide`, took out of the drawing. */
  hidden: readonly string[]
}

export type ChartStateChange = Partial<Omit<ChartState, "presentationRevision" | "hoverRun">>

const sameTarget = (a: ObservedMark | null, b: ObservedMark | null) => a?.id === b?.id && a?.sourceId === b?.sourceId
const sameReading = (a: ObservedMark | null, b: ObservedMark | null) =>
  a === b || !!a && !!b && sameTarget(a, b) && sameNames(a.cells, b.cells)
const sameBrush = (a: ChartState["brushed"], b: ChartState["brushed"]) => {
  if (a === b) return true
  if (!a || !b) return false
  const keys = Object.keys(a)
  return keys.length === Object.keys(b).length && keys.every(key => b[key] && a[key][0] === b[key][0] && a[key][1] === b[key][1])
}
const sameNames = (a: readonly string[], b: readonly string[]) => a === b || a.length === b.length && a.every((name, index) => name === b[index])

/** Report a listener's error the way a browser reports an event listener's. */
function report(error: unknown) {
  const reporter = (globalThis as { reportError?: (error: unknown) => void }).reportError
  if (typeof reporter === "function") reporter(error)
  else queueMicrotask(() => { throw error })
}

/**
 * The state a chart publishes and the listeners it tells. Every mount keeps
 * one, so `state()`, `subscribe` and `onChange` mean the same on each chart.
 * A listener that throws does not stop the chart or the listeners after it:
 * its error is reported the way an event listener's is.
 */
export function chartObservations(onChange?: (state: ChartState) => void, now?: () => number) {
  let current: ChartState = Object.freeze({
    generation: 0, sourceRevision: 0, presentationRevision: 0, hovered: null, hoverRun: null, focused: null, selected: null,
    brushed: null, brushing: false, hidden: Object.freeze([]) as readonly string[]
  })
  const hovers = hoverRunTracker(now)
  const geometry = new Set<() => void>()
  const listeners = new Set<(state: ChartState) => void>()
  const deliveries: { state: ChartState; entries: ((state: ChartState) => void)[] }[] = []
  if (onChange) listeners.add(onChange)
  let disposed = false
  function subscribe<T extends unknown[]>(entries: Set<(...args: T) => void>, listener: (...args: T) => void) {
    if (disposed) throw new Error("Chart is disposed")
    if (typeof listener !== "function") throw new TypeError("Expected a listener function")
    // Each subscription is its own entry, so one function may listen twice.
    const entry = (...args: T) => listener(...args)
    entries.add(entry)
    return () => { entries.delete(entry) }
  }
  return {
    state() { return current },
    // Camera and theme changes can move ink without changing a reading.
    subscribeGeometry(listener: () => void) {
      return subscribe(geometry, listener)
    },
    geometryChanged() {
      for (const listener of Array.from(geometry)) {
        if (!geometry.has(listener)) continue
        try { listener() } catch (error) { report(error) }
      }
    },
    /** Tell `listener` of every later change. Returns the function that stops it. */
    subscribe(listener: (state: ChartState) => void) {
      return subscribe(listeners, listener)
    },
    /** Apply a change. Listeners hear of it only when something they can read differs. */
    update(change: ChartStateChange) {
      if (disposed) return false
      const next: ChartState = { ...current, ...change, hoverRun: current.hoverRun }
      if (next.generation === current.generation && next.sourceRevision === current.sourceRevision &&
          sameReading(next.hovered, current.hovered) && sameReading(next.focused, current.focused) && sameReading(next.selected, current.selected) &&
          sameBrush(next.brushed, current.brushed) && next.brushing === current.brushing && sameNames(next.hidden, current.hidden)) {
        return false
      }
      if (next.brushed !== current.brushed) next.brushed = next.brushed && Object.freeze(Object.fromEntries(
        Object.entries(next.brushed).map(([key, span]) => [key, Object.freeze([span[0], span[1]] as const)])))
      if (next.hidden !== current.hidden) next.hidden = Object.freeze([...next.hidden])
      for (const key of ["hovered", "focused", "selected"] as const) {
        const mark = next[key]
        if (mark) next[key] = Object.freeze({ id: mark.id,
          ...(mark.sourceId !== undefined && { sourceId: mark.sourceId }),
          cells: Object.freeze([...mark.cells]) as string[] })
      }
      if (!sameTarget(next.hovered, current.hovered)) {
        if (next.hovered) next.hoverRun = hovers.enter(next.hovered.sourceId ?? next.hovered.id)
        else {
          hovers.leave()
          next.hoverRun = null
        }
      }
      next.presentationRevision = current.presentationRevision + 1
      current = Object.freeze(next)
      if (!listeners.size) return true
      // A listener can select a mark synchronously. Finish delivering this
      // snapshot before the next, to the subscriptions present at each change.
      deliveries.push({ state: current, entries: Array.from(listeners) })
      if (deliveries.length === 1) {
        try {
          for (const { state, entries } of deliveries) for (const listener of entries) {
            if (!listeners.has(listener)) continue
            try { listener(state) } catch (error) { report(error) }
          }
        } finally { deliveries.length = 0 }
      }
      return true
    },
    dispose() {
      disposed = true
      listeners.clear()
      geometry.clear()
    }
  }
}

export type ChartObservations = ReturnType<typeof chartObservations>
