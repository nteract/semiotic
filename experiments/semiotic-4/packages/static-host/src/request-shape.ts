import { numericExtent, readAxes, readLegend, readTitle, type ReadAxes } from "@semiotic-experiment/host-core/core/furniture-request.js"

/** What a request's title, axes and legend came to, for the host's own use. */
export interface Furniture {
  axes: ReadAxes
  legend: boolean | undefined
  title: { text: string | undefined; draw: boolean }
}

/**
 * Read the furniture members of a line or bar request, for the brushes and
 * the sizes the host answers itself. The engine reads the same members; the
 * host refuses first what such a chart cannot do, in words an author can act on.
 */
export function readFurniture(request: { title?: unknown; axes?: unknown; legend?: unknown; seriesLabel?: unknown }): Furniture {
  const axes = readAxes(request.axes)
  if (request.axes && typeof request.axes === "object" && "y2" in request.axes) throw new TypeError("This chart has no right-hand axis")
  if (axes.ticks.x !== undefined || axes.ticks.y !== undefined) throw new TypeError("This chart places its own ticks")
  numericExtent(axes.extents.x, "x")
  numericExtent(axes.extents.y, "y")
  const legend = readLegend(request.legend)
  if (legend.interaction !== undefined) throw new TypeError("This chart's legend takes no interaction")
  if (request.seriesLabel !== undefined && typeof request.seriesLabel !== "string") throw new TypeError("Expected seriesLabel to be text")
  return { axes, legend: legend.shown, title: readTitle(request.title) }
}
