import type { SemanticScene } from "./dist/semantic.js"
import type { TreemapNode } from "./treemap-view.mjs"

export interface CirclePackRequest {
  nodes?: TreemapNode[]
  data?: TreemapNode | TreemapNode[]
  title?: string
  description?: string
  animation?: false
}
export function mountCirclePack(container: HTMLElement, request?: CirclePackRequest, options?: { source?: string | URL | WebAssembly.Module | BufferSource }): Promise<{
  push(nodes: TreemapNode | TreemapNode[]): Record<string, unknown> | null
  snapshot(): Record<string, unknown> | null
  semanticScene(offset?: number, limit?: number): SemanticScene<string>
  dispose(): void
}>
