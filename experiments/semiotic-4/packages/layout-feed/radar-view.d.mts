import type { SemanticScene } from "./dist/semantic.js"

export interface RadarRow {
  id: string
  values: number[]
}
export interface RadarRequest {
  plot?: { width: number; height: number }
  data?: { series: string[]; rows: RadarRow[] }
  title?: string
  description?: string
  animation?: false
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
export function mountRadar(container: HTMLElement, request?: RadarRequest, options?: { source?: string | URL | WebAssembly.Module | BufferSource }): Promise<{
  push(input: RadarRow | RadarRow[] | { rows?: RadarRow[]; series?: string[] }): RadarSnapshot
  snapshot(): RadarSnapshot
  semanticScene(offset?: number, limit?: number): SemanticScene<string>
  dispose(): void
}>
