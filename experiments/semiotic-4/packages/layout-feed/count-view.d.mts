import type { AnimatedEngineOptions } from "./index.mjs"
import type { CountFrame, CountRequest, createCountChart } from "./count.mjs"
import type { SemanticScene } from "./dist/semantic.js"

export interface CountViewOptions extends Pick<AnimatedEngineOptions<CountFrame>,
  "source" | "animation" | "animationSource" | "onAnimation" | "onAnimationError"> {
  plot?: { width: number; height: number }
  title?: string
  description?: string
}
export function mountCountChart(container: HTMLElement, request: CountRequest, options?: CountViewOptions):
  Promise<Awaited<ReturnType<typeof createCountChart>> & { semanticScene(offset?: number, limit?: number): SemanticScene<string> }>
