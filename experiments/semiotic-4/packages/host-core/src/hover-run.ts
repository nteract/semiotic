/**
 * A hover's place in its run. `"first"`: the hover that started the run, for
 * as long as it stays on that target. `"continuing"`: every later target, and
 * a hover that resumes within the grace period after the last one ended.
 *
 * Moving a pointer or a keyboard cursor across a chart shows a run of
 * readings. A page that animates a tooltip in usually wants that motion once,
 * when the run starts, and stillness after. The chart animates nothing here:
 * it tags each hover so a stylesheet or a listener can tell the two apart.
 */
export type HoverRun = "first" | "continuing"

/** Milliseconds without a hover after which the next one starts a new run. */
export const HOVER_RUN_GRACE_MS = 300

const clock = () => globalThis.performance?.now() ?? Date.now()

/** Follow one run of hovers. `now` is a monotonic clock in milliseconds. */
export function hoverRunTracker(now: () => number = clock, grace = HOVER_RUN_GRACE_MS) {
  let hovering = false
  let target: unknown
  let run: HoverRun = "first"
  let endedAt = -Infinity
  return {
    /** A hover on `next`: returns its place in the run. */
    enter(next: unknown): HoverRun {
      if (!hovering) {
        hovering = true
        run = now() - endedAt <= grace ? "continuing" : "first"
      } else if (next !== target) run = "continuing"
      target = next
      return run
    },
    /** The hover ended. */
    leave() {
      if (!hovering) return
      hovering = false
      target = undefined
      endedAt = now()
    }
  }
}
