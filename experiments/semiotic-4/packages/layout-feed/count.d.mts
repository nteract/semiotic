import type { AnimatedEngineOptions, AnimationController, AnimationSpec } from "./index.mjs"

export interface BinAxis { start: number; step: number; bins: number }
export interface Sample { x?: number | null; y?: number | null }
export type CountRequest = { animation?: AnimationSpec; capacity: number; x: BinAxis; data?: Sample[] } & (
  { chart: "histogram" } | { chart: "heatmap"; y: BinAxis }
)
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
}
export interface CountUpdate {
  revision: number
  retained: number
  counted: number
  omitted: number
  changes: Array<[bin: number, count: number]>
  work: { offered: number; evicted: number; binWrites: number }
}
export function createCountChart(request: CountRequest, options?: AnimatedEngineOptions<CountFrame> & { animationPlot?: { width: number; height: number } }): Promise<{
  readonly animation?: AnimationController
  readonly presentationError: unknown
  push(input: Sample | Sample[]): CountUpdate
  snapshot(): CountFrame
  dispose(): void
}>
