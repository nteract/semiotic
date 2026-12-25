import { axis, reader, records, rows, sizeReader } from "@semiotic-experiment/host-core/core/author-data.js"
import { positions } from "./positions.mjs"

export const plotOptions = ["layout", "mark"]

/** `axes` is what the request said of its axes: the label of each and the limits it gave them. */
export function plotPlacement(request, { labels, extents }) {
  if (request.layout !== undefined && typeof request.layout !== "function") throw TypeError("Expected a plot layout function")
  const radius = sizeReader(request.radius, "radius")
  const x = reader(request.x, "x", "x"), y = reader(request.y, "y", "y")
  return {
    dispose() {},
    place(data, plot, sizes) {
      const input = records(rows(data, "data"), request)
      const xs = input.map(({ datum, index }) => x(datum, index))
      const ys = input.map(({ datum, index }) => y(datum, index))
      const horizontal = axis(xs, "x", plot.width, extents.x, sizes.mark)
      const vertical = axis(ys, "y", plot.height, extents.y, sizes.mark)
      if (horizontal.scale.bandwidth && vertical.scale.bandwidth) throw TypeError("Plot needs one numeric axis")
      const scales = { x: horizontal.scale, y: vertical.scale }
      const scaled = input.map((record, i) => Object.freeze({ ...record,
        x: scales.x(xs[i]), y: scales.y(ys[i]), xValue: xs[i], yValue: ys[i] }))
      const placed = request.layout ? positions(request.layout({ rows: Object.freeze(scaled), scales, plot }), scaled) : scaled
      const context = { rows: Object.freeze(placed), scales, plot }
      const marks = placed.map(p => {
        const base = { shape: "point", x: p.x, y: p.y, radius: radius?.(p.datum, p.index) ?? sizes.point * 1.5 }
        const drawing = request.mark ? request.mark(p.datum, { ...context, ...p, base }) : base
        return { ...p, value: typeof p.yValue === "number" ? p.yValue : p.xValue, cells: [p.label, p.xValue, p.yValue], drawing }
      })
      // Without rows an axis has nothing to span, unless the request says what both cover.
      const spanned = input.length > 0 || (extents.x !== undefined && extents.y !== undefined)
      return { context, marks, axes: spanned ? [horizontal.descriptor, vertical.descriptor] : [],
        // A titled axis heads its column with the same words.
        columns: ["Reading", labels.x || "X", labels.y || "Y"] }
    }
  }
}
