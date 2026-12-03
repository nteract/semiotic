import { attachFeedChart, type ChartHandles, type ChartKind, type FeedChartInputs } from "@semiotic-experiment/chart-feeds/framework"
import { ordinaryComponent } from "./ordinary.js"

function component<K extends ChartKind>(kind: K) {
  return ordinaryComponent<FeedChartInputs<K>, ChartHandles[K]>(kind,
    (element, inputs, changed, failed) => attachFeedChart(element, kind, inputs, changed, failed))
}
export const Histogram = component("histogram")
export const Heatmap = component("heatmap")
export const Waterfall = component("waterfall")
