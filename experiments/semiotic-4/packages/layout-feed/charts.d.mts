import type { CountRequest } from "./count.mjs"
import type { BinUnits, ChartUpdate, CountViewOptions, RectFurniture, RectIntent, RectLook, mountCountChart } from "./count-view.mjs"

type Counts<K> = Omit<Extract<CountRequest, {chart: K}>, "chart"> & Pick<CountViewOptions, "plot" | "title" | "description"> & RectLook & RectIntent & RectFurniture
type MountedCounts = Awaited<ReturnType<typeof mountCountChart>>
export type HistogramRequest = Counts<"histogram"> & { units?: Omit<BinUnits, "y">; categoryLayout?: "stacked" | "grouped" }
export type HeatmapRequest = Counts<"heatmap"> & {
  units?: BinUnits
  /** Write each cell's value in it. `update({ showValues })` changes it in place. */
  showValues?: boolean
}
export function mountHistogram(container: HTMLElement, request?: HistogramRequest, options?: CountViewOptions): ReturnType<typeof mountCountChart>
export function mountHeatmap(container: HTMLElement, request?: HeatmapRequest, options?: CountViewOptions): Promise<Omit<MountedCounts, "update"> & {
  update(change: ChartUpdate<{ showValues: boolean }>): ReturnType<MountedCounts["update"]>
}>
export { mountWaterfall } from "./waterfall-view.mjs"
export type { WaterfallRequest, WaterfallRow } from "./waterfall-view.mjs"
export { mountTreemap } from "./treemap-view.mjs"
export type { TreemapRequest, TreemapNode, TreemapTiling, TreemapGoals, TreemapFamilyRequest } from "./treemap-view.mjs"
export { mountCirclePack } from "./circle-pack-view.mjs"
export type { CirclePackRequest } from "./circle-pack-view.mjs"
export { mountTree } from "./tree-view.mjs"
export type { TreeRequest, TreeScene, TreeLayout } from "./tree-view.mjs"
export { mountOrbit } from "./orbit-view.mjs"
export type { OrbitRequest } from "./orbit-view.mjs"
export { mountChord } from "./chord-view.mjs"
export type { ChordRequest, ChordNode, ChordEdge } from "./chord-view.mjs"
export { calendarView } from "./calendar-view.mjs"
export { crucibleView, galtonView } from "./physics-replay.mjs"
export { dropView, settledView } from "./settled-view.mjs"
export { valueView } from "./value-view.mjs"
export { rangeView } from "./range-view.mjs"
export { chartPlaceholder } from "./placeholder.mjs"
export { mountSankey } from "./sankey-view.mjs"
export { mountProcess } from "./process-view.mjs"
export * from "./author-view.mjs"
export type { SankeyRequest, SankeyNode, SankeyEdge } from "./sankey-view.mjs"
export type { ProcessRequest, ProcessLane, ProcessTransfer } from "./process-view.mjs"
export { mountBubble } from "./bubble-view.mjs"
export type { BubbleRequest, BubbleRow, BubbleMark, BubbleSnapshot } from "./bubble-view.mjs"
export { mountQuadrant } from "./quadrant-view.mjs"
export type { QuadrantRequest, QuadrantRow } from "./quadrant-view.mjs"
export { mountScatterplotMatrix } from "./scatterplot-matrix-view.mjs"
export type { ScatterplotMatrixAxis, ScatterplotMatrixData, ScatterplotMatrixHandle, ScatterplotMatrixOptions, ScatterplotMatrixPanel, ScatterplotMatrixRequest,
  ScatterplotMatrixRow, ScatterplotMatrixSnapshot, ScatterplotMatrixState } from "./scatterplot-matrix-view.mjs"
export * from "./solver-mounts.mjs"
export * from "./box-plot.mjs"
export * from "./record-view.mjs"
export * from "./geo-frame.mjs"
export { mountRadar } from "./radar-view.mjs"
export type { RadarRequest, RadarRow } from "./radar-view.mjs"
export { mountCandlestick } from "./candlestick-view.mjs"
export type { CandlestickRequest, CandlestickRow } from "./candlestick-view.mjs"
export type { BinUnits, CurrencyUnit, TimeUnit, RectAxis, RectFurniture, RectHandle, RectIntent, RectIntentReport, RectLook } from "./count-view.mjs"
export type * from "@semiotic-experiment/host-core/core/intent.js"
export type { CalendarOptions, CalendarRow, CalendarView } from "./calendar-view.mjs"
export type { DropSpec, PlotView, SettledSpecs, SettledViews } from "./settled-view.mjs"
export type { ChartPlaceholder, PlaceholderOptions } from "./placeholder.mjs"
export type { Range, RangeChange, RangeControl, RangeControlOptions, RangeOptions, RangeRow, RangeView } from "./range-view.mjs"
export type { ValueDirection, ValueFormat, ValueLevel, ValueOptions, ValueReading, ValueRow, ValueThreshold, ValueView } from "./value-view.mjs"

export * from "./trend-view.mjs"
