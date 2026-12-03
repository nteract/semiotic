import type { AnimationSpec, AnimationSource, AnimationFrame, AnimationMark, AnimationController } from "./dist/animation.js"
export type { AnimationSpec, AnimationFrame, AnimationMark, AnimationController } from "./dist/animation.js"
export { paintAnimationOverlay } from "./dist/animation.js"
export interface EngineOptions {
  source?: string | URL | WebAssembly.Module | BufferSource
}
export interface AnimatedEngineOptions<T> extends EngineOptions {
  animation?: AnimationSpec
  animationSource?: AnimationSource
  container?: Element
  onAnimation?(frame: AnimationFrame): void
  onAnimationError?(error: unknown): void
  projectAnimation?(snapshot: T): AnimationMark[]
}
export type SourceRow = Record<string, unknown>
export type LayoutBatch = SourceRow | SourceRow[]
export type LayoutSource = Record<string, unknown> & { animation?: AnimationSpec }

export interface LayoutChart {
  readonly animation?: AnimationController
  readonly presentationError: unknown
  push(input: LayoutBatch): Record<string, unknown> | null
  snapshot(): Record<string, unknown> | null
  dispose(): void
}
export function createNetworkChart(request: LayoutSource, options?: AnimatedEngineOptions<ReturnType<LayoutChart["snapshot"]>>): Promise<LayoutChart>
export function createPhysicsChart(request: LayoutSource, options?: AnimatedEngineOptions<ReturnType<LayoutChart["snapshot"]>>): Promise<LayoutChart>

export { createCountChart } from "./count.mjs"
export { mountHistogram, mountHeatmap, mountWaterfall } from "./charts.mjs"
export type { HistogramRequest, HeatmapRequest, WaterfallRequest, WaterfallRow } from "./charts.mjs"
