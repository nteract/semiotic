import type { AnimatedEngineOptions, AnimationController, AnimationSpec } from "./index.mjs"

import type { SemanticScene } from "@semiotic-experiment/host-core/core/semantic.js"

export interface TimeRow { id: string; time: number; value?: number | null; category?: string | null }
interface Plot { width: number; height: number }
export interface TimeRequest { chart: "waterfall"; capacity: number; plot: Plot; data?: TimeRow[]; animation?: AnimationSpec
  initialValue?: number; gap?: number; positiveColor?: string; negativeColor?: string }
export interface TimeMark { type: "rect"; id: string; x: number; y: number; width: number; height: number; baseline: number; cumEnd: number; delta: number; fill: string }
export interface TimeScene {
  chart: TimeRequest["chart"]; revision: number; capacity: number; plot: Plot
  xDomain: [number,number] | null; yDomain: [number,number]; baseline: number
  rows: TimeRow[]; marks: TimeMark[]
}
export function createTimeChart(request: TimeRequest, options?: AnimatedEngineOptions<TimeScene>): Promise<{
  readonly animation?: AnimationController
  readonly presentationError: unknown
  push(rows: TimeRow | TimeRow[]): TimeScene
  semanticScene(offset?: number, limit?: number): SemanticScene<string>
  snapshot(): TimeScene
  dispose(): void
}>
