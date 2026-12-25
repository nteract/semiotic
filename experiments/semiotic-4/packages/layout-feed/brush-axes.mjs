// A chart whose axes each stand in their own place — the measures of parallel
// coordinates, the counts beside a table of intersections — gives each brush
// a frame over its own axis.
import { observeSize } from "./observe-size.mjs"

/**
 * What a brush on each named axis of a chart is drawn on. The chart is drawn
 * to its page's width, so each brush has a frame over its axis that keeps to
 * it as the chart is resized. `target` holds the drawing and hears the
 * pointer. `read()` returns `{ width, height, axes, accent }`: the size the
 * chart is drawn in, and each axis as `{ name, dimension, domain, box }` with
 * its box in that size. `dimensions` are the directions a brush can run in,
 * known before there is data.
 */
export function brushStrips(target, dimensions, read) {
  const doc = target.ownerDocument
  const frames = new Set(), listeners = new Set(), closers = new Set(), held = new Set()
  let disposed = false
  return {
    /** The chart was drawn again. */
    placed() {
      for (const place of frames) place()
      for (const listener of [...listeners]) listener()
    },
    /** What a brush on the axis called `name` is drawn on. Its frame is there while a brush holds it. */
    ground(name) {
      if (disposed) throw Error("Chart is disposed")
      let frame, observer
      const axis = () => read().axes.find(axis => axis.name === name)
      function place() {
        const found = axis(), { width, height } = read()
        frame.style.display = found ? "" : "none"
        if (!found) return
        const { x, y, width: wide, height: tall } = found.box
        Object.assign(frame.style, { left: x / width * 100 + "%", top: y / height * 100 + "%",
          width: wide / width * 100 + "%", height: tall / height * 100 + "%" })
      }
      function box() {
        if (frame) place()
        return frame
      }
      const size = () => {
        const { width = 0, height = 0 } = box()?.getBoundingClientRect() ?? {}
        return { width, height }
      }
      const along = (dimension, range) => {
        const found = axis()
        return frame && found?.dimension === dimension ? { domain: [...found.domain], range: range(size()) } : undefined
      }
      return {
        target, axes: dimensions,
        get frame() { return box() },
        get layer() { return box() },
        get plot() { return size() },
        get x() { return along("x", ({ width }) => [0, width]) },
        get y() { return along("y", ({ height }) => [height, 0]) },
        get accent() { return read().accent },
        claim() {
          if (held.has(name)) throw Error("This axis already has a brush")
          held.add(name)
          frame = doc.createElement("div")
          // The frame holds the brush's sliders, so assistive technology reads into it.
          frame.dataset.brushFrame = ""
          frame.style.cssText = "position:absolute;pointer-events:none"
          target.append(frame)
          frames.add(place)
          // The chart is drawn to its page's width, and the brush is measured in the frame's own pixels.
          observer = observeSize(frame, () => { for (const listener of [...listeners]) listener() })
          place()
          return () => {
            observer?.disconnect()
            frames.delete(place)
            frame.remove()
            frame = undefined
            held.delete(name)
          }
        },
        subscribe(place, close) {
          listeners.add(place)
          closers.add(close)
          return () => {
            listeners.delete(place)
            closers.delete(close)
          }
        }
      }
    },
    dispose() {
      disposed = true
      for (const close of [...closers]) close()
    }
  }
}
