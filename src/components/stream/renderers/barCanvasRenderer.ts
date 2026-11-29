import type { RectSceneNode } from "../types"
import type { StreamRendererFn } from "./types"
import { renderFillPulse } from "./renderPulse"
import { resolveCSSColor } from "./resolveCSSColor"
import { buildLinearFillGradient, resolveCanvasFill, strokeWithDash } from "./canvasRenderHelpers"
import { hasAnyCornerRadius, clampCornerRadii } from "./cornerRadii"

/**
 * Trace a rect path with per-corner radii. Shared shape utilities live
 * in `./cornerRadii.ts`; this function owns the canvas drawing language
 * (`beginPath` / `arcTo` / `closePath`). Sweep direction is CCW from
 * top-left so the resulting path matches the existing rounded path.
 */
function tracePerCornerPath(ctx: CanvasRenderingContext2D, node: RectSceneNode): void {
  const { x, y, w, h } = node
  const { tl, tr, br, bl } = clampCornerRadii(node)
  ctx.beginPath()
  ctx.moveTo(x + tl, y)
  ctx.lineTo(x + w - tr, y)
  if (tr > 0) ctx.arcTo(x + w, y, x + w, y + tr, tr)
  ctx.lineTo(x + w, y + h - br)
  if (br > 0) ctx.arcTo(x + w, y + h, x + w - br, y + h, br)
  ctx.lineTo(x + bl, y + h)
  if (bl > 0) ctx.arcTo(x, y + h, x, y + h - bl, bl)
  ctx.lineTo(x, y + tl)
  if (tl > 0) ctx.arcTo(x, y, x + tl, y, tl)
  ctx.closePath()
}

/**
 * Resolve the tip→base axis for a `RectSceneNode`. Mirrors AreaChart's
 * direction so the same `gradientFill` input yields analogous output
 * across chart types: the tip is opposite the baseline, the base is
 * the baseline edge.
 */
function barGradientAxis(node: RectSceneNode): { x0: number; y0: number; x1: number; y1: number } {
  // Default = top-to-bottom (matches positive vertical bars) when
  // orientation is unknown.
  switch (node.roundedEdge) {
    case "bottom": return { x0: node.x, y0: node.y + node.h, x1: node.x, y1: node.y }
    case "right":  return { x0: node.x + node.w, y0: node.y, x1: node.x, y1: node.y }
    case "left":   return { x0: node.x, y0: node.y, x1: node.x + node.w, y1: node.y }
    default:       return { x0: node.x, y0: node.y, x1: node.x, y1: node.y + node.h }
  }
}

/**
 * Resolve a bar's fill — solid color/pattern, or a tip→base gradient when
 * `fillGradient` is set. Shared by all three fill branches below (plain,
 * roundedTop, and per-corner-radii) since none of the resolution depends on
 * which path-tracing branch is drawing the bar.
 */
function resolveBarFill(
  ctx: CanvasRenderingContext2D,
  node: RectSceneNode
): string | CanvasPattern | CanvasGradient {
  const solid = resolveCanvasFill(ctx, node.style.fill, resolveCSSColor(ctx, "var(--semiotic-primary, #007bff)")!)
  // Skip gradient construction entirely when the resolved fill is a
  // CanvasPattern — feeding the fallback color into the opacity branch
  // would silently replace the pattern with a solid-color gradient.
  const axis = barGradientAxis(node)
  const grad = node.fillGradient && typeof solid === "string"
    ? buildLinearFillGradient(ctx, node.fillGradient, solid, axis.x0, axis.y0, axis.x1, axis.y1)
    : null
  return grad || solid
}

/**
 * Apply a bar's resolved stroke style/width to `ctx`. Returns whether there
 * is a stroke to draw, so callers pick `stroke()` (traced path) or
 * `strokeRect()` (no active path) without repeating the guard.
 */
function prepareBarStroke(ctx: CanvasRenderingContext2D, node: RectSceneNode, nodeAlpha: number): boolean {
  if (!node.style.stroke || node.style.stroke === "none") return false
  const strokeWidth = node.style.strokeWidth ?? 1
  if (strokeWidth <= 0) return false
  ctx.globalAlpha = nodeAlpha * (node.style.strokeOpacity ?? 1)
  ctx.strokeStyle = resolveCSSColor(ctx, node.style.stroke) || node.style.stroke
  ctx.lineWidth = strokeWidth
  return true
}

/**
 * Canvas bar renderer.
 * Renders RectSceneNode as filled rectangles. Supports icon/isotype mode
 * where an image is stamped repeatedly to fill the bar instead of a solid fill.
 */
