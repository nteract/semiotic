import type { NodeLabelOptions } from "./index.mjs"
import type { LayoutPerspective } from "./author-view.mjs"
import type { FlowAnimation, TransitionHandle, TransitionOptionsForMount } from "./solver-mounts.mjs"
import type { SemanticScene } from "@semiotic-experiment/host-core/core/semantic.js"
import type { ChartFrameHandle, ChartFrameOptions, ChartFrameRequest, TitleRequest } from "./chart-frame.mjs"

export interface ChordNode {
  id: string
  label?: string
  value?: number
  group?: string
}
export interface ChordEdge {
  id: string
  source: string
  target: string
  value?: number
}
export interface ChordRequest extends ChartFrameRequest {
  /**
   * The plot's width and height: 600 × 400 unless the request states one, or
   * a sparkline's 120 × 24. The layout is found in its own 600 × 400 space,
   * scaled by one factor to fit the plot and centred, so a circle stays round.
   */
  plot?: { width: number; height: number }
  /** Draw names where they fit. All names remain in the accessible table. */
  nodeLabels?: boolean
  /** Positive gap in radians per group. All gaps together must be less than a turn. */
  padAngle?: number
  /** Ring thickness in layout units, between zero and the outer radius of 165, exclusive. */
  groupWidth?: number
  nodes?: ChordNode[]
  edges?: ChordEdge[]
  data?: ChordNode[] | { nodes?: ChordNode[], edges?: ChordEdge[] }
  title?: TitleRequest
  description?: string
  perspective?: LayoutPerspective
  animation?: FlowAnimation
}
export function mountChord(container: HTMLElement, request?: ChordRequest, options?: NodeLabelOptions<ChordNode> & ChartFrameOptions & TransitionOptionsForMount<FlowAnimation> & { source?: string | URL | WebAssembly.Module | BufferSource }): Promise<Omit<ChartFrameHandle<NonNullable<ChordRequest["data"]>>, "reset"> & TransitionHandle & {
  setPerspective(perspective?: LayoutPerspective): void
  /** Replace the data whole. Resolves with the new layout report; a refused replacement rejects and changes nothing. */
  reset(data?: NonNullable<ChordRequest["data"]>): Promise<Record<string, unknown> | null>
  push(input: ChordNode | ChordNode[] | { nodes?: ChordNode[], edges?: ChordEdge[] }): Record<string, unknown> | null
  snapshot(): Record<string, unknown> | null
  semanticScene(offset?: number, limit?: number): SemanticScene<string>
  /** Directed transfer IDs incident to each displayed node or belonging to a link. */
  contributorFrame(): { sourceRevision: number; marks: { id: string; members: string[] }[] }
  relations(id: string): { sourceRevision: number; id: string; status: "answered" | "not-found";
    relations: Array<{ id: string; source: string; target: string; value?: number }> }
  dispose(): void
}>
