"use client"
import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react"
import { useReducedMotion } from "./stream/useMediaPreferences"

/** How a container swaps one body for another. */
export interface ContentSwapOptions {
  /** Milliseconds the old content takes to leave, and the new to arrive. @default 150 */
  duration?: number
  /** CSS easing of both halves. @default "ease-out" */
  easing?: string
}

/** `true` for the defaults, or the timing of the swap. */
export type ContentSwapProp = boolean | ContentSwapOptions

const useClientLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect

/**
 * Swap content in two steps: the old content leaves fully, then the new
 * content arrives. While `contentKey` differs from the content on screen, the
 * old content is held and faded out with the Web Animations API; when it has
 * gone, the current content takes its place and fades in.
 *
 * A key that changes again before the old content has left is not queued:
 * the latest content is the one that arrives. Reduced motion, a zero
 * duration and a host without `Element.animate` swap at once.
 */
export function ContentSwapBody({ children, contentKey, swap }: {
  children: ReactNode
  contentKey: string
  swap: ContentSwapProp
}) {
  const ref = useRef<HTMLDivElement | null>(null)
  const reducedMotion = useReducedMotion()
  const options = typeof swap === "object" ? swap : undefined
  const duration = options?.duration ?? 150
  const easing = options?.easing ?? "ease-out"
  const animated = !reducedMotion && Number.isFinite(duration) && duration > 0

  const [shownKey, setShownKey] = useState(contentKey)
  // With nothing to animate, the content on screen is always the current one.
  if (!animated && shownKey !== contentKey) setShownKey(contentKey)
  const leaving = animated && shownKey !== contentKey

  const held = useRef(children)
  const latestKey = useRef(contentKey)
  useClientLayoutEffect(() => {
    latestKey.current = contentKey
    if (!leaving) held.current = children
  }, [contentKey, children, leaving])

  useClientLayoutEffect(() => {
    if (!leaving) return
    const element = ref.current
    if (!element || typeof element.animate !== "function") {
      setShownKey(latestKey.current)
      return
    }
    let leave: Animation
    try {
      leave = element.animate([{ opacity: 1 }, { opacity: 0 }], { duration, easing, fill: "forwards" })
    } catch {
      // A browser can reject a timing string. Keep the chart available.
      setShownKey(latestKey.current)
      return
    }
    leave.onfinish = () => setShownKey(latestKey.current)
    // Cancelled when the swap completes or is called off: the arrival below
    // takes over in the same commit, so the old opacity never shows.
    return () => {
      leave.onfinish = null
      leave.cancel()
    }
  }, [leaving, duration, easing])

  const arrived = useRef(shownKey)
  useClientLayoutEffect(() => {
    if (arrived.current === shownKey) return
    arrived.current = shownKey
    const element = ref.current
    if (!animated || !element || typeof element.animate !== "function") return
    try {
      const arrive = element.animate([{ opacity: 0 }, { opacity: 1 }], { duration, easing })
      return () => arrive.cancel()
    } catch {
      // The incoming content is already visible at its natural opacity.
    }
  }, [shownKey, animated, duration, easing])

  return (
    <div
      ref={ref}
      className="semiotic-chart-swap"
      data-semiotic-content-swap={leaving ? "leaving" : "settled"}
      style={{ flex: "1 1 auto", minWidth: 0, height: "100%", display: "flex", alignItems: "center", justifyContent: "center" }}
    >
      <Fragment key={shownKey}>{leaving ? held.current : children}</Fragment>
    </div>
  )
}
