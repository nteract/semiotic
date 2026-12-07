import type { AnimationSpec, AnimationSource, AnimationFrame, AnimationMark, AnimationController } from "./dist/animation.js"
import type { SemanticMeasure, SemanticScene } from "./dist/semantic.js"
export type { SemanticScene } from "./dist/semantic.js"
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
export type LayoutMeasureDescriptor = SemanticMeasure
export interface LayoutReadingCapabilities { measures: LayoutMeasureDescriptor[]; containment: boolean }
export interface LayoutMeasureOwner {
  semanticScene(offset?: number, limit?: number): SemanticScene<string>
}

export interface LayoutChart {
  readonly animation?: AnimationController
  readonly presentationError: unknown
  push(input: LayoutBatch): Record<string, unknown> | null
  snapshot(): Record<string, unknown> | null
  semanticScene(offset?: number, limit?: number): SemanticScene<string>
  readingCapabilities(): LayoutReadingCapabilities
  measure(id: string): LayoutMeasureOwner
  dispose(): void
}
export interface NetworkChart extends LayoutChart {
  relations(id: string): { sourceRevision: number; id: string; status: "answered" | "not-found";
    relations: Array<{ id: string; source: string; target: string; value?: number }> }
  containment(id: string): { sourceRevision: number; id: string; status: "answered" | "not-found" | "unsupported";
    parent: string | null; children: string[] }
}
export function createNetworkChart(request: LayoutSource, options?: AnimatedEngineOptions<ReturnType<LayoutChart["snapshot"]>>): Promise<NetworkChart>
export function createPhysicsChart(request: LayoutSource, options?: AnimatedEngineOptions<ReturnType<LayoutChart["snapshot"]>>): Promise<LayoutChart>

export { createCountChart } from "./count.mjs"
export { mountHistogram, mountHeatmap, mountWaterfall, mountTreemap, mountCirclePack, mountTree, mountOrbit, mountChord, mountSankey, mountBubble, mountQuadrant, mountCandlestick, mountScatterplotMatrix, mountRadar } from "./charts.mjs"
export type { HistogramRequest, HeatmapRequest, WaterfallRequest, WaterfallRow, TreemapRequest, TreemapNode, CirclePackRequest, TreeRequest, TreeScene, TreeLayout, OrbitRequest, ChordRequest, ChordNode, ChordEdge, SankeyRequest, SankeyNode, SankeyEdge, BubbleRequest, BubbleRow, BubbleMark, BubbleSnapshot, QuadrantRequest, QuadrantRow, CandlestickRequest, CandlestickRow, ScatterplotMatrixRequest, ScatterplotMatrixRow, RadarRequest, RadarRow } from "./charts.mjs"
