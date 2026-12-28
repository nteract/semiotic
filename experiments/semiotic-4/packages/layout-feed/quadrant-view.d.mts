import type { SolverAnimation, TransitionHandle, TransitionOptionsForMount } from "./solver-mounts.mjs"
import type { SemanticScene } from "@semiotic-experiment/host-core/core/semantic.js"
import type { ChartFrameHandle, ChartFrameOptions, ChartFrameRequest, LegendRequest, TitleRequest } from "./chart-frame.mjs"

export interface QuadrantRow {
  id: string
  x: number
  y: number
  /** Colors the point and gives it a legend entry. Every row has one, or none does. */
  category?: string
}
/** What each region is called. A name its region has no room for is left off the plot and stays in the readings. */
export interface QuadrantLabels {
  topLeft?: string
  topRight?: string
  bottomLeft?: string
  bottomRight?: string
}
export interface QuadrantData {
  rows: QuadrantRow[]
  threshold?: [number, number]
  /** Reserve this many plot pixels around point centers, less than half the shorter side. */
  pointRadius?: number
  quadrants?: QuadrantLabels
  /** Draw the lines where the regions meet. By default they are drawn when the points have categories, which leaves the regions untinted. */
  centerLines?: boolean
}
export interface QuadrantRequest extends ChartFrameRequest {
  /**
   * `{ interaction: "highlight" }` brings a category forward without
   * filtering its peers. `{ interaction: "filter" }` takes a category out of
   * the drawing, which is solved again from the points that are left.
   */
  legend?: boolean | LegendRequest
  plot?: { width: number; height: number }
  data?: QuadrantData
  title?: TitleRequest
  description?: string
  animation?: SolverAnimation
}
export interface QuadrantRegion {
  role: string
  key: string[]
  x: number
  y: number
  width: number
  height: number
}
export interface QuadrantMark {
  role: string
  key: string[]
  id: string
  x: number
  y: number
  radius: number
  sourceX: number
  sourceY: number
  category?: string
}
export interface QuadrantSnapshot {
  chart: "quadrant"
  width: number
  height: number
  sourceRevision: number
  threshold: [number, number] | null
  /** Reserve this many plot pixels around point centers, less than half the shorter side. */
  pointRadius?: number
  quadrants?: QuadrantLabels
  centerLines?: boolean
  rows: QuadrantRow[]
  regions: QuadrantRegion[]
  marks: QuadrantMark[]
}
export function mountQuadrant(container: HTMLElement, request?: QuadrantRequest, options?: ChartFrameOptions & TransitionOptionsForMount & { source?: string | URL | WebAssembly.Module | BufferSource }): Promise<Omit<ChartFrameHandle<NonNullable<QuadrantRequest["data"]>>, "reset"> & TransitionHandle & {
  /** Replace the data whole. The view, its table and the reader's place in it are kept. */
  reset(data: NonNullable<QuadrantRequest["data"]>): QuadrantSnapshot
  push(input: QuadrantRow | QuadrantRow[] | QuadrantData): QuadrantSnapshot
  snapshot(): QuadrantSnapshot
  semanticScene(offset?: number, limit?: number): SemanticScene<string>
  /**
   * With a legend that filters: hide exactly these categories, or none. Hiding
   * every category is refused. Returns the names now hidden, which
   * `state().hidden` also reports.
   */
  hide?(names: readonly string[] | ReadonlySet<string> | null): string[]
  dispose(): void
}>
