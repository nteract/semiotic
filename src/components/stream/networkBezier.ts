/**
 * Pure bezier path builders for network edges (sankey / circular).
 * Extracted from NetworkPipelineStore so layout + paint share one path model.
 */
import { interpolateNumber } from "d3-interpolate"
import type {
  BezierCache,
  BezierPoint,
  RealtimeEdge,
  RealtimeNode
} from "./networkTypes"

/** Default cubic control-point curvature (fraction of span). */
export const NETWORK_EDGE_CURVATURE = 0.5

export function buildStandardBezier(
  edge: RealtimeEdge,
  sourceNode: RealtimeNode,
  targetNode: RealtimeNode,
  curvature: number = NETWORK_EDGE_CURVATURE
): BezierCache {
  const hw = (edge.sankeyWidth || 1) / 2

  const point = projection(edge)
  const xi = interpolateNumber(sourceNode.x1, targetNode.x0)
  return { circular: false, halfWidth: hw, points: [
    point(sourceNode.x1, edge.y0), point(xi(curvature), edge.y0),
    point(xi(1 - curvature), edge.y1), point(targetNode.x0, edge.y1)
  ] }
}

function projection(edge: RealtimeEdge) {
  return (x: number, y: number): BezierPoint => edge.direction === "down" ? { x: y, y: x } : { x, y }
}

export function returnEnds(cpd: NonNullable<RealtimeEdge["circularPathData"]>) {
  const { sourceX, sourceY, targetX, targetY } = cpd
  const length = (space: number) => Math.min(space, 40, Math.max(15, space / 3))
  return { sourceX, sourceY, targetX, targetY,
    right: sourceX + length(cpd.rightFullExtent - sourceX),
    left: targetX - length(targetX - cpd.leftFullExtent) }
}

export function buildCircularBezier(
  edge: RealtimeEdge,
  curvature: number = NETWORK_EDGE_CURVATURE
): BezierCache {
  void curvature // reserved for future smoothing of circular segments
  const hw = (edge._circularWidth || edge.sankeyWidth || 1) / 2
  const cpd = edge.circularPathData
  if (!cpd) throw new Error("buildCircularBezier requires circularPathData")

  const point = projection(edge)
  const { sourceX, sourceY, targetX, targetY, verticalFullExtent } = cpd
  const { left, right } = edge._circularStub ? returnEnds(cpd)
    : { left: cpd.leftFullExtent, right: cpd.rightFullExtent }
  const segments: [BezierPoint, BezierPoint, BezierPoint, BezierPoint][] = []
  function segment(x: number, y: number, endX: number, endY: number) {
    const dx = endX - x, dy = endY - y
    segments.push([point(x, y), point(x + dx / 3, y + dy / 3),
      point(x + (2 * dx) / 3, y + (2 * dy) / 3), point(endX, endY)])
  }

  segment(sourceX, sourceY, right, sourceY)
  if (!edge._circularStub) {
    segment(right, sourceY, right, verticalFullExtent)
    segment(right, verticalFullExtent, left, verticalFullExtent)
    segment(left, verticalFullExtent, left, targetY)
  }
  segment(left, targetY, targetX, targetY)
  return { circular: true, segments, halfWidth: hw }
}

/**
 * Resolve source/target RealtimeNodes and attach the edge's bezier cache.
 * Returns false if endpoints cannot be resolved.
 */
export function updateEdgeBezier(
  edge: RealtimeEdge,
  nodes: Map<string, RealtimeNode>,
  curvature: number = NETWORK_EDGE_CURVATURE
): boolean {
  const sourceNode =
    typeof edge.source === "string" ? nodes.get(edge.source) : edge.source
  const targetNode =
    typeof edge.target === "string" ? nodes.get(edge.target) : edge.target

  if (!sourceNode || !targetNode) return false

  if (edge.circular && edge.circularPathData) {
    edge.bezier = buildCircularBezier(edge, curvature)
  } else {
    edge.bezier = buildStandardBezier(edge, sourceNode, targetNode, curvature)
  }
  return true
}
