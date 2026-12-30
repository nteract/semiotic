import type { CustomMark, Drawing, DrawingHandle, mountPlot, PlotRequest } from "./author-view.mjs"

export interface TrendSample {
  id: string
  x: number
  y: number
}
export interface TrendOptions<D extends TrendSample> {
  id: string
  label: string
  unit: string
  data: readonly D[]
  note: { id: string; text: string }
  plot?: { width: number; height: number }
  xLabel?: string
  symbol?(row: D, position: { x: number; y: number; small: boolean; annotated: boolean }): Drawing
}
export function trendView<D extends TrendSample>(
  options: TrendOptions<D>
): {
  id: string
  label: string
  members: string[]
  mark(box: { x: number; y: number; width: number; height: number }): CustomMark
  request(): PlotRequest<D>
  open(
    container: HTMLElement,
    parent: DrawingHandle<unknown>,
    options?: Parameters<typeof mountPlot>[2]
  ): Promise<{
    chart: DrawingHandle<readonly D[]>
    /** Dispose the detail and focus the original mark if its source is still current. */
    back(): boolean
  }>
}
