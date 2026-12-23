import { axis, reader, records, rows, sizeReader } from "./dist/author-data.js"
import { positions } from "./positions.mjs"

export const plotOptions = ["layout", "mark", "xExtent", "yExtent"]

export function plotPlacement(request) {
  if (request.layout !== undefined && typeof request.layout !== "function") throw TypeError("Expected a plot layout function")
  const radius = sizeReader(request.radius, "radius")
  const x = reader(request.x, "x", "x"), y = reader(request.y, "y", "y")
  return {
    dispose() {},
    place(data, plot, sizes) {
      const input = records(rows(data, "data"), request)
      const xs = input.map(({ datum, index }) => x(datum, index))
      const ys = input.map(({ datum, index }) => y(datum, index))
      const horizontal = axis(xs, "x", plot.width, request.xExtent, sizes.mark)
      const vertical = axis(ys, "y", plot.height, request.yExtent, sizes.mark)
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
      return { context, marks, axes: input.length ? [horizontal.descriptor, vertical.descriptor] : [], columns: ["Reading", "X", "Y"] }
    }
  }
}
