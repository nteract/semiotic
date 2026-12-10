/**
 * Reports how each of a frame's transitions ended.
 *
 * A store starts a new `ActiveTransition` object for every transition and
 * clears it when the last frame lands, so following that one field across
 * frames is enough to tell a finished transition from a replaced one.
 */
import type { ActiveTransition } from "./pipelineTransitionUtils"

/** How a transition ended. */
export interface TransitionEndEvent {
  /**
   * `"done"`: every mark reached its final state. `"interrupted"`: a replayed
   * intro, a resize or a cancellation took over before it finished. New data
   * does not interrupt: a frame holds it until the running transition lands.
   */
  reason: "done" | "interrupted"
  /** True when the transition was the chart's intro. */
  intro: boolean
}

export type OnTransitionEnd = (event: TransitionEndEvent) => void

/** The part of a pipeline store that runs transitions. */
interface TransitionRunner {
  activeTransition: ActiveTransition | null
  advanceTransition(now: number): boolean
}

/**
 * Advance a store's transition and report any that ended.
 *
 * `tracked` holds the transition followed on the last frame. One that is
 * gone or replaced before this frame's advance never reached its last frame;
 * one the advance cleared did.
 */
export function advanceAndReport(
  store: TransitionRunner,
  now: number,
  tracked: { current: ActiveTransition | null },
  notify: OnTransitionEnd | undefined
): boolean {
  const before = store.activeTransition
  const last = tracked.current
  if (last && last !== before) notify?.({ reason: "interrupted", intro: !!last.intro })
  const animating = store.advanceTransition(now)
  tracked.current = store.activeTransition
  if (before && !tracked.current) notify?.({ reason: "done", intro: !!before.intro })
  return animating
}
