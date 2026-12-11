/**
 * Hover runs: which hover started a run of hovers, and which ones continue it.
 *
 * Moving the pointer across a chart produces a run of hover targets. A
 * consumer that animates a tooltip or a hover marker in usually wants that
 * motion once, when the run starts, and stillness after: the next target, or
 * the same one after a brief gap between marks, should simply be there.
 *
 * Semiotic animates nothing here. It tags each hover so the consumer's CSS or
 * hover callback can tell the two apart.
 */
import type { HoverData } from "../realtime/types"

/**
 * A hover's place in its run. `"first"`: the hover that started the run, for
 * as long as it stays on that target. `"continuing"`: every later target, and
 * any hover that resumes within the grace period after the last one ended.
 */
export type HoverRun = "first" | "continuing"

/** Milliseconds without a hover after which the next one starts a new run. */
export const HOVER_RUN_GRACE_MS = 300

export interface HoverRunTracker {
  /** A hover on `target` at `now`: returns its place in the run. */
  enter(target: unknown, now: number): HoverRun
  /** The hover ended at `now`. */
  leave(now: number): void
}

export function createHoverRunTracker(grace = HOVER_RUN_GRACE_MS): HoverRunTracker {
  let hovering = false
  let target: unknown
  let run: HoverRun = "first"
  let endedAt = -Infinity
  return {
    enter(next, now) {
      if (!hovering) {
        hovering = true
        run = now - endedAt <= grace ? "continuing" : "first"
      } else if (next !== target) {
        run = "continuing"
      }
      target = next
      return run
    },
    leave(now) {
      if (!hovering) return
      hovering = false
      endedAt = now
    }
  }
}

/**
 * What a hover is on, as a value that stays the same while the pointer moves
 * within one target. A multi-series hover follows the pointer, so its target
 * is the x it snapped to; any other hover sits on its mark.
 */
export function hoverTargetKey(hover: HoverData): string {
  return hover.allSeries ? `x|${hover.xPx ?? hover.x}` : `${hover.x}|${hover.y}`
}
