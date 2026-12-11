import type { AnimatedEngineOptions } from "./index.mjs"
import type { CountFrame, CountRequest, createCountChart } from "./count.mjs"
import type { SemanticScene } from "./dist/semantic.js"
import type { Intent, IntentReceipt } from "./dist/intent.js"
import type { ChartFit, ChartFrameHandle, ChartFrameOptions, ChartFrameRequest } from "./chart-frame.mjs"

export type * from "./chart-frame.mjs"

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
/**
 * What a histogram, heatmap or waterfall draws around its plot. Rust decides
 * the margins: an axis set to false is not drawn and takes none, and a label
 * is the title of the axis it names. `legend` lists a histogram's categories
 * above its plot unless it is false; a chart with no categories has none.
 */
export interface RectFurniture extends Pick<ChartFrameRequest, "legend" | "mode" | "inline"> {
  /** Whether each axis is drawn. Its ticks stand where its bins are, so it takes none of its own. */
  axes?: boolean | { x?: boolean; y?: boolean }
  labels?: { xLabel?: string; yLabel?: string }
}
/**
 * The handle members a rect chart shares with every other mount: `state`,
 * `subscribe`, `select`, `setTheme`, `setAnswerAnnotations` and
 * `annotationScene`.
 */
export type RectHandle = Omit<ChartFrameHandle<never>, "reset" | "intent" | "sizes"> & {
  /** The plot's box and what the request or its mode left out. Its marks are rectangles its owner sizes, so it names no radius or stroke. */
  readonly sizes: Omit<ChartFit, "used" | "crowded"> & { used: Record<string, never>; crowded: [] }
}
/** Present when the request stated an intent: what each aim chose or why it chose nothing. */
export interface RectIntentReport {
  readonly intent?: IntentReceipt
}
export interface CountViewOptions extends Pick<AnimatedEngineOptions<CountFrame>,
  "source" | "animation" | "animationSource" | "onAnimation" | "onAnimationError">,
  Pick<ChartFrameOptions, "tooltip" | "onChange" | "annotations"> {
  /** The rect presentation module, when it is not fetched from this package's `dist/rect-view.wasm`. */
  renderer?: "canvas" | "svg"
  viewSource?: AnimatedEngineOptions<CountFrame>["source"]
  plot?: { width: number; height: number }
  title?: string
  description?: string
}
export function mountCountChart(container: HTMLElement,
  request: CountRequest & RectLook & RectIntent & RectFurniture & { categoryLayout?: "stacked" | "grouped" }, options?: CountViewOptions):
  Promise<Awaited<ReturnType<typeof createCountChart>> & RectIntentReport & RectHandle & { semanticScene(offset?: number, limit?: number): SemanticScene<string> }>
