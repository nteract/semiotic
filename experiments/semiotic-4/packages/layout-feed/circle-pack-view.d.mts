import type { NodeLabelOptions } from "./index.mjs"
import type { LayoutPerspective } from "./author-view.mjs"
import type { SolverAnimation, TransitionHandle, TransitionOptionsForMount } from "./solver-mounts.mjs"
import type { SemanticScene } from "@semiotic-experiment/host-core/core/semantic.js"
import type { TreemapNode } from "./treemap-view.mjs"
import type { ChartFrameHandle, ChartFrameOptions, ChartFrameRequest, TitleRequest } from "./chart-frame.mjs"

export interface CirclePackRequest extends ChartFrameRequest {
  /**
   * The plot's width and height: 600 × 400 unless the request states one, or
   * a sparkline's 120 × 24. The layout is found in its own 600 × 400 space,
   * scaled by one factor to fit the plot and centred, so a circle stays round.
   */
  plot?: { width: number; height: number }
  /** Draw names where they fit. All names remain in the accessible table. */
  nodeLabels?: boolean
  colorByDepth?: boolean
  nodes?: TreemapNode[]
  data?: TreemapNode | TreemapNode[]
  title?: TitleRequest
  description?: string
  perspective?: LayoutPerspective
  animation?: SolverAnimation
}
export function mountCirclePack(container: HTMLElement, request?: CirclePackRequest, options?: NodeLabelOptions<TreemapNode> & ChartFrameOptions & TransitionOptionsForMount & { source?: string | URL | WebAssembly.Module | BufferSource }): Promise<Omit<ChartFrameHandle<NonNullable<CirclePackRequest["data"]>>, "reset"> & TransitionHandle & {
  setPerspective(perspective?: LayoutPerspective): void
  /** Replace the data whole. Resolves with the new layout report; a refused replacement rejects and changes nothing. */
  reset(data?: NonNullable<CirclePackRequest["data"]>): Promise<Record<string, unknown> | null>
  push(nodes: TreemapNode | TreemapNode[]): Record<string, unknown> | null
  /** Leaf IDs under each drawn hierarchy mark, in the current source revision. */
  contributorFrame(): { sourceRevision: number; marks: { id: string; members: string[] }[] }
  snapshot(): Record<string, unknown> | null
  semanticScene(offset?: number, limit?: number): SemanticScene<string>
  dispose(): void
}>
