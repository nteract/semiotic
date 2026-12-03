import { attachFeedChart, type ChartHandles, type ChartKind, type FeedChartInputs } from "@semiotic-experiment/chart-feeds/framework"
import { ordinaryComponent } from "./ordinary.js"

function component<K extends ChartKind>(kind: K, name: string) {
  return ordinaryComponent<FeedChartInputs<K>, ChartHandles[K]>(kind, name,
    (element, inputs, changed, failed) => attachFeedChart(element, kind, inputs, changed, failed))
}

export const Histogram = component("histogram", "SemioticHistogram")
export const Heatmap = component("heatmap", "SemioticHeatmap")
export const Waterfall = component("waterfall", "SemioticWaterfall")
