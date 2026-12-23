import { frameworkCharts } from "../packages/layout-feed/framework-charts.mjs"
import { chartFeedRequest } from "./chart-feed-requests.mjs"
import { nativeCharts } from "./native-chart-requests.mjs"

// Use the requests from the native corpus wherever a matching mount exists.
// Else exercise the very same request as the browser furniture checks.
function feedRequest(kind, component) {
  const source = nativeCharts[nativeName(component)]
  if (!source) return chartFeedRequest(kind)[0]
  if (source.version === 1) {
    const { version, chart, ...request } = source
    return request
  }
  if (source.kind) {
    const { kind: _, ...request } = source
    return request
  }
  const { chart: _, ...request } = { ...source.source, ...source.view }
  return request
}

export function nativeName(component) {
  return ({ Line: "LineChart", StaticChart: "BarChart", Waterfall: "WaterfallChart" })[component] ?? component
}

export const liveKinds = ["network", "plot", "line", "connected-scatterplot", "scatterplot", "waterfall", "histogram", "heatmap"]

const path = source => ({ plot: source.plot, data: source.rows })
const scatter = nativeCharts.Scatterplot
export const gallery = [
  ...frameworkCharts.map(([kind, mount, component]) => ({
    kind, mount, component, entry: "charts", request: feedRequest(kind, component)
  })),
  { kind: "line", mount: "mountLine", component: "Line", entry: "line", request: path(nativeCharts.LineChart) },
  { kind: "connected-scatterplot", mount: "mountConnectedScatterplot", component: "ConnectedScatterplot",
    entry: "line", request: path(nativeCharts.ConnectedScatterplot) },
  { kind: "scatterplot", mount: "mountScatterplot", component: "Scatterplot", entry: "scatterplot",
    request: { plot: scatter.plot, data: scatter.commands[0].rows, capacity: scatter.capacity } },
  { kind: "static-chart", mount: "mountChart", component: "StaticChart", entry: "static", request: nativeCharts.BarChart }
]
