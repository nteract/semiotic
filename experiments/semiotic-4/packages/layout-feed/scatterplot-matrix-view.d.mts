import type { SemanticScene } from "./dist/semantic.js"

export interface ScatterplotMatrixRow {
  id: string
  values: number[]
}
export interface ScatterplotMatrixRequest {
  plot?: { width: number; height: number }
  data?: { series: string[]; rows: ScatterplotMatrixRow[] }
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
export function mountScatterplotMatrix(container: HTMLElement, request?: ScatterplotMatrixRequest, options?: { source?: string | URL | WebAssembly.Module | BufferSource }): Promise<{
  push(input: ScatterplotMatrixRow | ScatterplotMatrixRow[] | { rows?: ScatterplotMatrixRow[]; series?: string[] }): ScatterplotMatrixSnapshot
  snapshot(): ScatterplotMatrixSnapshot
  semanticScene(offset?: number, limit?: number): SemanticScene<string>
  dispose(): void
}>
