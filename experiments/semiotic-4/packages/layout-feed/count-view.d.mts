import type { AnimatedEngineOptions } from "./index.mjs"
import type { CountFrame, CountRequest, createCountChart } from "./count.mjs"
import type { SemanticScene } from "@semiotic-experiment/host-core/core/semantic.js"
import type { Intent, IntentReceipt } from "@semiotic-experiment/host-core/core/intent.js"
import type { AxisRequest, ChartFit, ChartFrameHandle, ChartFrameOptions, ChartFrameRequest, TitleRequest } from "./chart-frame.mjs"

import type { CurrencyUnit, TimeUnit } from "@semiotic-experiment/host-core/core/furniture-request.js"
export type { CurrencyUnit, TimeUnit } from "@semiotic-experiment/host-core/core/furniture-request.js"
export type * from "./chart-frame.mjs"

/** Time or currency on a numeric bin axis, currency on a sum or mean. */
export interface BinUnits {
  x?: TimeUnit | CurrencyUnit
  y?: TimeUnit | CurrencyUnit
  value?: CurrencyUnit
}

export type * from "@semiotic-experiment/host-core/core/intent.js"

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
/** One axis of a histogram, heatmap or waterfall. Its ticks stand where its bins are and its limits are its data's, so it takes neither. */
export type RectAxis = boolean | Pick<AxisRequest, "label" | "brush" | "draw">
/**
 * What a histogram, heatmap or waterfall draws around its plot. Rust decides
 * the margins: an axis set to false is not drawn and takes none, and a label
 * is the title of the axis it names. `legend` lists a histogram's categories
 * above its plot unless it is false; a chart with no categories has none, and
 * the legend takes no interaction.
 */
export interface RectFurniture extends Pick<ChartFrameRequest, "mode" | "inline"> {
  /**
   * Each axis: whether it is drawn, its label, and whether a reader can brush
   * it. An axis of bins is numeric, and a brush keeps its ends on the bins'
   * edges. A histogram brushes `x`, a heatmap `x` and `y`, a waterfall `y`,
   * and `x` as well when its steps are times.
   */
  axes?: boolean | { x?: RectAxis; y?: RectAxis }
  legend?: boolean
}
/**
 * The handle members a rect chart shares with every other mount: `state`,
 * `subscribe`, `select`, `brush`, `update`, `setAnswerAnnotations` and
 * `annotationScene`. `Settings` are the members its `update()` takes besides
 * the look.
 */
export type RectHandle<Settings = {}> = Omit<ChartFrameHandle<never, Settings>, "reset" | "intent" | "sizes"> & {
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
  /** Browser tick text from a raw coordinate, category or step name. Portable output uses units. */
  format?: { x?(value: number | string): string; y?(value: number | string): string }
  /** The rect presentation module, when it is not fetched from this package's `dist/rect-view.wasm`. */
  renderer?: "canvas" | "svg"
  viewSource?: AnimatedEngineOptions<CountFrame>["source"]
  plot?: { width: number; height: number }
  title?: TitleRequest
  description?: string
}
export function mountCountChart(container: HTMLElement,
  request: CountRequest & RectLook & RectIntent & RectFurniture & { units?: BinUnits; categoryLayout?: "stacked" | "grouped" }, options?: CountViewOptions):
  Promise<Awaited<ReturnType<typeof createCountChart>> & RectIntentReport & RectHandle & {
    semanticScene(offset?: number, limit?: number): SemanticScene<string>
  }>
