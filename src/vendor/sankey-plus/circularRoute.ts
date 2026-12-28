import type { CircularPathData } from "../../components/stream/networkTypes"

/** The layout exposes a centerline. The renderer offsets that same route
 * on both sides when a band width is supplied. */
export function circularRoute(
  cpd: CircularPathData, type?: string, width?: number, down = false
): string {
  const hw = (width ?? 0) / 2
  const s = type === "bottom" ? 1 : -1
  const sweep = s === 1 ? 1 : 0
  // Layout coordinates always flow left-to-right. Transpose the entire path
  // (including ellipse radii and sweep) for vertical charts.
  const point = (x: number, y: number) => down ? `${y},${x}` : `${x},${y}`
  const turn = (rx: number, ry: number, clockwise: number, x: number, y: number) =>
    `A${down ? ry : rx},${down ? rx : ry} 0 0 ${down ? 1 - clockwise : clockwise} ${point(x, y)}`
  const {
    sourceX: sx, sourceY: sy, targetX: tx, targetY: ty,
    rightInnerExtent: ri, leftInnerExtent: li,
    rightFullExtent: rf, leftFullExtent: lf, verticalFullExtent: vf,
    verticalRightInnerExtent: vr, verticalLeftInnerExtent: vl,
    rightLargeArcRadius: rr, rightSmallArcRadius: rs,
    leftLargeArcRadius: lr, leftSmallArcRadius: ls
  } = cpd

  // Offset both sides of the computed centerline by half the real band width.
  // Keep the engine's nested corner radii instead of replacing them with
  // chamfers or narrowing the return route.
  const outer = (
    `M${point(sx, sy - s * hw)}L${point(ri, sy - s * hw)}` +
    turn(rr + hw, rs + hw, sweep, rf + hw, sy + s * rs) +
    `L${point(rf + hw, vr)}` +
    turn(rr + hw, rr + hw, sweep, ri, vf + s * hw) +
    `L${point(li, vf + s * hw)}` +
    turn(lr + hw, lr + hw, sweep, lf - hw, vl) +
    `L${point(lf - hw, ty + s * ls)}` +
    turn(lr + hw, ls + hw, sweep, li, ty - s * hw) +
    `L${point(tx, ty - s * hw)}`
  )
  if (width == null) return outer
  return outer + (
    `L${point(tx, ty + s * hw)}L${point(li, ty + s * hw)}` +
    turn(lr - hw, ls - hw, 1 - sweep, lf + hw, ty + s * ls) +
    `L${point(lf + hw, vl)}` +
    turn(lr - hw, lr - hw, 1 - sweep, li, vf - s * hw) +
    `L${point(ri, vf - s * hw)}` +
    turn(rr - hw, rr - hw, 1 - sweep, rf - hw, vr) +
    `L${point(rf - hw, sy + s * rs)}` +
    turn(rr - hw, rs - hw, 1 - sweep, ri, sy + s * hw) +
    `L${point(sx, sy + s * hw)}Z`
  )
}
