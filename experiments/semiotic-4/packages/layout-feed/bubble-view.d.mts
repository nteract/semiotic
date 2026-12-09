import type { SemanticScene } from "./dist/semantic.js"
import type { ChartFrameHandle, ChartFrameOptions, ChartFrameRequest } from "./chart-frame.mjs"

export interface BubbleRow {
  id: string
  x: number
  y: number
  size: number
}
export interface BubbleRequest extends ChartFrameRequest {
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
export function mountBubble(container: HTMLElement, request?: BubbleRequest, options?: ChartFrameOptions & { source?: string | URL | WebAssembly.Module | BufferSource }): Promise<Omit<ChartFrameHandle<NonNullable<BubbleRequest["data"]>>, "reset"> & {
  /** Replace the data whole. The view, its table and the reader's place in it are kept. */
  reset(data: NonNullable<BubbleRequest["data"]>): BubbleSnapshot
  push(input: BubbleRow | BubbleRow[] | { rows: BubbleRow[]; maxRadius?: number }): BubbleSnapshot
  snapshot(): BubbleSnapshot
  semanticScene(offset?: number, limit?: number): SemanticScene<string>
  dispose(): void
}>