export const barCanvasRenderer: StreamRendererFn = (ctx, nodes, _scales, _layout) => {
  const rectNodes = nodes.filter((n): n is RectSceneNode => n.type === "rect")

  const baseAlpha = ctx.globalAlpha
  for (const node of rectNodes) {
    const nodeAlpha = baseAlpha * (node.style.opacity ?? 1)
    ctx.globalAlpha = nodeAlpha * (node.style.fillOpacity ?? 1)

    if (node.style.icon) {
      // Icon/isotype mode: stamp the image to fill the bar
      drawIconBar(ctx, node)
    } else if (node.cornerRadii && hasAnyCornerRadius(node.cornerRadii)) {
      // Explicit per-corner radii (swimlane's leading/trailing rounding).
      // Same fill resolution as the roundedTop branch so gradients still
      // flow tip→base along the bar axis.
      ctx.fillStyle = resolveBarFill(ctx, node)
      tracePerCornerPath(ctx, node)
      fillTracedBar(ctx, node)
      if (prepareBarStroke(ctx, node, nodeAlpha)) strokeWithDash(ctx, node.style, () => ctx.stroke())
    } else if (node.roundedTop && node.roundedTop > 0) {
      // Rounded corners on the end away from the baseline
      ctx.fillStyle = resolveBarFill(ctx, node)
      const r = Math.min(node.roundedTop, node.w / 2, node.h / 2)
      ctx.beginPath()
      const { x, y, w, h } = node
      switch (node.roundedEdge) {
        case "right": // horizontal positive: round right edge
          ctx.moveTo(x, y)
          ctx.lineTo(x + w - r, y)
          ctx.arcTo(x + w, y, x + w, y + r, r)
          ctx.lineTo(x + w, y + h - r)
          ctx.arcTo(x + w, y + h, x + w - r, y + h, r)
          ctx.lineTo(x, y + h)
          break
        case "left": // horizontal negative: round left edge
          ctx.moveTo(x + w, y)
          ctx.lineTo(x + r, y)
          ctx.arcTo(x, y, x, y + r, r)
          ctx.lineTo(x, y + h - r)
          ctx.arcTo(x, y + h, x + r, y + h, r)
          ctx.lineTo(x + w, y + h)
          break
        case "bottom": // vertical negative: round bottom edge
          ctx.moveTo(x, y)
          ctx.lineTo(x + w, y)
          ctx.lineTo(x + w, y + h - r)
          ctx.arcTo(x + w, y + h, x + w - r, y + h, r)
          ctx.lineTo(x + r, y + h)
          ctx.arcTo(x, y + h, x, y + h - r, r)
          break
        default: // "top" — vertical positive: round top edge
          ctx.moveTo(x, y + h)
          ctx.lineTo(x, y + r)
          ctx.arcTo(x, y, x + r, y, r)
          ctx.lineTo(x + w - r, y)
          ctx.arcTo(x + w, y, x + w, y + r, r)
          ctx.lineTo(x + w, y + h)
          break
      }
      ctx.closePath()
      fillTracedBar(ctx, node)

      if (prepareBarStroke(ctx, node, nodeAlpha)) strokeWithDash(ctx, node.style, () => ctx.stroke())
    } else if (node.fillBands && node.fillBands.length > 0) {
      fillValueBands(ctx, node, node.fillBands)
      if (prepareBarStroke(ctx, node, nodeAlpha)) {
        strokeWithDash(ctx, node.style, () => ctx.strokeRect(node.x, node.y, node.w, node.h))
      }
    } else {
      // Standard solid fill — or gradient when fillGradient is set.
      ctx.fillStyle = resolveBarFill(ctx, node)
      ctx.fillRect(node.x, node.y, node.w, node.h)

      if (prepareBarStroke(ctx, node, nodeAlpha)) {
        strokeWithDash(ctx, node.style, () => ctx.strokeRect(node.x, node.y, node.w, node.h))
      }
    }

    // Pulse overlay
    renderFillPulse(ctx, node, baseAlpha)

    ctx.globalAlpha = baseAlpha
  }
}

/**
 * Fill the bar outline just traced: solid, or with its value bands clipped to
 * the outline so a rounded bar keeps both its corners and its bands.
 */
function fillTracedBar(ctx: CanvasRenderingContext2D, node: RectSceneNode): void {
  if (!node.fillBands || node.fillBands.length === 0) {
    ctx.fill()
    return
  }
  ctx.save()
  ctx.clip()
  fillValueBands(ctx, node, node.fillBands)
  ctx.restore()
}

/**
 * Paint a value-banded bar: each band's extent, clipped to the rect's current
 * geometry (an intro grows the rect through fixed bands), in its own fill.
 */
function fillValueBands(
  ctx: CanvasRenderingContext2D,
  node: RectSceneNode,
  bands: NonNullable<RectSceneNode["fillBands"]>
): void {
  const fallback = resolveCSSColor(ctx, "var(--semiotic-primary, #007bff)")!
  const top = node.y
  const bottom = node.y + node.h
  for (const band of bands) {
    const y0 = Math.max(Math.min(band.y0, band.y1), top)
    const y1 = Math.min(Math.max(band.y0, band.y1), bottom)
    if (!(y1 > y0)) continue
    ctx.fillStyle = resolveCanvasFill(ctx, band.fill, fallback)
    ctx.fillRect(node.x, y0, node.w, y1 - y0)
  }
}

function drawIconBar(ctx: CanvasRenderingContext2D, node: RectSceneNode): void {
  const icon = node.style.icon!
  const padding = node.style.iconPadding || 2

  // Determine icon size: fit within the bar width
  const iconSize = Math.min(node.w, node.h) - padding
  if (iconSize <= 0) return

  // Determine if bar is primarily vertical or horizontal
  const isVerticalBar = node.h > node.w

  ctx.save()
  ctx.beginPath()
  ctx.rect(node.x, node.y, node.w, node.h)
  ctx.clip()

  if (isVerticalBar) {
    // Stamp icons from bottom to top
    const step = iconSize + padding
    const startY = node.y + node.h - iconSize
    const centerX = node.x + (node.w - iconSize) / 2

    for (let y = startY; y >= node.y - iconSize; y -= step) {
      ctx.drawImage(icon, centerX, y, iconSize, iconSize)
    }
  } else {
    // Stamp icons from left to right
    const step = iconSize + padding
    const centerY = node.y + (node.h - iconSize) / 2

    for (let x = node.x; x < node.x + node.w; x += step) {
      ctx.drawImage(icon, x, centerY, iconSize, iconSize)
    }
  }

  ctx.restore()
}
