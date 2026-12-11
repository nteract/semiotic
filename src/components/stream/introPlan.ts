/**
 * Intro choreography shared by the transition engines: how far along its own
 * intro each mark is, and where each mark sits in the stagger order.
 *
 * Loaded only with the engines, which are on-demand chunks. Keep its runtime
 * imports to `computeEasing` and modules no chart loads eagerly: a bundler
 * hoists whatever a lazy chunk takes from a shared module into the eager
 * bundle of every chart.
 */
import {
  computeEasing,
  type EasingMode,
  type IntroMark,
  type IntroOrder,
  type IntroSchedule,
  type ResolvedIntro
} from "./pipelineTransitionUtils"
import { resolveTravelDuration } from "./travelDuration"
import type { IntroPlot } from "./pipelineTransitionTypes"

/** What an intro's duration comes from. */
export interface IntroDuration {
  /** The duration the intro starts from, in ms. */
  duration: number
  /** That duration, when a travel scale chose it and the store must adopt it. */
  travelled?: number
}

/**
 * The duration an intro starts from: its own; else what the travel scale
 * gives the plot's extent along the intro's order, which is how far an intro
 * travels; else the transition's.
 */
export function introDuration(intro: ResolvedIntro, order: IntroOrder, plot: IntroPlot): IntroDuration {
  const transition = plot.transition
  if (intro.duration !== undefined) return { duration: intro.duration }
  const fallback = transition?.duration ?? 300
  if (!transition?.travelDuration) return { duration: fallback }
  const duration = resolveTravelDuration(
    transition.travelDuration, order === "y" ? plot.height : plot.width, fallback
  )
  return { duration, travelled: duration }
}

/**
 * Eased progress of one mark.
 *
 * `u` is the mark's place in the order (0 first, 1 last) and `stagger` the
 * share of the intro over which starts are spread: the mark starts at
 * `u * stagger` and takes the remaining `1 - stagger` of the duration. With
 * `stagger = 0.4 / 1.4` this is `ease(t * 1.4 - u * 0.4)`.
 */
export function introProgress(
  rawT: number,
  u: number,
  stagger: number,
  easing?: EasingMode
): number {
  if (!(stagger > 0)) return computeEasing(rawT, easing)
  const local = (rawT - u * stagger) / (1 - stagger)
  return computeEasing(local <= 0 ? 0 : local >= 1 ? 1 : local, easing)
}

/**
 * When a mark makes its intro move. `start` and `span` are shares of the
 * intro, written by `planIntroTimings`; a mark without them runs for the
 * whole intro on the chart's easing.
 */
export interface IntroTimed {
  /** The mark's place in the order, 0 (first) to 1 (last). */
  u?: number
  /** Share of the intro at which the mark starts. */
  start?: number
  /** Share of the intro the mark's move takes. */
  span?: number
  /** The mark's own easing. */
  ease?: EasingMode
  /** What a schedule is told about the mark. Dropped once it has run. */
  mark?: IntroMark
}

/** Eased progress of one mark that may carry its own start, span and easing. */
export function timedProgress(rawT: number, timed: IntroTimed | undefined, easing?: EasingMode): number {
  const span = timed?.span
  if (span === undefined) return computeEasing(rawT, easing)
  const start = timed!.start ?? 0
  // A mark with no span lands the moment its start arrives.
  const local = span > 0 ? (rawT - start) / span : rawT >= start ? 1 : 0
  return computeEasing(local <= 0 ? 0 : local >= 1 ? 1 : local, timed!.ease ?? easing)
}

/** What `planIntroTimings` needs from the intro and the plot. */
export interface IntroTimingPlan {
  stagger: number
  schedule?: IntroSchedule
  /** What `u` follows. */
  order: IntroOrder
  width: number
  height: number
}

const usable = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && value >= 0

/**
 * Give every mark its start and span. A schedule times each mark in
 * milliseconds and the intro lasts until the last one lands; otherwise a
 * stagger spreads the starts along `u`.
 *
 * Returns the intro's duration and whether any mark has its own progress.
 */
export function planIntroTimings(
  entries: IntroTimed[],
  plan: IntroTimingPlan,
  duration: number
): { duration: number; staged: boolean } {
  const { schedule, stagger } = plan
  if (schedule) {
    const scheduled = entries.filter((entry) => entry.mark)
    const marks = scheduled.map((entry, index) => {
      const mark = entry.mark!
      mark.index = index
      entry.mark = undefined
      return mark
    })
    const timings = marks.length > 0
      ? schedule(marks, { duration, order: plan.order, width: plan.width, height: plan.height })
      : []
    if (!Array.isArray(timings)) {
      if (process.env.NODE_ENV !== "production") {
        console.warn("[Semiotic] An intro schedule must return an array of timings; ignoring it.")
      }
      return { duration, staged: false }
    }
    let end = 0
    let timed = false
    for (let i = 0; i < scheduled.length; i++) {
      const timing = timings[i]
      if (!timing || !usable(timing.delay) || !usable(timing.duration)) continue
      timed = true
      end = Math.max(end, timing.delay + timing.duration)
    }
    // No usable timing: the marks move together over the configured duration.
    if (!timed) return { duration, staged: false }
    for (let i = 0; i < scheduled.length; i++) {
      const timing = timings[i]
      if (!timing || !usable(timing.delay) || !usable(timing.duration)) continue
      const entry = scheduled[i]
      entry.start = end > 0 ? timing.delay / end : 0
      entry.span = end > 0 ? timing.duration / end : 0
      if (timing.easing !== undefined) entry.ease = timing.easing
    }
    return { duration: end, staged: true }
  }
  if (!(stagger > 0)) return { duration, staged: false }
  for (const entry of entries) {
    entry.start = (entry.u ?? 0) * stagger
    entry.span = 1 - stagger
  }
  return { duration, staged: true }
}

/**
 * Scale order values to 0–1 across their extent, in place. Marks that share a
 * position share a delay, so a stacked column moves as one. Non-finite values
 * and a zero extent become 0.
 */
export function orderFractions(values: number[]): number[] {
  let min = Infinity
  let max = -Infinity
  for (const value of values) {
    if (!Number.isFinite(value)) continue
    if (value < min) min = value
    if (value > max) max = value
  }
  const span = max - min
  for (let i = 0; i < values.length; i++) {
    const value = values[i]
    values[i] = span > 0 && Number.isFinite(value) ? (value - min) / span : 0
  }
  return values
}
