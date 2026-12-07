import type { SemanticScene } from "./dist/semantic.js"

export interface QuadrantRow {
  id: string
  x: number
  y: number
}
export interface QuadrantRequest {
  plot?: { width: number; height: number }
  data?: { rows: QuadrantRow[]; threshold?: [number, number] }
  title?: string
  description?: string
  animation?: false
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
}
export interface QuadrantSnapshot {
  chart: "quadrant"
  width: number
  height: number
  sourceRevision: number
  threshold: [number, number] | null
  rows: QuadrantRow[]
  regions: QuadrantRegion[]
  marks: QuadrantMark[]
}
export function mountQuadrant(container: HTMLElement, request?: QuadrantRequest, options?: { source?: string | URL | WebAssembly.Module | BufferSource }): Promise<{
  push(input: QuadrantRow | QuadrantRow[] | { rows: QuadrantRow[]; threshold?: [number, number] }): QuadrantSnapshot
  snapshot(): QuadrantSnapshot
  semanticScene(offset?: number, limit?: number): SemanticScene<string>
  dispose(): void
}>
