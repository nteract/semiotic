/**
 * Ordinal-only region shapes. Rounded wedges reuse the renderer's own path
 * builder, so cells follow the exact rounded outline; everything else is the
 * shared mapping.
 */
import { annularSectorPath } from "../renderers/wedgePathBuilder"
import { flattenPathToRings, placedPointMap, type FillRegion } from "./region"
import type { FillPatternCurveResolver } from "./runtime"
import { fillRegionForSceneNode } from "./sceneRegions"

interface WedgeLike {
  type?: string
  cx?: number
  cy?: number
  innerRadius?: number
  outerRadius?: number
  startAngle?: number
  endAngle?: number
  cornerRadius?: number
  roundedEnds?: { start?: boolean; end?: boolean }
}

/** {@link fillRegionForSceneNode} plus corner-rounded pie, donut, and gauge wedges. */
export function ordinalFillRegion(
  input: unknown,
  resolveCurve?: FillPatternCurveResolver
): FillRegion | null {
  const node = input as WedgeLike | null
  if (
    node &&
    node.type === "wedge" &&
    typeof node.cornerRadius === "number" &&
    node.cornerRadius > 0 &&
    typeof node.cx === "number" &&
    typeof node.cy === "number" &&
    typeof node.outerRadius === "number" &&
    typeof node.startAngle === "number" &&
    typeof node.endAngle === "number" &&
    Math.abs(node.endAngle - node.startAngle) < Math.PI * 2 - 1e-6
  ) {
    // `roundedEnds` names the sides to round; without it every corner rounds.
    const ends = node.roundedEnds
    const rings = flattenPathToRings(
      annularSectorPath({
        innerRadius: node.innerRadius ?? 0,
        outerRadius: node.outerRadius,
        startAngle: node.startAngle,
        endAngle: node.endAngle,
        cornerRadius: node.cornerRadius,
        roundStart: ends ? Boolean(ends.start) : true,
        roundEnd: ends ? Boolean(ends.end) : true
      }),
      placedPointMap(node.cx, node.cy)
    )
    if (rings.length) return { kind: "polygon", rings, anchor: [node.cx, node.cy] }
  }
  return fillRegionForSceneNode(input, resolveCurve)
}
