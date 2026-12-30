import { mountCountChart } from "./count-view.mjs"

function mountCounts(kind, container, request, options) {
  let showValues = false
  if (kind === "heatmap") {
    if (request.showValues !== undefined) showValues = request.showValues
    if (typeof showValues !== "boolean") throw new TypeError("Expected a boolean showValues option")
  }
  const { plot, title, description, ...bins } = request
  if (kind === "heatmap") delete bins.showValues
  if (kind === "heatmap" && bins.aggregation === undefined && bins.valueField === undefined) {
    bins.valueField = "value"
    bins.aggregation = "sum"
    bins.missingWeight ??= 1
  }
  const view = { plot, title, description, ...options }
  if (kind === "heatmap") view.showValues = showValues
  return mountCountChart(container, { ...bins, chart: kind }, view)
}
export function mountHistogram(container, request = {}, options = {}) {
  return mountCounts("histogram", container, request, options)
}
export function mountHeatmap(container, request = {}, options = {}) {
  return mountCounts("heatmap", container, request, options)
}
export { mountWaterfall } from "./waterfall-view.mjs"
export { mountTreemap } from "./treemap-view.mjs"
export { mountCirclePack } from "./circle-pack-view.mjs"
export { mountTree } from "./tree-view.mjs"
export { mountOrbit } from "./orbit-view.mjs"
export { mountChord } from "./chord-view.mjs"
export { mountSankey } from "./sankey-view.mjs"
export { mountProcess } from "./process-view.mjs"
export { calendarView } from "./calendar-view.mjs"
export { crucibleView, galtonView } from "./physics-replay.mjs"
export { dropView, settledView } from "./settled-view.mjs"
export { valueView } from "./value-view.mjs"
export { rangeView } from "./range-view.mjs"
export { chartPlaceholder } from "./placeholder.mjs"
export { mountPlot } from "./author-view.mjs"
export { mountNetwork } from "./author-view.mjs"
export { renderPlot, renderNetwork } from "./author-view.mjs"
export { mountBubble } from "./bubble-view.mjs"
export { mountQuadrant } from "./quadrant-view.mjs"
export { mountScatterplotMatrix } from "./scatterplot-matrix-view.mjs"
export * from "./solver-mounts.mjs"
export { prepareBoxPlot } from "./box-plot.mjs"
export { createRecordFrame, tripleWeightRange } from "./record-frame.mjs"
export { mountIntersections } from "./record-view.mjs"
export { mountParallelCoordinates } from "./record-view.mjs"
export { mountTrajectories } from "./record-view.mjs"
export { mountWeightedMatrix } from "./record-view.mjs"
export { mountWeightedNetwork } from "./record-view.mjs"
export { mountGeoFrame } from "./geo-view.mjs"
export { mountGeoCustomChart } from "./geo-view.mjs"
export { createGeoFrame, geoAreas } from "./geo-frame.mjs"
export { mountRadar } from "./radar-view.mjs"
export { mountCandlestick } from "./candlestick-view.mjs"

export { trendView } from "./trend-view.mjs"
