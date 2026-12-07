import type { SemanticScene } from "./dist/semantic.js"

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
export interface SankeyRequest {
  nodes?: SankeyNode[]
  edges?: SankeyEdge[]
  data?: SankeyNode[] | { nodes?: SankeyNode[], edges?: SankeyEdge[] }
  title?: string
  description?: string
  animation?: false
}
export function mountSankey(container: HTMLElement, request?: SankeyRequest, options?: { source?: string | URL | WebAssembly.Module | BufferSource }): Promise<{
  push(input: SankeyNode | SankeyNode[] | { nodes?: SankeyNode[], edges?: SankeyEdge[] }): Record<string, unknown> | null
  snapshot(): Record<string, unknown> | null
  semanticScene(offset?: number, limit?: number): SemanticScene<string>
  dispose(): void
}>
