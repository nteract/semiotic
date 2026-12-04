import type { CountViewOptions } from "./count-view.mjs"
import type { AnimationSpec, AnimationController } from "./index.mjs"
import type { TimeScene } from "./time.mjs"
import type { SemanticScene } from "./dist/semantic.js"

export interface WaterfallRow { id?: string; step?: string | number; time?: number | Date; value?: number | null; category?: string; [field: string]: unknown }
export interface WaterfallRequest {
  x?: "time" | "step"
  xField?: string
  valueField?: string
  capacity?: number
  data?: WaterfallRow[]
  plot?: {width: number; height: number}
  title?: string
  description?: string
  initialValue?: number
  positiveColor?: string
  negativeColor?: string
  gap?: number
  connectors?: boolean
  animation?: AnimationSpec
}
export function mountWaterfall(container: HTMLElement, request?: WaterfallRequest, options?: Omit<CountViewOptions, "plot" | "title" | "description">): Promise<{
  readonly animation?: AnimationController
  readonly presentationError: unknown
  push(rows: WaterfallRow | WaterfallRow[]): TimeScene
  setConnectors(enabled: boolean): void
  snapshot(): TimeScene
  semanticScene(offset?: number, limit?: number): SemanticScene<string>
  dispose(): void
}>
