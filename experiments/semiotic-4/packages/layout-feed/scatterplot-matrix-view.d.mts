import type { SemanticScene } from "./dist/semantic.js"
import type { ChartFrameHandle, ChartFrameOptions, ChartFrameRequest } from "./chart-frame.mjs"

export interface ScatterplotMatrixRow {
  id: string
  values: number[]
}
export interface ScatterplotMatrixRequest extends ChartFrameRequest {
  plot?: { width: number; height: number }
  data: { series: string[]; rows?: ScatterplotMatrixRow[] }
  title?: string
  description?: string
  animation?: false
}
export interface ScatterplotMatrixRegion {
  role: string
  key: string[]
  x: number
  y: number
  width: number
  height: number
}
export interface ScatterplotMatrixMark {
  role: string
  key: string[]
  id: string
  x: number
  y: number
  radius: number
  column: string
  row: string
  sourceId: string
  xValue: number
  yValue: number
}
export interface ScatterplotMatrixSnapshot {
  chart: "scatterplot-matrix"
  width: number
  height: number
  sourceRevision: number
  series: string[]
  rows: ScatterplotMatrixRow[]
  regions: ScatterplotMatrixRegion[]
  marks: ScatterplotMatrixMark[]
}
export function mountScatterplotMatrix(container: HTMLElement, request: ScatterplotMatrixRequest, options?: ChartFrameOptions & { source?: string | URL | WebAssembly.Module | BufferSource }): Promise<Omit<ChartFrameHandle<ScatterplotMatrixRequest["data"]>, "reset"> & {
  /** Replace the data whole. The view, its table and the reader's place in it are kept. */
  reset(data: ScatterplotMatrixRequest["data"]): ScatterplotMatrixSnapshot
  push(input: ScatterplotMatrixRow | ScatterplotMatrixRow[] | { rows?: ScatterplotMatrixRow[]; series?: string[] }): ScatterplotMatrixSnapshot
  snapshot(): ScatterplotMatrixSnapshot
  contributorFrame(): { sourceRevision: number; marks: { id: string; members: string[] }[] }
  semanticScene(offset?: number, limit?: number): SemanticScene<string>
  dispose(): void
}>
