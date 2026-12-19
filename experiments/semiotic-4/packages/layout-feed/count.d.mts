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
  /** Retain stable, unique string or safe integer identities for cross-frame continuity. */
  idField?: string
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
export type BinDimension = { field: string; index: number } & (
  { category: string } | { lower: number; upper: number | null; upperInclusive: boolean }
)
export interface BinObservationPage {
  version: 1
  sourceRevision: number
  component: "Heatmap" | "Histogram"
  basis: "aggregate"
  geometry: "unavailable"
  aggregation: CountAggregation
  observations: { retained: number; counted: number; omitted: number }
  offset: number
  nextOffset: number | null
  totalRows: number
  /** Opaque IDs match the mounted marks. On moving grids, dimension indices can change for the same ID. */
  rows: Array<{ rowIndex: number; id: string; dimensions: BinDimension[];
    group?: { field: string; category: string | null }; count: number; value: number }>
}
export type BinOmission = "missingX" | "missingY" | "unknownX" | "unknownY" | "missingValue" | "outsideBins"
export interface BinTrace {
  /** The committed count revision, even when animation is paused. */
  revision: number
  component: BinObservationPage["component"]
  unit: string
  aggregate: CountAggregation
  observations: BinObservationPage["observations"]
  /** Retained order. Count contributes one per input. */
  inputs: Array<{ sourceId: string | number } & (
    | { value: number; markId: string; omission?: never }
    | { value: number | null; omission: BinOmission; markId?: never }
  )>
  groups: Array<{
    markId: string
    sourceIds: (string | number)[]
    dimensions: BinDimension[]
    group?: { field: string; category: string | null }
    count: number
    value: number
    meanDivisor?: number
  }>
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
  /** Occupied native bins; each ID identifies a bin within its source revision. */
  observationPage(offset?: number, limit?: number): BinObservationPage
  contributorFrame(): { sourceRevision: number; marks: { id: string; members: (string | number)[] }[]; omitted: (string | number)[] }
  /** Requires idField. Includes omitted IDs and measures. */
  binTrace(options: { unit: string }): BinTrace
  snapshot(): CountFrame
  dispose(): void
}>
