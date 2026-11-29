import { sharedSeriesPaths } from "../sharedSeriesPaths"
import { seriesAreaD, seriesStrokeD, traceSeriesArea, traceSeriesStroke } from "./seriesPaths"
import type { AreaSceneNode } from "../types"
import { resolveCSSColor } from "./resolveCSSColor"
import type { StreamRendererFn } from "./types"
import { hasPulse, renderFillPulse } from "./renderPulse"
import {
  buildLinearFillGradient,
  resolveCanvasFill,
  parseStrokeDasharray,
} from "./canvasRenderHelpers"
import { buildThresholdLineSegments } from "./thresholdLineSegments"

/**
 * Canvas area renderer.
 * Renders AreaSceneNode as filled regions between topPath and bottomPath.
 * Supports both overlapping areas and stacked areas.
 * Supports d3-shape curve interpolation when node.curve is set.
 */

export const areaCanvasRenderer: StreamRendererFn = (ctx, nodes, scales, layout) => {
  const areaNodes = nodes.filter((n): n is AreaSceneNode => n.type === "area")

  const baseAlpha = ctx.globalAlpha
  for (const node of areaNodes) {
    if (node.topPath.length < 2) continue

    // User-supplied clipRect: hard-clip the area to a rect. Used by custom
    // layouts that want partial reveals, banded highlights, or focus
    // regions. Combined save/restore matches the intro clip's pattern; we
    // track the guard so they nest cleanly.
    let savedForClip = false
    if (node.clipRect) {
      ctx.save()
      ctx.beginPath()
      ctx.rect(node.clipRect.x, node.clipRect.y, node.clipRect.width, node.clipRect.height)
      ctx.clip()
      savedForClip = true
    }

    // Intro clip: reveal area from left to right
    const clipFrac = node._introClipFraction
    if (clipFrac !== undefined && clipFrac < 1) {
      ctx.save()
      ctx.beginPath()
      ctx.rect(0, 0, layout.width * clipFrac, layout.height)
      ctx.clip()
    }

    // Resolve CSS variables and declarative hatch fills before painting.
    const fillColor = resolveCanvasFill(ctx, node.style.fill, "#4e79a7")
    const nodeOpacity = baseAlpha * (node.style.opacity ?? 1)
    const strokeOpacity = nodeOpacity * (node.style.strokeOpacity ?? 1)
    const decayOpacities = node._decayOpacities
    const hasThresholds = Boolean(
      node.colorThresholds?.length
      && node.rawValues
      && node.rawValues.length === node.topPath.length
    )
    const hasStrokeColorBands = Boolean(node.strokeColorBands?.length)

    // Decay path: render area as vertical strips with per-strip opacity
    if (decayOpacities && decayOpacities.length === node.topPath.length && !hasThresholds && !hasStrokeColorBands) {
      const baseFillOpacity = nodeOpacity * (node.style.fillOpacity ?? 0.7)
      ctx.fillStyle = fillColor

      for (let i = 0; i < node.topPath.length - 1; i++) {
        const stripAlpha = (decayOpacities[i] + decayOpacities[i + 1]) * 0.5 * baseFillOpacity
        ctx.globalAlpha = stripAlpha
        ctx.beginPath()
        ctx.moveTo(node.topPath[i][0], node.topPath[i][1])
        ctx.lineTo(node.topPath[i + 1][0], node.topPath[i + 1][1])
        ctx.lineTo(node.bottomPath[i + 1][0], node.bottomPath[i + 1][1])
        ctx.lineTo(node.bottomPath[i][0], node.bottomPath[i][1])
        ctx.closePath()
        ctx.fill()
      }

      // Stroke on top with per-segment decay
      const strokeWidth = node.style.strokeWidth ?? 2
      if (node.style.stroke && node.style.stroke !== "none" && strokeWidth > 0) {
        ctx.strokeStyle = resolveCSSColor(ctx, node.style.stroke) || node.style.stroke
        ctx.lineWidth = strokeWidth
        ctx.setLineDash([])
        for (let i = 0; i < node.topPath.length - 1; i++) {
          const segAlpha = (decayOpacities[i] + decayOpacities[i + 1]) * 0.5
          ctx.globalAlpha = segAlpha * strokeOpacity
          ctx.beginPath()
          ctx.moveTo(node.topPath[i][0], node.topPath[i][1])
          ctx.lineTo(node.topPath[i + 1][0], node.topPath[i + 1][1])
          ctx.stroke()
        }
      }

      if (clipFrac !== undefined && clipFrac < 1) ctx.restore()
      if (savedForClip) ctx.restore()
      ctx.globalAlpha = baseAlpha
      continue
    }

    // Standard path (no decay): single filled area

    const shared = node.clipRect && typeof Path2D !== "undefined" ? sharedSeriesPaths(node.topPath) : undefined
    const areaPath = shared && (shared.areaPath ??= new Path2D(seriesAreaD(node, shared)))
    if (!areaPath) traceSeriesArea(ctx, node)

    // Fill
    const useGradient = node.fillGradient && node.fillGradient.stops.length >= 2

    if (useGradient && node.fillGradient) {
      let topY = Infinity
      let bottomY = -Infinity
      if (node.fillGradientSpan) {
        [topY, bottomY] = node.fillGradientSpan
      } else {
        for (const p of node.topPath) { if (p[1] < topY) topY = p[1] }
        for (const p of node.bottomPath) { if (p[1] > bottomY) bottomY = p[1] }
      }
      const baseFill = typeof fillColor === "string" ? fillColor : "#4e79a7"
      const grad = buildLinearFillGradient(ctx, node.fillGradient, baseFill, 0, topY, 0, bottomY)
      if (grad) ctx.fillStyle = grad
      else ctx.fillStyle = fillColor
      ctx.globalAlpha = nodeOpacity
    } else {
      const fillOpacity = node.style.fillOpacity ?? 0.7
      ctx.globalAlpha = fillOpacity * nodeOpacity
      ctx.fillStyle = fillColor
    }
    if (areaPath) ctx.fill(areaPath)
    else ctx.fill()

    // Pulse overlay — brightened fill flash when aggregated value changes
    if (hasPulse(node)) {
      if (!areaPath) traceSeriesArea(ctx, node)
      renderFillPulse(ctx, node, baseAlpha, areaPath)
    }

    // Stroke on top
    const strokeWidth = node.style.strokeWidth ?? 2
    if (node.style.stroke && node.style.stroke !== "none" && strokeWidth > 0) {
      ctx.globalAlpha = strokeOpacity
      const baseStroke = resolveCSSColor(ctx, node.style.stroke) || node.style.stroke
      const strokeGrad = !hasThresholds && !hasStrokeColorBands && node.strokeGradient && node.topPath.length >= 2
        ? buildLinearFillGradient(
            ctx,
            node.strokeGradient,
            baseStroke,
            node.topPath[0][0], 0,
            node.topPath[node.topPath.length - 1][0], 0,
          )
        : null
      ctx.lineWidth = strokeWidth
      const dashes = parseStrokeDasharray(node.style.strokeDasharray)
      ctx.setLineDash(dashes ?? [])

      const strokeTop = () => {
        if (shared) {
          shared.strokePath ??= new Path2D(seriesStrokeD(node.topPath, node.curve, shared))
          ctx.stroke(shared.strokePath)
        } else {
          ctx.beginPath()
          traceSeriesStroke(ctx, node.topPath, node.curve)
          ctx.stroke()
        }
      }

      if (hasStrokeColorBands) {
        let minX = Infinity
        let maxX = -Infinity
        for (const [x] of node.topPath) {
          minX = Math.min(minX, x)
          maxX = Math.max(maxX, x)
        }
        const clipPadding = ctx.lineWidth
        for (const band of node.strokeColorBands!) {
          ctx.save()
          ctx.beginPath()
          ctx.rect(
            minX - clipPadding,
            band.y,
            maxX - minX + clipPadding * 2,
            band.height,
          )
          ctx.clip()
          const bandColor = band.color ?? baseStroke
          ctx.strokeStyle = resolveCSSColor(ctx, bandColor) || bandColor
          ctx.globalAlpha = strokeOpacity * (band.opacity ?? 1)
          strokeTop()
          ctx.restore()
        }
      } else if (hasThresholds) {
        const segments = buildThresholdLineSegments(
          node.topPath,
          node.rawValues!,
          node.colorThresholds!,
          baseStroke,
        )
        for (const segment of segments) {
          ctx.beginPath()
          ctx.strokeStyle = resolveCSSColor(ctx, segment.color) || segment.color
          ctx.moveTo(segment.path[0][0], segment.path[0][1])
          for (let i = 1; i < segment.path.length; i++) {
            ctx.lineTo(segment.path[i][0], segment.path[i][1])
          }
          ctx.stroke()
        }
      } else {
        ctx.strokeStyle = strokeGrad || baseStroke
        strokeTop()
      }
      if (dashes) ctx.setLineDash([])
    }

    // Restore after intro clip
    if (clipFrac !== undefined && clipFrac < 1) {
      ctx.restore()
    }
    // Restore after user clipRect
    if (savedForClip) {
      ctx.restore()
    }

    ctx.globalAlpha = baseAlpha
  }
}
