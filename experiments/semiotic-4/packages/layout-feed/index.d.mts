export * from "@semiotic-experiment/host-core/core/marks.js"
export * from "@semiotic-experiment/host-core/core/partition.js"
import type { AnimationSpec, AnimationSource, AnimationFrame, AnimationMark, AnimationController, TransitionEnd } from "@semiotic-experiment/host-core/animation.js"
import type { SemanticMeasure, SemanticScene } from "@semiotic-experiment/host-core/core/semantic.js"
export type { SemanticScene } from "@semiotic-experiment/host-core/core/semantic.js"
export type { AnimationSpec, AnimationFrame, AnimationMark, AnimationController, TransitionEnd } from "@semiotic-experiment/host-core/animation.js"
export { paintAnimationOverlay } from "@semiotic-experiment/host-core/animation.js"
export interface EngineOptions {
  source?: string | URL | WebAssembly.Module | BufferSource
}
export interface AnimatedEngineOptions<T> extends EngineOptions {
  animation?: AnimationSpec
  animationSource?: AnimationSource
  container?: Element
  onAnimation?(frame: AnimationFrame): void
  onAnimationError?(error: unknown): void
  onTransitionEnd?(end: TransitionEnd): void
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
export interface NodeLabelOptions<Node> {
  /** Name each incoming node once, including pushes and resets. The view draws names unless nodeLabels is false. */
  nodeLabel?(node: Readonly<Node>): string
}
export function createNetworkChart(request: LayoutSource, options?: AnimatedEngineOptions<ReturnType<LayoutChart["snapshot"]>> & NodeLabelOptions<SourceRow>): Promise<NetworkChart>
export function createPhysicsChart(request: LayoutSource, options?: AnimatedEngineOptions<ReturnType<LayoutChart["snapshot"]>>): Promise<LayoutChart>

export { createCountChart } from "./count.mjs"
export type { BinTrace, BinOmission } from "./count.mjs"
export * from "./charts.mjs"
