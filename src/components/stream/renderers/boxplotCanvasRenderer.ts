import type { OrdinalSceneNode, OrdinalScales, OrdinalLayout, BoxplotSceneNode } from "../ordinalTypes"
import { resolveCSSColor } from "./resolveCSSColor"
import { resolveCanvasFill, strokeWithDash } from "./canvasRenderHelpers"

export const boxplotCanvasRenderer = (
  ctx: CanvasRenderingContext2D,
  nodes: OrdinalSceneNode[],
  _scales: OrdinalScales,
  _layout: OrdinalLayout
): void => {
  const boxNodes = nodes.filter((n): n is BoxplotSceneNode => n.type === "boxplot")

  const baseAlpha = ctx.globalAlpha
  for (const node of boxNodes) {
    const halfWidth = node.columnWidth / 2
    const isVert = node.projection === "vertical"

    // Theme fallbacks resolved once per node, hex literal trails the CSS-var fallback.
    const themePrimary = resolveCSSColor(ctx, "var(--semiotic-primary, #007bff)")!
    const themeText = resolveCSSColor(ctx, "var(--semiotic-text, #333)")!

    // Preserve non-string fills (CanvasPattern/CanvasGradient) unchanged — only
    // string fills go through CSS-var resolution.
    const fillColor: string | CanvasPattern | CanvasGradient = resolveCanvasFill(ctx, node.style.fill, themePrimary)
    const userStroke = node.style.stroke
    const strokeColor = typeof userStroke === "string"
      ? (resolveCSSColor(ctx, userStroke) || userStroke)
      : themeText
    const lineWidth = node.style.strokeWidth ?? 1
    const hasStroke = lineWidth > 0 && !(
      typeof userStroke === "string" && userStroke.trim().toLowerCase() === "none"
    )
    const nodeAlpha = baseAlpha * (node.style.opacity ?? 1)
    const opacity = nodeAlpha * (node.style.fillOpacity ?? 0.6)
    const strokeAlpha = nodeAlpha * (node.style.strokeOpacity ?? 1)

    ctx.save()
    ctx.globalAlpha = strokeAlpha

    if (hasStroke) {
      // Whisker line (min to max)
      ctx.strokeStyle = strokeColor
      ctx.lineWidth = lineWidth
      ctx.beginPath()
      if (isVert) {
        ctx.moveTo(node.x, node.minPos)
        ctx.lineTo(node.x, node.maxPos)
      } else {
        ctx.moveTo(node.minPos, node.y)
        ctx.lineTo(node.maxPos, node.y)
      }
      ctx.stroke()

      // Whisker caps
      ctx.beginPath()
      if (isVert) {
        ctx.moveTo(node.x - halfWidth * 0.4, node.minPos)
        ctx.lineTo(node.x + halfWidth * 0.4, node.minPos)
        ctx.moveTo(node.x - halfWidth * 0.4, node.maxPos)
        ctx.lineTo(node.x + halfWidth * 0.4, node.maxPos)
      } else {
        ctx.moveTo(node.minPos, node.y - halfWidth * 0.4)
        ctx.lineTo(node.minPos, node.y + halfWidth * 0.4)
        ctx.moveTo(node.maxPos, node.y - halfWidth * 0.4)
        ctx.lineTo(node.maxPos, node.y + halfWidth * 0.4)
      }
      ctx.stroke()
    }

    // IQR box (q1 to q3)
    ctx.globalAlpha = opacity
    ctx.fillStyle = fillColor
    if (isVert) {
      const boxTop = Math.min(node.q1Pos, node.q3Pos)
      const boxH = Math.abs(node.q3Pos - node.q1Pos)
      ctx.fillRect(node.x - halfWidth, boxTop, node.columnWidth, boxH)
      ctx.globalAlpha = strokeAlpha
      // The box outline takes the mark's dash, as its SVG does; whiskers and
      // the median stay solid so the summary reads.
      if (hasStroke) strokeWithDash(ctx, node.style, () => ctx.strokeRect(node.x - halfWidth, boxTop, node.columnWidth, boxH))
    } else {
      const boxLeft = Math.min(node.q1Pos, node.q3Pos)
      const boxW = Math.abs(node.q3Pos - node.q1Pos)
      ctx.fillRect(boxLeft, node.y - halfWidth, boxW, node.columnWidth)
      ctx.globalAlpha = strokeAlpha
      if (hasStroke) strokeWithDash(ctx, node.style, () => ctx.strokeRect(boxLeft, node.y - halfWidth, boxW, node.columnWidth))
    }

    // Median line
    if (hasStroke) {
      ctx.strokeStyle = strokeColor
      ctx.lineWidth = lineWidth * 2
      ctx.beginPath()
      if (isVert) {
        ctx.moveTo(node.x - halfWidth, node.medianPos)
        ctx.lineTo(node.x + halfWidth, node.medianPos)
      } else {
        ctx.moveTo(node.medianPos, node.y - halfWidth)
        ctx.lineTo(node.medianPos, node.y + halfWidth)
      }
      ctx.stroke()
    }

    ctx.restore()
  }
}
