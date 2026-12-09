import type { CountViewOptions } from "./count-view.mjs"
import type { AnimationSpec, AnimationController } from "./index.mjs"
import type { SemanticScene } from "./dist/semantic.js"
import type { ChartFrameHandle, ChartFrameRequest } from "./chart-frame.mjs"

export interface TreemapNode {
  id: string
  parent?: string
  label?: string
  value?: number
  group?: string
}
/**
 * A treemap has no axes or legend of its own, so `axes`, `legend` and
 * `labels` change nothing. Its layout answers `intent`.
 */
export interface TreemapRequest extends ChartFrameRequest {
  /**
   * The plot's width and height: 600 × 400 unless the request states one, or
   * a sparkline's 120 × 24. The layout is found in its own 600 × 400 space and
   * stretched along each axis to fill the plot.
   */
  plot?: { width: number; height: number }
  nodes?: TreemapNode[]
  data?: TreemapNode | TreemapNode[]
  title?: string
  description?: string
  animation?: AnimationSpec
}
export function mountTreemap(container: HTMLElement, request?: TreemapRequest, options?: Omit<CountViewOptions, "plot" | "title" | "description">): Promise<Omit<ChartFrameHandle<TreemapNode | TreemapNode[]>, "reset"> & {
  readonly animation?: AnimationController
  readonly presentationError: unknown
  push(nodes: TreemapNode | TreemapNode[]): Record<string, unknown> | null
  /** Replace the hierarchy whole. Resolves with the new layout report; a refused one rejects and changes nothing. */
  reset(data?: TreemapNode | TreemapNode[]): Promise<Record<string, unknown> | null>
  snapshot(): Record<string, unknown> | null
  semanticScene(offset?: number, limit?: number): SemanticScene<string>
  dispose(): void
}>
