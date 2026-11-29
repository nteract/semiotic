import type { OrdinalSceneNode, OrdinalScales, OrdinalLayout, ConnectorSceneNode } from "../ordinalTypes"
import { resolveCSSColor } from "./resolveCSSColor"
import { resolveCanvasFill, coerceCanvasFill } from "./canvasRenderHelpers"
import { fillPatternEngineOrLoad, wantsFillPattern, type FillPatternMotionClock } from "../fillPattern/runtime"

export const connectorCanvasRenderer = (
  ctx: CanvasRenderingContext2D,
  nodes: OrdinalSceneNode[],
  _scales: OrdinalScales,
  _layout: OrdinalLayout,
  motion?: FillPatternMotionClock
): void => {
  const connectorNodes = nodes.filter((n): n is ConnectorSceneNode => n.type === "connector")
  if (connectorNodes.length === 0) return

  const baseAlpha = ctx.globalAlpha

  // Group connectors by their group key so we can draw filled polygons
  const groups = new Map<string, ConnectorSceneNode[]>()
  for (const node of connectorNodes) {
    const key = node.group || "_default"
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key)!.push(node)
  }

  for (const [, segments] of groups) {
    if (segments.length === 0) continue

    const firstStyle = segments[0].style
    const hasFill = firstStyle.fill && firstStyle.fill !== "none"

    // Draw filled polygon if fill is specified (e.g. radar plot)
    const fillPolygon = (style: typeof firstStyle) => {
      if (!style.fill || style.fill === "none") return
      ctx.beginPath()
      ctx.moveTo(segments[0].x1, segments[0].y1)
      for (const seg of segments) {
        ctx.lineTo(seg.x2, seg.y2)
      }
      ctx.closePath()

      ctx.globalAlpha = baseAlpha * (style.opacity ?? 1) * (style.fillOpacity ?? 0.3)
      ctx.fillStyle = coerceCanvasFill(ctx, style.fill) ?? "#999"
      ctx.fill()
      ctx.globalAlpha = baseAlpha
    }
    if (hasFill && wantsFillPattern(firstStyle)) {
      // The fill is one polygon assembled from the group's segments. The
      // engine loads on first use; until then the polygon is an outline.
      const engine = fillPatternEngineOrLoad()
      const ring = [segments[0].x1, segments[0].y1]
      for (const seg of segments) ring.push(seg.x2, seg.y2)
      const patterned = engine
        ? engine.paint({
            context: ctx, motion,
            style: firstStyle,
            region: { kind: "polygon", rings: [ring] },
            owner: segments[0],
            datum: segments[0].datum,
            paintMark: fillPolygon
          })
        : true
      if (!patterned) fillPolygon(firstStyle)
    } else if (hasFill) {
      fillPolygon(firstStyle)
    }

    // Draw stroke lines
    for (const node of segments) {
      const strokeWidth = node.style.strokeWidth ?? 1
      if (strokeWidth <= 0 || node.style.stroke === "none") continue
      ctx.beginPath()
      ctx.moveTo(node.x1, node.y1)
      ctx.lineTo(node.x2, node.y2)

      // Fall back to the fill for the stroke: resolveCanvasFill returns "" for
      // an absent fill (falsy → next branch), a resolved color for a string,
      // and the pattern for a hatch/CanvasPattern fill.
      ctx.strokeStyle = resolveCSSColor(ctx, node.style.stroke)
        || resolveCanvasFill(ctx, node.style.fill, "")
        || resolveCSSColor(ctx, "var(--semiotic-border, #999)")!
      ctx.lineWidth = strokeWidth
      ctx.globalAlpha = baseAlpha * (node.style.opacity ?? 0.5) * (node.style.strokeOpacity ?? 1)
      ctx.stroke()
      ctx.globalAlpha = baseAlpha
    }
  }
}
