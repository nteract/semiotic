import { useEffect, useRef } from "react"
import type { TickMotion, TickPaint, TickScale, TickState } from "./tickTransition"
import type { AxisTick } from "./xyAxisTicks"

export function tickKey(tick: AxisTick) {
  const value = tick.dataValue ?? tick.value
  return typeof value === "string" ? "s" + value : +value
}

/** Retain the last committed tick selection across a change of scale.
 * The interpolator itself comes from the optional transition chunk. */
export function useMovingTicks<T extends AxisTick>(
  ticks: T[], scale: TickScale | undefined, motion: TickMotion
): (T & TickPaint)[] {
  const last = useRef<(TickState<T> & { progress?: number }) | null>(null)
  const prior = useRef<TickState<T> | null>(null)
  const from = last.current?.scale === scale ? prior.current : last.current
  const progress = motion?.progress
  const painted = motion && from && scale
    ? motion.tween(from, { ticks, scale }, motion.progress) : ticks
  useEffect(() => {
    prior.current = motion ? from : null
    // Record the painted frame for interruptions. A prop-only render can
    // present new tickValues on the old scale before the scheduler runs.
    if (scale !== last.current?.scale || progress !== last.current?.progress)
      last.current = scale ? { ticks: painted, scale, progress } : null
  })
  return painted
}
