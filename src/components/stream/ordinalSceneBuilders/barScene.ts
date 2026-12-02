import { applyBarGradient } from "./barGradient"
import { buildRectNode } from "../SceneGraph"
import { aggregateOrdinalColumns } from "../ordinalAggregation"
import type { OrdinalSceneNode, OrdinalLayout } from "../ordinalTypes"
import type { RectSceneNode } from "../types"
import type { OrdinalSceneContext } from "./types"

function applyBarRadius(
  roundedTop: OrdinalSceneContext["config"]["roundedTop"],
  node: RectSceneNode,
  isVertical: boolean
): void {
  const requested = typeof roundedTop === "function"
    ? roundedTop(isVertical ? node.w : node.h)
    : roundedTop
  if (typeof requested === "number" && Number.isFinite(requested) && requested > 0) node.roundedTop = requested
}

/** The tip is the outer edge for rounding and the first stop of the gradient. */
function styleBarTip(
  node: RectSceneNode, value: number, vertical: boolean, gradient: OrdinalSceneContext["config"]["gradientFill"]
): void {
  node.roundedEdge = vertical
    ? (value >= 0 ? "top" : "bottom")
    : (value >= 0 ? "right" : "left")
  if (gradient) applyBarGradient(node, gradient)
}

/** Compare tips along their outward direction, including reversed value scales. */
function tipDistance(node: RectSceneNode): number {
  switch (node.roundedEdge) {
    case "top": return -node.y
    case "bottom": return node.y + node.h
    case "left": return -node.x
    default: return node.x + node.w
  }
}

export function buildBarScene(ctx: OrdinalSceneContext, _layout: OrdinalLayout): OrdinalSceneNode[] {
  const { scales, config, getR, getStack, resolvePieceStyle } = ctx
  const { r: rScale, projection } = scales
  const nodes: RectSceneNode[] = []
  const isVertical = projection === "vertical"
  const isHorizontal = projection === "horizontal"
  const normalize = config.normalize

  const { steps, keys: stackKeys } = aggregateOrdinalColumns(
    ctx.orderedColumns, getR, getStack, normalize
  )
  for (const [index, { col, groups: stacks }] of steps.entries()) {
    const position = { index, count: steps.length }
    let posOffset = 0
    let negOffset = 0
    // At most two exposed ends per stack, in positive then negative order.
    const tips: RectSceneNode[] | undefined = config.roundedTop === undefined ? undefined : []

    // Iterate in global stack key order for consistent stacking across columns
    for (const stackKey of stackKeys) {
      const group = stacks.get(stackKey)
      if (!group) continue
      // Use the aggregated total for the stack group (one rect per group)
      const val = group.value

      // Use the first piece for styling — look up barColors by stack key (not category)
      const style = resolvePieceStyle(group.pieces[0], getStack ? stackKey : col.name, position)
      // Build a synthetic datum that includes the aggregate info
      const aggDatum = {
        ...group.pieces[0],
        __aggregateValue: group.total,
        __pieceCount: group.pieces.length,
        category: col.name
      }

      let node: RectSceneNode
      if (isVertical) {
        const actualY = val >= 0
          ? rScale(posOffset + val)
          : rScale(negOffset)
        const actualH = val >= 0
          ? rScale(posOffset) - rScale(posOffset + val)
          : rScale(negOffset + val) - rScale(negOffset)

        node = buildRectNode(
          col.x, actualY, col.width, Math.abs(actualH),
          style, aggDatum, stackKey
        )

        if (val >= 0) posOffset += val
        else negOffset += val
      } else if (isHorizontal) {
        const actualX = val >= 0
          ? rScale(posOffset)
          : rScale(negOffset + val)
        const actualW = val >= 0
          ? rScale(posOffset + val) - rScale(posOffset)
          : rScale(negOffset) - rScale(negOffset + val)

        node = buildRectNode(
          actualX, col.x, Math.abs(actualW), col.width,
          style, aggDatum, stackKey
        )

        if (val >= 0) posOffset += val
        else negOffset += val
      } else {
        continue
      }
      nodes.push(node)
      styleBarTip(node, val, isVertical, config.gradientFill)
      if (tips) {
        const sign = val >= 0 ? 0 : 1
        const previous = tips[sign]
        if (!previous || tipDistance(node) >= tipDistance(previous)) tips[sign] = node
      }
    }
    tips?.forEach(tip => applyBarRadius(config.roundedTop, tip, isVertical))
  }
  return nodes
}

export function buildClusterBarScene(ctx: OrdinalSceneContext, _layout: OrdinalLayout): OrdinalSceneNode[] {
  const { scales, config, getR, getGroup, resolvePieceStyle } = ctx
  const { r: rScale, projection } = scales
  const nodes: RectSceneNode[] = []
  const isVertical = projection === "vertical"

  const { steps, keys: groupKeys } = aggregateOrdinalColumns(ctx.orderedColumns, getR, getGroup)
  const groupCount = groupKeys.length || 1

  // Inner padding between bars within a group (fraction of sub-bar width)
  const innerPadRatio = 0.2

  for (const [index, { col, groups }] of steps.entries()) {
    const position = { index, count: steps.length }
    const subWidth = col.width / groupCount
    const innerPad = subWidth * innerPadRatio
    const barWidth = subWidth - innerPad
    for (let gi = 0; gi < groupKeys.length; gi++) {
      const groupData = groups.get(groupKeys[gi])?.pieces || []
      for (const d of groupData) {
        const val = getR(d)
        const style = resolvePieceStyle(d, groupKeys[gi], position)

        const zero = rScale(0)
        const end = rScale(val)
        const start = Math.min(zero, end)
        const length = Math.abs(end - zero)
        const categoryStart = col.x + gi * subWidth + innerPad / 2
        const node = isVertical
          ? buildRectNode(categoryStart, start, barWidth, length, style, d, groupKeys[gi])
          : buildRectNode(start, categoryStart, length, barWidth, style, d, groupKeys[gi])
        applyBarRadius(config.roundedTop, node, isVertical)
        styleBarTip(node, val, isVertical, config.gradientFill)
        nodes.push(node)

      }
    }
  }

  return nodes
}
