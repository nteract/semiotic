import type { CountViewOptions } from "./count-view.mjs"
import type { AnimationSpec, AnimationController } from "./index.mjs"
import type { SemanticScene } from "./dist/semantic.js"

export interface TreemapNode {
  id: string
  parent?: string
  label?: string
  value?: number
  group?: string
  [field: string]: unknown
}
export interface TreemapRequest {
  nodes?: TreemapNode[]
  data?: TreemapNode | TreemapNode[]
  title?: string
  description?: string
  animation?: AnimationSpec
}
export function mountTreemap(container: HTMLElement, request?: TreemapRequest, options?: Omit<CountViewOptions, "plot" | "title" | "description">): Promise<{
  readonly animation?: AnimationController
  readonly presentationError: unknown
  push(nodes: TreemapNode | TreemapNode[]): Record<string, unknown> | null
  snapshot(): Record<string, unknown> | null
  semanticScene(offset?: number, limit?: number): SemanticScene<string>
  dispose(): void
}>
