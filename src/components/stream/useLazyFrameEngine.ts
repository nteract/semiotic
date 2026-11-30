import { useEffect, useRef } from "react"
import { isServerEnvironment } from "./isServerEnvironment"
import { loadFrameModule } from "./loadFrameModule"
import type { LazyEngine } from "./lazyEngine"

/**
 * Load an on-demand engine while a frame wants it, then ask the frame to
 * recompute and repaint. Returns a ref that is true while the engine is still
 * missing, so the frame can keep its previous scene (or a blank intro) until
 * motion is available.
 */
export function useLazyFrameEngine<T>(
  wanted: boolean,
  engine: LazyEngine<T>,
  description: string,
  onReady: () => void
): { readonly current: boolean } {
  const pendingRef = useRef(false)
  const failedRef = useRef(false)
  if (!wanted) failedRef.current = false
  pendingRef.current = wanted && !isServerEnvironment && !failedRef.current && !engine.get()
  const onReadyRef = useRef(onReady)
  onReadyRef.current = onReady

  useEffect(() => {
    // A preload can finish after render but before this effect. Resume any
    // render that observed a missing engine, even if load() is now cached.
    if (!pendingRef.current) return undefined
    const resume = () => {
      pendingRef.current = false
      onReadyRef.current()
    }
    return loadFrameModule(engine.load, resume, description, () => {
      // A failed load must not leave the chart frozen or its intro blank.
      failedRef.current = true
      resume()
    })
  }, [wanted, engine, description])

  return pendingRef
}
