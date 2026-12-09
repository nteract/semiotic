import type { SemanticScene } from "./dist/semantic.js"
import type { ChartFrameHandle, ChartFrameOptions, ChartFrameRequest } from "./chart-frame.mjs"

export interface CandlestickRow {
  id: string
  x: number
  open: number
  high: number
  low: number
  close: number
}
export interface CandlestickRequest extends ChartFrameRequest {
  plot?: { width: number; height: number }
  data?: { rows: CandlestickRow[] }
  title?: string
  description?: string
  animation?: false
}
export interface CandlestickMark {
  role: string
  key: string[]
  id: string
  x: number
  y: number
  width: number
  height: number
  mid: number
  wickY0: number
  wickY1: number
  open: number
  high: number
  low: number
  close: number
}
export interface CandlestickSnapshot {
  chart: "candlestick"
  width: number
  height: number
  sourceRevision: number
  rows: CandlestickRow[]
  marks: CandlestickMark[]
}
export function mountCandlestick(container: HTMLElement, request?: CandlestickRequest, options?: ChartFrameOptions & { source?: string | URL | WebAssembly.Module | BufferSource }): Promise<Omit<ChartFrameHandle<NonNullable<CandlestickRequest["data"]>>, "reset"> & {
  /** Replace the data whole. The view, its table and the reader's place in it are kept. */
  reset(data: NonNullable<CandlestickRequest["data"]>): CandlestickSnapshot
  push(input: CandlestickRow | CandlestickRow[] | { rows: CandlestickRow[] }): CandlestickSnapshot
  snapshot(): CandlestickSnapshot
  semanticScene(offset?: number, limit?: number): SemanticScene<string>
  dispose(): void
}>
