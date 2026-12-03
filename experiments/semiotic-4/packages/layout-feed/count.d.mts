import type { AnimatedEngineOptions, AnimationController, AnimationSpec } from "./index.mjs"

export interface BinAxis { start: number; step: number; bins: number; categories?: string[]; firstBin?: number }
export type BinRequest = { start: number; step: number; bins: number; categories?: never }
  | { step: number; bins: number; start?: never; categories?: never }
  | { bins: number; start?: never; step?: never; categories?: never }
  | { categories: string[]; bins?: never; start?: never; step?: never }
export interface Sample { x?: number | string | null; y?: number | string | null; [field: string]: unknown }
export type CountAggregation = "count" | "sum" | "mean"
export type CountRequest = {
  animation?: AnimationSpec
  capacity?: number
  x?: BinRequest
  xField?: string
  valueField?: string
  /** Weight used for an absent value field. An explicit null still omits the observation. */
  missingWeight?: number
  aggregation?: CountAggregation
  data?: Sample[]
} & (
  { chart: "histogram"; categoryField?: string } |
  { chart: "heatmap"; y?: BinRequest; yField?: string; categoryField?: string }
)
export interface CountGroup { bin: number; category: string | null; count: number; value: number }
export interface CountFrame {
  chart: "histogram" | "heatmap"
  capacity: number
  x: BinAxis
  y: BinAxis | null
  revision: number
  retained: number
  counted: number
  omitted: number
  counts: number[]
  values?: number[]
  groups?: CountGroup[]
}
export interface CountUpdate {
  revision: number
  retained: number
  counted: number
  omitted: number
  changes: Array<[bin: number, count: number]>
  valueChanges?: Array<[bin: number, value: number]>
  groupChanges?: CountGroup[]
  axes?: { x: BinAxis; y: BinAxis | null }
  work: { offered: number; evicted: number; binWrites: number }
}
export interface CountOptions extends AnimatedEngineOptions<CountFrame> {
  animationPlot?: { width: number; height: number }
  onInitialFrame?(frame: CountFrame): void
}
export function createCountChart(request: CountRequest, options?: CountOptions): Promise<{
  readonly animation?: AnimationController
  readonly presentationError: unknown
  push(input: Sample | Sample[]): CountUpdate
  reset(rows?: Sample[]): CountUpdate
  clear(): CountUpdate
  snapshot(): CountFrame
  dispose(): void
}>
