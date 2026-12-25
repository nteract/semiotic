// A brush is a control of its own that an application lays over a mounted
// chart. The chart gives it an element that is exactly the plot, the numeric
// axes it draws, and a notice each time the plot is drawn again.

import type { BrushRegion } from "./brush.js"

/** One numeric axis as a chart draws it: its limits in its own units, and where they fall in the plot's pixels. */
export interface BrushAxis { domain: [number, number]; range: [number, number] }
type Dimension = "x" | "y"

/** What a brush is drawn on and reads. */
export interface BrushSurface {
  /** The element a drag begins on. */
  readonly target: HTMLElement
  /** The element whose box is the plot. */
  readonly frame: HTMLElement
  /** The element the brush is drawn in, measured in the pixels of `plot`. */
  readonly layer: HTMLElement
  /** The plot's box as the page lays it out. */
  readonly plot: { width: number; height: number }
  /** The numeric axes the chart has whenever it has readings to draw. */
  readonly axes: Dimension[]
  /** Absent while the chart has no readings along it. */
  readonly x?: BrushAxis
  readonly y?: BrushAxis
  /** The ink the chart marks its selection with. */
  readonly accent: string
  /** Takes the plot for one brush. Returns the function that gives it back. */
  claim(): () => void
  /** Hears each time the plot is drawn again, and when the chart is disposed. Returns the function that stops it. */
  subscribe(place: () => void, close: () => void): () => void
}

/** The plot on screen in the units of the chart's viewport, and the limits of its numeric axes. */
export interface BrushedPlot {
  viewport: { width: number; height: number }
  plot: { x: number; y: number; width: number; height: number }
  x?: [number, number] | null
  y?: [number, number] | null
  accent: string
}

/**
 * Keeps an element over the plot of a chart whose drawing is replaced and
 * scaled under it. `insert` puts that element among the chart's own, under
 * its tooltip. `read` gives the plot on screen, or nothing before there is one.
 * Nothing is added to the chart until a brush asks for the surface.
 * `laidOut` hears when the page first gives the plot a box, or takes it away:
 * a chart built out of the page has no brushed part of its plot until then.
 */
export function brushOverlay(target: HTMLElement, insert: (frame: HTMLElement) => void, read: () => BrushedPlot | undefined,
  laidOut?: () => void) {
  const doc = target.ownerDocument, win = doc.defaultView
  const placedListeners = new Set<() => void>(), closedListeners = new Set<() => void>()
  let frame: HTMLElement | undefined, observer: ResizeObserver | undefined, brushed = false, closed = false, sized = false
  const share = (part: number, all: number) => part / all * 100 + "%"
  const hasBox = () => { const { width, height } = box(); return width > 0 && height > 0 }
  function notify() {
    for (const listener of [...placedListeners]) listener()
    if (closed || hasBox() === sized) return
    sized = !sized
    if (placedListeners.size) laidOut?.()
  }
  function position() {
    const shown = read()
    if (!frame || !shown) return
    const { viewport: { width, height }, plot } = shown
    Object.assign(frame.style, { left: share(plot.x, width), top: share(plot.y, height),
      width: share(plot.width, width), height: share(plot.height, height) })
  }
  function element() {
    if (!frame) {
      frame = doc.createElement("div")
      frame.dataset.brushFrame = ""
      frame.style.cssText = "position:absolute;pointer-events:none"
      insert(frame)
      position()
      sized = hasBox()
      // A container can scale the chart without the chart being drawn again.
      if (win?.ResizeObserver) {
        observer = new win.ResizeObserver(notify)
        observer.observe(frame)
      }
    }
    return frame
  }
  function box() {
    const style = win?.getComputedStyle(element())
    const width = parseFloat(style?.width ?? ""), height = parseFloat(style?.height ?? "")
    return { width: width > 0 ? width : 0, height: height > 0 ? height : 0 }
  }
  /** An axis the chart has readings along, laid along the plot's width or up its height. */
  function axis(limits: [number, number] | null | undefined, upright: boolean): BrushAxis | undefined {
    if (!limits) return undefined
    const { width, height } = box()
    return { domain: [limits[0], limits[1]], range: upright ? [height, 0] : [0, width] }
  }
  return {
    /** The plot was drawn again: its box, its axes or its look may have changed. */
    placed() {
      if (!frame || closed) return
      position()
      notify()
    },
    surface(axes: Dimension[]): BrushSurface {
      if (closed) throw Error("Chart is disposed")
      return {
        target, axes,
        get frame() { return element() },
        get layer() { return element() },
        get plot() { return box() },
        get x() { return axis(read()?.x, false) },
        get y() { return axis(read()?.y, true) },
        get accent() { return read()?.accent ?? "#121d28" },
        claim() {
          if (brushed) throw Error("This chart already has a brush")
          brushed = true
          return () => { brushed = false }
        },
        subscribe(place, close) {
          placedListeners.add(place)
          closedListeners.add(close)
          return () => {
            placedListeners.delete(place)
            closedListeners.delete(close)
          }
        }
      }
    },
    /**
     * Brushed parts of the plot in the units the chart measures its marks in.
     * The page can lay the plot out smaller or larger than those units, and
     * a brush is placed in the pixels of the page.
     */
    inUnits(regions: readonly BrushRegion[]): BrushRegion[] {
      const shown = read(), { width, height } = frame ? box() : { width: 0, height: 0 }
      if (!shown || !(width > 0 && height > 0)) return []
      const kx = shown.plot.width / width, ky = shown.plot.height / height
      return regions.map(({ x, y, width: wide, height: tall, zero }) => ({ x: x * kx, y: y * ky, width: wide * kx, height: tall * ky,
        zero: { ...(zero.x !== undefined && { x: zero.x * kx }), ...(zero.y !== undefined && { y: zero.y * ky }) } }))
    },
    dispose() {
      if (closed) return
      closed = true
      for (const listener of [...closedListeners]) listener()
      observer?.disconnect()
      frame?.remove()
    }
  }
}
