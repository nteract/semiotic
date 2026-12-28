import type { SolverAnimation, TransitionHandle, TransitionOptionsForMount } from "./solver-mounts.mjs"
import type { SemanticScene } from "@semiotic-experiment/host-core/core/semantic.js"
import type { ChartFrameHandle, ChartFrameOptions, ChartFrameRequest, TitleRequest } from "./chart-frame.mjs"

/** Leave `open` and `close` off every row to draw each interval from `low` to `high` as a range. */
export interface CandlestickRow {
  id: string
  x: number
  open?: number
  high: number
  low: number
  close?: number
}
export interface CandleFrame {
  rows: CandlestickRow[]
  /** Maximum body width in plot pixels. Omit for low-high ranges. */
  bodyWidth?: number
}
export interface CandlestickRequest extends ChartFrameRequest {
  plot?: { width: number; height: number }
  data?: CandleFrame
  title?: TitleRequest
  description?: string
  animation?: SolverAnimation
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
  open?: number
  high: number
  low: number
  close?: number
}
export interface CandlestickSnapshot {
  chart: "candlestick"
  width: number
  height: number
  sourceRevision: number
  rows: CandlestickRow[]
  bodyWidth?: number
  marks: CandlestickMark[]
}
export function mountCandlestick(container: HTMLElement, request?: CandlestickRequest, options?: ChartFrameOptions & TransitionOptionsForMount & { source?: string | URL | WebAssembly.Module | BufferSource }): Promise<Omit<ChartFrameHandle<NonNullable<CandlestickRequest["data"]>>, "reset"> & TransitionHandle & {
  /** Replace the data whole. The view, its table and the reader's place in it are kept. */
  reset(data: NonNullable<CandlestickRequest["data"]>): CandlestickSnapshot
  push(input: CandlestickRow | CandlestickRow[] | CandleFrame): CandlestickSnapshot
  snapshot(): CandlestickSnapshot
  semanticScene(offset?: number, limit?: number): SemanticScene<string>
  dispose(): void
}>
