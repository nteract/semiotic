import type { SemanticEvidence, SemanticScene } from "./dist/semantic.js"
import type { TreemapNode } from "./treemap-view.mjs"

export type TreeLayout = "tree" | "cluster"
export interface TreeRequest {
  nodes?: TreemapNode[]
  data?: TreemapNode | TreemapNode[]
  title?: string
  description?: string
  animation?: false
  layout?: TreeLayout
}
export interface TreeEvidence extends SemanticEvidence {
  layout: TreeLayout
}
export interface TreeScene extends SemanticScene<string> {
  evidence: TreeEvidence
}
export function mountTree(container: HTMLElement, request?: TreeRequest, options?: { source?: string | URL | WebAssembly.Module | BufferSource }): Promise<{
  push(nodes: TreemapNode | TreemapNode[]): Record<string, unknown> | null
  snapshot(): Record<string, unknown> | null
  semanticScene(offset?: number, limit?: number): TreeScene
  dispose(): void
}>
