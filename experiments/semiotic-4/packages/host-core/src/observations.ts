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
}

export type ChartStateChange = Partial<Omit<ChartState, "presentationRevision" | "hoverRun">>

const same = (a: ObservedMark | null, b: ObservedMark | null) => a?.id === b?.id && a?.sourceId === b?.sourceId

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
    generation: 0, sourceRevision: 0, presentationRevision: 0, hovered: null, hoverRun: null, focused: null, selected: null
  })
  const hovers = hoverRunTracker(now)
  const geometry = new Set<() => void>()
  const listeners = new Set<(state: ChartState) => void>()
  if (onChange) listeners.add(onChange)
  let disposed = false
  return {
    state() { return current },
    // Camera and theme changes can move ink without changing a reading.
    subscribeGeometry(listener: () => void) {
      geometry.add(listener)
      return () => { geometry.delete(listener) }
    },
    geometryChanged() {
      for (const listener of geometry) {
        try { listener() } catch (error) { report(error) }
      }
    },
    /** Tell `listener` of every later change. Returns the function that stops it. */
    subscribe(listener: (state: ChartState) => void) {
      if (disposed) throw new Error("Chart is disposed")
      if (typeof listener !== "function") throw new TypeError("Expected a listener function")
      // Each subscription is its own entry, so one function may listen twice.
      const entry = (state: ChartState) => listener(state)
      listeners.add(entry)
      return () => { listeners.delete(entry) }
    },
    /** Apply a change. Listeners hear of it only when something they can read differs. */
    update(change: ChartStateChange) {
      if (disposed) return false
      const next: ChartState = { ...current, ...change, hoverRun: current.hoverRun }
      if (next.generation === current.generation && next.sourceRevision === current.sourceRevision &&
          same(next.hovered, current.hovered) && same(next.focused, current.focused) && same(next.selected, current.selected)) {
        return false
      }
      for (const key of ["hovered", "focused", "selected"] as const) {
        const mark = next[key]
        if (mark) next[key] = Object.freeze({ id: mark.id,
          ...(mark.sourceId !== undefined && { sourceId: mark.sourceId }),
          cells: Object.freeze([...mark.cells]) as string[] })
      }
      if (!same(next.hovered, current.hovered)) {
        if (next.hovered) next.hoverRun = hovers.enter(next.hovered.id)
        else {
          hovers.leave()
          next.hoverRun = null
        }
      }
      next.presentationRevision = current.presentationRevision + 1
      current = Object.freeze(next)
      for (const listener of Array.from(listeners)) {
        try { listener(current) }
        catch (error) { report(error) }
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
