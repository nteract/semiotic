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
  nodes?: TreemapNode[]
  data?: TreemapNode | TreemapNode[]
  title?: TitleRequest
  description?: string
  animation?: false
}
export function mountCirclePack(container: HTMLElement, request?: CirclePackRequest, options?: ChartFrameOptions & { source?: string | URL | WebAssembly.Module | BufferSource }): Promise<Omit<ChartFrameHandle<NonNullable<CirclePackRequest["data"]>>, "reset"> & {
  /** Replace the data whole. Resolves with the new layout report; a refused replacement rejects and changes nothing. */
  reset(data?: NonNullable<CirclePackRequest["data"]>): Promise<Record<string, unknown> | null>
  push(nodes: TreemapNode | TreemapNode[]): Record<string, unknown> | null
  /** Leaf IDs under each drawn hierarchy mark, in the current source revision. */
  contributorFrame(): { sourceRevision: number; marks: { id: string; members: string[] }[] }
  snapshot(): Record<string, unknown> | null
  semanticScene(offset?: number, limit?: number): SemanticScene<string>
  dispose(): void
}>
