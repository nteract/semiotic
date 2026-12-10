/**
 * Per-corner radius geometry shared between the canvas
 * (`barCanvasRenderer`) and SVG (`SceneToSVG`) paint paths.
 *
 * The actual path-tracing primitives (canvas `arcTo` vs SVG `A`) stay in
 * each renderer because their output formats differ — this module owns
 * the geometry, the renderers own the drawing language.
 */
import type { RectSceneNode } from "../types"

/** True when at least one corner has a positive radius. */
export function hasAnyCornerRadius(c: NonNullable<RectSceneNode["cornerRadii"]>): boolean {
  return (c.tl ?? 0) > 0 || (c.tr ?? 0) > 0 || (c.br ?? 0) > 0 || (c.bl ?? 0) > 0
}

export interface ClampedCornerRadii {
  tl: number
  tr: number
  br: number
  bl: number
}

/**
 * Read each corner's radius and clamp to `[0, min(w, h) / 2]` so a
 * corner never overdraws past the rect's center on thin lanes AND a
 * negative input never leaks into the `moveTo` / `lineTo` math (where
 * a negative radius would offset the start point into invalid space,
 * producing visibly bent or escaping paths even though the `arcTo`
 * is gated on `> 0`). Missing corners collapse to 0 (square).
 */
export function clampCornerRadii(node: RectSceneNode): ClampedCornerRadii {
  const c = node.cornerRadii
  if (!c) return { tl: 0, tr: 0, br: 0, bl: 0 }
  const limit = Math.min(node.w, node.h) / 2
  const clamp = (v: number | undefined): number =>
    Math.max(0, Math.min(v ?? 0, limit))
  return {
    tl: clamp(c.tl),
    tr: clamp(c.tr),
    br: clamp(c.br),
    bl: clamp(c.bl),
  }
}

/**
 * The radius of each corner a rect draws with, or `null` when it is square.
 *
 * A rect rounds either by explicit `cornerRadii` or by `roundedTop`, which
 * rounds the two corners of one edge (`roundedEdge`, the end away from the
 * baseline). Both renderers read this, so a rounded bar is the same shape on
 * canvas and in SVG.
 */
export function resolveRectCorners(node: RectSceneNode): ClampedCornerRadii | null {
  if (node.cornerRadii && hasAnyCornerRadius(node.cornerRadii)) return clampCornerRadii(node)
  if (!node.roundedTop || node.roundedTop <= 0) return null
  const r = Math.min(node.roundedTop, node.w / 2, node.h / 2)
  if (!(r > 0)) return null
  switch (node.roundedEdge) {
    case "right":
      return { tl: 0, tr: r, br: r, bl: 0 }
    case "left":
      return { tl: r, tr: 0, br: 0, bl: r }
    case "bottom":
      return { tl: 0, tr: 0, br: r, bl: r }
    default:
      return { tl: r, tr: r, br: 0, bl: 0 }
  }
}

/** Tip-to-baseline endpoints for the bar's signed direction. */
export function barGradientAxis({ x, y, w, h, roundedEdge }: RectSceneNode): [number, number, number, number] {
  switch (roundedEdge) {
    case "bottom": return [x, y + h, x, y]
    case "right": return [x + w, y, x, y]
    case "left": return [x, y, x + w, y]
    default: return [x, y, x, y + h]
  }
}
