import type { AnimatedEngineOptions } from "./index.mjs"
import type { CountFrame, CountRequest, createCountChart } from "./count.mjs"
import type { SemanticScene } from "./dist/semantic.js"
import type { Intent, IntentReceipt } from "./dist/intent.js"

export type * from "./dist/intent.js"

/**
 * How a histogram, heatmap or waterfall looks. Rust resolves both: a refused
 * theme or rule rejects the mount with an error named `ThemeError` that
 * carries `code`, `path` and `detail`. Without a theme a chart keeps its
 * built-in look.
 */
export interface RectLook {
  /** A theme object, or the name of a preset. */
  theme?: string | { [key: string]: unknown }
  /** Rules that may test a rectangle's `id`, `category`, `value` and `index`. */
  styleRules?: readonly { [key: string]: unknown }[]
}
/**
 * What the chart is for and which readings matter most. Rust reads it: a
 * malformed intent rejects the mount with the error a refused theme gets
 * (`ThemeError`), whose `error` is `invalidIntent` and whose `code`, `path`
 * and `detail` say what was wrong. A histogram with a category
 * field takes its layout from the first of `parts` (stacked) and `groups`
 * (grouped) in `priorities`, unless the request sets `categoryLayout`.
 */
export interface RectIntent {
  intent?: Intent
}
/** Present when the request stated an intent: what each aim chose or why it chose nothing. */
export interface RectIntentReport {
  readonly intent?: IntentReceipt
}
export interface CountViewOptions extends Pick<AnimatedEngineOptions<CountFrame>,
  "source" | "animation" | "animationSource" | "onAnimation" | "onAnimationError"> {
  /** The rect presentation module, when it is not fetched from this package's `dist/rect-view.wasm`. */
  renderer?: "canvas" | "svg"
  viewSource?: AnimatedEngineOptions<CountFrame>["source"]
  plot?: { width: number; height: number }
  title?: string
  description?: string
}
export function mountCountChart(container: HTMLElement,
  request: CountRequest & RectLook & RectIntent & { categoryLayout?: "stacked" | "grouped" }, options?: CountViewOptions):
  Promise<Awaited<ReturnType<typeof createCountChart>> & RectIntentReport & { semanticScene(offset?: number, limit?: number): SemanticScene<string> }>
