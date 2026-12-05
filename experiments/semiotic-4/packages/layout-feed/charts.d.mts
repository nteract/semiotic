import type { CountRequest } from "./count.mjs"
import type { CountViewOptions, RectIntent, RectLook, mountCountChart } from "./count-view.mjs"

type Counts<K> = Omit<Extract<CountRequest, {chart: K}>, "chart"> & Pick<CountViewOptions, "plot" | "title" | "description"> & RectLook & RectIntent
export type HistogramRequest = Counts<"histogram"> & { categoryLayout?: "stacked" | "grouped" }
export type HeatmapRequest = Counts<"heatmap">
export function mountHistogram(container: HTMLElement, request?: HistogramRequest, options?: CountViewOptions): ReturnType<typeof mountCountChart>
export function mountHeatmap(container: HTMLElement, request?: HeatmapRequest, options?: CountViewOptions): ReturnType<typeof mountCountChart>
export { mountWaterfall } from "./waterfall-view.mjs"
export type { WaterfallRequest, WaterfallRow } from "./waterfall-view.mjs"
export { mountTreemap } from "./treemap-view.mjs"
export type { TreemapRequest, TreemapNode } from "./treemap-view.mjs"
export type { RectIntent, RectIntentReport, RectLook } from "./count-view.mjs"
export type * from "./dist/intent.js"
