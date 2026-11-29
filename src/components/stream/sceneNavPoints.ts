/**
 * Keyboard navigation utilities for Stream Frames.
 *
 * Supports two navigation modes:
 * - **Flat**: ArrowRight/Left and ArrowUp/Down both advance linearly (geo, simple charts)
 * - **Graph**: ArrowRight/Left navigates within a series/group, ArrowUp/Down switches
 *   between series/groups at a similar position (XY lines, stacked bars, networks)
 *
 * Reuses the existing hover/tooltip system — keyboard focus sets the same
 * HoverData state that mouse hover does.
 */

import type { HoverData } from "../realtime/types"
import { clipOwnsX } from "./sceneClip"
import type { GlyphSceneNode, SceneNode, RectSceneNode, HeatcellSceneNode } from "./types"
import { glyphHitGeometry } from "./glyphDef"
import { normalizeHoverDatum } from "./hoverUtils"

import type { NavPoint } from "./navigationGraph"

// ── XY Extraction ────────────────────────────────────────────────────────

export function rectNavPoint({ x, y, w, h, datum }: RectSceneNode | HeatcellSceneNode, group: string, semanticKey?: string): NavPoint {
  return { x: x + w / 2, y: y + h / 2, w, h, datum, shape: "rect", group, semanticKey }
}

export function navPath(path: [number, number][]) {
  return `M${path.map(point => point.join(",")).join("L")}`
}

export function glyphNavPoint(node: GlyphSceneNode, group?: string): NavPoint {
  const geometry = glyphHitGeometry(node.glyph, node.size)
  return {
    x: node.x + geometry.centerDx, y: node.y + geometry.centerDy,
    w: geometry.halfWidth * 2, h: geometry.halfHeight * 2,
    datum: node.datum, shape: "rect", group
  }
}

/**
 * Extract navigable data points from XY scene nodes.
 * Lines/areas carry a `group` field identifying the series.
 * ArrowRight/Left = within series, ArrowUp/Down = switch series.
 */
export function extractXYNavPoints(scene: SceneNode[]): NavPoint[] {
  const points: NavPoint[] = []

  for (const node of scene) {
    if (node.datum == null) continue
    switch (node.type) {
      case "point":
      case "symbol":
        if (node.type === "point" ? node.interactive === false : node.size <= 0) break
        points.push({ x: node.x, y: node.y, datum: node.datum, semanticKey: node.pointId, shape: "circle", group: "_default" })
        break

      case "glyph": {
        if (node.size <= 0 || node.datum == null) break
        // Focus ring hugs the drawn pictogram bounds (anchor-aware).
        points.push(glyphNavPoint(node, "_default"))
        break
      }

      case "line":
      case "area": {
        if (node.type === "area" && node.interactive === false) break
        const path = node.type === "line" ? node.path : node.topPath
        const data = Array.isArray(node.datum) ? node.datum : []
        const group = node.group ?? "_default"
        // A series split into clipped parts keeps one focus stop per vertex.
        const clip = node.clipRect
        for (let i = 0; i < path.length && i < data.length; i++) {
          if (!clipOwnsX(clip, path[i][0])) continue
          points.push({ x: path[i][0], y: path[i][1], datum: data[i], semanticKey: node.pathIds?.[i], shape: "circle", group })
        }
        break
      }

      case "rect": {
        // A restyle or a data push rebuilds every histogram bin datum, so
        // focus finds its bin again by stack segment and bin start.
        const binStart = node.datum?.binStart
        const key = Number.isFinite(binStart) ? JSON.stringify(["bin", node.group ?? null, binStart]) : undefined
        points.push(rectNavPoint(node, node.group ?? "_default", key))
        break
      }

      case "candlestick": {
        if (node.datum == null) break
        const top = node.isRange ? node.highY : Math.min(node.openY, node.closeY)
        const bottom = node.isRange ? node.lowY : Math.max(node.openY, node.closeY)
        points.push({
          x: node.x, y: (top + bottom) / 2, datum: normalizeHoverDatum(node.datum),
          shape: "rect", w: node.bodyWidth, h: Math.abs(bottom - top), group: "_default"
        })
        break
      }

      case "heatcell":
        points.push(rectNavPoint(node, "_default"))
        break
    }
  }

  points.sort((a, b) => a.x - b.x || a.y - b.y)
  return points
}

/**
 * Convert a NavPoint to HoverData for the tooltip system.
 */
export function navPointToHover(point: NavPoint): HoverData {
  const rawDatum = point.datum || {}
  return {
    data: rawDatum,
    ...(point.stats && { stats: point.stats }),
    ...(point.category != null && { category: point.category }),
    x: point.x,
    y: point.y,
    __semioticHoverData: true,
  }
}
