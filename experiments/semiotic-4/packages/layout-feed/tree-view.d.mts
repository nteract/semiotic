import type { SemanticEvidence, SemanticScene } from "@semiotic-experiment/host-core/core/semantic.js"
import type { TreemapNode } from "./treemap-view.mjs"
import type { ChartFrameHandle, ChartFrameOptions, ChartFrameRequest, TitleRequest } from "./chart-frame.mjs"

export type TreeLayout = "tree" | "cluster"
export interface TreeRequest extends ChartFrameRequest {
  /**
   * The plot's width and height: 600 × 400 unless the request states one, or
   * a sparkline's 120 × 24. The layout is found in its own 600 × 400 space and
   * stretched along each axis to fill the plot.
   */
  plot?: { width: number; height: number }
  nodes?: TreemapNode[]
  data?: TreemapNode | TreemapNode[]
  title?: TitleRequest
  description?: string
  animation?: false
  layout?: TreeLayout
}
export interface TreeEvidence extends SemanticEvidence {
  layout: TreeLayout
}
export interface TreeScene extends SemanticScene<string> {
  evidence: TreeEvidence
}
export function mountTree(container: HTMLElement, request?: TreeRequest, options?: ChartFrameOptions & { source?: string | URL | WebAssembly.Module | BufferSource }): Promise<Omit<ChartFrameHandle<NonNullable<TreeRequest["data"]>>, "reset"> & {
  /** Replace the data whole. Resolves with the new layout report; a refused replacement rejects and changes nothing. */
  reset(data?: NonNullable<TreeRequest["data"]>): Promise<Record<string, unknown> | null>
  push(nodes: TreemapNode | TreemapNode[]): Record<string, unknown> | null
  /** Leaf IDs under each drawn hierarchy mark, in the current source revision. */
  contributorFrame(): { sourceRevision: number; marks: { id: string; members: string[] }[] }
  snapshot(): Record<string, unknown> | null
  semanticScene(offset?: number, limit?: number): TreeScene
  dispose(): void
}>
