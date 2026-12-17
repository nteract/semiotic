import { heatmapBandIndex, heatmapBandTicks } from "./heatmapBandTicks"
import { lerp } from "./pipelineTransitionUtils"
import type { AxisTick } from "./xyAxisTicks"
import type { ActiveTransition } from "./pipelineTransitionUtils"

// Axis scales accept different subsets of the values that a tick can carry.
export type TickScale = {
  position(value: AxisTick["value"] | { valueOf(): number }): number | undefined
}["position"] & { bandwidth?: () => number }
export type TickState<T> = { ticks: (T & TickPaint)[]; scale: TickScale }
export type TickPaint = { opacity?: number; exiting?: boolean }

function project(scale: TickScale, tick: AxisTick) {
  const bands = heatmapBandTicks(scale)
  const key = tick.dataValue ?? tick.value
  const value = bands ? heatmapBandIndex(bands, key) : key
  const pixel = value == null ? undefined : scale(value)
  // A new category has no slot in the previous band scale. Logarithmic
  // scales can likewise be undefined on the other side of zero.
  return pixel != null && Number.isFinite(pixel)
    ? pixel + (scale.bandwidth?.() ?? 0) / 2 : tick.pixel
}

function identity(tick: AxisTick) {
  const key = tick.dataValue ?? tick.value
  return key instanceof Date ? +key : key
}

/** Join only the labels selected at layout time. Formatting and collision
 * selection must never depend on the intermediate pixels. */
export function tweenTicks<T extends AxisTick>(from: TickState<T>, to: TickState<T>, progress: number): (T & TickPaint)[] {
  const old = new Map(from.ticks.map(tick => [identity(tick), tick]))
  const fade = Math.min(1, Math.max(0, progress))
  const result: (T & TickPaint)[] = to.ticks.map(tick => {
    const key = identity(tick)
    const match = old.get(key)
    old.delete(key)
    const start = match?.pixel ?? project(from.scale, tick)
    const opacity = !match ? fade : match.opacity == null ? undefined : lerp(match.opacity, 1, fade)
    return { ...tick, pixel: lerp(start, tick.pixel, progress), opacity }
  })
  for (const tick of old.values()) {
    result.push({ ...tick, pixel: lerp(tick.pixel, project(to.scale, tick), progress), opacity: (tick.opacity ?? 1) * (1 - fade), exiting: true })
  }
  return result
}

/** Called by the lazy engines after applying the marks' easing exactly once. */
export function tickMotion(transition?: ActiveTransition | null) {
  if (!transition || transition.intro || !transition.duration) return
  return { tween: tweenTicks, progress: transition.progress ?? 0 }
}

export type TickMotion = ReturnType<typeof tickMotion>
