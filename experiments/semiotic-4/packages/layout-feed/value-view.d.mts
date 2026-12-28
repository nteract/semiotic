import type { PlotRequest, Paint } from "./author-view.mjs"

/** A named number format, or a function that writes the number. */
export type ValueFormat = "number" | "currency" | "percent" | "compact" | "duration" | ((value: number) => string)
export type ValueLevel = "success" | "warning" | "danger" | "info" | "neutral"
export type ValueDirection = "higher-is-better" | "lower-is-better" | "neutral"
export interface ValueThreshold {
  /** The lowest value of this zone. Use `-Infinity` for everything below the next one. */
  at: number
  /** Colors the number with the theme's status color of this level. */
  level: ValueLevel
  /** A hex color to use in place of the level's. */
  color?: `#${string}`
  /** Added to the reading in words, as in `slow`. */
  label?: string
}
export interface ValueOptions {
  animation?: PlotRequest<ValueRow>["animation"]
  /** The number to read. Null or undefined means there is no reading. */
  value: number | null | undefined
  /** What the number measures. It names the chart and heads the plot. */
  label?: string
  /** A second, smaller line under the label. */
  caption?: string
  /** The default is `number`. `percent` multiplies by 100 and `duration` reads milliseconds. */
  format?: ValueFormat
  /** A BCP 47 tag for the named formats. The default is `en-US`. */
  locale?: string
  /** An ISO 4217 code for `currency`. The default is `USD`. */
  currency?: string
  /** The most fraction digits, from 0 to 20. */
  precision?: number
  prefix?: string
  suffix?: string
  /** Written after the number and used to head its column, as in `req/s`. */
  unit?: string
  /** An earlier or other value. The change from it is drawn under the number. */
  comparison?: { value: number; label?: string; format?: ValueFormat; direction?: ValueDirection }
  /** The change to show, in place of the value less the comparison. */
  delta?: number
  /** The default is `format`. */
  deltaFormat?: ValueFormat
  /** Also write the change as a share of the comparison. The default is true. */
  showDeltaPercent?: boolean
  /** Which way is better. A change is colored, and called better or worse, only when this says so. The default is `neutral`. */
  direction?: ValueDirection
  /** A goal. The share of it reached is written under the change. */
  target?: { value: number; label?: string; format?: ValueFormat }
  /** A bar from `min`, 0 by default, to `max`, the target by default. Past `max` its last eighth takes the danger color. A target inside the span is ticked. */
  meter?: boolean | { max?: number; min?: number }
  /** Zones in increasing order of `at`. The highest one at or below the value colors it. */
  thresholds?: readonly ValueThreshold[]
  /** The default is `start`. */
  align?: "start" | "center" | "end"
  description?: string
}
interface Line { text: string; paint: Paint }
interface Meter { filled: number; over: boolean; paint: Paint; goal?: number }
/** What the plot draws and lists. Every word is already written, so rows from a later view can replace these. */
export type ValueRow =
  | { id: "value"; label: string; words: string; value: number; text: string; paint: Paint; change?: Line; meter?: Meter }
  | { id: "comparison"; label: string; words: string; value: number; text: string; paint: Paint }
  | { id: "target"; label: string; words: string; value: number; text: string; meter?: Meter }
export interface ValueReading {
  value: number
  /** The number as it is drawn, with its prefix, suffix and unit. */
  shown: string
  level: ValueLevel
  /** What the number is painted with: a theme role or the threshold's own color. */
  paint: Paint
  delta: number | null
  /** The signed change as it is drawn, or null without one. */
  deltaShown: string | null
  deltaPercent: string | null
  /** Whether the change is the better way. Neutral unless a direction was stated. */
  sentiment: "positive" | "negative" | "neutral"
  /** The share of the target reached, or null without a target or with a target of zero. */
  progress: number | null
  /** The whole reading in one sentence, as in `Revenue: $1.2M, up $200K (20%) from last quarter`. */
  sentence: string
}
export interface ValueView {
  mount: "mountPlot"
  kind: "plot"
  /** Null when there is no value. */
  reading: ValueReading | null
  /** `data` is always present: pass a later view's rows to `reset`. */
  request: PlotRequest<ValueRow> & { data: readonly ValueRow[] }
}
/**
 * One number with its unit, comparison, target and thresholds, as a plot
 * request. When the number changes, build a new view and pass its
 * `request.data` to the mounted chart's `replace`.
 */
export function valueView(options: ValueOptions): ValueView
