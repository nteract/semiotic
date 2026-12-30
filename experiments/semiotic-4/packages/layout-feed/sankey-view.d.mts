import type { NodeLabelOptions } from "./index.mjs"
import type { LayoutPerspective } from "./author-view.mjs"
import type { FlowAnimation, TransitionHandle, TransitionOptionsForMount } from "./solver-mounts.mjs"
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
type Endpoint = "none" | "source" | "target" | "either"
type EdgeStyleBy = Endpoint | { pending?: Endpoint; projected?: Endpoint }
export interface SankeyRequest extends ChartFrameRequest {
  /**
   * The flow fills the stated plot, or takes the layout's natural size.
   * Vertical layouts exchange the natural width and height.
   */
  plot?: { width: number; height: number }
  /** Enable the circular solver. Excess returns get matched stubs. In vertical plots top and bottom become left and right. */
  routing?: { side?: "top" | "bottom" | "both"; maxFullLinks?: number; minValue?: number; gap?: number; nodeFlowHeight?: number; sides?: Record<string, "top" | "bottom"> }
  /** Draw names where they fit. All names remain in the accessible table. */
  nodeLabels?: boolean
  orientation?: "horizontal" | "vertical"
  /** Align inferred columns. Omit when supplying explicit layers. */
  nodeAlign?: "left" | "right" | "center" | "justify"
  edgeColorBy?: "source" | "target" | "gradient"
  /** Inherit state styling without reclassifying the flow. Defaults to "none". Source wins ties. */
  edgeStyleBy?: EdgeStyleBy
  /** Follow a node's animated texture opacity without changing the flow's own data state. Defaults to "none". */
  edgePulseBy?: Endpoint
  nodes?: SankeyNode[]
  edges?: SankeyEdge[]
  data?: SankeyNode[] | { nodes?: SankeyNode[], edges?: SankeyEdge[] }
  title?: TitleRequest
  description?: string
  perspective?: LayoutPerspective
  animation?: FlowAnimation
}
export function mountSankey(container: HTMLElement, request?: SankeyRequest, options?: NodeLabelOptions<SankeyNode> & ChartFrameOptions & TransitionOptionsForMount<FlowAnimation> & { source?: string | URL | WebAssembly.Module | BufferSource }): Promise<Omit<ChartFrameHandle<NonNullable<SankeyRequest["data"]>>, "reset"> & TransitionHandle & {
  setPerspective(perspective?: LayoutPerspective): void
  /** Change the state styling in place. */
  setEdgeStyleBy(value: EdgeStyleBy): void
  /** Choose which endpoint's texture pulse a flow follows, without restarting the animation. */
  setEdgePulseBy(value: NonNullable<SankeyRequest["edgePulseBy"]>): void
  /** Replace the data whole. Resolves with the new layout report; a refused replacement rejects and changes nothing. */
  reset(data?: NonNullable<SankeyRequest["data"]>): Promise<Record<string, unknown> | null>
  push(input: SankeyNode | SankeyNode[] | { nodes?: SankeyNode[], edges?: SankeyEdge[] }): Record<string, unknown> | null
  snapshot(): Record<string, unknown> | null
  semanticScene(offset?: number, limit?: number): SemanticScene<string>
  /** Directed transfer IDs incident to each displayed node or belonging to a link. */
  contributorFrame(): { sourceRevision: number; marks: { id: string; members: string[] }[] }
  dispose(): void
}>
