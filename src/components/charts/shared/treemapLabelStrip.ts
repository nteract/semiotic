import { resolveNetworkPerspective, type NetworkPerspective } from "../../stream/networkPerspective"
import type { HierarchyStrip } from "../../stream/networkTypes"

/**
 * The treemap's parent-label strip, on the container edge nearest the viewer:
 * the top when flat, the bottom under a perspective whose far rows sit higher
 * on screen, so the labels stay in front of the blocks they name.
 */
export function treemapLabelStrip(
  perspective: NetworkPerspective | null | undefined,
  strip: HierarchyStrip | undefined
): { paddingTop?: HierarchyStrip; paddingBottom?: HierarchyStrip } {
  if (strip == null) return {}
  const resolved = resolveNetworkPerspective(perspective)
  return resolved && resolved.linear[3] > 0 ? { paddingBottom: strip } : { paddingTop: strip }
}
