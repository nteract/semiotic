import { useCallback, useRef, useState, type Dispatch, type SetStateAction } from "react"
import type { HoverData } from "../realtime/types"
import { createHoverRunTracker, hoverTargetKey, type HoverRunTracker } from "./hoverRun"

/**
 * A frame's hover state, with every hover tagged by its place in the run
 * before it is stored. The tag is on the same object the frame hands to
 * `customHoverBehavior`, so the callback and the overlay agree.
 */
export function useHoverRunState(
  clock: () => number
): [HoverData | null, Dispatch<SetStateAction<HoverData | null>>] {
  const [hoverPoint, setHoverState] = useState<HoverData | null>(null)
  const trackerRef = useRef<HoverRunTracker | null>(null)
  const clockRef = useRef(clock)
  clockRef.current = clock
  const setHoverPoint = useCallback<Dispatch<SetStateAction<HoverData | null>>>((next) => {
    const tracker = (trackerRef.current ??= createHoverRunTracker())
    if (typeof next !== "function") {
      if (next) next.hoverRun = tracker.enter(hoverTargetKey(next), clockRef.current())
      else tracker.leave(clockRef.current())
    }
    setHoverState(next)
  }, [])
  return [hoverPoint, setHoverPoint]
}
