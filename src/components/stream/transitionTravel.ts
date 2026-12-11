/**
 * How far a transition moves its marks: the longest distance, in pixels, any
 * one of them has to cover. Read once when a transition starts, after the
 * engine has put every mark back at its previous state and recorded its
 * target.
 *
 * Loaded with the transition engines, which are on-demand chunks.
 */

type Path = [number, number][]

/** The scene fields either engine sets while a mark is in transit. */
interface MovingNode {
  x?: number
  y?: number
  w?: number
  h?: number
  r?: number
  size?: number
  openY?: number
  closeY?: number
  highY?: number
  lowY?: number
  startAngle?: number
  endAngle?: number
  outerRadius?: number
  path?: Path
  topPath?: Path
  bottomPath?: Path
  _targetX?: number
  _targetY?: number
  _targetW?: number
  _targetH?: number
  _targetR?: number
  _targetOpenY?: number
  _targetCloseY?: number
  _targetHighY?: number
  _targetLowY?: number
  _targetStartAngle?: number
  _targetEndAngle?: number
  _prevPath?: Path
  _targetPath?: Path
  _prevTopPath?: Path
  _targetTopPath?: Path
  _prevBottomPath?: Path
  _targetBottomPath?: Path
}

const gap = (from: number | undefined, to: number | undefined): number =>
  from === undefined || to === undefined ? 0 : Math.abs(to - from)

function pathTravel(from: Path | undefined, to: Path | undefined): number {
  if (!from || !to || from.length !== to.length) return 0
  let farthest = 0
  for (let i = 0; i < from.length; i++) {
    farthest = Math.max(farthest, Math.hypot(to[i][0] - from[i][0], to[i][1] - from[i][1]))
  }
  return farthest
}

/** The farthest any mark of `scene` travels in the transition just set up. */
export function sceneTravel(scene: readonly object[]): number {
  let farthest = 0
  for (const mark of scene) {
    const node = mark as MovingNode
    const travel = Math.max(
      Math.hypot(gap(node.x, node._targetX), gap(node.y, node._targetY)),
      gap(node.w, node._targetW),
      gap(node.h, node._targetH),
      gap(node.r ?? node.size, node._targetR),
      gap(node.openY, node._targetOpenY),
      gap(node.closeY, node._targetCloseY),
      gap(node.highY, node._targetHighY),
      gap(node.lowY, node._targetLowY),
      // An arc's ends sweep along its outer edge.
      Math.max(gap(node.startAngle, node._targetStartAngle), gap(node.endAngle, node._targetEndAngle))
        * (node.outerRadius ?? 0),
      pathTravel(node._prevPath, node._targetPath),
      pathTravel(node._prevTopPath, node._targetTopPath),
      pathTravel(node._prevBottomPath, node._targetBottomPath)
    )
    if (travel > farthest) farthest = travel
  }
  return farthest
}
