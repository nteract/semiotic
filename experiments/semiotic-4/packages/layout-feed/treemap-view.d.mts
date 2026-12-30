import type { NodeLabelOptions } from "./index.mjs"
import type { CountViewOptions } from "./count-view.mjs"
import type { AnimationSpec, AnimationController } from "./index.mjs"
import type { SemanticScene } from "@semiotic-experiment/host-core/core/semantic.js"
import type { ChartFrameHandle, ChartFrameRequest, TitleRequest } from "./chart-frame.mjs"

/** Stateless, finite comparison in the resolved plot. A zero budget keeps the base plans. */
export interface TreemapTiling {
  mode: "adaptive"
  order?: "free" | "strips"
  searchBudget?: number
  continuity?: "off"
}
export type TreemapGoals = Partial<Record<"leaveRoom" | "balanceShapes" | "keepGroupsTogether" | "keepOrder", boolean | number>>
/** Direct author and createNetworkChart requests own their scoring viewport. */
export type TreemapFamilyRequest = {
  kind: "treemap"
  nodes: TreemapNode[]
  intent?: ChartFrameRequest["intent"]
  goals?: TreemapGoals
  tiling?: TreemapTiling & { viewport?: { width: number; height: number } }
}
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
  /** Use the plot for scoring. Adaptive updates swap the geometry atomically. */
  tiling?: TreemapTiling
  goals?: TreemapGoals
  /** Draw names where they fit. All names remain in the accessible table. */
  nodeLabels?: boolean
  colorByDepth?: boolean
  nodes?: TreemapNode[]
  data?: TreemapNode | TreemapNode[]
  title?: TitleRequest
  description?: string
  animation?: AnimationSpec
}
export function mountTreemap(container: HTMLElement, request?: TreemapRequest, options?: NodeLabelOptions<TreemapNode> & Omit<CountViewOptions, "plot" | "title" | "description" | "format">): Promise<Omit<ChartFrameHandle<TreemapNode | TreemapNode[]>, "reset"> & {
  readonly animation?: AnimationController
  readonly presentationError: unknown
  push(nodes: TreemapNode | TreemapNode[]): Record<string, unknown> | null
  /** Replace the hierarchy whole. Resolves with the new layout report; a refused one rejects and changes nothing. */
  reset(data?: TreemapNode | TreemapNode[]): Promise<Record<string, unknown> | null>
  /** Leaf IDs under each drawn hierarchy mark, in the current source revision. */
  contributorFrame(): { sourceRevision: number; marks: { id: string; members: string[] }[] }
  snapshot(): Record<string, unknown> | null
  semanticScene(offset?: number, limit?: number): SemanticScene<string>
  dispose(): void
}>
