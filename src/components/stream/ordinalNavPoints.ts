import type { OrdinalSceneNode } from "./ordinalTypes"
import type { NavPoint } from "./navigationGraph"
import { normalizeHoverDatum } from "./hoverUtils"
import { rectNavPoint, glyphNavPoint, navPath } from "./sceneNavPoints"

// ── Ordinal Extraction ───────────────────────────────────────────────────

/**
 * Extract navigable points from ordinal scene nodes.
 * Bars use `node.group` (stack/group key) falling back to `datum.category`.
 * ArrowRight/Left walks that group in scene order; ArrowUp/Down switches groups.
 * Wedges keep angular order via start angle, including a start angle of 0.
 * Funnel and bar-funnel steps that were one group per step share `_funnel`.
 */
export function extractOrdinalNavPoints(scene: OrdinalSceneNode[]): NavPoint[] {
  const points: NavPoint[] = []
  const push = (point: NavPoint) => {
    // Scene order, unless the caller already set an angular order.
    if (point.readingOrder == null) point.readingOrder = points.length
    points.push(point)
  }

  for (const node of scene) {
    if (node.type === "rect" && node.x != null) {
      // Skip non-interactive rects (e.g. swimlane track backgrounds —
      // emitted with `datum: null` so arrow-key navigation lands on
      // real data segments, not empty track tiles with no tooltip).
      if (node.datum == null) continue
      // Group by node.group (set by stacking/grouping) falling back to category.
      const category = node.datum?.category ?? ""
      const group = node.datum.__funnelNavGroup ?? node.group ?? category
      const datum = node.datum
      const aggregateKey = datum.__aggregateValue !== undefined
        ? [category, node.group ?? category]
        : datum.__funnelStep != null
          ? ["funnel", datum.__funnelStep, group]
          : datum.__barFunnelStep != null
            ? ["bar-funnel", datum.__barFunnelStep, group, datum.__barFunnelIsDropoff]
            : datum.bin != null && datum.count != null && Array.isArray(datum.range)
              ? ["bin", category, ...datum.range]
              : undefined
      push(rectNavPoint(node, group, aggregateKey && JSON.stringify(aggregateKey)))
    } else if (node.type === "point" || node.type === "symbol") {
      if (node.datum == null || (node.type === "point" ? node.interactive === false : node.size <= 0)) continue
      push({ x: node.x, y: node.y, datum: node.datum, shape: "circle", group: "_default" })
    } else if (node.type === "glyph") {
      if (node.size <= 0 || node.datum == null) continue
      push(glyphNavPoint(node, "_default"))
    } else if (node.type === "boxplot") {
      if (node.datum == null) continue
      const vertical = node.projection === "vertical"
      const center = (node.q1Pos + node.q3Pos) / 2
      const span = Math.abs(node.q3Pos - node.q1Pos)
      push({
        x: vertical ? node.x : center, y: vertical ? center : node.y,
        datum: normalizeHoverDatum(node.datum),
        shape: "rect",
        w: vertical ? node.columnWidth : span,
        h: vertical ? span : node.columnWidth,
        semanticKey: node.category != null ? JSON.stringify([node.type, node.category]) : undefined,
        stats: node.stats, category: node.category, group: "_default"
      })
    } else if (node.type === "violin" && node.bounds) {
      if (node.datum == null) continue
      const { x, y, width, height } = node.bounds
      push({
        x: x + width / 2, y: y + height / 2,
        datum: normalizeHoverDatum(node.datum),
        shape: "rect", w: width, h: height,
        semanticKey: node.category != null ? JSON.stringify([node.type, node.category]) : undefined,
        stats: node.stats, category: node.category, group: "_default"
      })
    } else if (node.type === "trapezoid") {
      if (node.datum == null || node.points.length < 3) continue
      push({
        x: node.points.reduce((sum, point) => sum + point[0], 0) / node.points.length,
        y: node.points.reduce((sum, point) => sum + point[1], 0) / node.points.length,
        datum: normalizeHoverDatum(node.datum),
        shape: "path", pathData: navPath(node.points) + "Z",
        category: node.category, group: "_default"
      })
    } else if (node.type === "connector") {
      if (node.datum == null || (node.style.strokeWidth ?? 1) <= 0 || node.style.stroke === "none") continue
      if (node.x1 === node.x2 && node.y1 === node.y2) continue
      push({
        x: (node.x1 + node.x2) / 2, y: (node.y1 + node.y2) / 2,
        datum: normalizeHoverDatum(node.datum),
        shape: "path", pathData: `M${node.x1},${node.y1}L${node.x2},${node.y2}`,
        readingOrder: scene.length + points.length,
        category: node.group, group: node.group ?? "_default"
      })
    } else if (node.type === "wedge" && node.cx != null) {
      if (node.datum === null) continue
      const midAngle = ((node.startAngle || 0) + (node.endAngle || 0)) / 2
      const r = ((node.innerRadius || 0) + (node.outerRadius || 50)) / 2
      push({
        x: node.cx + Math.cos(midAngle) * r,
        y: node.cy + Math.sin(midAngle) * r,
        datum: node.datum,
        shape: "wedge",
        semanticKey: node.category != null ? JSON.stringify([node.type, node.category]) : undefined,
        category: node.category,
        readingOrder: node.startAngle,
        group: "_default"
      })
    }
  }

  // Every point passes through push, which assigns its reading order.
  return points.sort((a, b) => a.readingOrder! - b.readingOrder! || a.x - b.x || a.y - b.y)
}
