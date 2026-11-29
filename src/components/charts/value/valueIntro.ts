/**
 * How a BigNumber enters on first render.
 *
 * A value has one mark, so of the shared intro kinds it draws two: `"auto"`
 * counts up from zero to the value (also what `"grow"` and `"scale"` fall
 * back to), and `"fade"` (also `"reveal"`) shows the value at once and fades
 * the card in. `delay` holds either one back, so a row of tiles can enter one
 * after another. Reduced motion, server renders and the hydration render
 * show the final card.
 */
import type * as React from "react"
import { useEffect, useState } from "react"

type IntroSetting = boolean | string | { kind?: string; delay?: number; duration?: number } | undefined
type AnimateSetting = boolean | { duration?: number; intro?: IntroSetting } | undefined

export interface ValueIntro {
  /** Count up from zero on first render. */
  countUp: boolean
  /** Duration of the initial count-up, independent of update tweens. */
  duration?: number
  /** Still waiting out `delay`: show the starting state. */
  held: boolean
  /** Styles for the card while it fades in, or `undefined` for none. */
  style: React.CSSProperties | undefined
}

const finiteMs = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined

export function valueTweenDuration(duration?: number): number {
  return duration !== undefined && Number.isFinite(duration) ? Math.max(0, duration) : 300
}

function resolve(animate: AnimateSetting) {
  if (!animate) return null
  const setting = typeof animate === "object" ? animate.intro : undefined
  if (setting === false) return null
  const config = typeof setting === "object" && setting !== null ? setting : {}
  const kind = typeof setting === "string" ? setting : config.kind
  const duration = finiteMs(config.duration) ?? valueTweenDuration(typeof animate === "object" ? animate.duration : undefined)
  if (duration === 0) return null
  return { fade: kind === "fade" || kind === "reveal", delay: finiteMs(config.delay) ?? 0, duration }
}

export function useValueIntro(animate: AnimateSetting, still: boolean): ValueIntro {
  const intro = still ? null : resolve(animate)
  // A count-up with no delay starts at once; a fade needs one frame at
  // opacity 0 to transition from, and a delay holds either one back.
  const [phase, setPhase] = useState<"waiting" | "entering" | "done">(() =>
    intro && (intro.fade || intro.delay > 0) ? "waiting" : "done"
  )
  const delay = intro?.delay ?? 0
  const fade = intro?.fade ?? false
  const duration = intro?.duration ?? 0
  useEffect(() => {
    if (phase !== "waiting") return undefined
    // One frame at the start state, so a fade has something to transition from.
    const timer = setTimeout(() => setPhase("entering"), Math.max(delay, 16))
    return () => clearTimeout(timer)
  }, [phase, delay])
  useEffect(() => {
    if (phase !== "entering" || !fade) return undefined
    const timer = setTimeout(() => setPhase("done"), duration)
    return () => clearTimeout(timer)
  }, [phase, fade, duration])

  if (!intro || phase === "done") return { countUp: !!intro && !fade, duration, held: false, style: undefined }
  return {
    countUp: !fade,
    duration,
    held: phase === "waiting",
    style: fade
      ? { opacity: phase === "waiting" ? 0 : 1, transition: `opacity ${duration}ms ease-out` }
      : undefined
  }
}
