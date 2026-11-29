import { useCallback, useRef, useState } from "react"
import type { Datum } from "../../charts/shared/datumTypes"
import type { PhysicsBodyState } from "./PhysicsKernel"
import { bodiesToAnnotationAnchors, type PhysicsAnnotationAnchorNode } from "./physicsAnnotationContext"

/** Publish moving annotation anchors at most ten times a second. */
export function usePhysicsAnnotationAnchors(annotations: readonly Datum[] | undefined) {
  const [anchors, setAnchors] = useState<PhysicsAnnotationAnchorNode[]>([])
  const lastUpdate = useRef(0)
  const enabled = annotations?.some(a => a.pointId != null || a.bodyId != null || a.anchor === "latest")
  const sync = useCallback((bodies: readonly PhysicsBodyState[], camera: { x: number; y: number }, now: number) => {
    if (!enabled || now - lastUpdate.current < 100) return
    lastUpdate.current = now
    const next = bodiesToAnnotationAnchors(bodies)
    for (const point of next) {
      point.x += camera.x
      point.y += camera.y
    }
    setAnchors(prev => prev.length === next.length && prev.every((point, i) =>
      point.pointId === next[i].pointId &&
      Math.round(point.x) === Math.round(next[i].x) &&
      Math.round(point.y) === Math.round(next[i].y)
    ) ? prev : next)
  }, [enabled])
  return [anchors, sync] as const
}
