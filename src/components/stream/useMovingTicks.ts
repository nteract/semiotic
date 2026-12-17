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
  const last = useRef<TickState<T> | null>(null)
  const prior = useRef<TickState<T> | null>(null)
  const from = last.current?.scale === scale ? prior.current : last.current
  useEffect(() => {
    prior.current = motion ? from : null
    // A prop update can render the new tickValues against the old scale
    // before the frame scheduler computes its replacement.
    if (scale !== last.current?.scale) last.current = scale ? { ticks, scale } : null
  }, [ticks, scale, motion, from])
  return motion && from && scale ? motion.tween(from, { ticks, scale }, motion.progress) : ticks
}
