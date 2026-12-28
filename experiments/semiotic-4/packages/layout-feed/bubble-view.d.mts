import type { SolverAnimation, TransitionHandle, TransitionOptionsForMount } from "./solver-mounts.mjs"
import type { SemanticScene } from "@semiotic-experiment/host-core/core/semantic.js"
import type { ChartFrameHandle, ChartFrameOptions, ChartFrameRequest, LegendRequest, TitleRequest } from "./chart-frame.mjs"

export interface BubbleRow {
  id: string
  x: number
  y: number
  size: number
  /** Colors the point and gives it a legend entry. Every row has one, or none does. */
  category?: string
}
export interface BubbleRequest extends ChartFrameRequest {
  /**
   * `{ interaction: "highlight" }` brings a category forward without
   * filtering its peers. `{ interaction: "filter" }` takes a category out of
   * the drawing, which is solved again from the points that are left.
   */
  legend?: boolean | LegendRequest
  plot?: { width: number; height: number }
  data?: { rows: BubbleRow[]; maxRadius?: number }
  title?: TitleRequest
  description?: string
  animation?: SolverAnimation
}
export interface BubbleMark {
  role: string
  key: string[]
  id: string
  x: number
  y: number
  radius: number
  size: number
  category?: string
}
export interface BubbleSnapshot {
  chart: "bubble"
  width: number
  height: number
  sourceRevision: number
  rows: BubbleRow[]
  marks: BubbleMark[]
}
export function mountBubble(container: HTMLElement, request?: BubbleRequest, options?: ChartFrameOptions & TransitionOptionsForMount & { source?: string | URL | WebAssembly.Module | BufferSource }): Promise<Omit<ChartFrameHandle<NonNullable<BubbleRequest["data"]>>, "reset"> & TransitionHandle & {
  /** Replace the data whole. The view, its table and the reader's place in it are kept. */
  reset(data: NonNullable<BubbleRequest["data"]>): BubbleSnapshot
  push(input: BubbleRow | BubbleRow[] | { rows: BubbleRow[]; maxRadius?: number }): BubbleSnapshot
  snapshot(): BubbleSnapshot
  semanticScene(offset?: number, limit?: number): SemanticScene<string>
  /**
   * With a legend that filters: hide exactly these categories, or none. Hiding
   * every category is refused. Returns the names now hidden, which
   * `state().hidden` also reports.
   */
  hide?(names: readonly string[] | ReadonlySet<string> | null): string[]
  dispose(): void
}>
