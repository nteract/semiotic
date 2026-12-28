import type { SolverAnimation, TransitionHandle, TransitionOptionsForMount } from "./solver-mounts.mjs"
import type { SemanticScene } from "@semiotic-experiment/host-core/core/semantic.js"
import type { ChartFrameHandle, ChartFrameOptions, ChartFrameRequest, TitleRequest } from "./chart-frame.mjs"

export interface RadarRow {
  id: string
  values: number[]
}
export interface RadarRequest extends ChartFrameRequest {
  /** `{ interaction: "highlight" }` keeps every row plotted and brings the chosen one forward from the legend. */
  legend?: boolean | { interaction?: "highlight"; draw?: boolean }
  plot?: { width: number; height: number }
  data: { series: string[]; rows?: RadarRow[] }
  title?: TitleRequest
  description?: string
  animation?: SolverAnimation
}
export interface RadarAxis {
  role: string
  key: string[]
  points: number[][]
}
export interface RadarMark {
  role: string
  key: string[]
  id: string
  points: number[][]
  x: number
  y: number
  width: number
  height: number
  values: number[]
}
export interface RadarSnapshot {
  chart: "radar"
  width: number
  height: number
  sourceRevision: number
  series: string[]
  rows: RadarRow[]
  axes: RadarAxis[]
  marks: RadarMark[]
}
export function mountRadar(container: HTMLElement, request: RadarRequest, options?: ChartFrameOptions & TransitionOptionsForMount & { source?: string | URL | WebAssembly.Module | BufferSource }): Promise<Omit<ChartFrameHandle<RadarRequest["data"]>, "reset"> & TransitionHandle & {
  /** Replace the data whole. The view, its table and the reader's place in it are kept. */
  reset(data: RadarRequest["data"]): RadarSnapshot
  push(input: RadarRow | RadarRow[] | { rows?: RadarRow[]; series?: string[] }): RadarSnapshot
  snapshot(): RadarSnapshot
  semanticScene(offset?: number, limit?: number): SemanticScene<string>
  dispose(): void
}>
