import type { AnimatedEngineOptions, AnimationController, AnimationSpec } from "./index.mjs"

export interface TimeRow { id: string; time: number; value?: number | null; category?: string | null }
interface Plot { width: number; height: number }
export type TimeRequest = { animation?: AnimationSpec; capacity: number; plot: Plot; data?: TimeRow[] } & (
  { chart: "waterfall"; initialValue?: number; gap?: number; positiveColor?: string; negativeColor?: string } |
  { chart: "swarm"; radius?: number; opacity?: number; fill?: string; colors?: Record<string, string> }
)
export type TimeMark =
  | { type: "rect"; id: string; x: number; y: number; width: number; height: number; baseline: number; cumEnd: number; delta: number; fill: string }
  | { type: "point"; id: string; x: number; y: number; r: number; opacity: number; fill: string }
export interface TimeScene {
  chart: TimeRequest["chart"]; revision: number; capacity: number; plot: Plot
  xDomain: [number,number] | null; yDomain: [number,number] | null; baseline: number | null
  rows: TimeRow[]; marks: TimeMark[]
}
export function createTimeChart(request: TimeRequest, options?: AnimatedEngineOptions<TimeScene>): Promise<{
  readonly animation?: AnimationController
  readonly presentationError: unknown
  push(rows: TimeRow | TimeRow[]): TimeScene
  snapshot(): TimeScene
  dispose(): void
}>
