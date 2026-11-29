import { quadtree as d3Quadtree, type Quadtree } from "d3-quadtree"
import type { NetworkCircleNode, NetworkSceneNode } from "./networkTypes"

/** Below this many circles a linear scan is as fast as an index. */
const QUADTREE_THRESHOLD = 500

/**
 * Build the circle-node spatial index for hit testing. The quadtree is only
 * built when the scene holds more than QUADTREE_THRESHOLD circle nodes
 * (force/orbit graphs); for rect (sankey/treemap) and arc (chord) scenes,
 * which carry far fewer marks and need area/angular hit logic, it stays null
 * and the hit tester scans linearly. `maxRadius` is always tracked so the hit
 * query can widen its search to cover the largest node.
 */
export function buildNetworkNodeIndex(sceneNodes: NetworkSceneNode[]): {
  quadtree: Quadtree<NetworkCircleNode> | null
  maxRadius: number
} {
  let circleCount = 0
  let maxRadius = 0
  let exactOutlines = false
  for (const node of sceneNodes) {
    if (node.type === "circle" && node.datum) {
      circleCount++
      if (node.r > maxRadius) maxRadius = node.r
      // Projected ground ellipses hit-test by exact outline, not radius
      // (perspective tokens still hit by radius).
      if (node.pathD && !node._perspectiveToken) exactOutlines = true
    }
  }
  if (exactOutlines || circleCount <= QUADTREE_THRESHOLD) return { quadtree: null, maxRadius }

  const circles: NetworkCircleNode[] = []
  for (const node of sceneNodes) {
    if (node.type === "circle" && node.datum) circles.push(node)
  }
  return {
    quadtree: d3Quadtree<NetworkCircleNode>()
      .x((n) => n.cx)
      .y((n) => n.cy)
      .addAll(circles),
    maxRadius
  }
}
