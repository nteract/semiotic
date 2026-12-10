/**
 * A ready-made intro schedule: one eased front crosses the plot and each mark
 * makes its move as the front arrives.
 *
 * Kept apart from `introPlan`, which loads only with the transition engines:
 * this is public API, and a chart that never imports it should not carry it.
 */
import type { Easing, IntroSchedule } from "./pipelineTransitionUtils"

const usable = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && value >= 0

/** How `frontSchedule` times an intro. */
export interface FrontScheduleOptions {
  /** Milliseconds the front takes to cross the plot. Defaults to the intro's duration. */
  duration?: number
  /** How the front advances. Use a curve that rises as it crosses the plot. @default "ease-out" */
  easing?: Easing
  /** Milliseconds each mark's own move takes once the front reaches it. @default 200 */
  markDuration?: number
  /** Easing of each mark's move. Defaults to the chart's. */
  markEasing?: Easing
}

/** The raw progress at which a rising easing first reaches `value`. */
function inverseEasing(value: number, easing: Easing): number {
  if (!(value > 0)) return 0
  const target = Math.min(1, value)
  if (easing === "linear") return target
  if (typeof easing !== "function") return 1 - Math.cbrt(1 - target)
  let low = 0
  let high = 1
  for (let i = 0; i < 30; i++) {
    const middle = (low + high) / 2
    if (easing(middle) < target) low = middle
    else high = middle
  }
  return high
}

/**
 * An intro schedule in which one eased front crosses the plot and each mark
 * makes one move as the front reaches it.
 *
 * A line or area is uncovered by the front itself: it runs for the whole
 * crossing on the front's easing. Every other mark waits until the front
 * reaches its position, then takes `markDuration`.
 */
export function frontSchedule(options: FrontScheduleOptions = {}): IntroSchedule {
  const { easing = "ease-out", markDuration = 200, markEasing } = options
  return (marks, context) => {
    const crossing = usable(options.duration) ? options.duration : context.duration
    const span = usable(markDuration) ? markDuration : 200
    return marks.map((mark) => {
      if (mark.type === "line" || mark.type === "area") {
        return { delay: 0, duration: crossing, easing }
      }
      // Lines are uncovered across the plot's width, so marks follow the
      // same pixels; an order with no axis falls back to the mark's place.
      const extent = context.order === "x" ? context.width : context.order === "y" ? context.height : 0
      const place = extent > 0 ? (context.order === "x" ? mark.x : mark.y) / extent : mark.u
      return {
        delay: inverseEasing(place, easing) * crossing,
        duration: span,
        ...(markEasing !== undefined && { easing: markEasing })
      }
    })
  }
}
