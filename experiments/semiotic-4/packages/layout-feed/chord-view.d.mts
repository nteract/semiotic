import type { SemanticScene } from "./dist/semantic.js"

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
export interface ChordRequest {
  nodes?: ChordNode[]
  edges?: ChordEdge[]
  data?: ChordNode[] | { nodes?: ChordNode[], edges?: ChordEdge[] }
  title?: string
  description?: string
  animation?: false
}
export function mountChord(container: HTMLElement, request?: ChordRequest, options?: { source?: string | URL | WebAssembly.Module | BufferSource }): Promise<{
  push(input: ChordNode | ChordNode[] | { nodes?: ChordNode[], edges?: ChordEdge[] }): Record<string, unknown> | null
  snapshot(): Record<string, unknown> | null
  semanticScene(offset?: number, limit?: number): SemanticScene<string>
  relations(id: string): { sourceRevision: number; id: string; status: "answered" | "not-found";
    relations: Array<{ id: string; source: string; target: string; value?: number }> }
  dispose(): void
}>
