import type { SemanticScene } from "./dist/semantic.js"

export interface BubbleRow {
  id: string
  x: number
  y: number
  size: number
}
export interface BubbleRequest {
  plot?: { width: number; height: number }
  data?: { rows: BubbleRow[]; maxRadius?: number }
  title?: string
  description?: string
  animation?: false
}
export interface BubbleMark {
  role: string
  key: string[]
  id: string
  x: number
  y: number
  radius: number
  size: number
}
export interface BubbleSnapshot {
  chart: "bubble"
  width: number
  height: number
  sourceRevision: number
  rows: BubbleRow[]
  marks: BubbleMark[]
}
export function mountBubble(container: HTMLElement, request?: BubbleRequest, options?: { source?: string | URL | WebAssembly.Module | BufferSource }): Promise<{
  push(input: BubbleRow | BubbleRow[] | { rows: BubbleRow[]; maxRadius?: number }): BubbleSnapshot
  snapshot(): BubbleSnapshot
  semanticScene(offset?: number, limit?: number): SemanticScene<string>
  dispose(): void
}>
