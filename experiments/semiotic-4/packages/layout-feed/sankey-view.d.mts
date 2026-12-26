import type { SemanticScene } from "@semiotic-experiment/host-core/core/semantic.js"
import type { ChartFrameHandle, ChartFrameOptions, ChartFrameRequest, TitleRequest } from "./chart-frame.mjs"

export interface SankeyNode {
  id: string
  label?: string
  group?: string
  layer?: number
}
export interface SankeyEdge {
  id: string
  source: string
  target: string
  value: number
}
export interface SankeyRequest extends ChartFrameRequest {
  /**
   * The plot's width and height: 600 × 400 unless the request states one, or
   * a sparkline's 120 × 24. The layout is found in its own 600 × 400 space and
   * stretched along each axis to fill the plot.
   */
  plot?: { width: number; height: number }
  /** Enable the circular solver. Excess return links get matched stubs. */
  routing?: { side?: "top" | "bottom" | "both"; maxFullLinks?: number; minValue?: number; gap?: number; nodeFlowHeight?: number; sides?: Record<string, "top" | "bottom"> }
  nodes?: SankeyNode[]
  edges?: SankeyEdge[]
  data?: SankeyNode[] | { nodes?: SankeyNode[], edges?: SankeyEdge[] }
  title?: TitleRequest
  description?: string
  animation?: false
}
export function mountSankey(container: HTMLElement, request?: SankeyRequest, options?: ChartFrameOptions & { source?: string | URL | WebAssembly.Module | BufferSource }): Promise<Omit<ChartFrameHandle<NonNullable<SankeyRequest["data"]>>, "reset"> & {
  /** Replace the data whole. Resolves with the new layout report; a refused replacement rejects and changes nothing. */
  reset(data?: NonNullable<SankeyRequest["data"]>): Promise<Record<string, unknown> | null>
  push(input: SankeyNode | SankeyNode[] | { nodes?: SankeyNode[], edges?: SankeyEdge[] }): Record<string, unknown> | null
  snapshot(): Record<string, unknown> | null
  semanticScene(offset?: number, limit?: number): SemanticScene<string>
  /** Directed transfer IDs incident to each displayed node or belonging to a link. */
  contributorFrame(): { sourceRevision: number; marks: { id: string; members: string[] }[] }
  dispose(): void
}>
