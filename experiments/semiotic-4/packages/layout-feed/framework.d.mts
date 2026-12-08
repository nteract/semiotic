import type { HistogramRequest, HeatmapRequest, mountHistogram, mountHeatmap } from "./charts.mjs"
import type { WaterfallRequest, mountWaterfall } from "./waterfall-view.mjs"
import type { CountViewOptions } from "./count-view.mjs"

export type { AnimationSource, AnimationSpec } from "./dist/animation.js"
export type { SemanticScene } from "./dist/semantic.js"

export interface ChartRequests {
  histogram: HistogramRequest
  heatmap: HeatmapRequest
  waterfall: WaterfallRequest
}
export interface ChartHandles {
  histogram: Awaited<ReturnType<typeof mountHistogram>>
  heatmap: Awaited<ReturnType<typeof mountHeatmap>>
  waterfall: Awaited<ReturnType<typeof mountWaterfall>>
}
export type ChartKind = keyof ChartRequests
export interface FeedChartInputs<K extends ChartKind> extends Pick<CountViewOptions, "renderer" | "source" | "viewSource" | "animation" | "animationSource"> {
  request?: ChartRequests[K]
  data?: ChartRequests[K]["data"]
}
export function attachFeedChart<K extends ChartKind>(
  element: HTMLElement,
  kind: K,
  inputs: FeedChartInputs<K>,
  changed?: (chart: ChartHandles[K] | null) => void,
  failed?: (error: unknown) => void
): () => void
