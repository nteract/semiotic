import { attachFeedChart, type ChartHandles, type ChartKind, type FeedChartInputs } from "@semiotic-experiment/chart-feeds/framework"
import { ordinaryComponent } from "./ordinary.js"

function component<K extends ChartKind>(kind: K, name: string) {
  return ordinaryComponent<FeedChartInputs<K>, ChartHandles[K]>(kind, name,
    (element, inputs, changed, failed) => attachFeedChart(element, kind, inputs, changed, failed))
}

// Keep declarations anchored to the public feed types when TypeScript emits
// this package independently of the optional chart-feeds implementation.
type FeedComponent<K extends ChartKind> = ReturnType<typeof ordinaryComponent<FeedChartInputs<K>, ChartHandles[K]>>
export const Histogram: FeedComponent<"histogram"> = component("histogram", "SemioticHistogram")
export const Heatmap: FeedComponent<"heatmap"> = component("heatmap", "SemioticHeatmap")
export const Waterfall: FeedComponent<"waterfall"> = component("waterfall", "SemioticWaterfall")
