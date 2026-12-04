import { mountCountChart } from "./count-view.mjs"

function mountCounts(kind, container, request, options) {
  const { plot, title, description, ...bins } = request
  if (kind === "heatmap" && bins.aggregation === undefined && bins.valueField === undefined) {
    bins.valueField = "value"
    bins.aggregation = "sum"
    bins.missingWeight ??= 1
  }
  return mountCountChart(container, { ...bins, chart: kind }, { plot, title, description, ...options })
}
export function mountHistogram(container, request = {}, options = {}) {
  return mountCounts("histogram", container, request, options)
}
export function mountHeatmap(container, request = {}, options = {}) {
  return mountCounts("heatmap", container, request, options)
}
export { mountWaterfall } from "./waterfall-view.mjs"
export { mountTreemap } from "./treemap-view.mjs"
