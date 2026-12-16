/**
 * Motion helpers and types shared by the root `semiotic` entry and
 * `semiotic/utils`: intro schedules, easing, travel-based duration, the
 * transition completion signal, hover runs, the SVG hover cursor and OKLab
 * color mixing. Everything here is pure; none of it pulls in a chart.
 */
export { frontSchedule } from "./stream/frontSchedule"
export { cubicBezier } from "./stream/cubicBezier"
export type { FrontScheduleOptions } from "./stream/frontSchedule"
export type {
  Easing,
  EasingFunction,
  IntroMark,
  IntroSchedule,
  IntroScheduleContext,
  IntroTiming
} from "./stream/pipelineTransitionUtils"

export { durationForTravel } from "./stream/travelDuration"
export type { DurationStep, TravelDuration } from "./stream/travelDuration"

export type { OnTransitionEnd, TransitionEndEvent } from "./stream/transitionEnd"

export { HOVER_RUN_GRACE_MS } from "./stream/hoverRun"
export type { HoverRun } from "./stream/hoverRun"
export type { HoverCursorContext, HoverCursorPip } from "./realtime/types"

export { mixOklab } from "./charts/shared/mixOklab"
export { shadeColor } from "./stream/colorShade"
