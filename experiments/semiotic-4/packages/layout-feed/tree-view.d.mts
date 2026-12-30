import type { NodeLabelOptions } from "./index.mjs"
import type { LayoutPerspective } from "./author-view.mjs"
import type { SolverAnimation, TransitionHandle, TransitionOptionsForMount } from "./solver-mounts.mjs"
import type { SemanticEvidence, SemanticScene } from "@semiotic-experiment/host-core/core/semantic.js"
import type { TreemapNode } from "./treemap-view.mjs"
import type { ChartFrameHandle, ChartFrameOptions, ChartFrameRequest, TitleRequest } from "./chart-frame.mjs"

export type TreeLayout = "tree" | "cluster"
export interface TreeRequest extends ChartFrameRequest {
  /**
   * The plot's width and height: 600 × 400 unless the request states one, or
   * a sparkline's 120 × 24. The layout is found in its own 600 × 400 space and
   * fitted to the plot, preserving circular geometry in radial mode.
   */
  plot?: { width: number; height: number }
  /** Draw names where they fit. All names remain in the accessible table. */
  nodeLabels?: boolean
  colorByDepth?: boolean
  /** A radial layout keeps equal scale on both axes. */
  orientation?: "vertical" | "horizontal" | "radial"
  edgeStyle?: "line" | "curve"
  /** Placement in the reference tree before projection. */
  branchPlacement?: "shortest-horizontal" | "centered"
  nodes?: TreemapNode[]
  data?: TreemapNode | TreemapNode[]
  title?: TitleRequest
  description?: string
  perspective?: LayoutPerspective
  animation?: SolverAnimation
  layout?: TreeLayout
}
export interface TreeEvidence extends SemanticEvidence {
  layout: TreeLayout
}
export interface TreeScene extends SemanticScene<string> {
  evidence: TreeEvidence
}
export function mountTree(container: HTMLElement, request?: TreeRequest, options?: NodeLabelOptions<TreemapNode> & ChartFrameOptions & TransitionOptionsForMount & { source?: string | URL | WebAssembly.Module | BufferSource }): Promise<Omit<ChartFrameHandle<NonNullable<TreeRequest["data"]>>, "reset"> & TransitionHandle & {
  setPerspective(perspective?: LayoutPerspective): void
  /** Replace the data whole. Resolves with the new layout report; a refused replacement rejects and changes nothing. */
  reset(data?: NonNullable<TreeRequest["data"]>): Promise<Record<string, unknown> | null>
  push(nodes: TreemapNode | TreemapNode[]): Record<string, unknown> | null
  /** Leaf IDs under each drawn hierarchy mark, in the current source revision. */
  contributorFrame(): { sourceRevision: number; marks: { id: string; members: string[] }[] }
  snapshot(): Record<string, unknown> | null
  semanticScene(offset?: number, limit?: number): TreeScene
  dispose(): void
}>
